// compare.js: two states of a frame held against each other: side by side, or one over the other with an edge to pull, and what is
// another in words. A board is compared with an earlier version of itself (versions.js), and two frames that are picked with each
// other.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { calledFrame } from '../doc/components.js'
import { pageChanges } from '../doc/changes.js'
import { shownIn } from '../doc/modes.js'
import { FrameView } from './frame.js'

const HOWS = [
  { value: 'beside', title: 'Side by side', icon: 'columns-2' },
  { value: 'over', title: 'One over the other', icon: 'layers' },
]
const KINDS = { new: 'new', gone: 'gone', looks: 'only its colours and type' }
const ROOM = 24 // px around the frames, and between them

let how = 'beside' // as the person had it last

// compare opens the dialog. pairs are {id, title, kind, a, b, says}: a and b are {board, frame}, or null for what was not there.
// names are what the two states are called, all the lines on what is about no frame alone, and keys(pair) what can be done with one.
export function compare(studio, { title, names, pairs, all = [], keys = () => nothing }) {
  const dialog = Object.assign(document.createElement('dialog'), { className: 'compare' })
  dialog.setAttribute('aria-label', title)
  const sides = [0, 1].map(() => {
    const host = Object.assign(document.createElement('div'), { className: 'side-view' })
    return { host, view: new FrameView(host.appendChild(document.createElement('div'))) }
  })
  let at = pairs[0] ?? null
  let edge = 50 // percent of the width that the earlier one shows of itself
  const both = () => [at?.a, at?.b]

  function place(stage) {
    const room = { width: stage.clientWidth - 2 * ROOM, height: stage.clientHeight - 2 * ROOM - 28 }
    const there = both().filter(Boolean)
    if (!there.length || room.width <= 0) return
    const [width, height] = ['width', 'height'].map((side) => Math.max(...there.map(({ frame }) => frame[side])))
    const isBeside = how === 'beside' || there.length < 2
    const scale = Math.min(1, room.height / height, isBeside ? (room.width - ROOM) / 2 / width : room.width / width)
    stage.style.setProperty('--scale', scale)
    stage.style.setProperty('--wide', `${width * scale}px`)
    stage.style.setProperty('--high', `${height * scale}px`)
  }

  function draw() {
    const said = both()
    const isOver = how === 'over' && said.every(Boolean)
    const side = (i) => html`<figure class="side" data-side=${i} style=${isOver && i ? `clip-path: inset(-40px -4px -4px ${edge}%)` : nothing}>
      <figcaption><b>${names[i]}</b>${said[i] ? html`<small>${said[i].frame.width} × ${said[i].frame.height}</small>` : nothing}</figcaption>
      ${said[i] ? sides[i].host : html`<div class="none"><p>${i ? 'It is not there any more' : 'It was not there yet'}</p></div>`}
    </figure>`
    render(
      html`<header>
          <h2>${title}</h2>
          <fd-segmented label="How to compare them" .options=${HOWS} .value=${live(how)} @change=${({ detail }) => ((how = detail.value), draw())}></fd-segmented>
          <button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button>
        </header>
        <div class="body">
          <nav class="fd-scroll" aria-label="What is another">
            ${pairs.length ? nothing : html`<p class="fd-caption">No frame is another.</p>`}
            ${repeat(pairs, ({ id }) => id, (pair) => html`<section ?data-on=${pair === at}>
              <button type="button" class="pair" aria-current=${pair === at ? 'true' : nothing} @click=${() => ((at = pair), draw())}><span>${pair.title}</span>${KINDS[pair.kind] ? html`<small>${KINDS[pair.kind]}</small>` : nothing}</button>
              ${pair === at ? html`<ul>${pair.says.map((line) => html`<li>${line}</li>`)}</ul>${keys(pair, dialog)}` : nothing}
            </section>`)}
            ${all.length ? html`<section class="all"><h3>On the whole board</h3><ul>${all.map((line) => html`<li>${line}</li>`)}</ul></section>` : nothing}
          </nav>
          <div class="stage" data-how=${isOver ? 'over' : 'beside'}>
            ${at
              ? html`<div class="pair-of">${side(0)}${side(1)}
                  ${isOver ? html`<i class="edge" style="left: ${edge}%"></i><input type="range" min="0" max="100" step="0.5" aria-label=${`How much of ${names[0]} shows`} .value=${live(String(edge))} @input=${(event) => ((edge = Number(event.target.value)), draw())} />` : nothing}
                </div>`
              : html`<fd-empty heading="Nothing is another" description="No page, no colour and no frame."></fd-empty>`}
          </div>
        </div>`,
      dialog,
    )
    // The ground of a page is told by how it looks, so it is drawn once it stands where it is seen.
    if (dialog.open) {
      said.forEach((one, i) => {
        const { host, view } = sides[i]
        host.hidden = !one
        if (one) view.draw(one.board, one.frame.file, { width: one.frame.width, height: one.frame.height, ...shownIn(one.frame, studio) })
        if (one) Object.assign(host.style, { width: `calc(${one.frame.width}px * var(--scale))`, height: `calc(${one.frame.height}px * var(--scale))` })
      })
    }
    place(dialog.querySelector('.stage'))
  }

  document.body.append(dialog)
  const sized = new ResizeObserver(() => dialog.open && place(dialog.querySelector('.stage')))
  dialog.addEventListener('close', () => {
    sized.disconnect()
    for (const { view } of sides) view.stop()
    dialog.remove()
    studio.canvas.el.focus({ preventScroll: true })
  })
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  draw()
  dialog.showModal()
  draw()
  sized.observe(dialog)
  return dialog
}

// compareFrames holds two frames that are picked against each other: the one further left, or higher, is the first.
export function compareFrames(studio) {
  const { board } = studio
  const [a, b] = [...studio.frames].sort((one, other) => one.x - other.x || one.y - other.y)
  const says = pageChanges(board.text(a.file) ?? '', board.text(b.file) ?? '')
  if (a.file === b.file) says.push('Both show the same page')
  if (a.width !== b.width || a.height !== b.height) says.unshift(`${a.width} × ${a.height} and ${b.width} × ${b.height}`)
  const names = [a, b].map(calledFrame)
  return compare(studio, { title: 'Compare two frames', names, pairs: [{ id: a.id, title: `${names[1]} against ${names[0]}`, kind: 'changed', a: { board, frame: a }, b: { board, frame: b }, says: says.length ? says : ['They say and look the same'] }] })
}
