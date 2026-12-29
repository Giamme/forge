// make.js: where new drawings are made: from words, from a picture, from the icon set; and an app's icons from a drawing;
// and where one sees those that a run of Forge changed. Each way has what one says at the left, what is at work in the
// middle, and what came of it at the right.
import { html, live, nothing, render } from '../~kit/html.js'
import { Changed } from './changed.js'
import { FromIcons } from './make-icons.js'
import { FromPicture } from './make-picture.js'
import { FromWords } from './make-words.js'
import { AppIcons } from './pack.js'

const WAYS = [
  { value: 'words', title: 'Words' },
  { value: 'picture', title: 'Picture' },
  { value: 'icons', title: 'Icons' },
]

export class Make {
  // on: what make-words.js wants of the gallery
  constructor(studio, { left, middle, right }, on) {
    this.studio = studio
    this.els = { left, middle, right }
    const give = async (request) => {
      await this.open('words')
      const { words } = this.ways
      // What the request does not say is as that page has it: where it goes, and whether it is to fit there.
      await words.give({ ...(await words.asked()), ...request })
    }
    this.ways = { words: new FromWords(studio, on), picture: new FromPicture(studio, { give }), icons: new FromIcons(studio), pack: new AppIcons(studio), run: new Changed(studio) }
    this.way = 'words'
  }

  get now() {
    return this.ways[this.way]
  }

  // open shows one of the ways; with is what it begins with.
  async open(way, ...with_) {
    const { studio } = this
    // What a person said for one project does not hold in another: neither its drawings nor its folders are there.
    if (this.project !== studio.project?.id) for (const one of Object.values(this.ways)) one.leave?.()
    this.project = studio.project?.id
    this.way = way
    studio.went++
    studio.go('make')
    studio.draw()
    await this.now.begin(...with_)
  }

  draw() {
    const { studio, now, els } = this
    render(
      html`<div class="fd-pane-head">
          <button type="button" class="fd-tool" aria-label="All drawings" data-tip="All drawings" data-keys="Ctrl Backspace" @click=${() => studio.go('gallery')}><fd-icon name="arrow-left" size="16"></fd-icon></button>
          ${now.title ? html`<h2>${now.title}</h2>` : html`<fd-segmented label="What to make it from" .options=${WAYS} .value=${live(this.way)} @change=${({ detail }) => studio.attempt(() => this.open(detail.value))}></fd-segmented>`}
          ${now.head?.() ?? nothing}
        </div>
        <div class="fd-scroll">${now.left()}</div>`,
      els.left,
    )
    render(now.middle(), els.middle)
    render(now.right() ?? nothing, els.right)
    now.drawn?.()
  }
}
