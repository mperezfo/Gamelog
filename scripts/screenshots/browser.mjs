import { spawn } from 'node:child_process'
import { once } from 'node:events'
import { join } from 'node:path'

export const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

/**
 * Starts the browser in $GAMELOG_BROWSER, a headless Chromium, and talks to
 * it through its DevTools protocol, which needs nothing installed. Its
 * profile goes in `dir`.
 */
export async function startBrowser(dir) {
  const command = process.env.GAMELOG_BROWSER
  if (!command) throw new Error('GAMELOG_BROWSER is not set: `./dev screenshots` sets it with Nix, and without Nix it can point to any Chromium')
  const child = spawn(command, [
    '--headless',
    '--hide-scrollbars',
    '--remote-debugging-port=0',
    `--user-data-dir=${join(dir, 'browser')}`,
  ])
  // Before the folder goes, which it would still be writing in.
  process.prependOnceListener('exit', () => child.kill('SIGKILL'))
  const address = await new Promise((resolve, reject) => {
    let output = ''
    child.stderr.on('data', (data) => {
      output += data
      const match = output.match(/ws:\S+/)
      if (match) resolve(match[0])
    })
    child.once('error', reject)
    child.once('exit', () => reject(new Error(`the browser did not start: ${output}`)))
  })

  const socket = new WebSocket(address)
  await once(socket, 'open')
  let lastId = 0
  const waiting = new Map()
  socket.addEventListener('message', ({ data }) => {
    const { id, result, error } = JSON.parse(data)
    if (!waiting.has(id)) return
    const { resolve, reject } = waiting.get(id)
    waiting.delete(id)
    if (error) reject(new Error(error.message))
    else resolve(result)
  })
  function send(method, params = {}, sessionId = undefined) {
    const id = ++lastId
    socket.send(JSON.stringify({ id, method, params, sessionId }))
    return new Promise((resolve, reject) => waiting.set(id, { resolve, reject }))
  }

  return {
    /** Opens a page of `width` by `height`, drawn at twice the scale. `insets`
     * is what the system draws over at its `top` and its `bottom`. */
    async open({ width, height, phone = false, insets, dark = false, now, cookie }) {
      const { browserContextId } = await send('Target.createBrowserContext')
      const { targetId } = await send('Target.createTarget', { url: 'about:blank', browserContextId })
      const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true })
      const page = new Page((method, params) => send(method, params, sessionId))
      await page.send('Page.enable')
      await page.send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 2, mobile: phone })
      await page.send('Emulation.setTouchEmulationEnabled', { enabled: phone })
      if (insets) await page.send('Emulation.setSafeAreaInsetsOverride', { insets })
      await page.send('Emulation.setTimezoneOverride', { timezoneId: 'UTC' })
      await page.send('Emulation.setLocaleOverride', { locale: 'en-GB' })
      await page.send('Emulation.setEmulatedMedia', {
        features: [
          { name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' },
          { name: 'prefers-reduced-motion', value: 'reduce' },
        ],
      })
      if (now) await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${setClock})(${Date.parse(now)})` })
      if (cookie) await page.send('Network.setCookie', cookie)
      page.close = () => send('Target.disposeBrowserContext', { browserContextId })
      return page
    },
  }
}

/** Runs in the page: sets the app's clock to `at`. It stands still, unless
 * `since` gives the real time it was set at: then it runs from there. */
export function setClock(at, since) {
  const realNow = Date.now
  const now = () => (since ? at + realNow() - since : at)
  globalThis.Date = class extends Date {
    constructor(...args) {
      super(...(args.length ? args : [now()]))
    }
    static now() {
      return now()
    }
  }
}

class Page {
  constructor(send) {
    this.send = send
  }

  /** Runs a function in the page. */
  async evaluate(fn, ...args) {
    const { result, exceptionDetails } = await this.send('Runtime.evaluate', {
      expression: `(${fn})(...${JSON.stringify(args)})`,
      awaitPromise: true,
      returnByValue: true,
    })
    if (exceptionDetails) throw new Error(exceptionDetails.exception?.description ?? exceptionDetails.text)
    return result.value
  }

  async goto(url) {
    await this.send('Page.navigate', { url })
    await this.settle()
    // The pointer is at the top left corner after a page loads, and there it
    // can open the collapsed sidebar. This takes it off the page.
    await this.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: -1, y: -1 })
  }

  /** Shows a document of its own, rather than a page of the app. */
  async show(html) {
    const { frameTree } = await this.send('Page.getFrameTree')
    await this.send('Page.setDocumentContent', { frameId: frameTree.frame.id, html })
    // What it leaves uncovered stays transparent in the picture.
    await this.send('Emulation.setDefaultBackgroundColorOverride', { color: { r: 0, g: 0, b: 0, a: 0 } })
    await this.settle()
  }

  /** Waits until nothing has changed for a while, with every font and every
   * image in, those further down the page too. */
  settle() {
    return this.evaluate(async () => {
      const loading = () => {
        const images = [...document.images]
        for (const image of images) image.loading = 'eager'
        return (
          document.readyState !== 'complete' ||
          document.fonts.status !== 'loaded' ||
          document.querySelector('.appear-late') ||
          images.some((image) => !image.complete)
        )
      }
      let changed = performance.now()
      const observer = new MutationObserver(() => (changed = performance.now()))
      observer.observe(document, { subtree: true, childList: true, characterData: true })
      const end = changed + 20_000
      while (loading() || performance.now() - changed < 300) {
        if (performance.now() > end) throw new Error(`${location.href} never settled`)
        await new Promise((resolve) => setTimeout(resolve, 50))
      }
      observer.disconnect()
    })
  }

  /** Presses the first button, link or tab of the page with that name. */
  async click(name) {
    await this.evaluate((name) => {
      const nameOf = (element) => (element.ariaLabel ?? element.innerText).trim().replace(/\s+/g, ' ')
      const elements = [...document.querySelectorAll('main :is(button, a, [role="tab"])')]
      const element = elements.find((element) => nameOf(element) === name || nameOf(element).startsWith(`${name} `))
      if (!element) throw new Error(`nothing called "${name}"`)
      element.click()
    }, name)
    await this.settle()
  }

  /** Presses a key along with Ctrl. */
  async pressCtrl(key) {
    const event = { modifiers: 2, key, code: `Key${key.toUpperCase()}`, windowsVirtualKeyCode: key.toUpperCase().charCodeAt(0) }
    await this.send('Input.dispatchKeyEvent', { type: 'keyDown', ...event })
    await this.send('Input.dispatchKeyEvent', { type: 'keyUp', ...event })
    await this.settle()
  }

  /** What is on screen as a WebP image, or the whole page. */
  async capture({ whole = false } = {}) {
    const size = await this.evaluate(() => document.body.getBoundingClientRect().toJSON())
    const { data } = await this.send('Page.captureScreenshot', {
      format: 'webp',
      quality: 80,
      ...(whole && { captureBeyondViewport: true, clip: { ...size, scale: 1 } }),
    })
    return Buffer.from(data, 'base64')
  }
}
