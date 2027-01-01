// The panel beside the OpenSpec page with the file itself: how it is, and while somebody changes it by hand, how it becomes with
// each letter. The page tells it (view/telling.js): nothing is read or written here.
import { forge } from './~kit/forge-kit.js'
import { FileBeside } from './view/file.js'
import { startBeside } from './view/start-beside.js'

await forge.hello
startBeside(forge, (draw) => new FileBeside({ forge, draw }), () => document.getElementById('file'))
