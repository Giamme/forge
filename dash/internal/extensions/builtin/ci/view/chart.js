// chart.js: the last runs of a workflow as columns, the oldest first: how long each took, and how it ended. The list of
// the runs stands below it and says the same in words.
import { html, nothing } from '../~kit/html.js'
import { failed, passed } from '../hub/past.js'
import { nameOf, spanOf } from '../hub/shapes.js'
import { about, ago, lasted, on, plural } from '../hub/words.js'
import { along } from './keys.js'

const STEPS = [10, 20, 30, 60, 120, 300, 600, 900, 1200, 1800, 3600, 7200, 14_400].map((s) => s * 1000)
// grid is where lines stand on a scale from 0 to about top, four at most.
export const grid = (top, most = 4) => {
  const step = STEPS.find((ms) => top / ms <= most) ?? Math.ceil(top / most / 3_600_000) * 3_600_000
  return Array.from({ length: Math.floor(top / step) }, (_, i) => (i + 1) * step)
}

const wentOf = (run) => (failed(run) ? 'bad' : run.state.live ? 'live' : passed(run) ? (run.attempt > 1 ? 'again' : 'good') : 'none')
const wordsOf = (run, ms) => [`${nameOf(run)} ${run.state.word}${run.attempt > 1 ? `, on attempt ${run.attempt}` : ''}`, run.title, `${ago(run.made)}, ${lasted(ms)}`].join('\n')

// bars takes the runs with the newest first. usual is what the workflow takes as a rule, drawn as a line. Of runs that
// all still wait there is nothing to draw.
export function bars(page, runs, { small = false, ms: usual = null } = {}) {
  const shown = runs.filter(({ from, state }) => from && !(state.live && state.lamp !== 'amber')).toReversed()
  if (!shown.length) return nothing
  const spans = shown.map((run) => spanOf(run))
  // One that hung for hours does not make all the others flat.
  const top = Math.max(1, Math.min(Math.max(...spans), usual ? usual * 2.5 : Infinity))
  const n = (test) => shown.filter(test).length
  const label = `The last ${plural(shown.length, 'run')}: ${n(passed)} passed, ${n(failed)} failed`
  const column = (run, i) => {
    const height = `height:${Math.max(4, Math.min(100, (spans[i] / top) * 100)).toFixed(1)}%`
    if (small) return html`<i data-went=${wentOf(run)} style=${height}></i>`
    return html`<button type="button" tabindex=${i === shown.length - 1 ? 0 : -1} data-went=${wentOf(run)} aria-label=${wordsOf(run, spans[i]).replaceAll('\n', ', ')} data-tip=${wordsOf(run, spans[i])} @click=${() => page.open({ kind: 'run', id: run.id })} @contextmenu=${(event) => page.runMenu(event, run)}><i style=${height}></i></button>`
  }
  if (small) return html`<span class="bars" data-small role="img" aria-label=${label}>${shown.map(column)}</span>`
  return html`<figure class="chart">
    <div class="plot">
      ${grid(top).map((at) => html`<span class="line" ?data-bare=${usual && Math.abs(at - usual) < top / 20} style=${`bottom:${(at / top) * 100}%`}><b>${about(at)}</b></span>`)}
      ${usual && usual < top ? html`<span class="usual" style=${`bottom:${(usual / top) * 100}%`}><b>as a rule ${about(usual)}</b></span>` : nothing}
      <div class="bars" role="toolbar" aria-label=${label} @keydown=${along}>${shown.map(column)}</div>
    </div>
    <figcaption><span>${on(shown[0].made)} to ${ago(shown.at(-1).made) === 'now' ? 'now' : ago(shown.at(-1).made)}</span><span class="legend">${[['good', 'passed'], ['again', 'passed when tried again'], ['bad', 'failed'], ['none', 'cancelled'], ['live', 'running']].filter(([went]) => shown.some((run) => wentOf(run) === went)).map(([went, word]) => html`<span><i data-went=${went}></i>${word}</span>`)}</span></figcaption>
  </figure>`
}
