// standing.js: the dialog that sets what is picked on a side of something, once or in a pattern: in its corners, in a row, all along
// its edges. It is what the tool attach does (ai/onto.js), with the same fields; while one chooses, the view shows what comes of it.
import { html, nothing, render } from '../~kit/html.js'
import { readOnto, setOnto } from '../ai/onto.js'
import { Cannot } from '../doc/edit.js'
import { FACING, ONTO, PATTERNS } from '../geo/onto.js'
import { choice, control, labelOf, row, text } from './fields.js'
import { bodies } from './wide-fields.js'

const PLAIN = ['spacing', 'inset', 'radius', 'outward', 'turn', 'gap', 'foot'] // fields that fields.js has a control for
const ONLY = { radius: ['ring'], align: ['row', 'column', 'ring', 'corners', 'edges'], outward: Object.keys(PATTERNS), count: ['edges', 'row', 'column', 'ring', 'grid'], spacing: ['edges', 'row', 'column', 'ring', 'grid'], inset: Object.keys(PATTERNS) }
const cap = (words) => words[0].toUpperCase() + words.slice(1)
let last = {} // what was chosen the last time: the next ones often go the same way

export function openStanding(studio, names = studio.tops) {
  studio.must()
  const base = studio.doc.scene
  const all = bodies(base).filter((name) => !names.includes(name))
  if (!all.length) throw new Error('There is nothing else in the model that it could stand on')
  const want = { side: 'front', pattern: 'corners', ...last }
  if (!all.includes(want.object)) want.object = all.find((name) => studio.stage.world.boxOf([name])) ?? all[0]
  let wrong = null
  let notes = []
  let next = null

  const dialog = document.createElement('dialog')
  dialog.className = 'handing standing'
  dialog.setAttribute('aria-label', 'Set on a surface')
  dialog.tabIndex = -1

  const fits = (key) => !ONLY[key] || (want.pattern && ONLY[key].includes(want.pattern))

  // tries has the view show it as it would be.
  function tries() {
    ;[next, wrong, notes] = [null, null, []]
    try {
      const said = Object.fromEntries(Object.entries(want).filter(([key, value]) => value !== null && value !== undefined && value !== '' && fits(key)))
      ;({ scene: next, notes } = setOnto(base, studio.builder, names, readOnto(said, studio.called(names))))
    } catch (error) {
      if (!(error instanceof Cannot)) throw error
      wrong = cap(error.message)
    }
    studio.doc.show(next)
    studio.stage.update()
    draw()
  }

  const set = (key) => (value) => {
    want[key] = value
    tries()
  }

  function done() {
    last = { ...want }
    const made = next
    next = null
    studio.doc.show(null)
    dialog.close()
    studio.attempt(() => studio.commit(made, `Set ${studio.called(names)} on ${want.object}`, { pick: names }))
  }

  function draw() {
    const line = (key) => (fits(key) ? row(labelOf(key), control(ONTO[key], { name: key, value: want[key] ?? ONTO[key].of ?? null, of: 'standing', studio, set: set(key) }), ONTO[key].about) : nothing)
    const numbers = (words) => (words.trim() ? (/^\d+$/.test(words.trim()) ? Number(words) : words.split(/[\s,x×]+/).filter(Boolean).map(Number)) : null)
    render(
      html`<header><h2>Set ${studio.called(names)} on a surface</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="wishes">
          ${row('On', choice({ label: 'What it stands on', value: want.object, options: all.map((name) => ({ value: name, title: name })), set: set('object') }), ONTO.object.about)}
          ${row('Side', choice({ label: 'On which side', value: want.side, options: Object.keys(FACING).map((side) => ({ value: side, title: cap(side) })), set: set('side') }))}
          ${row('Where', choice({ label: 'Where on that side', value: want.pattern ?? '', options: [{ value: '', title: 'In the middle, once' }, ...Object.entries(PATTERNS).map(([value, about]) => ({ value, title: `${cap(value)}: ${about}` }))], set: (value) => set('pattern')(value || null) }))}
          ${fits('count') ? row('Count', text({ label: 'How many', value: [want.count ?? ''].flat().join(', '), of: 'standing count', placeholder: want.pattern === 'grid' ? 'across, up' : 'automatic', set: (words) => set('count')(numbers(words)) }), ONTO.count.about) : nothing}
          ${fits('align') ? row('Lies', text({ label: 'Where the pattern lies', value: want.align, of: 'standing align', placeholder: 'in the middle; top, left …', set: (words) => set('align')(words.trim() || null) }), ONTO.align.about) : nothing}
          ${PLAIN.map(line)}
        </div>
        <div class="outcome" role="status">${wrong ? html`<p class="wrong"><fd-icon name="alert" size="14"></fd-icon>${wrong}</p>` : notes.map((note) => html`<p class="quiet">${note}</p>`)}</div>
        <footer><button type="button" class="fd-key" @click=${() => dialog.close()}>Cancel</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${!next} @click=${done}>Set</button></footer>`,
      dialog,
    )
  }

  dialog.addEventListener('close', () => {
    if (next) {
      next = null
      studio.doc?.show(null)
      studio.stage.update()
    }
    dialog.remove()
    studio.draw()
    studio.stage.focus()
  })
  document.body.append(dialog)
  tries()
  dialog.show() // beside the view, which shows what comes of it
  dialog.focus()
  return dialog
}
