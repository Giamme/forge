import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { watchDesktop } from './lib/desktop'
import { guardDroppedFiles } from './lib/dropped-files'
import { standIn } from './lib/extensions'
import { faces } from './lib/faces'
import { watchOutsideLinks } from './lib/outside'
import { PrefsStore } from './lib/prefs'
import { appSocketURL, Socket } from './lib/socket'
import { keptExtensions } from './workbench/kept-extensions'
import './index.css'
import './probe'

// What the page measures (a terminal's cells, the room a row has, the plate of a model) it measures in its own faces: they
// are here, on this computer, in a few milliseconds. A page that cannot have them shows in the system's.
const measured = faces('Inter, "JetBrains Mono", "D-DIN Condensed"', 1500)

watchDesktop()
watchOutsideLinks()
guardDroppedFiles()
standIn(keptExtensions())

const socket = new Socket(appSocketURL())
const prefs = new PrefsStore()

void measured.then(() =>
  createRoot(document.getElementById('root')!).render(
    <StrictMode>
      <App socket={socket} prefs={prefs} />
    </StrictMode>,
  ),
)
