/**
 * Opens the library of the screenshots in a copy of the app of its own, to
 * change it as any other: its games, covers, crops, genres, the order of the
 * board. Enter then keeps the changes in library.json.
 *
 *   ./dev screenshots edit
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer, request } from 'node:http'
import { basename, join } from 'node:path'
import { createInterface } from 'node:readline/promises'

import { ACCOUNT, LIBRARY, PASSWORD, loadLibrary, startApp } from './app.mjs'
import { setClock } from './browser.mjs'
import { NOW } from './scenes.mjs'

/** Covers uploaded by hand, which have no address to download them from. */
const UPLOADED = 'covers'

// The search for covers needs the same credentials as the development app.
try {
  process.loadEnvFile(join(import.meta.dirname, '../../.env'))
} catch {
  // None, or given in the environment.
}
const credentials = Object.fromEntries(
  Object.entries(process.env).filter(([name]) => /^GAMELOG_(IGDB_CLIENT|STEAMGRIDDB)_/.test(name)),
)
if (Object.keys(credentials).length === 0) {
  console.log('No credentials in .env: covers can be uploaded, but not searched for')
}

console.log('Starting the app')
const app = await startApp(credentials)
const terminal = createInterface(process.stdin, process.stdout)
terminal.once('close', () => {
  console.log('\nNothing was changed')
  process.exit()
})
const { api, sources } = await loadLibrary(app.url, async () => {
  const answer = await terminal.question('Open the library without these covers? [y/N] ')
  if (/^y(es)?$/i.test(answer.trim())) return true
  console.log('Nothing was changed')
  return false
})

console.log(`\nOpen ${await openDoor(app.url, sources)} and sign in as ${ACCOUNT}, with the password ${PASSWORD}.`)
console.log(`The app starts on ${new Date(NOW).toLocaleDateString('en-GB', { dateStyle: 'long' })}, the day of the screenshots.`)
await terminal.question('Press Enter here to keep the changes, or Ctrl+C to drop them. ')
save(await api('GET', '/api/export'), sources)
process.exit()

/** Another address for the app, on the day of the screenshots. It writes down
 * in `sources` where each cover picked from the search comes from, which the
 * app itself forgets. */
async function openDoor(url, sources) {
  const { hostname, port } = new URL(url)
  const clock = `<script>(${setClock})(${Date.parse(NOW)}, ${Date.now()})</script>`
  const server = createServer(async (incoming, outgoing) => {
    try {
      const body = Buffer.concat(await incoming.toArray())
      // In parts, so that nothing in what was asked for can lead to another server.
      const { url: path, method, headers } = incoming
      // Not compressed, to add the clock to the page.
      delete headers['accept-encoding']
      const answer = await new Promise((resolve, reject) => {
        request({ hostname, port, path, method, headers }, resolve).on('error', reject).end(body)
      })
      let content = Buffer.concat(await answer.toArray())
      if (answer.headers['content-type']?.startsWith('text/html')) {
        content = Buffer.from(content.toString().replace('<head>', `<head>${clock}`))
        answer.headers['content-length'] = content.length
      }
      outgoing.writeHead(answer.statusCode, answer.headers)
      outgoing.end(content)
      if (path === '/api/images/import' && answer.statusCode < 300) {
        sources.set(JSON.parse(content).url, JSON.parse(body).url)
      }
    } catch {
      // Cut halfway, by closing the tab say, which must not end the edit.
      outgoing.destroy()
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  return `http://localhost:${server.address().port}`
}

function save({ version, platforms, genres, developers, publishers, games }, sources) {
  for (const game of games) {
    const stored = game.cover_image_url
    if (!stored) continue
    if (!sources.has(stored)) {
      const name = basename(stored)
      mkdirSync(join(import.meta.dirname, UPLOADED), { recursive: true })
      writeFileSync(join(import.meta.dirname, UPLOADED, name), readFileSync(join(app.dir, 'images', name)))
      sources.set(stored, `${UPLOADED}/${name}`)
    }
    game.cover_image_url = sources.get(stored)
  }
  writeFileSync(LIBRARY, format({ version, platforms, genres, developers, publishers, games }))
  console.log('Saved in scripts/screenshots/library.json. Take the screenshots again to see it in them.')
}

/** JSON with each record on a line of its own, so that a change shows as
 * one, and without what it has empty. */
function format(library) {
  const inline = (value) =>
    JSON.stringify(value, (_key, part) => part ?? undefined, 1)
      .replace(/\[\n\s*/g, '[')
      .replace(/\n\s*\]/g, ']')
      .replace(/\n\s*/g, ' ')
  const parts = Object.entries(library).map(([name, value]) => {
    const text = Array.isArray(value) ? `[\n${value.map((item) => `    ${inline(item)}`).join(',\n')}\n  ]` : inline(value)
    return `  ${inline(name)}: ${text}`
  })
  return `{\n${parts.join(',\n')}\n}\n`
}
