import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { tellContainers } from './lib/container-rules'
import { watchDesktop } from './lib/desktop'
import { sayWhereDrawn } from './lib/drawn-rects'
import { guardDroppedFiles } from './lib/dropped-files'
import { standIn } from './lib/extensions'
import { watchOutsideLinks } from './lib/outside'
import { pagesEnded } from './lib/page-ended'
import { PrefsStore } from './lib/prefs'
import { appSocketURL, Socket } from './lib/socket'
import { letIn } from './lib/token'
import { zoomNow } from './theme/theme'
import { keptExtensions } from './workbench/kept-extensions'
import { NeedsLink } from './workbench/NeedsLink'
import './index.css'

const ended = pagesEnded()
sayWhereDrawn()
tellContainers(zoomNow())

// What the page measures (a terminal's cells, the room a row has, the plate of a model) it measures in its own faces: they
// are here, on this computer, in a few milliseconds. A page that cannot have them shows in the system's. They are asked for
// once the rules are told (tellContainers): a sheet that changes makes WebKit's faces anew, and those that were asked for
// before never come.
const faces = Promise.all(['400 13px Inter', '400 13px "JetBrains Mono"', '700 12px "D-DIN Condensed"'].map((face) => document.fonts.load(face)))
const soon = new Promise((done) => setTimeout(done, 1500))

watchDesktop()
watchOutsideLinks()
guardDroppedFiles()
standIn(keptExtensions())

const socket = new Socket(appSocketURL())
const prefs = new PrefsStore()

void Promise.all([letIn(), Promise.race([faces, soon]).catch(() => undefined)]).then(([taken]) =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>{taken ? <App socket={socket} prefs={prefs} ended={ended} /> : <NeedsLink />}</StrictMode>,
  ),
)
