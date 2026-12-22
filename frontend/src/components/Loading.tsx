/** What a page shows while its data first loads: nothing at first, since
 * most loads are over sooner, then a word once the wait shows (see
 * appear-late). */
export function Loading() {
  return <p className="appear-late text-[13px] text-ink-faint">Loading…</p>
}
