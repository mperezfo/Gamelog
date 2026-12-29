/** Whether Gamelog runs as the installed app rather than in a browser tab:
 * there are no tabs to open a link in then. */
export function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}

/** The installed app, like a native one, does not zoom on a pinch (see also
 * index.css). In a browser tab the page keeps the static viewport from
 * index.html, and with it pinch zoom. Holding the scale at 1 also keeps iOS
 * from zooming into a field it finds too small to read. */
export function lockZoomWhenInstalled() {
  if (!isInstalled()) return
  document
    .querySelector('meta[name="viewport"]')
    ?.setAttribute(
      'content',
      'width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no, viewport-fit=cover, interactive-widget=resizes-content'
    )
  // iOS may still zoom despite the viewport; its own gesture events are the
  // last word there. Other browsers never send them.
  document.addEventListener('gesturestart', (event) => event.preventDefault())
}
