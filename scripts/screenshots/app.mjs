import { execFileSync, spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { extname, join } from 'node:path'

import { sleep } from './browser.mjs'

const ROOT = join(import.meta.dirname, '../..')
export const ACCOUNT = 'hal'
export const PASSWORD = 'screenshots'

export const LIBRARY = join(import.meta.dirname, 'library.json')

/** The heaviest cover taken, in MiB: as much as an import from the search
 * takes. One picked there is downloaded whole and uploaded the next time. */
const MAX_COVER = 32

/** The covers, kept between runs so as to download them only once. */
const COVERS = join(import.meta.dirname, '.covers')

/**
 * Starts a copy of the app of its own, built from the working tree: a
 * throwaway database, a server and a preview of the frontend, on ports that
 * happen to be free and with its files in a temporary folder, `dir`. The
 * development ones are never touched. `credentials` are those of the image
 * sources, if any.
 *
 * It all goes when the script ends, however it does, Ctrl+C included.
 */
export async function startApp(credentials) {
  const [dbPort, apiPort, webPort] = await Promise.all([freePort(), freePort(), freePort()])
  const dir = mkdtempSync(join(tmpdir(), 'gamelog-screenshots-'))
  const database = `gamelog-screenshots-${process.pid}`
  const children = []
  process.once('exit', () => {
    for (const child of children) child.kill()
    execFileSync('docker', ['rm', '--force', database], { stdio: 'ignore' })
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 })
  })
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.once(signal, () => process.exit(1))

  run('docker', [
    'run', '--detach', '--name', database, '--tmpfs', '/var/lib/mysql', '--publish', `127.0.0.1:${dbPort}:3306`,
    '--env', 'MARIADB_RANDOM_ROOT_PASSWORD=1', '--env', 'MARIADB_DATABASE=gamelog',
    '--env', 'MARIADB_USER=gamelog', '--env', 'MARIADB_PASSWORD=gamelog', 'mariadb:11.4',
  ])
  // The version is fixed, or the sidebar would change with every one.
  run('go', ['build', '-ldflags', '-X main.version=1.0.0', '-o', join(dir, 'server'), './cmd/server'], 'backend')
  run('npx', ['--no-install', 'vite', 'build', '--outDir', join(dir, 'web'), '--logLevel', 'error'], 'frontend')
  await until(() => run('docker', ['exec', database, 'healthcheck.sh', '--connect', '--innodb_initialized']))

  // From `dir`, or it would read the .env in backend/.
  children.push(
    spawn(join(dir, 'server'), {
      cwd: dir,
      stdio: ['ignore', 'ignore', 'inherit'],
      env: {
        PATH: process.env.PATH,
        GAMELOG_PORT: apiPort,
        GAMELOG_DB_PORT: dbPort,
        GAMELOG_IMAGES_DIR: join(dir, 'images'),
        GAMELOG_ADMIN_PASSWORD: PASSWORD,
        GAMELOG_IMAGE_MAX_SIZE: MAX_COVER,
        // These work for nothing, but Identify shows as it does with real
        // ones.
        GAMELOG_IGDB_CLIENT_ID: 'none',
        GAMELOG_IGDB_CLIENT_SECRET: 'none',
        ...credentials,
      },
    }),
    spawn('npx', ['--no-install', 'vite', 'preview', '--outDir', join(dir, 'web'), '--port', webPort, '--strictPort'], {
      cwd: join(ROOT, 'frontend'),
      stdio: ['ignore', 'ignore', 'inherit'],
      env: { ...process.env, GAMELOG_API_URL: `http://127.0.0.1:${apiPort}` },
    }),
  )
  for (const child of children) {
    child.once('exit', () => {
      console.error('Part of the app stopped, so there is nothing to go on with')
      process.exit(1)
    })
  }

  const url = `http://localhost:${webPort}`
  await until(async () => {
    const response = await fetch(`${url}/api/health`)
    if (!response.ok) throw new Error(`the server answered ${response.status}`)
  })
  return { url, dir }
}

/** Creates the account the screenshots are of, with the library in
 * library.json. Answers with a function that calls the API as that account,
 * whose session is its `cookie`, and with where each cover in the app came
 * from.
 *
 * Covers that cannot be loaded are listed, and `goOnWithout` says whether to
 * leave their games without one. Otherwise it stops there. */
export async function loadLibrary(url, goOnWithout) {
  const admin = await signIn(url, 'admin')
  await admin('POST', '/api/users', { username: ACCOUNT, password: PASSWORD })
  const api = await signIn(url, ACCOUNT)
  await api('PUT', '/api/auth/profile', { name: 'Hal', avatar_url: await upload(api, 'avatar.png') })
  await api('PUT', '/api/auth/preferences', { games_view: 'grid', games_sort: 'score', games_sort_dir: 'desc' })

  const sources = new Map()
  const broken = []
  const library = JSON.parse(readFileSync(LIBRARY, 'utf8'))
  for (const game of library.games) {
    // One without a cover shows the app's own.
    if (!game.cover_image_url) continue
    try {
      const stored = await upload(api, game.cover_image_url)
      sources.set(stored, game.cover_image_url)
      game.cover_image_url = stored
    } catch (error) {
      broken.push(`  ${game.title}: ${error.message}\n    ${game.cover_image_url}`)
      game.cover_image_url = null
    }
  }
  if (broken.length > 0) {
    console.log(`\nCovers that could not be loaded:\n\n${broken.join('\n')}\n`)
    if (!(await goOnWithout())) process.exit(1)
  }
  await api('POST', '/api/import', library)
  return { api, sources }
}

/** Uploads an image, by its address or its path in this folder. Answers with
 * its address in the app. */
async function upload(api, source) {
  const image = await read(source)
  const size = image.length / 2 ** 20
  if (size > MAX_COVER) throw new Error(`the image is ${size.toFixed(1)} MiB (max ${MAX_COVER} MiB)`)
  const form = new FormData()
  const type = `image/${extname(source).slice(1).replace('jpg', 'jpeg')}`
  form.append('file', new Blob([image], { type }), 'image')
  const { url } = await api('POST', '/api/images', form)
  return url
}

async function read(url) {
  if (!URL.canParse(url)) return readFileSync(join(import.meta.dirname, url))
  // Its last two parts: the size, and the image.
  const file = join(COVERS, url.split('/').slice(-2).join('-'))
  if (!existsSync(file)) {
    const response = await fetch(url)
    if (!response.ok) throw new Error(`the URL returned ${response.status}`)
    mkdirSync(COVERS, { recursive: true })
    writeFileSync(file, Buffer.from(await response.arrayBuffer()))
  }
  return readFileSync(file)
}

/** Signs in, and answers with a function that calls the API as that user. */
async function signIn(url, username) {
  async function api(method, path, body) {
    const json = body && !(body instanceof FormData)
    const response = await fetch(url + path, {
      method,
      headers: { ...(json && { 'Content-Type': 'application/json' }), ...(api.cookie && { Cookie: api.cookie }) },
      body: json ? JSON.stringify(body) : body,
    })
    if (!response.ok) throw new Error(`${method} ${path} answered ${response.status}: ${await response.text()}`)
    api.cookie ??= response.headers.get('set-cookie')?.split(';')[0]
    return response.status === 204 ? null : response.json()
  }
  await api('POST', '/api/auth/login', { username, password: PASSWORD })
  return api
}

function run(command, args, directory = '.') {
  execFileSync(command, args, { cwd: join(ROOT, directory), stdio: ['ignore', 'ignore', 'pipe'] })
}

function freePort() {
  return new Promise((resolve) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => resolve(port))
    })
  })
}

/** Tries until it does not fail, for up to a minute. */
async function until(attempt) {
  const end = Date.now() + 60_000
  for (;;) {
    try {
      return await attempt()
    } catch (error) {
      if (Date.now() > end) throw error
      await sleep(300)
    }
  }
}
