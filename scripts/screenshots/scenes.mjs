/** What the app takes for now: Coming up, the calendar and the countdowns go
 * by it. */
export const NOW = '2026-10-30T10:00:00Z'

/** Every screenshot, by its name in docs/screenshots/: the page it is of and,
 * where something has to be done there first, `prepare`. The sidebar is
 * collapsed, to leave the room to the page, except where `sidebar` is set. */
export const scenes = [
  // The first one that is seen, so it shows what the sections are called.
  { name: 'desktop/dashboard', path: '/', sidebar: true },
  {
    name: 'desktop/stats',
    path: '/stats',
    async prepare(page) {
      await page.click('Genres')
      await page.click('Action-adventure')
    },
  },
  { name: 'desktop/genre-map', path: '/stats?view=map&island=action-adventure' },
  { name: 'desktop/games-grid', path: '/games' },
  { name: 'desktop/games-sections', path: '/games?view=sections&sort=genres&sortDir=asc' },
  { name: 'desktop/games-table', path: '/games?view=table&developerCountry=JP&sort=logged_date&sortDir=desc' },
  { name: 'desktop/edit-game', path: '/games', prepare: (page) => page.click('Elden Ring') },
  { name: 'desktop/command-palette', path: '/', prepare: (page) => page.pressCtrl('k') },
  {
    name: 'desktop/genres',
    path: '/genres',
    async prepare(page) {
      await page.click('Edit Metroidvania')
      await page.click('Icon:')
    },
  },
  { name: 'mobile/games-grid', path: '/games' },
  { name: 'mobile/edit-game', path: '/games', prepare: (page) => page.click('Elden Ring') },
  {
    name: 'mobile/calendar',
    path: '/',
    prepare: (page) =>
      page.evaluate(() => {
        const main = document.querySelector('main')
        const heading = [...main.querySelectorAll('h2')].find((h2) => h2.textContent === 'Calendar')
        // Clear of the bar over the top of the page.
        const bar = document.querySelector('.top-bar').offsetHeight
        main.scrollTop += heading.getBoundingClientRect().top - main.getBoundingClientRect().top - bar - 16
      }),
  },
  { name: 'mobile/stats', path: '/stats' },
]
