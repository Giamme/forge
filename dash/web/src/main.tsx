import { StrictMode } from 'react'
import { createRoot } from 'react-dom/client'
import { App } from './App'
import { watchDesktop } from './lib/desktop'
import { guardDroppedFiles } from './lib/dropped-files'
import { watchOutsideLinks } from './lib/outside'
import { PrefsStore } from './lib/prefs'
import { appSocketURL, Socket } from './lib/socket'
import './index.css'

watchDesktop()
watchOutsideLinks()
guardDroppedFiles()

const socket = new Socket(appSocketURL())
const prefs = new PrefsStore()

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App socket={socket} prefs={prefs} />
  </StrictMode>,
)
