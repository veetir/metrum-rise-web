// SPDX-License-Identifier: GPL-3.0-or-later
/** Hands the player a file: a phone's share sheet, or a download. */
import { HANDHELD } from './handheld.ts';

/** Says whether it was handed over: a phone opens its sheet only soon after a press, and a large city takes longer to pack. */
export async function give(file: File): Promise<boolean> {
  if (HANDHELD && navigator.canShare?.({ files: [file] })) {
    try { await navigator.share({ files: [file] }); } catch (why) { const { name } = why as Error; if (name === 'NotAllowedError') return false; if (name !== 'AbortError') throw why; }
    return true;
  }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000); return true;
}
