import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { NOW } from './scenes.mjs'

/** Around a phone's screen, in CSS pixels, its bezel included. */
const BEZEL = 11

/** The room around a mockup for its shadow. */
const ROOM = 40

/** How much of a phone's screen Android keeps, in CSS pixels: the clock and
 * the icons at the top, and the line that is swiped at the bottom. The app
 * leaves that room by itself, as when it is installed. */
export const SYSTEM_BARS = { top: 40, bottom: 22 }

/** One of the app's own: the browser has none of Android's. */
const FONT = join(
  import.meta.dirname,
  '../../frontend/node_modules/@fontsource-variable/noto-sans/files/noto-sans-latin-wght-normal.woff2',
)

const dataUrl = (image) => `data:image/webp;base64,${image.toString('base64')}`

const document = (body) => `<!doctype html>
  <style>
    @font-face { font-family: Android; font-weight: 100 900; src: url(data:font/woff2;base64,${readFileSync(FONT, 'base64')}); }
    body { margin: 0; padding: ${ROOM}px; display: inline-block; }
    img { display: block; }
    .window {
      width: 1760px;
      border-radius: 14px;
      box-shadow: 0 0 0 1px var(--edge), 0 18px 48px rgb(0 0 0 / 0.35);
    }
    .phone {
      position: relative;
      box-sizing: border-box;
      width: fit-content;
      padding: ${BEZEL}px;
      border-radius: 58px;
      background: #0b0b0c;
      box-shadow:
        inset 0 0 0 2px #4a4b4f,
        inset 0 0 0 4px #1c1d1f,
        0 0 0 1px #2b2c2f,
        0 14px 36px rgb(0 0 0 / 0.35);
    }
    .phone img { width: 390px; border-radius: 47px; }
    .status {
      position: absolute;
      inset: ${BEZEL}px ${BEZEL}px auto;
      display: flex;
      align-items: center;
      gap: 5px;
      height: ${SYSTEM_BARS.top}px;
      padding: 0 26px 0 28px;
      color: var(--system);
      font: 600 14px Android;
    }
    .status span { margin-right: auto; }
    .status svg { height: 13px; fill: currentColor; }
    .status path { stroke: currentColor; stroke-width: 1.5; stroke-linejoin: round; }
    .gestures {
      position: absolute;
      bottom: ${BEZEL + 8}px;
      left: 50%;
      width: 108px;
      height: 4px;
      margin-left: -54px;
      border-radius: 2px;
      background: var(--system);
    }
    .camera {
      position: absolute;
      top: ${BEZEL + SYSTEM_BARS.top / 2 - 9}px;
      left: 50%;
      width: 18px;
      height: 18px;
      margin-left: -9px;
      border-radius: 50%;
      background: radial-gradient(circle, #1d2733 0 25%, #050505 30%);
    }
    .key { position: absolute; right: -4px; width: 4px; border-radius: 0 2px 2px 0; background: #35363a; }
    .hero { position: relative; padding: 0 190px 150px 0; }
    .hero .phone { position: absolute; right: 0; bottom: 0; }
  </style>
  ${body}`

const phone = (screen, dark) => `
  <div class="phone" style="--system: ${dark ? '#e8e8e8' : '#1f1f1f'}">
    <img src="${dataUrl(screen)}">
    <div class="status">
      <span>${NOW.slice(11, 16)}</span>
      <svg viewBox="0 0 18 13"><path d="M9 12 1 4.2a12 12 0 0 1 16 0z" /></svg>
      <svg viewBox="0 0 13 13"><path d="M12 1v11H1z" /></svg>
      <svg viewBox="0 0 24 13">
        <rect width="21" height="13" rx="4" opacity="0.4" />
        <path d="M4 .75h11v11.5H4A3.25 3.25 0 0 1 .75 9V4A3.25 3.25 0 0 1 4 .75z" />
        <rect x="22" y="4" width="2" height="5" rx="1" opacity="0.4" />
      </svg>
    </div>
    <div class="gestures"></div>
    <div class="camera"></div>
    <div class="key" style="top: 170px; height: 96px"></div>
    <div class="key" style="top: 300px; height: 58px"></div>
  </div>`

/** A phone's screenshot in a phone, on a transparent background. */
export const phoneMockup = (screen, dark) => document(phone(screen, dark))

/** The README's image: a desktop screenshot as a window, with a phone over
 * its bottom right corner. */
export const hero = (desktop, screen, dark) => document(`
  <div class="hero" style="--edge: ${dark ? 'rgb(255 255 255 / 0.14)' : 'rgb(0 0 0 / 0.12)'}">
    <img class="window" src="${dataUrl(desktop)}">
    ${phone(screen, dark)}
  </div>`)
