// SPDX-License-Identifier: GPL-3.0-or-later
/** Safari has no `scheduler.yield`, and three.js then waits a whole frame for every shader it prepares. This one lets the page answer and goes on at once. */
export function yieldSoon(): void {
  const scope = globalThis as unknown as { scheduler?: { yield?: () => Promise<void> } }; if (scope.scheduler?.yield) return;
  const { port1, port2 } = new MessageChannel(), waiting: (() => void)[] = []; port1.onmessage = () => waiting.shift()?.();
  const own = { yield: () => new Promise<void>(go => { waiting.push(go); port2.postMessage(0); }) };
  if (scope.scheduler) Object.assign(scope.scheduler, own); else scope.scheduler = own;
}
