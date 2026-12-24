import { forge } from './~kit/forge-kit.js'
import { showGallery } from './~kit/gallery.js'

showGallery(document.querySelector('main'))
await forge.hello
window.galleryReady = true
