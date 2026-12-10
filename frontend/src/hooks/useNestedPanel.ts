import { createContext, useContext, useEffect } from 'react'

/** The panels opened from inside a popover (a Dropdown in the date picker,
 * a game's menu from a row of the calendar's list, say). Each is drawn into
 * `document.body` too, so it is not inside its parent in the DOM, yet a
 * press or focus in it is not "outside" it. See Popover. */
export const NestedPanels = createContext<Set<(node: Node) => boolean> | null>(null)

/** Tells the popover this panel was opened from, if any, which nodes are
 * the panel's, while it is open, so that using it does not close that
 * popover. `contains` should be stable. */
export function useNestedPanel(open: boolean, contains: (node: Node) => boolean) {
  const parent = useContext(NestedPanels)
  useEffect(() => {
    if (!open || !parent) return
    parent.add(contains)
    return () => {
      parent.delete(contains)
    }
  }, [open, parent, contains])
}
