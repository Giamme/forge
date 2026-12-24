// engines.js: what can draw: the tracer, the small model on this computer, and the person's AI: how each of them stands,
// what it is good for, and what one has to know of it.
import { html, nothing, render, repeat } from '../~kit/html.js'
import { betterFor } from './ground.js'
import { bytes } from './words.js'

const CHAT = 'illustrator'
const COMMAND = 'forge dash ext tools'
const LAST = 4 // of what one drew

export class Engines {
  // on: {trace(), words()}: what begins a drawing from a picture, and one from words
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
  }

  // list says of each how it stands: {id, title, icon, state, lamp, busy (0 to 1, while it is fetched)}.
  list() {
    const { running, model } = this.studio
    return [
      { id: 'tracer', title: 'Tracer', icon: 'spline', state: 'Ready', lamp: 'green' },
      { id: 'model', title: 'Small model', icon: 'cpu', ...model.stands },
      { id: 'ai', title: 'Your AI', icon: 'sparkles', state: running ? 'At work' : 'In the chat', lamp: running ? 'amber' : 'green' },
    ]
  }

  // open shows the page, at one of them.
  open(id) {
    const { studio } = this
    studio.go('engines')
    studio.engine = id
    studio.now('all')
    this.el.querySelector(`[data-engine="${id}"]`)?.focus({ preventScroll: false })
  }

  draw() {
    render(
      html`<header class="bar"><div class="what"><h1>What can draw</h1></div></header>
        <div class="engines">${this.list().map((one) => this.card(one, this[one.id]()))}</div>`,
      this.el,
    )
  }

  card({ id, title, icon, state, lamp }, { does, good, more, facts, keys }) {
    return html`<section class="engine" data-engine=${id} tabindex="-1" aria-label=${title}>
      <header><fd-icon name=${icon} size="18"></fd-icon><h2>${title}</h2><span class="stands"><fd-lamp state=${lamp} decorative></fd-lamp>${state}</span></header>
      <p>${does}</p>
      <ul>${good.map((one) => html`<li><fd-icon name="check" size="13"></fd-icon>${one}</li>`)}</ul>
      ${more ?? nothing}
      ${this.last(id)}
      <dl class="facts">${facts.map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl>
      <div class="acts">${keys.map(({ title: name, icon: sign, run, primary = false }) => html`<button type="button" class="fd-key" data-variant=${primary ? 'primary' : nothing} ?disabled=${!run} @click=${run}><fd-icon name=${sign} size="14"></fd-icon>${name}</button>`)}</div>
    </section>`
  }

  drawnBy(engine) {
    return this.studio.takes?.list.filter((take) => take.engine === engine) ?? []
  }

  // last shows what one drew last: a press goes to it among the results.
  last(engine) {
    const { studio } = this
    const all = this.drawnBy(engine).slice(0, LAST)
    if (!all.length) return nothing
    return html`<div class="tries-of">${repeat(all, (take) => take.id, (take) => {
      const ground = betterFor(take) ?? studio.ground
      return html`<button type="button" class="ground" data-ground=${ground} data-tip=${take.title} aria-label=${`${take.title}, among the results`} @click=${() => studio.showTakes([take.id])}><svg-look .what=${{ text: take.text, scheme: ground }}></svg-look></button>`
    })}</div>`
  }

  // drew says how much of what one drew was kept.
  drew(engine) {
    const all = this.drawnBy(engine)
    const kept = all.filter((take) => this.studio.fileOf(take)).length
    return all.length ? `${all.length} ${all.length === 1 ? 'result' : 'results'}${kept ? `, ${kept} of them in the project` : ''}` : 'Nothing yet'
  }

  tracer() {
    return {
      does: 'It follows the edges in a picture and makes shapes of them, as exactly as they go.',
      good: ['Logos, icons, sketches, line drawings, pixel art', 'At once, and anew with every setting', 'Any computer, with no network'],
      facts: [['Runs', 'in this window'], ['Drew', this.drew('tracer')]],
      keys: [{ title: 'Draw from a picture', icon: 'image', run: () => this.start('tracer'), primary: true }],
    }
  }

  model() {
    const { model, locked } = this.studio
    const { file, ready, card } = model
    return {
      does: 'It looks at a picture and writes a drawing of what it sees: whole shapes, one over the other, in named layers.',
      good: ['Illustrations and photos that are to become clean layers', 'Drawings that somebody goes on with by hand', 'On this computer: nothing is sent anywhere'],
      more: ready ? model.about() : html`<div class="getting">${model.getting()}${model.about()}</div>`,
      facts: [['Runs', card ? `on ${card}` : 'on the graphics card'], ...(ready && file.size ? [['On the disk', bytes(file.size)]] : []), ['Drew', this.drew('model')]],
      keys: ready ? [{ title: 'Draw from a picture', icon: 'image', run: locked ? null : () => this.start('model'), primary: true }] : [],
    }
  }

  ai() {
    const { studio } = this
    return {
      does: 'It draws what you say, looks at what it drew, and changes drawings that are there. In the chat it is the Illustrator, with the model you pick there.',
      good: ['Ideas from words, several side by side', 'Icons that fit those of a folder', 'Changes to many drawings at once'],
      more: html`<div class="line"><p>Any AI in a terminal has the same tools. This lists them:</p><code>${COMMAND}</code><button type="button" class="fd-tool" aria-label="Copy the command" data-tip="Copy" @click=${() => studio.attempt(async () => (await studio.bridge.ui.copy({ text: COMMAND }), studio.say('Copied')))}><fd-icon name="copy" size="14"></fd-icon></button></div>`,
      facts: [['Runs', 'where your AI does'], ['Drew', this.drew('ai')]],
      keys: [
        { title: 'Draw from words', icon: 'sparkles', run: this.on.words, primary: true },
        { title: 'Open the chat', icon: 'message', run: () => studio.attempt(() => studio.bridge.chat.open({ chat: CHAT })) },
      ],
    }
  }

  start(by) {
    this.studio.by = by
    this.on.trace()
  }
}
