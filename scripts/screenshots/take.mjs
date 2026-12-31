/**
 * Takes the screenshots in docs/screenshots/, and the README's image, from a
 * copy of the app of its own: always the same library, on the same day. Only
 * the ones that look different from those already there are replaced.
 *
 *   ./dev screenshots [name...]
 *
 * With names (desktop/stats, hero), only those are taken.
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, relative } from 'node:path'

import { loadLibrary, startApp } from './app.mjs'
import { startBrowser } from './browser.mjs'
import { hero, phoneMockup, SYSTEM_BARS } from './mockups.mjs'
import { NOW, scenes } from './scenes.mjs'

const OUT = join(import.meta.dirname, '../../docs/screenshots')
const DESKTOP = { width: 1760, height: 1100 }
const PHONE = { width: 390, height: 844, phone: true, insets: SYSTEM_BARS }

/** The two screenshots the README's image is made of. */
const HERO = { desktop: 'desktop/dashboard', phone: 'mobile/games-grid' }

const only = process.argv.slice(2)
const wanted = (name) => only.length === 0 || only.includes(name)
const needed = scenes.filter(({ name }) => wanted(name) || (wanted('hero') && Object.values(HERO).includes(name)))

const unknown = only.filter((name) => name !== 'hero' && !scenes.some((scene) => scene.name === name))
if (unknown.length > 0) {
  console.error(`No such screenshot: ${unknown.join(', ')}. There are hero, ${scenes.map(({ name }) => name).join(', ')}.`)
  process.exit(1)
}

console.log('Starting the app')
const app = await startApp()
const { api } = await loadLibrary(app.url, () => {
  console.log('To replace them, run ./dev screenshots edit')
})
const [cookieName, cookieValue] = api.cookie.split('=')
const browser = await startBrowser(app.dir)
const studio = await browser.open(DESKTOP)

for (const dark of [false, true]) {
  const theme = dark ? 'dark' : 'light'
  const screens = {}
  for (const { name, path, prepare, sidebar = false } of needed) {
    const phone = name.startsWith('mobile/')
    const page = await browser.open({
      ...(phone ? PHONE : DESKTOP),
      dark,
      now: NOW,
      cookie: { url: app.url, name: cookieName, value: cookieValue },
    })
    // Where the app keeps it: see useSidebarPinned.ts.
    await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('gamelog.sidebarPinned', '${sidebar}')` })
    await page.goto(app.url + path)
    await prepare?.(page)
    await page.settle()
    screens[name] = await page.capture()
    await page.close()
    if (wanted(name)) await save(`${name}-${theme}`, phone ? await compose(phoneMockup(screens[name], dark)) : screens[name])
  }
  if (wanted('hero')) await save(`hero-${theme}`, await compose(hero(screens[HERO.desktop], screens[HERO.phone], dark)))
}
process.exit()

async function compose(html) {
  await studio.show(html)
  return studio.capture({ whole: true })
}

async function save(name, image) {
  const file = join(OUT, `${name}.webp`)
  if (existsSync(file) && (await looksTheSame(readFileSync(file), image))) {
    console.log(`  ${name}: the same`)
    return
  }
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, image)
  console.log(`  ${name}: ${relative(process.cwd(), file)}, ${Math.round(image.length / 1024)} KB`)
}

/** Whether two images differ by no more than what compressing them does: a
 * few pixels by a little, and none by much. A colour changed ever so slightly
 * is a small difference too, but all over. */
function looksTheSame(before, after) {
  if (before.equals(after)) return true
  return studio.evaluate(
    async (...images) => {
      const [a, b] = await Promise.all(
        images.map(async (image) => {
          const bitmap = await createImageBitmap(await (await fetch(`data:image/webp;base64,${image}`)).blob())
          const context = new OffscreenCanvas(bitmap.width, bitmap.height).getContext('2d')
          context.drawImage(bitmap, 0, 0)
          return context.getImageData(0, 0, bitmap.width, bitmap.height)
        }),
      )
      if (a.width !== b.width || a.height !== b.height) return false
      const off = a.data.map((value, i) => Math.abs(value - b.data[i]))
      return off.every((value) => value < 32) && off.reduce((sum, value) => sum + value, 0) / off.length < 0.25
    },
    before.toString('base64'),
    after.toString('base64'),
  )
}
