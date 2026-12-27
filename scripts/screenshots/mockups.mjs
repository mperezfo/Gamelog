/** Around a phone's screen, in CSS pixels, its bezel included. */
const BEZEL = 11

/** The room around a mockup for its shadow. */
const ROOM = 40

const dataUrl = (image) => `data:image/webp;base64,${image.toString('base64')}`

const document = (body) => `<!doctype html>
  <style>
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
    .camera {
      position: absolute;
      top: ${BEZEL + 13}px;
      left: 50%;
      width: 20px;
      height: 20px;
      margin-left: -10px;
      border-radius: 50%;
      background: radial-gradient(circle, #1d2733 0 25%, #050505 30%);
    }
    .key { position: absolute; right: -4px; width: 4px; border-radius: 0 2px 2px 0; background: #35363a; }
    .hero { position: relative; padding: 0 190px 150px 0; }
    .hero .phone { position: absolute; right: 0; bottom: 0; }
  </style>
  ${body}`

const phone = (screen) => `
  <div class="phone">
    <img src="${dataUrl(screen)}">
    <div class="camera"></div>
    <div class="key" style="top: 170px; height: 96px"></div>
    <div class="key" style="top: 300px; height: 58px"></div>
  </div>`

/** A phone's screenshot in a phone, on a transparent background. */
export const phoneMockup = (screen) => document(phone(screen))

/** The README's image: a desktop screenshot as a window, with a phone over
 * its bottom right corner. */
export const hero = (desktop, screen, dark) => document(`
  <div class="hero" style="--edge: ${dark ? 'rgb(255 255 255 / 0.14)' : 'rgb(0 0 0 / 0.12)'}">
    <img class="window" src="${dataUrl(desktop)}">
    ${phone(screen)}
  </div>`)
