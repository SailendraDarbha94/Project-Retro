/** What the A and B buttons do in a game, shown wherever the game is introduced. */
import { BUTTON_INK, hintFor, type ButtonInfo, type GameDef, type LevelSkin, type Prefs } from '@retro/engine';
import { h } from './dom';
import { stampCanvas } from './gfx';

/** The drawing a game puts on one of its buttons, as a level's custom art has it, stamped in the buttons' ink. */
export function buttonStamp(g: GameDef, info: ButtonInfo, scale: number, smooth: boolean, skin?: LevelSkin): HTMLCanvasElement | null {
  const rows = skin?.sprites[info.icon] ?? g.sprites[info.icon];
  return rows ? stampCanvas(rows, BUTTON_INK, scale, smooth) : null;
}

/**
 * A game's control hints. Above the written ones stand small copies of the buttons, in the player's own
 * colours, each with the game's drawing and the word for what it does. The written ones name what the
 * player moves with (`steer`).
 */
export function howTo(g: GameDef, smooth: boolean, steer: Prefs['steer']): HTMLElement {
  const keys = (['a', 'b'] as const).map((k) => {
    const info = g.buttons[k];
    return info && h('span', null, h('i', { class: k }, buttonStamp(g, info, 2, smooth)), `${k.toUpperCase()} ${info.does}`);
  });
  return h('div', { class: 'howto' }, h('div', { class: 'does' }, ...keys), ...g.howTo.map((t) => h('div', null, hintFor(t, steer))));
}
