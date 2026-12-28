/**
 * The AI generators and the limits on what they may cost, through the real API. Claude is never called:
 * a stand-in answers in its place, with the token counts the cost is worked out from.
 */
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import Anthropic from '@anthropic-ai/sdk';
import { GAMES } from '@retro/engine';
import { PASSWORD, call, ok, person, type Person } from './testkit.ts';

const { MODEL, aiConfigured, costMicros, useAiClient } = await import('./ai.ts');
const { HELD_MICROS, forgetOldAccounts, spentThisMonth } = await import('./ai-limits.ts');
const { all, run } = await import('./db.ts');
const { amount, env, switchedOn } = await import('./env.ts');

type Ask = Anthropic.Beta.MessageCreateParamsNonStreaming;
type Answer = Anthropic.Beta.BetaMessage;

const HOUR = 3_600_000;
const DAY = 24 * HOUR;
/** Every test starts here: the middle of a month, so that only a test that means to crosses into the next one. */
const START = Date.UTC(2027, 2, 10, 9, 0, 0);
const TANKS = GAMES[0];

/** Stands in for Claude: answers each request with the next thing lined up for it, and keeps what it was asked. */
class FakeClaude {
  asked: Ask[] = [];
  private next: (Answer | Error | Promise<Answer>)[] = [];
  beta = {
    messages: {
      create: async (body: Ask): Promise<Answer> => {
        // A copy, because the generator goes on adding to the same list of messages.
        this.asked.push(structuredClone({ ...body, output_config: { ...body.output_config, format: { ...body.output_config?.format, parse: undefined } } }) as Ask);
        const answer = this.next.shift();
        assert.ok(answer, 'Claude was asked more often than the test expected');
        if (answer instanceof Error) throw answer;
        return answer;
      },
    },
  };
  will(...answers: (Answer | Error | Promise<Answer>)[]): this {
    this.next.push(...answers);
    return this;
  }
}

/** An answer as the API gives it, as far as the generators read it. 1,000 tokens in and 2,000 out cost 2.2 cents. */
function answer(json: unknown, o: { stop?: string; input?: number; output?: number; model?: string; iterations?: object[] } = {}): Answer {
  const text = typeof json === 'string' ? json : JSON.stringify(json);
  return {
    id: 'msg_test', type: 'message', role: 'assistant', model: o.model ?? MODEL,
    content: json === null ? [] : [{ type: 'thinking', thinking: '', signature: 'sig' }, { type: 'text', text, citations: null }],
    stop_reason: o.stop ?? 'end_turn', stop_sequence: null, stop_details: null,
    usage: { input_tokens: o.input ?? 1000, output_tokens: o.output ?? 2000, cache_creation_input_tokens: 0, cache_read_input_tokens: 0, iterations: o.iterations ?? null },
  } as unknown as Answer;
}
const COST = 1000 * 2 + 2000 * 10;

/** Wait until Claude has been asked this many times. It gives up, so that a broken build fails here and does not hang. */
async function askedTimes(claude: FakeClaude, n: number): Promise<void> {
  for (let turn = 0; claude.asked.length < n; turn++) {
    assert.ok(turn < 1000, `Claude was asked ${claude.asked.length} times, not ${n}`);
    await new Promise((r) => setImmediate(r));
  }
}

const goodLevel = () => ({ name: 'Twin Bridges', rows: TANKS.levels[0].tiles, props: [{ key: 'enemies', value: '12' }, { key: 'made_up', value: '1' }] });
/** Nothing but open ground: the game's own checks turn it down. */
const emptyLevel = () => ({ name: 'Nothing', rows: TANKS.levels[0].tiles.map((r) => '.'.repeat(r.length)), props: [] });
const goodSprite = () => ({ name: 'Slime', colors: [{ key: 'g', hex: '#33CC66' }, { key: 'k', hex: '#101010' }], rows: ['.kk.', 'kggk', 'kggk', '.kk.'] });

const level = (who: Person, prompt = 'two bridges over a river') => ok(who, 'POST', '/ai/level', { game: TANKS.id, prompt });
const sprite = (who: Person, prompt = 'a green slime') => ok(who, 'POST', '/ai/sprite', { prompt, w: 4, h: 4 });
const status = (who: Person | null) => ok(who, 'GET', '/ai/status');
const rows = () => all<{ user_id: string | null; kind: string; micros: number; created_at: number }>('SELECT user_id, kind, micros, created_at FROM ai_usage ORDER BY id').map((r) => ({ ...r }));

/**
 * A clean start for one test: the clock stopped at START, no record of earlier generations, the generators
 * switched on, the limits as they are when nothing is set, and a stand-in for Claude. Everything is put
 * back afterwards.
 */
function setup(t: TestContext): FakeClaude {
  t.mock.timers.enable({ apis: ['Date'], now: START });
  run('DELETE FROM ai_usage');
  env.ai.offered = true;
  env.ai.dailyLimit = 5;
  env.ai.monthlyBudgetMicros = 10_000_000;
  const claude = new FakeClaude();
  useAiClient(claude);
  t.after(() => {
    useAiClient(null);
    env.ai.offered = false;
  });
  return claude;
}

// ---------------------------------------------------------------- asking Claude

test('the generators ask Claude Sonnet, use a finished answer and record what it cost', async (t) => {
  const claude = setup(t).will(answer(goodLevel()), answer(goodSprite(), { input: 300, output: 900 }));
  const me = person();

  const lv = await level(me);
  assert.deepEqual([lv.source, lv.note, lv.level.name], ['ai', null, 'Twin Bridges']);
  assert.deepEqual(lv.level.tiles, TANKS.levels[0].tiles);
  // Only settings the game knows are kept.
  assert.deepEqual(lv.level.props, { enemies: 12 });
  assert.deepEqual(lv.ai, { offered: true, enabled: true, limit: 5, left: 4, nextAt: null, budgetLeft: true });

  const sp = await sprite(me);
  assert.deepEqual([sp.source, sp.note, sp.name], ['ai', null, 'Slime']);
  assert.deepEqual(sp.sprite, { palette: { g: '#33cc66', k: '#101010' }, rows: ['.kk.', 'kggk', 'kggk', '.kk.'] });
  assert.equal(sp.ai.left, 3);

  assert.equal(MODEL, 'claude-sonnet-5-6');
  for (const asked of claude.asked) {
    assert.equal(asked.model, 'claude-sonnet-5-6');
    assert.equal(asked.max_tokens, 16000);
    assert.equal(asked.fallbacks, 'default');
    assert.deepEqual(asked.betas, ['server-side-fallback-2026-07-01']);
    assert.equal(asked.output_config?.effort, 'medium');
    assert.equal(asked.output_config?.format?.type, 'json_schema');
  }
  assert.ok(String(claude.asked[0].system).startsWith(`You design levels for "${TANKS.name}"`));
  assert.match(JSON.stringify(claude.asked[0].messages), /two bridges over a river/);
  assert.match(JSON.stringify(claude.asked[1].messages), /Draw a 4x4 sprite \(4 characters per row, 4 rows\): a green slime/);

  assert.deepEqual(rows(), [
    { user_id: me.id, kind: 'level', micros: COST, created_at: START },
    { user_id: me.id, kind: 'sprite', micros: 300 * 2 + 900 * 10, created_at: START },
  ]);
  assert.equal(spentThisMonth(), COST + 9600);
});

test('what an answer cost comes from the tokens of every attempt behind it, each at its own price', () => {
  const none = { input_tokens: 0, output_tokens: 0 };
  // $2 for a million tokens in and $10 for a million out, in millionths of a dollar.
  assert.equal(costMicros({ input_tokens: 1_000_000, output_tokens: 0 }, MODEL), 2_000_000);
  assert.equal(costMicros({ input_tokens: 0, output_tokens: 1_000_000 }, MODEL), 10_000_000);
  assert.equal(costMicros({ input_tokens: 1234, output_tokens: 567 }, MODEL), 1234 * 2 + 567 * 10);
  // Text kept for five minutes costs $2.50 a million to store and text kept for an hour $4. Reading it back costs 10 cents.
  assert.equal(costMicros({ ...none, cache_creation_input_tokens: 1000 }, MODEL), 2500);
  assert.equal(costMicros({ ...none, cache_creation_input_tokens: 3000, cache_creation: { ephemeral_5m_input_tokens: 1000, ephemeral_1h_input_tokens: 2000 } }, MODEL), 2500 + 8000);
  assert.equal(costMicros({ ...none, cache_read_input_tokens: 1000 }, MODEL), 100);
  assert.equal(costMicros({ ...none, cache_read_input_tokens: 1000 }, 'claude-sonnet-5'), 200);
  // Part of a millionth is rounded up, never down.
  assert.equal(costMicros({ ...none, cache_read_input_tokens: 1 }, MODEL), 1);
  // Sonnet 5.6 declined and an earlier Sonnet answered: both attempts count. The totals beside them cover the last one only.
  const passedOn = {
    input_tokens: 412, output_tokens: 264,
    iterations: [
      { type: 'message', model: 'claude-sonnet-5-6', input_tokens: 535, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
      { type: 'fallback_message', model: 'claude-sonnet-5', input_tokens: 412, output_tokens: 264, cache_read_input_tokens: 1000, cache_creation_input_tokens: 0 },
    ],
  };
  assert.equal(costMicros(passedOn, 'claude-sonnet-5'), 535 * 2 + 412 * 2 + 264 * 10 + 200);
  // A model that is not on the price list is charged as the one that was asked for.
  assert.equal(costMicros({ input_tokens: 1000, output_tokens: 0, iterations: [{ model: 'something-new', input_tokens: 1000, output_tokens: 0 }] }, 'something-new'), 2000);
  assert.equal(costMicros({ input_tokens: 1000, output_tokens: 0, iterations: [] }, MODEL), 2000);
});

test('a level the game turns down goes back to Claude with the reasons, and both answers are paid for as one generation', async (t) => {
  const claude = setup(t).will(answer(emptyLevel(), { input: 800, output: 400 }), answer(goodLevel(), { input: 1500, output: 600 }));
  const me = person();

  const lv = await level(me);
  assert.deepEqual([lv.source, lv.level.name, lv.ai.left], ['ai', 'Twin Bridges', 4]);
  assert.equal(claude.asked.length, 2);
  const again = claude.asked[1].messages;
  assert.deepEqual(again.map((m) => m.role), ['user', 'assistant', 'user']);
  // Claude gets its own answer back whole, then what was wrong with it.
  assert.deepEqual((again[1].content as { type: string }[]).map((b) => b.type), ['thinking', 'text']);
  assert.match(String(again[2].content), /The validator rejected that level \(15x13\):\n- Place exactly one HQ\n- Place at least one player start\n- Place at least one enemy gate\nReturn the complete corrected level\./);
  assert.deepEqual(rows().map((r) => r.micros), [800 * 2 + 400 * 10 + 1500 * 2 + 600 * 10]);
});

test('three levels in a row that the game turns down end with the built-in generator, and all three answers are paid for', async (t) => {
  const claude = setup(t).will(answer(emptyLevel()), answer(emptyLevel()), answer(emptyLevel()));
  const me = person();
  const lv = await level(me);
  assert.deepEqual([lv.source, lv.note], ['builtin', "The AI could not produce a level that passes the game's checks, so the built-in generator made this one."]);
  assert.equal(claude.asked.length, 3);
  assert.deepEqual(rows().map((r) => r.micros), [3 * COST]);
  assert.equal(lv.ai.left, 4);
});

// ---------------------------------------------------------------- the daily limit

test('an account gets five AI generations in any 24 hours, and after that the built-in generator answers', async (t) => {
  const claude = setup(t);
  const [me, other] = [person(), person()];
  // One an hour, from 9 in the morning.
  for (let i = 0; i < 5; i++) {
    t.mock.timers.setTime(START + i * HOUR);
    claude.will(answer(goodSprite()));
    assert.deepEqual([(await sprite(me)).source, (await status(me)).left], ['ai', 4 - i]);
  }
  assert.deepEqual(await status(me), { offered: true, enabled: true, limit: 5, left: 0, nextAt: START + DAY, budgetLeft: true });

  const sixth = await sprite(me);
  assert.deepEqual([sixth.source, sixth.name], ['builtin', 'a green slime']);
  assert.equal(sixth.note, 'You have used your 5 AI generations for today. The next one is free in about 20 hours. This is a random built-in shape.');
  const lv = await level(me);
  assert.deepEqual([lv.source, lv.level.name], ['builtin', 'Two Bridges Over']);
  assert.equal(lv.note, 'You have used your 5 AI generations for today. The next one is free in about 20 hours. The built-in generator made this level.');
  assert.equal(claude.asked.length, 5, 'Claude is not asked once the limit is reached');
  assert.equal(rows().length, 5);

  // Someone else is not held back by it.
  claude.will(answer(goodSprite()));
  assert.deepEqual([(await sprite(other)).source, (await status(other)).left], ['ai', 4]);

  // Just before the first one is a day old there is still none. A moment later there is one, and only one.
  t.mock.timers.setTime(START + DAY - 10 * 60_000);
  assert.match((await sprite(me)).note, /^You have used your 5 AI generations for today\. The next one is free in about 10 minutes\./);
  t.mock.timers.setTime(START + DAY);
  assert.deepEqual(await status(me), { offered: true, enabled: true, limit: 5, left: 1, nextAt: null, budgetLeft: true });
  claude.will(answer(goodSprite()));
  assert.equal((await sprite(me)).source, 'ai');
  assert.deepEqual(await status(me), { offered: true, enabled: true, limit: 5, left: 0, nextAt: START + HOUR + DAY, budgetLeft: true });
  assert.equal((await sprite(me)).source, 'builtin');
  assert.equal(claude.asked.length, 7);
});

test('the daily limit is a setting, and so is the budget: with either at zero Claude is never asked', async (t) => {
  const claude = setup(t).will(answer(goodSprite()));
  const me = person();

  env.ai.dailyLimit = 1;
  assert.equal((await sprite(me)).source, 'ai');
  const second = await sprite(me);
  assert.equal(second.note, 'You have used your 1 AI generation for today. The next one is free in about 24 hours. This is a random built-in shape.');
  assert.deepEqual(second.ai, { offered: true, enabled: true, limit: 1, left: 0, nextAt: START + DAY, budgetLeft: true });

  // Raised, the same account has more at once.
  env.ai.dailyLimit = 3;
  assert.equal((await status(me)).left, 2);
  // Lowered below what the account has used, the next one comes back when few enough are left inside the day.
  env.ai.dailyLimit = 5;
  for (let i = 1; i <= 4; i++) {
    t.mock.timers.setTime(START + i * HOUR);
    claude.will(answer(goodSprite()));
    await sprite(me);
  }
  env.ai.dailyLimit = 2;
  assert.deepEqual(await status(me), { offered: true, enabled: true, limit: 2, left: 0, nextAt: START + 3 * HOUR + DAY, budgetLeft: true });

  for (const off of [() => (env.ai.dailyLimit = 0), () => (env.ai.monthlyBudgetMicros = 0)]) {
    env.ai.dailyLimit = 5;
    env.ai.monthlyBudgetMicros = 10_000_000;
    off();
    const fresh = person();
    const r = await sprite(fresh);
    assert.deepEqual([r.source, r.note, r.ai.enabled], ['builtin', 'AI generation is not available on this server. This is a random built-in shape.', false]);
    assert.equal((await level(fresh)).note, 'AI generation is not available on this server. The built-in generator made this level.');
  }
  assert.equal(claude.asked.length, 5);
});

test('a setting for a limit must be a number of zero or more; anything else counts as zero and is reported', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  assert.equal(amount('AI_DAILY_LIMIT', undefined, 5, true), 5);
  assert.equal(amount('AI_DAILY_LIMIT', '', 5, true), 5);
  assert.equal(amount('AI_DAILY_LIMIT', '   ', 5, true), 5);
  assert.equal(amount('AI_DAILY_LIMIT', ' 12 ', 5, true), 12);
  assert.equal(amount('AI_DAILY_LIMIT', '0', 5, true), 0);
  assert.equal(amount('AI_MONTHLY_BUDGET_USD', '2.50', 10), 2.5);
  assert.equal(amount('AI_MONTHLY_BUDGET_USD', '25', 10), 25);
  assert.equal(said.mock.callCount(), 0);

  for (const wrong of ['ten', '$10', '10 dollars', '-1', 'Infinity', 'NaN', '1,5']) assert.equal(amount('AI_MONTHLY_BUDGET_USD', wrong, 10), 0, wrong);
  assert.equal(amount('AI_DAILY_LIMIT', '2.5', 5, true), 0);
  assert.equal(said.mock.callCount(), 8);
  assert.equal(said.mock.calls[0].arguments[0], 'AI_MONTHLY_BUDGET_USD is set to "ten", which is not a number of zero or more. It counts as 0 until it is fixed, so Claude is not asked.');
  assert.equal(said.mock.calls[7].arguments[0], 'AI_DAILY_LIMIT is set to "2.5", which is not a whole number of zero or more. It counts as 0 until it is fixed, so Claude is not asked.');
});

// ---------------------------------------------------------------- the monthly budget

test("once the month's spend reaches the budget nobody gets AI until the next month", async (t) => {
  const claude = setup(t);
  env.ai.monthlyBudgetMicros = 50_000; // 5 cents, and every answer here costs 2.2
  const [a, b, c] = [person(), person(), person()];

  claude.will(answer(goodSprite()), answer(goodSprite()), answer(goodSprite()));
  assert.equal((await sprite(a)).source, 'ai');
  assert.equal((await sprite(b)).source, 'ai');
  // 4.4 cents so far is under 5, so one more starts and takes the month over by its own cost and no more.
  const last = await sprite(c);
  assert.deepEqual([last.source, last.ai.budgetLeft, last.ai.left], ['ai', false, 4]);
  assert.equal(spentThisMonth(), 3 * COST);

  for (const who of [a, c, person()]) {
    const r = await sprite(who);
    assert.deepEqual([r.source, r.note], ['builtin', "The AI generators have used up this month's budget on this server and are back on 1 April. This is a random built-in shape."]);
    assert.equal((await level(who)).note, "The AI generators have used up this month's budget on this server and are back on 1 April. The built-in generator made this level.");
  }
  assert.equal(claude.asked.length, 3, 'Claude is not asked once the budget is used up');
  assert.equal(rows().length, 3, 'and nothing is taken from the accounts that were turned away');
  assert.equal((await status(a)).left, 4);

  // The last moment of March is still March. April starts with nothing spent.
  t.mock.timers.setTime(Date.UTC(2027, 3, 1) - 1);
  assert.equal((await sprite(a)).source, 'builtin');
  t.mock.timers.setTime(Date.UTC(2027, 3, 1));
  assert.equal(spentThisMonth(), 0);
  claude.will(answer(goodSprite()));
  const april = await sprite(a);
  assert.deepEqual([april.source, april.ai.budgetLeft], ['ai', true]);

  // A bigger budget lets the generators back in the same month.
  t.mock.timers.setTime(START);
  assert.equal((await status(b)).budgetLeft, false);
  env.ai.monthlyBudgetMicros = 100_000;
  assert.equal((await status(b)).budgetLeft, true);
});

test('requests that arrive together cannot all slip in under the budget or the daily limit', async (t) => {
  const claude = setup(t);
  env.ai.monthlyBudgetMicros = 300_000;
  run('INSERT INTO ai_usage (user_id, kind, micros, created_at) VALUES (NULL, ?, ?, ?)', 'level', 100_000, START - DAY);
  const [a, b, c] = [person(), person(), person()];

  // Claude takes its time over the first request. Until it answers, that generation counts as 25 cents.
  let reply!: (a: Answer) => void;
  claude.will(new Promise<Answer>((done) => (reply = done)));
  const first = sprite(a);
  await askedTimes(claude, 1);
  assert.equal(spentThisMonth(), 100_000 + HELD_MICROS);

  const [second, third] = await Promise.all([sprite(b), sprite(c)]);
  for (const r of [second, third]) assert.match(r.note, /^The AI generators have used up this month's budget on this server/);
  // The same account asking again meanwhile has one fewer for the day already.
  assert.equal((await status(a)).left, 4);

  reply(answer(goodSprite()));
  assert.equal((await first).source, 'ai');
  assert.equal(spentThisMonth(), 100_000 + COST);
  assert.equal(claude.asked.length, 1);

  // With one generation left for the day, two requests from the same account get one answer from Claude.
  env.ai.monthlyBudgetMicros = 10_000_000;
  env.ai.dailyLimit = 2;
  claude.will(new Promise<Answer>((done) => (reply = done)));
  const one = sprite(a);
  await askedTimes(claude, 2);
  const two = await sprite(a);
  assert.match(two.note, /^You have used your 2 AI generations for today/);
  reply(answer(goodSprite()));
  assert.equal((await one).source, 'ai');
  assert.equal(claude.asked.length, 2);
});

// ---------------------------------------------------------------- answers that cannot be used

test('an answer from Claude that cannot be used is still paid for and still counts as a generation', async (t) => {
  const claude = setup(t);
  const me = person();
  const cases: [Answer, string][] = [
    [answer(null, { stop: 'refusal', input: 500, output: 0 }), 'The AI declined this description, so this is a random built-in shape.'],
    [answer('{"name":"Sli', { stop: 'max_tokens' }), 'The AI answer was cut short, so this is a random built-in shape.'],
    [answer('{"name":"Sli', { stop: 'schema_enforcement_failed' }), 'The AI answer did not come out as a sprite, so this is a random built-in shape.'],
    [answer('{"name":"Slime","rows":"not a list"}'), 'The AI answer did not come out as a sprite, so this is a random built-in shape.'],
    [answer({ name: 'Blank', colors: [], rows: ['....', '....'] }), 'The AI returned an empty sprite, so this is a random built-in shape.'],
  ];
  let spent = 0;
  for (const [i, [reply, note]] of cases.entries()) {
    claude.will(reply);
    const r = await sprite(me);
    assert.deepEqual([r.source, r.note, r.ai.left], ['builtin', note, 4 - i]);
    spent += costMicros(reply.usage, MODEL);
    assert.equal(spentThisMonth(), spent);
  }
  assert.equal(rows()[0].micros, 1000);

  // The same for a level, where the answer comes first and the reason after.
  const other = person();
  claude.will(answer(null, { stop: 'refusal' }), answer('[]', { stop: 'max_tokens' }), answer('not json at all'));
  assert.equal((await level(other)).note, 'The AI declined this description, so the built-in generator made this level.');
  assert.equal((await level(other)).note, 'The AI answer was cut short, so the built-in generator made this level.');
  const third = await level(other);
  assert.deepEqual([third.note, third.ai.left], ['The AI answer did not come out as a level, so the built-in generator made this one.', 2]);
  assert.equal(spentThisMonth(), spent + 3 * COST);
});

test('an answer that an earlier Sonnet gave after Sonnet 5.6 declined is used, and both attempts are paid for', async (t) => {
  const iterations = [
    { type: 'message', model: 'claude-sonnet-5-6', input_tokens: 700, output_tokens: 0, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
    { type: 'fallback_message', model: 'claude-sonnet-5-5', input_tokens: 650, output_tokens: 900, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 },
  ];
  setup(t).will(answer(goodSprite(), { model: 'claude-sonnet-5-5', input: 650, output: 900, iterations }));
  const r = await sprite(person());
  assert.deepEqual([r.source, r.name], ['ai', 'Slime']);
  assert.deepEqual(rows().map((x) => x.micros), [700 * 2 + 650 * 2 + 900 * 10]);
});

test('when Claude cannot be reached the built-in generator answers and nothing is counted', async (t) => {
  const claude = setup(t);
  const me = person();
  const unreachable = () => Anthropic.APIError.generate(undefined, undefined, 'no connection', undefined);
  const busy = () => Anthropic.APIError.generate(429, { type: 'error', error: { type: 'rate_limit_error', message: 'slow down' } }, undefined, new Headers());
  const broken = () => Anthropic.APIError.generate(500, { type: 'error', error: { type: 'api_error', message: 'oops' } }, undefined, new Headers());

  claude.will(unreachable(), busy(), broken());
  assert.equal((await sprite(me)).note, 'The AI service could not be reached. This is a random built-in shape.');
  assert.equal((await level(me)).note, 'The AI service is busy right now. The built-in generator made this level.');
  const third = await sprite(me);
  assert.equal(third.note, 'The AI service returned an error (500). This is a random built-in shape.');
  assert.deepEqual([third.ai.left, rows().length, spentThisMonth()], [5, 0, 0]);

  // A level whose first answer came and whose second never did: the first was paid for, so that much is recorded.
  claude.will(answer(emptyLevel()), unreachable());
  const lv = await level(me);
  assert.deepEqual([lv.source, lv.note, lv.ai.left], ['builtin', 'The AI service could not be reached. The built-in generator made this level.', 4]);
  assert.deepEqual(rows().map((r) => r.micros), [COST]);
});

test('credentials that Claude rejects turn the AI generators off for five minutes, and nothing is counted meanwhile', async (t) => {
  const claude = setup(t).will(Anthropic.APIError.generate(401, { type: 'error', error: { type: 'authentication_error', message: 'bad key' } }, undefined, new Headers()));
  const me = person();
  assert.equal((await sprite(me)).note, 'The AI service rejected the server credentials. This is a random built-in shape.');
  const next = await sprite(me);
  assert.deepEqual([next.note, next.ai.enabled, next.ai.left], ['AI generation is not set up on this server, so this is a random built-in shape.', false, 5]);
  assert.equal(claude.asked.length, 1);
  assert.equal(rows().length, 0);

  t.mock.timers.setTime(START + 5 * 60_000);
  claude.will(answer(goodSprite()));
  assert.equal((await sprite(me)).source, 'ai');
});

// ---------------------------------------------------------------- the record

test("deleting an account keeps what its generations cost in the month's spend, without the account", async (t) => {
  setup(t).will(answer(goodSprite()));
  const me = person();
  await sprite(me);
  await ok(me, 'POST', '/me/delete', { password: PASSWORD });
  assert.deepEqual(rows(), [{ user_id: null, kind: 'sprite', micros: COST, created_at: START }]);
  assert.equal(spentThisMonth(), COST);
});

test('a record names the account for a day, which is all the daily limit needs, and no longer', async (t) => {
  const claude = setup(t).will(answer(goodSprite()), answer(goodLevel()));
  const me = person();
  await sprite(me);
  t.mock.timers.setTime(START + HOUR);
  await level(me);

  t.mock.timers.setTime(START + DAY - 1);
  assert.equal(forgetOldAccounts(), 0);
  t.mock.timers.setTime(START + DAY);
  assert.equal(forgetOldAccounts(), 1);
  assert.deepEqual(rows(), [
    { user_id: null, kind: 'sprite', micros: COST, created_at: START },
    { user_id: me.id, kind: 'level', micros: COST, created_at: START + HOUR },
  ]);
  // The account's count for the day is the same with or without it, and the month's spend has lost nothing.
  assert.equal((await status(me)).left, 4);
  assert.equal(spentThisMonth(), 2 * COST);
  assert.equal(claude.asked.length, 2);
});

// ---------------------------------------------------------------- who sees what

test('the AI generators need a saved account, and only a saved account is shown what it has left', async (t) => {
  const claude = setup(t);
  const guest = person({ guest: true });
  for (const who of [guest, null]) {
    const [lv, sp] = [await call(who, 'POST', '/ai/level', { game: TANKS.id, prompt: 'a maze' }), await call(who, 'POST', '/ai/sprite', { prompt: 'a hat' })];
    assert.deepEqual([lv.status, sp.status], who ? [403, 403] : [401, 401]);
    assert.deepEqual(await status(who), { offered: true, enabled: true, limit: 5, left: null, nextAt: null, budgetLeft: true });
  }
  assert.equal((await call(guest, 'POST', '/ai/sprite', { prompt: 'a hat' })).body.error, 'Create an account to use the AI generators.');
  assert.equal(claude.asked.length, 0);
  assert.equal(rows().length, 0);
});

test("admins see how many AI generations there were this month and what they cost against the budget", async (t) => {
  const claude = setup(t);
  const [boss, me] = [person({ admin: true }), person()];
  // Last month's are not this month's.
  run('INSERT INTO ai_usage (user_id, kind, micros, created_at) VALUES (NULL, ?, ?, ?)', 'level', 900_000, Date.UTC(2027, 2, 1) - 1);
  assert.deepEqual((await ok(boss, 'GET', '/admin/stats')).ai, { offered: true, enabled: true, generations: 0, spentMicros: 0, budgetMicros: 10_000_000, dailyLimit: 5 });

  claude.will(answer(goodSprite()), answer(goodLevel()));
  await sprite(me);
  await level(me);
  env.ai.monthlyBudgetMicros = 2_500_000;
  env.ai.dailyLimit = 3;
  assert.deepEqual((await ok(boss, 'GET', '/admin/stats')).ai, { offered: true, enabled: true, generations: 2, spentMicros: 2 * COST, budgetMicros: 2_500_000, dailyLimit: 3 });
  assert.equal((await call(me, 'GET', '/admin/stats')).status, 403);
});

// ---------------------------------------------------------------- switched off

test('unless they are switched on the AI generators are not offered: the server says so and refuses to make anything', async (t) => {
  const claude = setup(t);
  env.ai.offered = false; // as on a server where AI_GENERATORS is not set
  const me = person();
  const guest = person({ guest: true });

  // What the website goes by to show nothing of them, to anyone.
  for (const who of [me, guest, null]) {
    assert.deepEqual(await status(who), { offered: false, enabled: false, limit: 5, left: null, nextAt: null, budgetLeft: true });
  }
  // Hiding the page is not the only thing in the way: a request made without it is refused, whoever sends it.
  for (const who of [me, guest, null]) {
    for (const [path, body] of [['/ai/level', { game: TANKS.id, prompt: 'two bridges over a river' }], ['/ai/sprite', { prompt: 'a green slime', w: 4, h: 4 }]] as const) {
      const r = await call(who, 'POST', path, body);
      assert.deepEqual([r.status, r.body.error], [403, 'The AI generators are switched off on this server.'], `${path} for ${who?.username ?? 'nobody'}`);
    }
  }
  // Claude was not asked and nothing was recorded.
  assert.equal(claude.asked.length, 0);
  assert.equal(rows().length, 0);
  // The generator that takes no description is not part of this.
  assert.ok((await ok(me, 'POST', '/levels/generate', { game: TANKS.id })).level.tiles.length > 0);
  // An admin is told too.
  const boss = person({ admin: true });
  assert.deepEqual((await ok(boss, 'GET', '/admin/stats')).ai, { offered: false, enabled: false, generations: 0, spentMicros: 0, budgetMicros: 10_000_000, dailyLimit: 5 });

  // Switched on, the same requests are answered.
  env.ai.offered = true;
  claude.will(answer(goodSprite()));
  assert.equal((await sprite(me)).source, 'ai');
  assert.deepEqual(await status(me), { offered: true, enabled: true, limit: 5, left: 4, nextAt: null, budgetLeft: true });
});

test('switching the AI generators off takes the account off every record at once, and the cost stays', async (t) => {
  const claude = setup(t).will(answer(goodSprite()));
  const me = person();
  await sprite(me);
  assert.equal(rows()[0].user_id, me.id);
  // With them on, a record from a moment ago keeps its account: the daily limit counts it.
  assert.equal(forgetOldAccounts(), 0);

  env.ai.offered = false;
  assert.equal(forgetOldAccounts(), 1);
  assert.deepEqual(rows(), [{ user_id: null, kind: 'sprite', micros: COST, created_at: START }]);
  assert.equal(spentThisMonth(), COST);
  assert.equal(claude.asked.length, 1);
});

test('the switch is on only for a plain word for on; anything unclear counts as off and is reported', (t) => {
  const said = t.mock.method(console, 'error', () => {});
  for (const on of ['1', 'on', 'ON', ' true ', 'yes']) assert.equal(switchedOn('AI_GENERATORS', on), true, on);
  for (const off of [undefined, '', '   ', '0', 'off', 'False', 'no']) assert.equal(switchedOn('AI_GENERATORS', off), false, String(off));
  assert.equal(said.mock.callCount(), 0);

  for (const unclear of ['enabled', '2', 'sonnet', 'on please']) assert.equal(switchedOn('AI_GENERATORS', unclear), false, unclear);
  assert.equal(said.mock.callCount(), 4);
  assert.equal(said.mock.calls[0].arguments[0], 'AI_GENERATORS is set to "enabled", which says neither on nor off. It counts as off until it is fixed.');
});

// ---------------------------------------------------------------- tests and the real Claude

test('without a stand-in the tests have no AI at all, whatever the machine is signed in to', async (t) => {
  setup(t);
  useAiClient(null); // as testkit.ts leaves it for every other test file
  const before = process.env.ANTHROPIC_API_KEY;
  process.env.ANTHROPIC_API_KEY = 'a key that must never be used';
  t.after(() => (before === undefined ? delete process.env.ANTHROPIC_API_KEY : (process.env.ANTHROPIC_API_KEY = before)));

  assert.equal(aiConfigured(), false);
  const me = person();
  const sp = await sprite(me);
  assert.deepEqual([sp.source, sp.note], ['builtin', 'AI generation is not set up on this server, so this is a random built-in shape.']);
  const lv = await level(me);
  assert.deepEqual([lv.source, lv.note], ['builtin', 'AI generation is not set up on this server, so the built-in generator made this level.']);
  assert.deepEqual(lv.ai, { offered: true, enabled: false, limit: 5, left: 5, nextAt: null, budgetLeft: true });
  assert.equal(rows().length, 0);
});
