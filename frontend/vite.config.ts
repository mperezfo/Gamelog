import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join, relative, resolve, sep } from 'node:path'

import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig, type Plugin, type ProxyOptions } from 'vite'

import { genreIcons, type IconLibrary, type TablerIcon, UIX } from './genre-icons.config.ts'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react(), tailwindcss(), emojiPlugin(), genreIconsPlugin(), fontPreloadPlugin(), serviceWorkerPlugin()],
  define: {
    // Identifies the build, so that the offline copy of the query cache an
    // older one wrote can be told apart and dropped (src/lib/offlineCache.ts).
    __BUILD_ID__: JSON.stringify(Date.now().toString(36)),
  },
  server: {
    // The frontend always calls relative paths (`/api/...`). In development
    // Vite proxies them to the Go backend; in production the frontend is a
    // static build served from the same origin as the API.
    // That way the backend needs no CORS and no per-environment base URL.
    proxy: { '/api': apiProxy() },
  },
  preview: {
    // The same proxy, so that a production build can be tried locally
    // against the backend, service worker and offline mode included.
    proxy: { '/api': apiProxy() },
  },
})

function apiProxy(): ProxyOptions {
  return {
    target: process.env.GAMELOG_API_URL ?? 'http://127.0.0.1:8080',
    // The browser's Host passed on as it is, as Caddy does in production:
    // the backend refuses a write whose Origin is not its Host (see
    // router.go), and a browser on a plain http:// address other than
    // localhost (a phone on the LAN) sends nothing else to tell by.
    changeOrigin: false,
    // With the backend stopped, answer 502 as Caddy does in production
    // rather than Vite's default 500, so that stopping `air` is a faithful
    // way to try the offline mode.
    configure: (proxy) => {
      proxy.on('error', (_error, _request, response) => {
        if (!('writeHead' in response) || response.headersSent) return
        response.writeHead(502, { 'Content-Type': 'text/plain' }).end('The backend is not running.')
      })
    },
  }
}

/**
 * Emits src/sw.js as the build's /sw.js, filled in with the list of files to
 * keep as the offline app shell, a version derived from their contents, and
 * the fonts kept only as they are first used.
 *
 * It runs once the whole build, public/ included, is on disk, so the list is
 * exactly what gets deployed. A build with the same contents gets the same
 * version, and the browser leaves the installed worker alone.
 */
function serviceWorkerPlugin(): Plugin {
  let root = ''
  let outDir = ''

  return {
    name: 'gamelog-service-worker',
    apply: 'build',
    configResolved(config) {
      root = config.root
      outDir = resolve(config.root, config.build.outDir)
    },
    async closeBundle() {
      const built = (await readdir(outDir, { recursive: true, withFileTypes: true }))
        .filter((entry) => entry.isFile())
        .map((entry) => '/' + relative(outDir, join(entry.parentPath, entry.name)).split(sep).join('/'))
        .filter((path) => path !== '/sw.js')
        // Thousands of them each, so the worker keeps each one as it is
        // first shown instead (see emojiPlugin and genreIconsPlugin).
        .filter((path) => !path.startsWith(EMOJI_PATH) && !path.startsWith(GENRE_ICONS_PATH))
        .sort()
      // The fonts for the scripts Figtree lacks (see --font-sans in
      // index.css): some twenty megabytes, in pieces a browser only asks
      // for when something on screen needs them, so they are kept as they
      // are first used too, rather than all downloaded with the shell.
      const isFont = (path: string) => /^\/assets\/noto-sans-[\w-]+\.woff2$/.test(path)
      const files = built.filter((path) => !isFont(path))
      const fonts = built.filter(isFont)

      const hash = createHash('sha256')
      for (const path of files) {
        hash.update(path)
        hash.update(await readFile(join(outDir, path)))
      }

      // index.html is precached as `/`, which serves the same file and is
      // what the worker's page-load fallback looks up.
      const shell = files.map((path) => (path === '/index.html' ? '/' : path))
      const source = await readFile(resolve(root, 'src/sw.js'), 'utf8')
      const output = source
        .replace('__SHELL_VERSION__', hash.digest('hex').slice(0, 12))
        .replace("['__SHELL_FILES__']", JSON.stringify(shell))
        .replace("['__FONT_FILES__']", JSON.stringify(fonts))
      await writeFile(join(outDir, 'sw.js'), output)
    },
  }
}

const readJson = async <T,>(path: string) => JSON.parse(await readFile(path, 'utf8')) as T

/** Where the emoji images are served from, by the dev server and the build. */
const EMOJI_PATH = '/emoji/'

/** In the name of an emoji's image, one of the five skin tones. */
const SKIN_TONE = /1f3f[b-f]/

/**
 * Serves Google's Noto emoji as images under /emoji/, one PNG per emoji named
 * after its code points (see src/lib/emoji.ts), so that an icon looks the
 * same on every system instead of in whichever emoji font it ships. A font
 * was tried first, but the only self-hostable Noto colour font is drawn with
 * SVG glyphs, which Chromium does not render.
 *
 * Next to each PNG, which is 64 pixels wide, goes the same emoji as an SVG,
 * for where it is shown larger (see emojiArt in src/lib/coverArt.ts). Not all
 * have one: Iconify's set leaves out the flags, and the skin tones, which the
 * picker does not offer, are left out here for taking up twice as much as all
 * the others.
 *
 * Also provides `virtual:emoji-aliases`: the few hundred emoji commonly typed
 * without their U+FE0F (a bare heart, say), mapped to the image of the full
 * sequence, which is the only one the set has a file for.
 */
function emojiPlugin(): Plugin {
  const require = createRequire(import.meta.url)
  const packageDir = dirname(require.resolve('emoji-datasource-google/package.json'))
  const imagesDir = join(packageDir, 'img/google/64')
  const aliasesId = 'virtual:emoji-aliases'
  let outDir = ''
  // Every emoji's SVG, by the name of its image.
  let drawings: Promise<Map<string, string>> | undefined

  const emojiFile = (body: string) =>
    '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" ' +
    `width="128" height="128" viewBox="0 0 128 128">${body}</svg>`
  const readDrawings = () =>
    (drawings ??= Promise.all([
      readdir(imagesDir),
      readJson<IconifySet>(require.resolve('@iconify-json/noto/icons.json')),
      readJson<Record<string, string>>(require.resolve('@iconify-json/noto/chars.json')),
    ]).then(([images, { icons }, names]) => {
      const drawn = images
        .map((image) => image.replace('.png', ''))
        .filter((name) => !SKIN_TONE.test(name))
        // Named there without U+FE0F, which only asks for an emoji.
        .map((name) => [name, icons[names[name.replaceAll('-fe0f', '')]]] as const)
        .filter(([, icon]) => icon)
      return new Map(drawn.map(([name, icon]) => [name, emojiFile(icon.body)]))
    }))

  return {
    name: 'gamelog-emoji',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    resolveId(id) {
      return id === aliasesId ? '\0' + aliasesId : undefined
    },
    async load(id) {
      if (id !== '\0' + aliasesId) return undefined
      const emoji: { unified: string; non_qualified: string | null }[] = JSON.parse(
        await readFile(join(packageDir, 'emoji.json'), 'utf8'),
      )
      const aliases = Object.fromEntries(
        emoji.filter((e) => e.non_qualified).map((e) => [e.non_qualified!.toLowerCase(), e.unified.toLowerCase()]),
      )
      return `export default ${JSON.stringify(aliases)}`
    },
    configureServer(server) {
      server.middlewares.use(EMOJI_PATH, async (request, response, next) => {
        const name = (request.url ?? '').split('?')[0].slice(1)
        const drawing = name.endsWith('.svg') && (await readDrawings()).get(name.slice(0, -4))
        if (drawing) {
          response.setHeader('Content-Type', 'image/svg+xml')
          return response.end(drawing)
        }
        if (!/^[0-9a-f-]+\.png$/.test(name)) return next()
        const stream = createReadStream(join(imagesDir, name))
        stream.on('error', () => next())
        stream.once('open', () => {
          response.setHeader('Content-Type', 'image/png')
          stream.pipe(response)
        })
      })
    },
    async writeBundle() {
      const dir = join(outDir, EMOJI_PATH)
      await cp(imagesDir, dir, { recursive: true })
      await Promise.all(Array.from(await readDrawings(), ([name, file]) => writeFile(join(dir, `${name}.svg`), file)))
    },
  }
}

/** Where the genre icons are served from, by the dev server and the build. */
const GENRE_ICONS_PATH = '/genre-icons/'

/** One element of an icon, in Tabler's tabler-nodes-outline.json and in
 * Lucide's icon-nodes.json alike. */
type IconNode = [tag: string, attributes: Record<string, string>]

/** Where each library's icons are served, under GENRE_ICONS_PATH. */
const LIBRARY_DIRS: Record<IconLibrary, string> = { tabler: '', lucide: 'lucide/', uix: 'uix/' }

/** An icons.json of Iconify's, as far as it is read here: each icon is the
 * inside of an SVG, 24 by 24 and stroked 1.5 wide in @iconify-json/uix, and
 * 128 by 128 in @iconify-json/noto. */
interface IconifySet {
  icons: Record<string, { body: string }>
}

/**
 * Serves the outline icons of Tabler and Lucide under /genre-icons/, one SVG
 * per icon named after it (Lucide's in /genre-icons/lucide/), all drawn at
 * the stroke of the interface's own icons (see src/components/icons.tsx), and
 * UIX's the same way in /genre-icons/uix/. A
 * genre's icon is drawn from these files as a mask in the colour of the text
 * around it (see LookupIcon), so the colour in them does not matter.
 *
 * Every icon of Tabler and Lucide is served, not only the ones the picker
 * offers: one that genre-icons.config.ts leaves out later still shows on the
 * genres that already have it. UIX has over twenty thousand, so only those in
 * its UIX list are: one taken out of it stops showing.
 *
 * Also provides `virtual:genre-icons`: the icons the picker offers, with
 * their category, their tags and their drawing, which only the picker loads.
 */
function genreIconsPlugin(): Plugin {
  const require = createRequire(import.meta.url)
  // The package exports its icons alone, so its own files are found from one.
  const tablerDir = resolve(dirname(require.resolve('@tabler/icons/outline/sword.svg')), '../..')
  const lucideDir = dirname(require.resolve('lucide-static/icon-nodes.json'))
  const indexId = 'virtual:genre-icons'
  let outDir = ''
  // Every icon's drawing (the inside of a 24 by 24 SVG), by library and name.
  let drawings: Promise<Record<IconLibrary, Record<string, string>>> | undefined

  // UIX sets its own stroke width on every icon: without it, the file's
  // applies, as it does to Tabler's and Lucide's.
  const uixDrawing = (body: string) => body.replaceAll(' stroke-width="1.5"', '')
  const mapValues = <T,>(record: Record<string, T>, draw: (value: T) => string) =>
    Object.fromEntries(Object.entries(record).map(([name, value]) => [name, draw(value)]))
  const readDrawings = () =>
    (drawings ??= Promise.all([
      readJson<Record<string, IconNode[]>>(join(tablerDir, 'tabler-nodes-outline.json')),
      readJson<Record<string, IconNode[]>>(join(lucideDir, 'icon-nodes.json')),
      readJson<IconifySet>(require.resolve('@iconify-json/uix/icons.json')),
    ]).then(([tabler, lucide, uix]) => ({
      tabler: mapValues(tabler, drawing),
      lucide: mapValues(lucide, drawing),
      uix: Object.fromEntries(
        Object.keys(UIX)
          .filter((name) => uix.icons[name])
          .map((name) => [name, uixDrawing(uix.icons[name].body)]),
      ),
    })))
  function drawing(icon: IconNode[]) {
    return icon
      .map(([tag, attributes]) => {
        const attrs = Object.entries(attributes)
          .filter(([name]) => name !== 'key')
          .map(([name, value]) => ` ${name}="${value}"`)
          .join('')
        return `<${tag}${attrs}/>`
      })
      .join('')
  }
  const file = (drawing: string) =>
    '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" ' +
    `stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round">${drawing}</svg>`

  return {
    name: 'gamelog-genre-icons',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir)
    },
    resolveId(id) {
      return id === indexId ? '\0' + indexId : undefined
    },
    async load(id) {
      if (id !== '\0' + indexId) return undefined
      const [tabler, lucide, drawn] = await Promise.all([
        readJson<Record<string, TablerIcon>>(join(tablerDir, 'icons.json')),
        readJson<Record<string, string[]>>(join(lucideDir, 'tags.json')),
        readDrawings(),
      ])
      const index = genreIcons(tabler, lucide, new Set(Object.keys(drawn.uix))).map((icon) => [
        `${icon.library}:${icon.name}`,
        icon.category,
        icon.tags.join(' '),
        drawn[icon.library][icon.name],
      ])
      return `export default ${JSON.stringify(index)}`
    },
    configureServer(server) {
      server.middlewares.use(GENRE_ICONS_PATH, async (request, response, next) => {
        const match = /^\/(?:(lucide|uix)\/)?([a-z0-9-]+)\.svg$/.exec((request.url ?? '').split('?')[0])
        const icon = match && (await readDrawings())[(match[1] ?? 'tabler') as IconLibrary][match[2]]
        if (!icon) return next()
        response.setHeader('Content-Type', 'image/svg+xml')
        response.end(file(icon))
      })
    },
    async writeBundle() {
      const drawn = await readDrawings()
      for (const library of ['tabler', 'lucide', 'uix'] as const) {
        const dir = join(outDir, GENRE_ICONS_PATH, LIBRARY_DIRS[library])
        await mkdir(dir, { recursive: true })
        await Promise.all(Object.entries(drawn[library]).map(([name, icon]) => writeFile(join(dir, `${name}.svg`), file(icon))))
      }
    },
  }
}

/**
 * Preloads the Latin face of the interface font from index.html, so that the
 * browser asks for it alongside the stylesheet instead of only once the
 * stylesheet has been read, and the first visit spends as little time as
 * possible in the fallback font.
 */
function fontPreloadPlugin(): Plugin {
  return {
    name: 'gamelog-font-preload',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, context) {
        const font = Object.keys(context.bundle ?? {}).find((name) =>
          /figtree-latin-wght-normal-[\w-]+\.woff2$/.test(name),
        )
        if (!font) return []
        return [
          {
            tag: 'link',
            attrs: { rel: 'preload', href: `/${font}`, as: 'font', type: 'font/woff2', crossorigin: '' },
            injectTo: 'head',
          },
        ]
      },
    },
  }
}
