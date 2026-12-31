// SPDX-License-Identifier: GPL-3.0-or-later
/** Whether the page runs on a phone: a finger for a pointer, and a small screen. `?phone` makes a computer do as one. */
export const HANDHELD = typeof matchMedia === 'function' && (new URLSearchParams(location.search).has('phone') || matchMedia('(pointer: coarse)').matches && Math.min(screen.width, screen.height) < 600);
if (HANDHELD) {
  document.documentElement.classList.add('handheld');
  // An iPhone zooms a page whatever the page says, unless each such gesture is refused.
  for (const what of ['gesturestart', 'gesturechange', 'dblclick']) document.addEventListener(what, e => e.preventDefault(), { passive: false });
  document.addEventListener('touchmove', e => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
}
/** Upright there is no room for the game; a phone's browser cannot be made to turn it. */
export const upright = (): boolean => HANDHELD && matchMedia('(orientation:portrait)').matches;
/** Whether it runs in a tab of an iPhone's browser, whose bars take a part of the picture. Only there is `standalone` told. */
export const inTab = (phone = HANDHELD, from: object = navigator): boolean => phone && (from as { standalone?: boolean }).standalone === false;
/** How to be rid of those bars; a page may not do it by itself. */
export function homeTip(): HTMLElement | undefined {
  if (!inTab()) return undefined;
  const tip = document.createElement('p'); tip.className = 'home';
  tip.innerHTML = 'Full screen: tap <svg viewBox="0 0 20 24" aria-label="Share"><path d="M6 9H3v13h14V9h-3M10 15V2M6 6l4-4 4 4"/></svg> then <b>Add to Home Screen</b>';
  return tip;
}
