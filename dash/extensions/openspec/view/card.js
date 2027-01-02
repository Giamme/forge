// card.js: what lies over the page where words are marked: the key for a comment on them, and the card to write it in.
import { html, live, nothing } from '../~kit/html.js'
import { clip } from '../desk/words.js'
import { icon } from './bits.js'

// A press on it must not take the marks from the words.
const keyOver = (page) => html`<button type="button" id="comment-key" class="fd-key" data-size="small" data-tip="Say something about these words" data-keys="M" @mousedown=${(event) => event.preventDefault()} @click=${() => page.comment()}>${icon('message-square-plus', 14)}Comment</button>`

const sends = (event) => event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !event.isComposing
function keys(page, event) {
  if (sends(event)) page.add()
  else if (event.key === 'Escape' && !event.isComposing) page.putAway({ keep: true })
  else return
  event.preventDefault()
  event.stopPropagation()
}

const cardOver = (page, { spot, text }) => html`<form id="comment-card" aria-label="A new comment" @submit=${(event) => { event.preventDefault(); page.add() }} @keydown=${(event) => keys(page, event)}>
  <textarea id="comment" class="fd-words" rows="2" maxlength="8000" aria-label=${`Your comment on “${clip(spot.words, 200)}”`} placeholder="What should be different here?" .value=${live(text)} @input=${({ target }) => page.writes(target.value)}></textarea>
  <div class="keys"><span class="on" title=${clip(spot.words, 600)}>On “${clip(spot.words, 120)}”</span><button type="button" class="fd-key" data-size="small" data-variant="quiet" @click=${() => page.putAway()}>Cancel</button><button type="submit" class="fd-key" data-size="small" data-variant="primary" data-tip="Keep it with the change" data-keys="Ctrl Enter">Comment</button></div>
</form>`

export const over = (page) => (page.card ? cardOver(page, page.card) : page.spot ? keyOver(page) : nothing)
