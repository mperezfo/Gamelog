/** Whether Gamelog runs as the installed app rather than in a browser tab:
 * there are no tabs to open a link in then. */
export function isInstalled() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone === true
  )
}
