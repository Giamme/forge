// places.js: where people meet the icon of an app: in a browser's tab, on a phone and on a desktop, each as light and as
// dark as it can be (doc/places.js). What is around it stands for other apps and is nobody's.
import { html, nothing } from '../~kit/html.js'
import { dots, icon } from './tile.js'

const PIXELS = [16, 32] // of the two pictures in a tab
const LARGE = 96 // px that the dots of a picture are shown across, about

// <icon-dots> shows a file's own dots, each of them large: what is left of a drawing in 16 by 16. el.what = {look, px}.
class IconDots extends HTMLElement {
  #what = {}

  set what({ look, px }) {
    if (look.drawing === this.#what.look?.drawing && look.scheme === this.#what.look.scheme && px === this.#what.px) return
    this.#what = { look, px }
    dots(look, px).then(
      (canvas) => {
        if (look !== this.#what.look) return
        // As many whole dots of the screen for each, or some would be larger than others.
        const side = (px * Math.max(1, Math.round((LARGE * devicePixelRatio) / px))) / devicePixelRatio
        Object.assign(canvas.style, { width: `${side}px`, height: `${side}px` })
        this.replaceChildren(canvas)
      },
      () => {}, // the drawing does not read, which the page says already
    )
  }
}
customElements.define('icon-dots', IconDots)

const others = (n) => Array.from({ length: n }, () => html`<i class="other"></i>`)

// browser has the page open in the first of its tabs, and shows the dots that its icon is made of.
const browser = (name) => ({ scheme, look }) => html`<div class="browser" data-scheme=${scheme}>
  <div class="tabs-of">
    <span class="tab-of" data-here><svg-look .what=${{ text: look.drawing.text, scheme }}></svg-look><b>${name}</b><fd-icon name="x" size="11"></fd-icon></span>
    <span class="tab-of"><i class="other"></i><i class="line"></i></span>
    <span class="tab-of"><i class="other"></i><i class="line"></i></span>
  </div>
  <div class="page-of">${PIXELS.map((px) => html`<figure><icon-dots .what=${{ look, px }}></icon-dots><figcaption>${px} px</figcaption></figure>`)}</div>
</div>`

// home is a part of a phone's home screen: the icon with its name among others.
const home = (name, ring) => (screen) => html`<figure class="screen" data-scheme=${screen.scheme}>
  <div class="apps-of">${others(1)}<span class="app-of">${icon(screen, 58, ring)}<b>${name}</b></span>${others(1)}</div>
  <figcaption>${screen.title}</figcaption>
</figure>`

const desk = (screen) => html`<figure class="screen" data-scheme=${screen.scheme}>
  <div class="dock">${others(2)}<span class="app-of">${icon(screen, 40)}</span>${others(2)}</div>
  <figcaption>${screen.title}</figcaption>
</figure>`

// places shows them, for an app of a name. ring is whether what is safe on Android is shown, {on, turn()}.
export const places = (all, { name, ring }) => html`<div class="places">
  ${all.map(({ id, title, screens }) => {
    const shown = id === 'tab' ? browser(name) : id === 'desktop' ? desk : home(name, id === 'android' && ring.on)
    return html`<section class="place-of" data-place=${id} style=${`--n: ${screens.length}`} aria-label=${title}>
      <h2>${title}${id === 'android' ? html`<button type="button" class="more" aria-pressed=${ring.on} data-tip="What lies in the ring is never cut away" @click=${ring.turn}>${ring.on ? 'Hide' : 'Show'} what is safe</button>` : nothing}</h2>
      <div class="screens">${screens.map(shown)}</div>
    </section>`
  })}
</div>`
