// story.js: how the project grew, in words and numbers, beside the film of it (film.js): on the left every stop of its
// life, the one on the map with what changed there; on the right the project as it was then, or how one part grew.
import { html, nothing, ref } from '../~kit/html.js'
import { markOf } from './film.js'
import { toTell } from './goal.js'
import { pictureOf } from './pictures.js'
import { broken, day, lasting, number, partKey, plural, sentence, talkKey } from './words.js'

const FEW = 8

// ---- the left pane

// story lists the stops from the first to the last. change draws one line of what changed, as in any comparison.
export function story(studio, change) {
  const { film } = studio
  const { past, told, at } = film
  const { stops, line, ready } = past
  const [first, last] = [stops[0], stops.at(-1)]
  return html`<div class="fd-scroll list" @keydown=${(event) => down(film, event)}>
    <header class="about">
      <p class="fd-line"><button type="button" class="fd-tool" aria-label="Back to the project as it is" data-tip="Back" data-keys="Escape" @click=${() => film.leave()}><fd-icon name="arrow-left" size="15"></fd-icon></button><b class="fd-grow">How it grew</b></p>
      <h2>${ready ? grown(past, lasting(last.time - first.time)) : `${plural(line.length, 'commit')} in ${lasting(last.time - first.time)}`}</h2>
      ${ready ? html`<p class="fd-caption">${plural(line.length, 'commit')}${stops.length < line.length ? `, shown at ${stops.length} of them` : ''}</p>` : nothing}
      ${ready ? html`<div class="keys">${talkKey(studio, 'Explain it', toTell(film), { variant: '' })}</div>` : nothing}
    </header>
    <ol class="stops">${stops.map((stop, i) => {
      const on = i === at
      const said = told[i]
      const { circles = 0, broken = 0 } = film.more(i) ?? {}
      const more = i ? 'more ' : ''
      const bad = [circles > 0 && plural(circles, `${more}circle`), broken > 0 && plural(broken, `${more}broken rule`)].filter(Boolean).join(', ')
      const good = [circles < 0 && plural(-circles, 'circle less', 'circles fewer'), broken < 0 && plural(-broken, 'broken rule less', 'broken rules fewer')].filter(Boolean).join(', ')
      // While it plays the list stays as it is: only the light goes down along it.
      const open = on && !film.timer
      return html`<li ?data-on=${on} ?data-bad=${!!bad} ${ref((el) => el && on && film.showing(el, i))}>
        <button type="button" class="stop" aria-current=${on ? 'step' : nothing} ?disabled=${!ready} data-at=${i} @click=${() => film.choose(i)}>
          <span class="top"><b>${day(stop.time)}</b>${markOf(stops, i) ? html`<small>${markOf(stops, i)}</small>` : nothing}</span>
          <span class="said">${said ? sentence(studio, said.say) : stop.state && !ready ? plural(stop.state.files.size, 'file') : html`<i class="wait"></i>`}</span>
          ${bad ? html`<span class="said" data-bad>${bad}</span>` : nothing}
          ${good ? html`<span class="said">${good}</span>` : nothing}
        </button>
        ${open ? changes(studio, change) : nothing}
      </li>`
    })}</ol>
  </div>`
}

// grown says in one line how the whole became larger or smaller: by its files, or by its lines where those are as many.
function grown(past, time) {
  const [files, lines] = [past.files(''), past.lines('')].map((all) => [all[0], all.at(-1)])
  const by = ([from, to], one) => `From ${number(from)} to ${plural(to, one)} in ${time}`
  return files[0] !== files[1] ? by(files, 'file') : lines[0] !== lines[1] ? by(lines, 'line') : `As large as ${time} before`
}

// changes are what a stop did to the architecture, from the top.
function changes(studio, change) {
  const { film, compare } = studio
  const { changes: all = [] } = compare
  if (!film.at || !all.length) return nothing
  const shown = film.wide ? all : all.slice(0, FEW)
  return html`<ul class="rows">${shown.map(change)}${all.length > shown.length ? html`<li><button type="button" class="more" @click=${() => { film.wide = true; studio.draw() }}>${all.length - shown.length} more</button></li>` : nothing}</ul>`
}

// down goes from stop to stop with the arrows.
function down(film, event) {
  const by = { ArrowDown: 1, ArrowUp: -1 }[event.key]
  if (!by || !event.target.classList.contains('stop')) return
  event.preventDefault()
  const keys = [...event.currentTarget.querySelectorAll('.stop')]
  keys[keys.indexOf(event.target) + by]?.focus()
}

// today stands in the lists that know only the project as it is, while the map shows what was.
export const today = (studio, tab, what) => html`<div class="fd-scroll list">
  <fd-empty heading=${`${what} are those of today`} description="The map shows the project as it was."></fd-empty>
  <div class="keys middle"><button type="button" class="fd-key" data-size="small" @click=${() => studio.film.leave(tab)}>Back to today</button></div>
</div>`

// ---- the right pane

// then is the project as it was at the stop on the map: its numbers, each with how it went on, and where most happened.
export function atStop(inspector) {
  const { studio } = inspector
  const { film, atlas } = studio
  const { past, told, at, stop } = film
  const of = (name) => past.stops.map((_, i) => told[i]?.[name])
  const numbers = [
    ['Lines of code', past.lines('')],
    ['Files', past.files('')],
    ['Imports', of('imports')],
    ['Other systems', of('systems')],
    ['Circles', of('circles'), true],
    ['Broken rules', of('broken'), true],
  ].filter(([title, all]) => !/^(Other|Broken)/.test(title) || all.some(Boolean))
  const grew = at ? past.grew(at, atlas) : []
  return html`
    <header class="who"><span class="picture"><fd-icon name="history" size="18"></fd-icon></span><b class="name">${stop.name || day(stop.time)}</b><small class="where words">${[stop.name && day(stop.time), at ? `${plural(stop.since, 'commit')} later` : stop.since > 1 ? 'the first code' : 'the first commit'].filter(Boolean).join(', ')}</small></header>
    <dl class="numbers">${numbers.map(([title, all, bad]) => html`<div><dt>${title}</dt><dd ?data-bad=${bad && all[at] > 0}>${all[at] === undefined ? '' : number(all[at])}</dd>${curve(all, at)}</div>`)}</dl>
    ${grew.length ? inspector.section('Changed the most', inspector.some(`grew ${at}`, grew, ({ id, by }) => partKey(studio, id, { note: signed(by), weight: Math.abs(by), most: Math.abs(grew[0].by) }), 10)) : nothing}`
}

// absent is a part that is picked and not there at this stop.
export function absent(inspector, id) {
  const { studio } = inspector
  const { film } = studio
  const ever = film.scene().atlas
  const part = ever.get(id)
  const { first } = lifeOf(film, id)
  return html`
    <header class="who"><span class="picture"><fd-icon name=${pictureOf(ever, id)} size="18"></fd-icon></span><b class="name">${part.name}</b><small class="where">${broken(part.path)}</small></header>
    <div class="pad"><p class="fd-caption">${film.at < first ? 'Not there yet.' : 'No longer there.'}</p></div>
    ${overTime(inspector, id)}`
}

// overTime is how one part grew.
export function overTime(inspector, id) {
  const { film } = inspector.studio
  const { past, at } = film
  const { first, last, lines, most } = lifeOf(film, id)
  if (first < 0) return nothing
  const { stops } = past
  const name = ({ name: release, time }) => (release ? html`${day(time)} <small>${release}</small>` : day(time))
  const top = lines.indexOf(most)
  return html`<div class="fd-section"><h3>Over time</h3>
    <div class="years" role="img" aria-label=${`Its lines at each stop: ${lines.map(number).join(', ')}`}>${lines.map((n, i) => html`<i style=${`--h: ${(n / most).toFixed(4)}`} ?data-on=${i === at} ?data-none=${!n} data-tip=${`${day(stops[i].time)}: ${plural(n, 'line')}`} @click=${() => film.choose(i)}></i>`)}</div>
    <dl class="life">
      <div><dt>${first ? 'Came' : 'There since'}</dt><dd>${name(stops[first])}</dd></div>
      ${last < stops.length - 1 ? html`<div><dt>Went</dt><dd>${name(stops[last + 1])}</dd></div>` : nothing}
      ${most > (lines[at] ?? 0) && top !== at ? html`<div><dt>Largest</dt><dd>${plural(most, 'line')}, ${day(stops[top].time)}</dd></div>` : nothing}
    </dl>
  </div>`
}

// lifeOf is when a part came, when it was there last, and how large it was at each stop.
function lifeOf({ past }, id) {
  const [files, lines] = [past.files(id), past.lines(id)]
  return { first: files.findIndex(Boolean), last: files.findLastIndex(Boolean), lines, most: Math.max(1, ...lines) }
}

const signed = (by) => `${by > 0 ? '+' : '−'}${number(Math.abs(by))}`

// curve is a number over all stops as a small line, with a point where one is. What is not worked out yet is left open.
function curve(all, at) {
  const known = all.filter((one) => one !== undefined)
  const most = Math.max(1, ...known)
  const place = (i, n) => [(i / Math.max(1, all.length - 1)) * 100, 100 - (n / most) * 100]
  let pen = 'M'
  const path = all.map((n, i) => {
    if (n === undefined) return (pen = 'M'), ''
    const step = `${pen}${place(i, n).map((one) => one.toFixed(1)).join(' ')}`
    pen = 'L'
    return step
  }).join('')
  const [x, y] = all[at] === undefined ? [-1, 0] : place(at, all[at])
  return html`<span class="curve" aria-hidden="true"><svg viewBox="0 0 100 100" preserveAspectRatio="none"><path d=${path} vector-effect="non-scaling-stroke"></path></svg>${x < 0 ? nothing : html`<i style=${`left: ${x}%; top: ${y}%`}></i>`}</span>`
}
