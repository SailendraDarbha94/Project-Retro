import { BTN, KNOB_REACH, holdKnob, moveKnob, readDpad, type DpadWays, type KnobHold } from '@retro/engine';

/**
 * On-screen pad (multi-touch) plus keyboard. `mask()` is the current button mask.
 * The d-pad is one surface: the thumb can slide between directions. Which of them a thumb presses, and
 * whether two at once, is read the way the game on screen asks for (`readDpad` in the engine). For a player
 * who chose the knob the same surface is a round knob: the thumb takes hold of it where it comes down and
 * pushes it (`holdKnob` and `moveKnob`).
 */
export class Controls {
  private touch = 0;
  private keys = 0;
  /** Action buttons the game on screen has no use for. */
  private off = 0;
  /** How the game on screen wants a thumb on the d-pad read. */
  private ways: DpadWays = 'eight';
  /** The player moves with the knob, not the cross. */
  private knob = false;
  /** The hold the thumb on the knob has of it. */
  private hold: KnobHold = holdKnob(0, 0);
  /** The disc drawn for the d-pad, which is the knob's well. */
  private disc: HTMLElement;
  private dpadPointer = -1;
  onFirstInput: (() => void) | null = null;
  /** A finger pressed a button, or slid to a new direction. */
  onFeel: ((kind: 'tap' | 'press') => void) | null = null;

  constructor(
    private dpad: HTMLElement,
    private btnA: HTMLElement,
    private btnB: HTMLElement,
  ) {
    // The element takes touches in the whole of its part of the screen. Directions are read from the disc drawn in it.
    this.disc = dpad.querySelector<HTMLElement>('.disc') ?? dpad;
    this.bindDpad();
    this.bindButton(btnA, BTN.A);
    this.bindButton(btnB, BTN.B);
    this.bindKeys();
  }

  mask(): number {
    return this.touch | this.keys;
  }

  /**
   * Switch off the action buttons a game does not use (`bits` of BTN.A and BTN.B): a touch or key on one
   * does nothing, is not felt and is not sent. Zero switches both back on.
   */
  setUnused(bits: number): void {
    this.off = bits & (BTN.A | BTN.B);
    this.touch &= ~this.off;
    this.keys &= ~this.off;
    if (this.off & BTN.A) this.btnA.classList.remove('down');
    if (this.off & BTN.B) this.btnB.classList.remove('down');
  }

  /** Read the d-pad the way the game on screen asks for. */
  setWays(ways: DpadWays): void {
    if (ways === this.ways) return;
    this.ways = ways;
    // A thumb still down was read the old way: let go, and its next move reads it the new way.
    this.touch &= ~0xf;
    this.dpad.dataset.dir = '0';
    this.hold = { ...this.hold, mask: 0, line: 0 };
  }

  /** Move with the knob (`true`) or with the d-pad's cross. */
  setKnob(on: boolean): void {
    if (on === this.knob) return;
    this.knob = on;
    // A thumb still down was on the other one: it lets go, and has to come down again.
    this.dpadPointer = -1;
    this.release();
  }

  /** Nothing is pressed on the d-pad or the knob, and the knob stands in its middle. */
  private release(): void {
    this.touch &= ~0xf;
    this.dpad.dataset.dir = '0';
    this.dpad.classList.remove('held');
    this.slide(0, 0);
  }

  /** Draw the knob pushed this far from its middle. */
  private slide(dx: number, dy: number): void {
    this.disc.style.setProperty('--kx', `${dx.toFixed(1)}px`);
    this.disc.style.setProperty('--ky', `${dy.toFixed(1)}px`);
  }

  private poke(): void {
    if (this.onFirstInput) {
      this.onFirstInput();
    }
  }

  private bindDpad(): void {
    const el = this.dpad;
    const update = (e: PointerEvent) => {
      const r = this.disc.getBoundingClientRect();
      let m: number;
      if (this.knob) {
        this.hold = moveKnob(this.hold, this.ways, e.clientX, e.clientY, r.width * KNOB_REACH);
        this.slide(this.hold.dx, this.hold.dy);
        m = this.hold.mask;
      } else m = readDpad(this.ways, e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width, this.touch & 0xf);
      if (m && m !== (this.touch & 0xf)) this.onFeel?.('tap');
      this.touch = (this.touch & ~0xf) | m;
      el.dataset.dir = String(m);
    };
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.poke();
      this.dpadPointer = e.pointerId;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* older WebViews */
      }
      // A thumb that has just come down holds nothing yet, whatever another finger left behind.
      this.touch &= ~0xf;
      // It takes hold of the knob where it lands, which pushes nothing until it slides.
      this.hold = holdKnob(e.clientX, e.clientY);
      el.classList.add('held');
      update(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.dpadPointer) update(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.dpadPointer) return;
      this.dpadPointer = -1;
      this.release();
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  private bindButton(el: HTMLElement, bit: number): void {
    const held = new Set<number>();
    el.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      this.poke();
      if (this.off & bit) return;
      held.add(e.pointerId);
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* older WebViews */
      }
      if (!(this.touch & bit)) this.onFeel?.('press');
      this.touch |= bit;
      el.classList.add('down');
    });
    const end = (e: PointerEvent) => {
      held.delete(e.pointerId);
      if (held.size === 0) {
        this.touch &= ~bit;
        el.classList.remove('down');
      }
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  }

  private bindKeys(): void {
    const map: Record<string, number> = {
      ArrowUp: BTN.UP, ArrowDown: BTN.DOWN, ArrowLeft: BTN.LEFT, ArrowRight: BTN.RIGHT,
      KeyW: BTN.UP, KeyS: BTN.DOWN, KeyA: BTN.LEFT, KeyD: BTN.RIGHT,
      KeyZ: BTN.A, KeyK: BTN.A, Space: BTN.A,
      KeyX: BTN.B, KeyL: BTN.B,
      Enter: BTN.START,
    };
    const typing = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT');
    };
    window.addEventListener('keydown', (e) => {
      const b = map[e.code];
      if (!b || typing(e)) return;
      e.preventDefault();
      this.poke();
      this.keys |= b & ~this.off;
    });
    window.addEventListener('keyup', (e) => {
      const b = map[e.code];
      if (b) this.keys &= ~b;
    });
    window.addEventListener('blur', () => {
      this.keys = 0;
    });
  }
}
