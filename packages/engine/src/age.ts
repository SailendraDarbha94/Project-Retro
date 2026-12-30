/**
 * How old someone has to be to use the app, in one place, so that the terms, the privacy policy and every
 * form that asks for agreement name the same age. `npm test` fails while one of them leaves it out
 * (apps/server/src/age.test.ts).
 *
 * It is a rule that people confirm when they agree to the terms. Nothing checks an age, and no age or
 * date of birth is asked for or stored: the server keeps only when a profile agreed.
 *
 * This file needs nothing else from the engine, so the phone app can use it by itself.
 */
export const MIN_AGE = 18;
