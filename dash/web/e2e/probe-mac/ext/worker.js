import { graphics } from './graphics.js'
self.onmessage = async () => self.postMessage(await graphics().catch((error) => ({ wrong: String(error) })))
