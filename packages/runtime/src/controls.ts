import { BTN, readDpad, type DpadWays } from '@retro/engine';

/**
 * On-screen pad (multi-touch) plus keyboard. `mask()` is the current button mask.
 * The d-pad is one surface: the thumb can slide between directions. Which of them a thumb presses, and
 * whether two at once, is read the way the game on screen asks for (`readDpad` in the engine).
 */
export class Controls {
  private touch = 0;
  private keys = 0;
  /** Action buttons the game on screen has no use for. */
  private off = 0;
  /** How the game on screen wants a thumb on the d-pad read. */
  private ways: DpadWays = 'eight';
  private dpadPointer = -1;
  onFirstInput: (() => void) | null = null;
  /** A finger pressed a button, or slid to a new direction. */
  onFeel: ((kind: 'tap' | 'press') => void) | null = null;

  constructor(
    private dpad: HTMLElement,
    private btnA: HTMLElement,
    private btnB: HTMLElement,
  ) {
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
  }

  private poke(): void {
    if (this.onFirstInput) {
      this.onFirstInput();
    }
  }

  private bindDpad(): void {
    const el = this.dpad;
    // The element takes touches in the whole of its part of the screen. Directions are read from the disc drawn in it.
    const disc = el.querySelector('.disc') ?? el;
    const update = (e: PointerEvent) => {
      const r = disc.getBoundingClientRect();
      const m = readDpad(this.ways, e.clientX - (r.left + r.width / 2), e.clientY - (r.top + r.height / 2), r.width, this.touch & 0xf);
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
      update(e);
    });
    el.addEventListener('pointermove', (e) => {
      if (e.pointerId === this.dpadPointer) update(e);
    });
    const end = (e: PointerEvent) => {
      if (e.pointerId !== this.dpadPointer) return;
      this.dpadPointer = -1;
      this.touch &= ~0xf;
      el.dataset.dir = '0';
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
