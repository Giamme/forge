// new-frame.js: what the right pane shows while the tool for a frame is in hand: the sizes it can have, each with its shape.
import { html } from '../~kit/html.js'
import { groups } from '../doc/sizes.js'
import { sized } from './commands.js'

const LONG = 18 // px of the longer side of a shape

export function newFrame(studio) {
  const row = (size) => {
    const by = LONG / Math.max(size.width, size.height)
    return html`<button type="button" @click=${() => studio.attempt(() => sized(studio, size))}>
      <i><b style="width: ${Math.round(size.width * by)}px; height: ${Math.round(size.height * by)}px"></b></i>
      <span>${size.title}</span>
      <small>${size.width} × ${size.height}</small>
    </button>`
  }
  return html`
    <div class="fd-pane-head"><fd-icon name="frame" size="15"></fd-icon><h2>New frame</h2></div>
    <div class="fd-scroll">
      <p class="fd-caption lead">Draw it on the board, or take a size.</p>
      ${groups().map(([title, sizes]) => html`<section class="fd-section"><h3>${title}</h3><div class="shapes">${sizes.map(row)}</div></section>`)}
    </div>
  `
}
