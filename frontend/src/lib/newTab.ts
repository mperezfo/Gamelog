/** The key that opens a link in a new tab, as a click event has it. */
const NEW_TAB_KEY = navigator.platform.startsWith('Mac') ? 'metaKey' : 'ctrlKey'

/**
 * Opens `url` in a new tab, as a middle click on a link to it would, for an
 * element that is not a link: through a click, with Ctrl held (Cmd on a Mac),
 * on a link that is never part of the page. Not with window.open: the browser
 * takes that for the page's own doing rather than the person's, and Zen then
 * leaves out its notice of a new tab.
 *
 * Shift goes along, for the tab to open in front. Alt does not: with it,
 * Chrome downloads the page instead.
 */
export function openInNewTab(url: string, { shiftKey }: { shiftKey: boolean }) {
  const link = document.createElement('a')
  link.href = url
  link.target = '_blank'
  link.rel = 'noopener'
  link.dispatchEvent(new MouseEvent('click', { [NEW_TAB_KEY]: true, shiftKey, cancelable: true }))
}
