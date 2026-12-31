// cells.js: a grid on the canvas, to edit: its cells, the lines between its columns and rows to pull, and what each of them is, to
// press. A press on a cell, or a drag over several, puts what is picked there, or asks what goes there: something that the grid
// holds, or a name for the area. It shows from the right pane on, until something else is picked or Escape.
import { html, live, nothing } from '../~kit/html.js'
import { nameOf } from '../doc/edit.js'
import { elements } from '../doc/markup.js'
import { inRule, said } from '../doc/style.js'
import { areasIn, asManyAs, isStacked, named, namesIn, placeIn, pulled, saysAreas, saysMany, saysPlace, saysTracks, stacked, tracksIn } from '../doc/tracks.js'
import { elsewhere } from '../doc/within.js'

const AXES = {
  x: { size: 'width', tracks: 'grid-template-columns', style: 'gridTemplateColumns', gap: 'columnGap', near: ['borderLeftWidth', 'paddingLeft'], far: ['borderRightWidth', 'paddingRight'], align: 'justifyContent', place: 'grid-column', title: 'column' },
  y: { size: 'height', tracks: 'grid-template-rows', style: 'gridTemplateRows', gap: 'rowGap', near: ['borderTopWidth', 'paddingTop'], far: ['borderBottomWidth', 'paddingBottom'], align: 'alignContent', place: 'grid-row', title: 'row' },
}
const px = (style, name) => parseFloat(style[name]) || 0
const isGrid = (view, key) => /grid$/.test(view.style(key)?.display ?? '')

// around is the grid that something stands in, {item, child}, child being that thing; null for none.
export function around(item) {
  const up = item?.key ? item.node.parent : null
  return up?.type === 'element' && up !== item.page.root && isGrid(item.view, up.key) ? { item: { ...item, key: up.key, node: up }, child: item } : null
}
const itself = (item) => (item?.key && isGrid(item.view, item.key) ? { item, child: null } : null)

// lines are the tracks of a grid along an axis as they are drawn, {from, size} on the board; none where it has none.
function lines(canvas, { view, key, frame }, axis) {
  const { size, style: tracks, gap, near, far, align } = AXES[axis]
  const style = view.style(key)
  const box = canvas.boxOf({ frame: frame.id, key })
  const is = (style[tracks] ?? '').split(/\s+/).map(parseFloat).filter(Number.isFinite)
  if (!box || !is.length) return []
  const between = px(style, gap)
  const [before, after] = [near, far].map((names) => names.reduce((sum, name) => sum + px(style, name), 0))
  const left = box[size] - before - after - is.reduce((sum, n) => sum + n, 0) - between * (is.length - 1)
  const spread = style[align]
  const more = /space-between/.test(spread) && is.length > 1 ? left / (is.length - 1) : 0
  let at = box[axis] + before + (/center/.test(spread) ? left / 2 : /end$/.test(spread) ? left : 0)
  return is.map((one) => {
    const track = { from: at, size: one }
    at += one + between + more
    return track
  })
}

// open begins to edit a grid: the one that is picked, or that what is picked stands in. close ends it.
function open(studio, at) {
  studio.celled = at && { frame: at.item.frame.id, key: at.item.key, from: null, to: null }
  studio.draw()
}
export function close(studio) {
  studio.celled = null
  studio.draw()
}

// shown is the grid that is edited, for as long as it, or something in it, is picked.
function shown(studio) {
  const { celled, one } = studio
  if (!celled || !one) return null
  return [itself(one), around(one)].find((at) => at && at.item.frame.id === celled.frame && at.item.key === celled.key) ?? null
}

const blockOf = ({ from, to }) => ({ column: Math.min(from.x, to.x), row: Math.min(from.y, to.y), columns: Math.abs(from.x - to.x) + 1, rows: Math.abs(from.y - to.y) + 1 })

export function cells(canvas) {
  const { studio } = canvas
  const at = shown(studio)
  if (!at) {
    if (studio.celled && !studio.gesture) studio.celled = null
    return nothing
  }
  const { item, child } = at
  const [columns, rows] = [lines(canvas, item, 'x'), lines(canvas, item, 'y')]
  if (!columns.length || !rows.length) return nothing
  const said = saidOf(studio, item)
  const names = areasIn(said.areas)
  const { celled } = studio
  const block = celled.from && blockOf(celled)
  const isIn = (x, y) => block && x >= block.column && x < block.column + block.columns && y >= block.row && y < block.row + block.rows
  const spot = (box) => {
    const { x, y, width, height } = canvas.screen(box)
    return `transform: translate(${x}px, ${y}px); width: ${width}px; height: ${height}px`
  }
  const over = (event) => {
    const { x, y } = canvas.stage.world(event)
    const at = (list, n) => Math.max(0, list.findIndex(({ from, size }, i) => n < from + size || i === list.length - 1))
    return { x: at(columns, x), y: at(rows, y) }
  }
  const press = (event) => {
    if (event.button) return
    event.stopPropagation()
    const from = over(event)
    const mark = (to) => Object.assign(celled, { from, to })
    mark(from)
    const done = (e) => {
      const taken = blockOf(celled)
      if (child) put(studio, child, taken)
      else ask(studio, item, taken, { names, rows: rows.length, columns: columns.length }, e)
    }
    let last = event
    canvas.drag(event, { move: ({ event: now }) => mark(over((last = now))), drop: () => done(last), click: done, cancel: () => (celled.from = null), pans: false })
  }
  const line = (axis, list, i) => {
    const across = axis === 'x' ? rows : columns
    const { from, size } = list[i]
    const next = list[i + 1]
    const middle = next ? (from + size + next.from) / 2 : from + size
    const [start, end] = [across[0].from, across.at(-1).from + across.at(-1).size]
    const box = axis === 'x' ? { x: middle, y: start, width: 0, height: end - start } : { x: start, y: middle, width: end - start, height: 0 }
    return html`<i class="track-line" data-axis=${axis} style=${spot(box)} @pointerdown=${(event) => pull(canvas, event, item, axis, i, list.map((one) => one.size))}></i>`
  }
  const head = (axis, list, i) => {
    const { from, size } = list[i]
    const box = axis === 'x' ? { x: from, y: rows[0].from, width: size, height: 0 } : { x: columns[0].from, y: from, width: 0, height: size }
    const { x, y, width, height } = canvas.screen(box)
    const written = said[axis].tracks?.[i]
    const words = said[axis].many ? 'as fits' : (written ?? 'auto').replace(/^minmax\(0(px)?, ?(.+)\)$/, '$2')
    return html`<button type="button" class="track-head" data-axis=${axis} style="transform: translate(${axis === 'x' ? x + width / 2 : x - 6}px, ${axis === 'x' ? y - 6 : y + height / 2}px)" ?disabled=${studio.readOnly}
      aria-label=${`${axis === 'x' ? 'Column' : 'Row'} ${i + 1}: ${words}`} @pointerdown=${(event) => event.stopPropagation()} @click=${(event) => menu(studio, event.currentTarget.firstElementChild, item, axis, i, Math.round(size))}><span>${words}</span></button>`
  }
  return html`
    ${rows.flatMap((row, y) => columns.map((column, x) => html`<i class="cell" ?data-on=${isIn(x, y)} style=${spot({ x: column.from, y: row.from, width: column.size, height: row.size })} @pointerdown=${press}>${names[y]?.[x] && names[y][x] !== '.' && names[y][x] !== names[y][x - 1] && names[y][x] !== names[y - 1]?.[x] ? html`<b>${names[y][x]}</b>` : nothing}</i>`))}
    ${studio.readOnly ? nothing : html`${columns.map((_, i) => line('x', columns, i))}${rows.map((_, i) => line('y', rows, i))}`}
    ${columns.map((_, i) => head('x', columns, i))}${rows.map((_, i) => head('y', rows, i))}
  `
}

// saidOf is what the files say of a grid: for each axis {text, tracks, many}, and its areas. Where nothing says how many rows
// there are, tracks is null.
export function saidOf(studio, { view, key, frame }) {
  const { rules } = studio.hold({ view, key })
  const value = (name) => said(rules, name)?.value ?? null
  const of = (name) => {
    const text = value(name)
    return { text, tracks: text ? tracksIn(text) : null, many: asManyAs(text) }
  }
  return { x: of('grid-template-columns'), y: of('grid-template-rows'), areas: value('grid-template-areas'), frame }
}

// write says something of the grid itself, whatever of it is picked.
const write = (studio, item, title, values, live = false) =>
  studio.adjust(title, (draft, ready) => {
    const one = ready.find((other) => other.key === item.key)
    studio.dress(draft, values, [one ?? { ...ready[0], ...item, held: studio.hold(item) }])
  }, { live, join: `grid ${item.key} ${Object.keys(values)}` })

// callAreas has a grid say its areas. At a width where it has another number of columns they would make up those that are missing, and what
// stands in one would be beside the grid: there they stand under one another, unless somebody has said it otherwise.
export function callAreas(studio, item, title, rows) {
  const { view, key } = item
  const says = ({ rule }, name) => rule.items.findLast((one) => one.kind === 'decl' && one.name === name)?.value
  return studio.adjust(title, (draft) => {
    studio.dress(draft, { 'grid-template-areas': saysAreas(rows) }, [{ ...item, held: studio.hold(item) }])
    for (const entry of elsewhere(view, key)) {
      const columns = tracksIn(says(entry, 'grid-template-columns') ?? '')?.length
      if (columns && columns !== rows[0].length && isStacked(areasIn(says(entry, 'grid-template-areas')))) inRule(draft, view, entry, 'grid-template-areas', saysAreas(stacked(rows, columns)))
    }
  })
}

// pull moves the line after a track.
function pull(canvas, event, item, axis, i, is) {
  if (event.button) return
  event.stopPropagation()
  const { studio } = canvas
  const { tracks } = AXES[axis]
  const { tracks: now, many } = saidOf(studio, item)[axis]
  const title = `Set the ${AXES[axis].title}s`
  if (many) return
  const list = now?.length ? now : is.map(() => 'auto')
  let values = null
  canvas.drag(event, {
    move: (by) => {
      values = { [tracks]: saysTracks(pulled(list, i, by[axis], is)) }
      write(studio, item, title, values, true)
    },
    drop: () => values && write(studio, item, title, values),
    cancel: () => studio.preview(null),
    cursor: axis === 'x' ? 'col-resize' : 'row-resize',
  })
}

// menu is what a track may be, and more or less of them.
function menu(studio, anchor, item, axis, i, is) {
  const { tracks: name, title } = AXES[axis]
  const { tracks, many } = saidOf(studio, item)[axis]
  const count = (item.view.style(item.key)[AXES[axis].style] ?? '').split(/\s+/).length
  const list = tracks?.length ? tracks : Array.from({ length: count }, () => 'auto')
  const set = (next) => () => studio.attempt(() => write(studio, item, `Set the ${title}s`, { [name]: saysTracks(next) }))
  const as = (words, size) => ({ title: words, checked: list[i] === size, disabled: !!many, run: set(list.with(i, size)) })
  studio.bridge.menu(anchor, [
    as('A share of what is left', '1fr'),
    as('Two shares of it', '2fr'),
    as('As large as what is in it', 'auto'),
    as('As small as what is in it can be', 'min-content'),
    as(`${is} px, as it is now`, `${is}px`),
    null,
    { title: `One more after it`, icon: 'plus', disabled: !!many, run: set(list.toSpliced(i + 1, 0, list[i])) },
    { title: `Take this ${title} away`, icon: 'trash', disabled: !!many || list.length < 2, run: set(list.toSpliced(i, 1)) },
  ])
}

// put has something that a grid holds take some of its cells.
function put(studio, child, { column, row, columns, rows }) {
  studio.celled.from = null
  studio.attempt(() => studio.style('Put it there', { 'grid-area': null, 'grid-column': saysPlace({ at: column + 1, span: columns }), 'grid-row': saysPlace({ at: row + 1, span: rows }) }))
}

// ask is what goes into some cells: a thing that the grid holds, or a name.
function ask(studio, item, block, { names, rows, columns }, event) {
  const { view, page, node, frame } = item
  const kids = elements(node).filter((kid) => view.el(kid.key) && view.style(kid.key)?.display !== 'none').slice(0, 30)
  const area = names[block.row]?.[block.column]
  const place = (kid) => () => {
    studio.pick([{ frame: frame.id, key: kid.key }])
    put(studio, null, block)
  }
  const rename = async () => {
    const { value } = await studio.bridge.ui.prompt({ title: 'Call the area', label: 'Its name', value: area && area !== '.' ? area : '', confirm: 'Call it so' })
    const name = value?.trim().replace(/[^\w-]+/g, '-').replace(/^(?=\d)/, 'a')
    studio.celled.from = null
    if (name) return callAreas(studio, item, `Call the area ${name}`, named(names, name, block, { columns, rows }))
    return studio.draw()
  }
  studio.bridge.menu({ x: event.clientX, y: event.clientY }, [
    ...kids.map((kid) => ({ title: `Put ${nameOf(page, kid)} here`, icon: 'square', run: place(kid) })),
    null,
    { title: 'Call the area…', icon: 'tag', disabled: studio.readOnly, run: () => studio.attempt(rename) },
    { title: 'Take its name away', disabled: !area || area === '.' || studio.readOnly, run: () => studio.attempt(() => callAreas(studio, item, 'Take the name of the area away', named(names, null, block, { columns, rows }))) },
  ])
}

// ---- in the right pane

// gridPart is how many columns and rows a grid has, with the room between them.
export function gridPart({ studio, fields, key }) {
  const [first] = fields.items
  const said = saidOf(studio, first)
  const { many } = said.x
  const isMany = !!many
  const columns = (shown) => shown.split(/\s+(?![^(]*\))/).length
  const least = many ? parseFloat(many.least) : 0
  const px = !many || /px$/.test(many.least)
  const setLeast = (n, going) => fields.set('Set the least width of a column', { 'grid-template-columns': saysMany({ ...many, least: typeof n === 'number' ? `${n}px` : n }) }, going)
  const setRows = (n, going) => fields.set('Set the rows', { 'grid-template-rows': typeof n === 'number' ? resized(said.y.tracks, Math.round(n), 'auto') : fields.gone('grid-template-rows', 'none') }, going)
  const isOpen = studio.celled?.key === first.key
  return html`
    <fd-segmented class="fd-wide" label="How many columns" ?disabled=${studio.readOnly} .options=${[{ value: 'some', title: 'So many' }, { value: 'fit', title: 'As many as fit' }]} .value=${live(isMany ? 'fit' : 'some')}
      @change=${({ detail }) => fields.set(detail.value === 'fit' ? 'As many columns as fit' : 'Set the columns', { 'grid-template-columns': detail.value === 'fit' ? saysMany({ least: '240px' }) : `repeat(${Math.min(12, columns(fields.look('grid-template-columns').shown))}, 1fr)` })}></fd-segmented>
    ${isMany
      ? html`<fd-number icon="columns-3" tip="Each at least so wide" unit="px" min="16" ?disabled=${studio.readOnly} .value=${live(px ? least : many.least)} @input=${({ detail }) => setLeast(detail.value, true)} @change=${({ detail }) => setLeast(detail.value)}></fd-number>
          <fd-switch label="Keep the room of the missing" data-tip="One alone is as wide as it is beside others" ?checked=${live(many.fill)} ?disabled=${studio.readOnly} @change=${({ detail }) => fields.set('Set the columns', { 'grid-template-columns': saysMany({ ...many, fill: detail.value }) })}></fd-switch>`
      : fields.number(['grid-template-columns'], { icon: 'columns-3', tip: 'Columns', unit: '', min: 1, max: 24, from: columns, to: (n) => resized(said.x.tracks, Math.round(n)) })}
    <fd-number icon="rows-3" tip="Rows, and more as they are needed" unit="" min="1" max="24" words="auto" ?disabled=${studio.readOnly} .value=${live(said.y.tracks?.length || (said.y.text && said.y.text !== 'none' ? said.y.text : 'auto'))} @input=${({ detail }) => setRows(detail.value, true)} @change=${({ detail }) => setRows(detail.value)}></fd-number>
    ${fields.number(['column-gap'], { icon: 'align-horizontal-space-between', tip: 'Between the columns', kinds: ['space'], min: 0, words: ['normal'], from: (shown) => (shown === 'normal' ? 0 : parseFloat(shown)) })}
    ${fields.number(['row-gap'], { icon: 'align-vertical-space-between', tip: 'Between the rows', kinds: ['space'], min: 0, words: ['normal'], from: (shown) => (shown === 'normal' ? 0 : parseFloat(shown)) })}
    ${fields.items.length === 1 && studio.one ? html`<div class="fd-tools">${key('Edit its lines and cells on the canvas', 'grid-2x2', () => (isOpen ? close(studio) : open(studio, itself(studio.one))), { on: isOpen })}</div>` : nothing}`
}
// resized is a list with so many tracks: those there are stay as they are.
function resized(tracks, n, usual = '1fr') {
  const list = tracks ?? []
  return saysTracks(Array.from({ length: n }, (_, i) => list[i] ?? list.at(-1) ?? usual))
}

// placePart is where something stands in the grid that holds it: from which column and row on, over how many, or in which area.
export function placePart({ studio, fields, part, key }) {
  const at = around(studio.one)
  if (!at) return nothing
  const isOpen = studio.celled?.key === at.item.key
  const areas = namesIn(areasIn(saidOf(studio, at.item).areas))
  const style = at.child.view.style(at.child.key)
  const area = /^[a-z_][\w-]*$/i.test(style.gridRowStart) && style.gridRowStart !== 'auto' ? style.gridRowStart : ''
  const fieldsOf = (axis) => {
    const { place, title } = AXES[axis]
    const now = placeIn(style[axis === 'x' ? 'gridColumnStart' : 'gridRowStart'], style[axis === 'x' ? 'gridColumnEnd' : 'gridRowEnd'])
    const set = (more, live) => fields.set(`Set its ${title}`, { ...(area && { 'grid-area': null }), [place]: saysPlace({ ...now, isWhole: false, ...more }) ?? fields.gone(place, 'auto') }, live)
    const off = studio.readOnly
    return html`<fd-number label=${axis === 'x' ? 'Col' : 'Row'} tip=${`From ${title}`} unit="" min="1" max="60" words="auto" ?disabled=${off} .value=${live(now.at ?? 'auto')} @input=${({ detail }) => set({ at: typeof detail.value === 'number' ? Math.round(detail.value) : null }, true)} @change=${({ detail }) => set({ at: typeof detail.value === 'number' ? Math.round(detail.value) : null })}></fd-number>
      <fd-number label="×" tip=${`Over how many ${title}s`} unit="" min="1" max="60" ?disabled=${off} .value=${live(now.isWhole ? null : now.span)} placeholder=${now.isWhole ? 'All' : nothing} @input=${({ detail }) => set({ span: Math.round(detail.value) }, true)} @change=${({ detail }) => set({ span: Math.round(detail.value) })}></fd-number>`
  }
  return part(
    'In its grid',
    () => html`<div class="fd-props">
      ${areas.length ? html`<fd-select class="fd-wide" label="In which area" ?disabled=${studio.readOnly} .options=${[{ value: '', title: 'By column and row' }, ...areas.map((name) => ({ value: name, title: name }))]} .value=${live(area)} @change=${({ detail }) => fields.set('Put it in an area', detail.value ? { 'grid-area': detail.value, 'grid-column': null, 'grid-row': null } : { 'grid-area': null })}></fd-select>` : nothing}
      ${area ? nothing : html`${fieldsOf('x')}${fieldsOf('y')}`}
    </div>`,
    { keys: html`${key('As wide as the grid', 'move-horizontal', () => fields.set('As wide as the grid', { 'grid-area': null, 'grid-column': '1 / -1' }))}${key('Put it on the canvas', 'grid-2x2', () => (isOpen ? close(studio) : open(studio, at)), { on: isOpen })}` },
  )
}
