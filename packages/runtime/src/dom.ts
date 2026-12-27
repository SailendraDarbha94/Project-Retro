/** The two small helpers every part of the play page builds its screens with. */

export const $ = (id: string) => document.getElementById(id)!;

export type Kid = Node | string | null | undefined | false;

/** Make an element. `on...` attributes with a function become listeners, the rest properties or attributes. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Record<string, unknown> | null, ...kids: Kid[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  if (attrs) {
    for (const [k, v] of Object.entries(attrs)) {
      if (v == null || v === false) continue;
      if (k === 'class') el.className = String(v);
      else if (k === 'style') el.setAttribute('style', String(v));
      else if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2), v as EventListener);
      else if (k in el) (el as any)[k] = v;
      else el.setAttribute(k, String(v));
    }
  }
  for (const kid of kids) if (kid) el.append(kid);
  return el;
}
