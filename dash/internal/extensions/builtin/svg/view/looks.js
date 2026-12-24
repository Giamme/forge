// looks.js: a drawing as it will be seen: on light and on dark, and in the sizes that icons have; and how grave a problem
// of one is.
import { html } from '../~kit/html.js'
import { viewOf } from '../doc/measure.js'
import './look.js'

// both are a drawing on both grounds at once. what(scheme) is what a <svg-look> shows.
export const both = (what) => html`<div class="pair">${['light', 'dark'].map((scheme) => html`<div class="ground" data-ground=${scheme}><svg-look .what=${what(scheme)}></svg-look></div>`)}</div>`

// inSizes is an icon in the sizes that icons are used in, or what is larger a little smaller than it is.
export function inSizes(drawing, ground) {
  const { size } = viewOf(drawing)
  const sizes = Math.max(size.width, size.height) <= 128 ? [16, 20, 24, 32, 48] : [32, 64, 96]
  return html`<div class="reals ground" data-ground=${ground}>
    ${sizes.map((to) => html`<figure><svg-look style=${`width: ${to}px; height: ${to}px`} .what=${{ text: drawing.text, scheme: ground }}></svg-look><figcaption>${to}</figcaption></figure>`)}
  </div>`
}

const GRAVE = { fail: ['red', 'broken'], warn: ['hollow-amber', 'wrong elsewhere'], info: ['off', 'could be better'] }

// grave is the lamp of a problem of a drawing (doc/check.js).
export function grave({ lamp }) {
  const [state, label] = GRAVE[lamp]
  return html`<fd-lamp state=${state} label=${label}></fd-lamp>`
}

// some are the first of many, together.
export const some = (list, ground, what, most = 12) => html`<div class="stack ground" data-ground=${ground}>${list.slice(0, most).map((one) => html`<svg-look .what=${what(one)}></svg-look>`)}${list.length > most ? html`<small>and ${list.length - most} more</small>` : ''}</div>`
