import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'

import App from './App.tsx'
import { leaveLeftoverLayer } from './hooks/useHistoryLayer'
import { cjkStyle } from './lib/cjk'
import { welcome } from './lib/console'
import { lockZoomWhenInstalled } from './lib/display'
import { installErrorReports, reportRenderError } from './lib/errorReports'
import { installInlineValidation } from './lib/inlineValidation'
import { installInputModality } from './lib/inputModality'
import { keepIdleTouches } from './lib/keepTouch'
import { logRequestDelay } from './lib/requestDelay'
import { installScrollbarFade } from './lib/scrollbarFade'
import { registerServiceWorker } from './lib/serviceWorker'
import { installTapFeedback } from './lib/tapFeedback'
// The interface font, Latin and Latin Extended, and the one for Cyrillic,
// Greek and Vietnamese (see --font-sans in index.css).
import '@fontsource-variable/figtree'
import '@fontsource-variable/noto-sans/wght.css'
// The one for the titles of the covers the app draws (see cover-type in
// index.css).
import '@fontsource/young-serif'
import './index.css'

// The Chinese, Japanese and Korean fonts. Their stylesheets alone, a few
// hundred `unicode-range` lists, come to well over 100 kB compressed, so
// they load once the app has started rather than holding up its first
// paint; until then, as until any font arrives, the system's stands in.
void import('@fontsource-variable/noto-sans-jp/wght.css')
void import('@fontsource-variable/noto-sans-kr/wght.css')
void import('@fontsource-variable/noto-sans-sc/wght.css')
void import('@fontsource-variable/noto-sans-tc/wght.css')

welcome()
if (import.meta.env.DEV) logRequestDelay()
installErrorReports()
leaveLeftoverLayer()
lockZoomWhenInstalled()
// One listener (or pair) each on `document`, for the app's whole life.
installScrollbarFade()
installTapFeedback()
installInlineValidation()
installInputModality()
keepIdleTouches()

const cjk = cjkStyle(navigator.languages)
if (cjk) document.documentElement.dataset.cjk = cjk

createRoot(document.getElementById('root')!, {
  onCaughtError: reportRenderError,
  onUncaughtError: reportRenderError,
}).render(
  <StrictMode>
    <App />
  </StrictMode>
)

registerServiceWorker()
