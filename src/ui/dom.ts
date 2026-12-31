// SPDX-License-Identifier: GPL-3.0-or-later
import { HANDHELD } from './handheld.ts';
/** Small makers of page parts that the menu and the windows share. */
export type Child = Node | string | false | undefined;
export function el<K extends keyof HTMLElementTagNameMap>(tag: K, as = '', ...inside: Child[]): HTMLElementTagNameMap[K] {
  const e = document.createElement(tag); if (as) e.className = as;
  for (const c of inside) if (c) e.append(c);
  return e;
}
export const image = (src: string, as = '') => { const i = el('img', as); i.src = src; i.alt = ''; i.draggable = false; return i; };
export const coloured = (name: string, as = '') => image(`/ui/icons/${name}.svg`, as);
export const plain = (name: string) => { const i = el('span', 'icon'); i.style.setProperty('--i', `url(/ui/icons/${name}.svg)`); return i; };
/** How large the menu and the windows are drawn. */
export const scale = () => Math.min(1.25, innerWidth / 1090, HANDHELD ? innerHeight / 440 : 9);
/** A photograph, or the icon where there is none. */
export const photo = (src: string, icon?: string) => { const i = image(src, 'photo'); if (icon) i.onerror = () => i.replaceWith(coloured(icon, 'glyph')); return i; };
