// look.js: <svg-look>, a drawing as it shows on a ground: el.what = {text} of one that is at hand, or {library, entry} of
// one of the project's files, and scheme and ink of the ground it is on. It is drawn once its text is there.
import { addressOf } from './picture.js'

class SvgLook extends HTMLElement {
  #what = {}

  set what(what) {
    this.#what = what
    this.show()
  }

  get what() {
    return this.#what
  }

  connectedCallback() {
    this.show()
  }

  async show() {
    const what = this.#what
    if (!this.isConnected) return
    let { text } = what
    if (text === undefined && what.entry) {
      const { library, entry } = what
      text = library.one(entry).drawing?.text
      if (text === undefined) {
        text = await library.text(entry).catch(() => null)
        if (what !== this.#what) return
      }
    }
    const address = text ? addressOf(text, what.scheme, what.ink) : null
    if (address === this.address && this.firstChild) return
    this.address = address
    if (!address) {
      this.broken()
      return
    }
    let image = this.querySelector('img')
    if (!image) {
      image = Object.assign(new Image(), { alt: '', draggable: false, decoding: 'async' })
      image.onerror = () => this.broken()
      this.replaceChildren(image)
    }
    image.src = address
    this.removeAttribute('data-broken')
  }

  broken() {
    this.setAttribute('data-broken', '')
    const icon = document.createElement('fd-icon')
    icon.setAttribute('name', 'image-off')
    icon.setAttribute('size', '18')
    this.replaceChildren(icon)
  }
}
customElements.define('svg-look', SvgLook)
