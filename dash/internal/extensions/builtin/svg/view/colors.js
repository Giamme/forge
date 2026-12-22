// colors.js: the colours of a drawing, or of several, each to be changed wherever it stands.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { INK } from '../doc/colors.js'

export const ownInk = () => INK[document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light']
export const shows = (value) => (/^currentcolor$/i.test(value) ? ownInk() : value)
export const TEXTS = { value: 'currentColor', title: 'The colour of the text', get shows() { return ownInk() } }

// colorList are colours, [{key, value, note}], each with what changes it: write(color, to, live).
export function colorList(list, { readOnly, write, most = Infinity, more }) {
  return html`<div class="colors">
    ${repeat(
      list.slice(0, most),
      (color) => color.key,
      (color) => html`<div class="fd-line">
        <fd-color
          class="fd-grow"
          label=""
          aria-label=${`The colour ${color.value}`}
          ?disabled=${readOnly}
          .resolve=${shows}
          .swatches=${[TEXTS]}
          .value=${live(color.key === 'currentcolor' ? 'currentColor' : color.key)}
          @input=${({ detail }) => detail.value && write(color, detail.value, true)}
          @change=${({ detail }) => detail.value && write(color, detail.value)}
        ></fd-color>
        ${color.note ? html`<small class="n">${color.note}</small>` : nothing}
      </div>`,
    )}
    ${list.length > most ? html`<button type="button" class="more" @click=${more}>Show all ${list.length}</button>` : nothing}
  </div>`
}
