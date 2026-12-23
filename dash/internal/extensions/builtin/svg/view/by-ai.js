// by-ai.js: a picture drawn again by the person's AI: it gets the picture with some words, and what it draws comes in among
// the ideas from words (make-words.js).
import { html, live } from '../~kit/html.js'
import { IDEAS } from './make-words.js'

export class ByAi {
  // give hands a request to the page that makes drawings from words: {words, picture, …}.
  constructor(page, give) {
    this.page = page
    this.give = give
    this.result = null // what it draws is on the other page
    this.swaps = new Map()
    this.words = ''
  }

  clear() {
    this.words = ''
  }
  begin() {}

  ask = () =>
    this.page.studio.attempt(async () => {
      const { page, words } = this
      const { picture, name } = page
      await this.give({ words: words.trim() || `${name || 'The picture'}, as a clean drawing`, picture })
    })

  left() {
    const { page, words } = this
    const { studio } = page
    const { running, locked } = studio
    return html`<section class="fd-section">
      <h3>Your AI</h3>
      <p class="fd-caption">The Illustrator gets the picture with your words, and draws ideas after it.</p>
      <div class="rows-of">
        <textarea class="source" rows="3" maxlength="2000" aria-label="What to draw after the picture" placeholder="The same, as a flat icon in two colours" .value=${live(words)} @input=${({ target }) => (this.words = target.value)} @keydown=${(event) => event.key === 'Enter' && !event.shiftKey && !event.isComposing && (event.preventDefault(), this.ask())}></textarea>
        <label class="dial"><span>Ideas</span><fd-segmented label="How many ideas" .options=${IDEAS} .value=${live(studio.many)} @change=${({ detail }) => ((studio.many = detail.value), studio.draw())}></fd-segmented></label>
        <button type="button" class="fd-key" data-variant="primary" data-keys="Enter" data-tip=${running ? 'It is still answering' : 'Have it drawn'} ?disabled=${locked || running} @click=${this.ask}><fd-icon name="sparkles" size="14"></fd-icon>Draw</button>
      </div>
    </section>`
  }

  strip() {}
  facts() {}
}
