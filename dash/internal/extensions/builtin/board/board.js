// The design board: the picked project's boards, each a folder of design/boards (board.json, frames as
// HTML files, comments.json, tokens.css; `forge dash board` writes and checks them). Each frame is a
// live page in a sandbox of its own, framed from ~project/ with no network; the canvas pans and zooms
// them all with one transform. Prototype mode shows one frame at a time and follows its links. Notes
// are pinned on a spot of a frame and kept in comments.json, where an AI reads them and marks them done.
import { forge } from './~kit/forge-kit.js'

const FOLDER = 'design/boards'
const MIN_ZOOM = 0.05
const MAX_ZOOM = 2

const $ = (id) => document.getElementById(id)
const picker = $('boards')
const tools = $('tools')
const main = $('main')
const nothing = $('nothing')
const empty = $('empty')
const viewport = $('viewport')
const world = $('world')
const stage = $('stage')
const playerBox = $('player-box')
const frameList = $('frames')
const noteList = $('notes')
const noNotes = $('no-notes')
const note = $('note')

// What the panel shows: the boards of the picked project, the board picked, its frames and notes, the
// view, and the mode.
const shown = {
  boards: [],
  board: '', // its folder's name in design/boards
  model: null, // board.json
  comments: [],
  versions: new Map(), // a frame's file -> its last change, to load it fresh
  view: { x: 40, y: 40, k: 0.25 },
  mode: 'board', // or 'play'
  pinning: false,
  playing: '', // the frame the prototype started at
  open: null, // the note shown: {id} or {frame, x, y} for a new one
}

// setWords puts words on an fd-button: on the real button it wraps.
function setWords(button, words) {
  ;(button.querySelector('button') ?? button).textContent = words
}

function toast(title, error) {
  forge.ui.toast({ title, description: error?.message ?? String(error ?? ''), lamp: 'red' })
}

function showEmpty(heading, description) {
  empty.setAttribute('heading', heading)
  empty.setAttribute('description', description)
  nothing.hidden = false
  main.hidden = true
  tools.hidden = true
  picker.hidden = shown.boards.length < 2
}

const href = (rel) => `~project/${FOLDER}/${shown.board}/${rel}`

// ---- the boards of the project

async function loadBoards() {
  let entries
  try {
    ;({ entries } = await forge.files.list({ folder: FOLDER }))
  } catch (error) {
    shown.boards = []
    if (/no project is picked/.test(error.message)) {
      showEmpty('Pick a project', 'Pick a project in the Projects panel: its design boards show here.')
    } else if (/has no folder/.test(error.message)) {
      showEmpty('No design boards yet', `A board is a folder of ${FOLDER} in the project. Run forge dash board new NAME there, or ask your AI to draw one with the forge-design-board skill.`)
    } else {
      showEmpty('The boards could not be read', error.message)
    }
    return
  }
  shown.boards = entries.filter((e) => e.dir).map((e) => e.path)
  picker.replaceChildren(...shown.boards.map((name) => Object.assign(document.createElement('option'), { value: name, textContent: name })))
  picker.hidden = shown.boards.length < 2
  if (!shown.boards.length) {
    showEmpty('No design boards yet', `${FOLDER} has no board. Run forge dash board new NAME in the project, or ask your AI to draw one with the forge-design-board skill.`)
    return
  }
  const { found, value } = await forge.store.get({ key: 'board', scope: 'project' })
  const want = found && shown.boards.includes(value) ? value : shown.boards.includes(shown.board) ? shown.board : shown.boards[0]
  await openBoard(want)
}

picker.addEventListener('change', () => {
  forge.store.set({ key: 'board', value: picker.value, scope: 'project' })
  openBoard(picker.value)
})

async function readJSON(rel) {
  const file = await forge.files.read({ folder: FOLDER, path: `${shown.board}/${rel}` })
  return JSON.parse(file.text ?? '')
}

// usable says what keeps the panel from drawing board.json, or '' when nothing does. `forge dash
// board check` says all of it; this is only what the canvas needs.
function usable(model) {
  if (!model || typeof model !== 'object' || !Array.isArray(model.frames)) return 'it has no frames list'
  for (const [i, f] of model.frames.entries()) {
    if (typeof f?.id !== 'string' || typeof f.file !== 'string' || !/^frames\/[^?#]+\.html$/.test(f.file) || f.file.split('/').some((p) => p.startsWith('.') || p === '')) {
      return `frame ${i} has no id or no file in frames/`
    }
    for (const k of ['x', 'y', 'width', 'height']) if (typeof f[k] !== 'number' || !Number.isFinite(f[k])) return `frame ${i} has no ${k}`
  }
  return ''
}

async function openBoard(name) {
  shown.board = name
  picker.value = name
  let model
  try {
    model = await readJSON('board.json')
  } catch (error) {
    showEmpty(`${name}: board.json does not read`, `${error.message}. forge dash board check ${FOLDER}/${name} says what to fix.`)
    return
  }
  const wrong = usable(model)
  if (wrong) {
    showEmpty(`${name}: board.json cannot be drawn`, `${wrong}. forge dash board check ${FOLDER}/${name} says what to fix.`)
    return
  }
  const first = shown.model === null || shown.model.__board !== name
  model.__board = name
  shown.model = model
  await loadComments()
  nothing.hidden = true
  main.hidden = false
  tools.hidden = false
  drawFrames()
  drawNotes()
  if (first) {
    const saved = await forge.state.get().catch(() => null)
    const view = saved?.state?.views?.[name]
    if (view && Number.isFinite(view.k)) {
      shown.view = view
      applyView()
    } else fit()
  }
  if (shown.mode === 'play') play(shown.playing || startFrame()?.id)
}

async function loadComments() {
  try {
    const data = await readJSON('comments.json')
    shown.comments = Array.isArray(data?.comments) ? data.comments.filter((c) => c && typeof c.id === 'string' && typeof c.frame === 'string') : []
  } catch {
    shown.comments = []
  }
}

const frameOf = (id) => shown.model?.frames.find((f) => f.id === id)
const startFrame = () => frameOf(shown.model?.start) ?? shown.model?.frames[0]

// ---- the canvas

function frameSrc(f) {
  const version = shown.versions.get(f.file)
  return href(f.file) + (version ? `?v=${version}` : '')
}

function drawFrames() {
  const { frames } = shown.model
  const keep = new Map([...world.querySelectorAll('.frame')].map((el) => [el.dataset.id, el]))
  for (const f of frames) {
    let box = keep.get(f.id)
    keep.delete(f.id)
    if (!box) {
      box = document.createElement('div')
      box.className = 'frame'
      box.dataset.id = f.id
      const title = document.createElement('span')
      title.className = 'frame-title'
      const frame = document.createElement('iframe')
      frame.setAttribute('sandbox', 'allow-scripts')
      frame.setAttribute('referrerpolicy', 'no-referrer')
      frame.setAttribute('allow', '')
      // No loading=lazy: the browser judges a frame's distance before the canvas's transform, so frames
      // far down the board would never load.
      frame.tabIndex = -1
      box.append(title, frame)
      world.append(box)
    }
    Object.assign(box.style, { left: `${f.x}px`, top: `${f.y}px`, width: `${f.width}px`, height: `${f.height}px` })
    box.querySelector('.frame-title').textContent = f.title || f.id
    const frame = box.querySelector('iframe')
    frame.title = `${f.title || f.id}, a frame of the board`
    const src = frameSrc(f)
    if (frame.getAttribute('src') !== src) frame.setAttribute('src', src)
  }
  for (const el of keep.values()) el.remove()
  frameList.items = frames.map((f) => ({ id: f.id, title: f.title || f.id, meta: `${f.width} × ${f.height}` }))
}

function drawNotes() {
  for (const el of world.querySelectorAll('.pin')) el.remove()
  const open = shown.comments.filter((c) => !c.done).length
  $('notes-heading').textContent = open ? `Notes (${open} open)` : 'Notes'
  noNotes.hidden = shown.comments.length > 0
  shown.comments.forEach((c, i) => {
    const f = frameOf(c.frame)
    if (!f) return
    const pin = document.createElement('button')
    pin.type = 'button'
    pin.className = c.done ? 'pin done' : 'pin'
    pin.textContent = String(i + 1)
    pin.dataset.note = c.id
    pin.setAttribute('aria-label', `Note ${i + 1}${c.done ? ', done' : ''}: ${String(c.text ?? '').slice(0, 80)}`)
    pin.style.left = `${f.x + Math.min(Math.max(Number(c.x) || 0, 0), f.width)}px`
    pin.style.top = `${f.y + Math.min(Math.max(Number(c.y) || 0, 0), f.height)}px`
    pin.addEventListener('pointerdown', (event) => event.stopPropagation())
    pin.addEventListener('click', () => showNote({ id: c.id }))
    world.append(pin)
  })
  noteList.items = shown.comments.map((c, i) => ({
    id: c.id,
    title: `${i + 1}. ${String(c.text ?? '').split('\n')[0]}`,
    meta: `${frameOf(c.frame)?.title ?? c.frame}${c.done ? ' · done' : ''}`,
    lamp: c.done ? 'green' : 'hollow-amber',
  }))
  if (shown.open?.id && !shown.comments.some((c) => c.id === shown.open.id)) hideNote()
  else if (shown.open?.id) showNote(shown.open)
}

let pending = 0
function applyView() {
  if (pending) return
  pending = requestAnimationFrame(() => {
    pending = 0
    const { x, y, k } = shown.view
    world.style.transform = `translate(${x}px, ${y}px) scale(${k})`
    world.style.setProperty('--k', String(k))
    $('zoom').textContent = `${Math.round(k * 100)}%`
    placeNote()
    keepView()
  })
}

let keeping = 0
function keepView() {
  clearTimeout(keeping)
  keeping = setTimeout(async () => {
    if (!shown.board) return
    const saved = await forge.state.get().catch(() => null)
    const views = { ...(saved?.state?.views ?? {}), [shown.board]: shown.view }
    forge.state.set({ state: { views } }).catch(() => {})
  }, 500)
}

function zoomAt(k, cx, cy) {
  const next = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, k))
  const { x, y, k: was } = shown.view
  shown.view = { x: cx - ((cx - x) * next) / was, y: cy - ((cy - y) * next) / was, k: next }
  applyView()
}

function zoomBy(factor) {
  zoomAt(shown.view.k * factor, viewport.clientWidth / 2, viewport.clientHeight / 2)
}

// frame shows the box (canvas coordinates) whole, at 100% at most.
function frameBox(left, top, right, bottom) {
  const pad = 48
  const w = Math.max(viewport.clientWidth, 1)
  const h = Math.max(viewport.clientHeight, 1)
  const k = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, Math.min((w - pad * 2) / (right - left), (h - pad * 2) / (bottom - top), 1)))
  shown.view = { k, x: (w - (right - left) * k) / 2 - left * k, y: (h - (bottom - top) * k) / 2 - top * k }
  applyView()
}

function fit() {
  const frames = shown.model?.frames ?? []
  if (!frames.length) return
  frameBox(
    Math.min(...frames.map((f) => f.x)),
    Math.min(...frames.map((f) => f.y)),
    Math.max(...frames.map((f) => f.x + f.width)),
    Math.max(...frames.map((f) => f.y + f.height)),
  )
}

// The canvas point under a spot of the viewport.
function toCanvas(clientX, clientY) {
  const r = viewport.getBoundingClientRect()
  const { x, y, k } = shown.view
  return { x: (clientX - r.left - x) / k, y: (clientY - r.top - y) / k }
}

function frameAt(point) {
  const frames = shown.model?.frames ?? []
  for (let i = frames.length - 1; i >= 0; i--) {
    const f = frames[i]
    if (point.x >= f.x && point.x <= f.x + f.width && point.y >= f.y && point.y <= f.y + f.height) return f
  }
  return null
}

viewport.addEventListener(
  'wheel',
  (event) => {
    event.preventDefault()
    const r = viewport.getBoundingClientRect()
    if (event.ctrlKey || event.metaKey) {
      zoomAt(shown.view.k * Math.exp(-event.deltaY * 0.002), event.clientX - r.left, event.clientY - r.top)
    } else {
      shown.view = { ...shown.view, x: shown.view.x - event.deltaX, y: shown.view.y - event.deltaY }
      applyView()
    }
  },
  { passive: false },
)

let drag = null
viewport.addEventListener('pointerdown', (event) => {
  if (event.button !== 0 || event.target.closest('.pin')) return
  viewport.focus({ preventScroll: true })
  drag = { id: event.pointerId, sx: event.clientX, sy: event.clientY, x: shown.view.x, y: shown.view.y, moved: false }
  viewport.setPointerCapture(event.pointerId)
})
viewport.addEventListener('pointermove', (event) => {
  if (!drag || drag.id !== event.pointerId) return
  const dx = event.clientX - drag.sx
  const dy = event.clientY - drag.sy
  if (!drag.moved && Math.hypot(dx, dy) < 4) return
  drag.moved = true
  viewport.classList.add('dragging')
  shown.view = { ...shown.view, x: drag.x + dx, y: drag.y + dy }
  applyView()
})
const endDrag = (event) => {
  if (!drag || drag.id !== event.pointerId) return
  const { moved } = drag
  drag = null
  viewport.classList.remove('dragging')
  if (event.type === 'pointerup' && !moved && shown.pinning) {
    const point = toCanvas(event.clientX, event.clientY)
    const f = frameAt(point)
    if (f) showNote({ frame: f.id, x: Math.round(point.x - f.x), y: Math.round(point.y - f.y) })
    else forge.ui.toast({ title: 'Pin a note on a frame', description: 'Click a spot inside one of the frames.' })
  }
}
viewport.addEventListener('pointerup', endDrag)
viewport.addEventListener('pointercancel', endDrag)

viewport.addEventListener('keydown', (event) => {
  if (event.target !== viewport || event.ctrlKey || event.metaKey || event.altKey) return
  const step = event.shiftKey ? 240 : 60
  const moves = { ArrowLeft: [step, 0], ArrowRight: [-step, 0], ArrowUp: [0, step], ArrowDown: [0, -step] }
  if (moves[event.key]) {
    shown.view = { ...shown.view, x: shown.view.x + moves[event.key][0], y: shown.view.y + moves[event.key][1] }
    applyView()
  } else if (event.key === '+' || event.key === '=') zoomBy(1.25)
  else if (event.key === '-' || event.key === '_') zoomBy(0.8)
  else if (event.key === '0') fit()
  else return
  event.preventDefault()
})

$('zoom-in').addEventListener('click', () => zoomBy(1.25))
$('zoom-out').addEventListener('click', () => zoomBy(0.8))
$('fit').addEventListener('click', () => fit())

frameList.addEventListener('select', (event) => {
  const f = frameOf(event.detail.id)
  if (!f) return
  if (shown.mode === 'play') play(f.id)
  else frameBox(f.x, f.y, f.x + f.width, f.y + f.height)
})

// ---- prototype mode: one frame, live; its links go from frame to frame inside its own sandbox

function setMode(mode) {
  shown.mode = mode
  const playing = mode === 'play'
  $('mode-board').setAttribute('pressed', String(!playing))
  $('mode-play').setAttribute('pressed', String(playing))
  $('pin').hidden = playing
  $('zoom-tools').hidden = playing
  $('restart').hidden = !playing
  viewport.hidden = playing
  stage.hidden = !playing
  if (playing) {
    setPinning(false)
    hideNote()
    play(startFrame()?.id)
  } else {
    playerBox.replaceChildren()
    shown.playing = ''
  }
}

function play(id) {
  const f = frameOf(id) ?? startFrame()
  if (!f) return
  shown.playing = f.id
  frameList.current = f.id
  const frame = document.createElement('iframe')
  frame.setAttribute('sandbox', 'allow-scripts')
  frame.setAttribute('referrerpolicy', 'no-referrer')
  frame.setAttribute('allow', '')
  frame.title = `${f.title || f.id}, the prototype`
  frame.src = frameSrc(f)
  playerBox.replaceChildren(frame)
  sizePlayer()
}

function sizePlayer() {
  const f = frameOf(shown.playing)
  if (!f) return
  const pad = 24
  const k = Math.min(1, (stage.clientWidth - pad * 2) / f.width, (stage.clientHeight - pad * 2) / f.height)
  Object.assign(playerBox.style, {
    width: `${f.width}px`,
    height: `${f.height}px`,
    transform: `translate(${(stage.clientWidth - f.width * k) / 2}px, ${(stage.clientHeight - f.height * k) / 2}px) scale(${k})`,
  })
}
new ResizeObserver(() => sizePlayer()).observe(stage)

$('mode-board').addEventListener('click', () => setMode('board'))
$('mode-play').addEventListener('click', () => setMode('play'))
$('restart').addEventListener('click', () => play(startFrame()?.id))

// ---- notes

function setPinning(on) {
  shown.pinning = on
  $('pin').setAttribute('pressed', String(on))
  viewport.classList.toggle('pinning', on)
}
$('pin').addEventListener('click', () => {
  setPinning(!shown.pinning)
  if (shown.pinning) viewport.focus({ preventScroll: true })
})

noteList.addEventListener('select', (event) => {
  const c = shown.comments.find((n) => n.id === event.detail.id)
  const f = c && frameOf(c.frame)
  if (!f) return
  if (shown.mode === 'play') setMode('board')
  const x = f.x + (Number(c.x) || 0)
  const y = f.y + (Number(c.y) || 0)
  shown.view = { ...shown.view, k: Math.max(shown.view.k, 0.5) }
  shown.view = { ...shown.view, x: viewport.clientWidth / 2 - x * shown.view.k, y: viewport.clientHeight / 2 - y * shown.view.k }
  applyView()
  showNote({ id: c.id })
})

function showNote(open) {
  shown.open = open
  const c = open.id ? shown.comments.find((n) => n.id === open.id) : null
  const fresh = !c
  const index = c ? shown.comments.indexOf(c) + 1 : shown.comments.length + 1
  const f = frameOf(c ? c.frame : open.frame)
  $('note-title').textContent = fresh ? `A new note on ${f?.title ?? open.frame}` : `Note ${index} on ${f?.title ?? c.frame}`
  $('note-text').hidden = fresh
  $('note-text').textContent = c?.text ?? ''
  $('note-meta').hidden = fresh
  $('note-meta').textContent = c ? [c.by === 'ai' ? 'by the AI' : c.by === 'person' ? 'by you' : '', c.at ? new Date(c.at).toLocaleString() : '', c.done ? 'done' : 'open'].filter(Boolean).join(' · ') : ''
  $('note-answer').hidden = !c?.answer
  $('note-answer').textContent = c?.answer ?? ''
  $('note-input').hidden = !fresh
  $('note-save').hidden = !fresh
  $('note-done').hidden = fresh
  $('note-delete').hidden = fresh
  if (c) setWords($('note-done'), c.done ? 'Open it again' : 'Mark done')
  note.hidden = false
  placeNote()
  if (fresh) {
    $('note-input').value = ''
    $('note-input').focus()
  }
}

function hideNote() {
  const had = !note.hidden
  shown.open = null
  note.hidden = true
  if (had) viewport.focus({ preventScroll: true })
}

function placeNote() {
  if (note.hidden || !shown.open) return
  const c = shown.open.id ? shown.comments.find((n) => n.id === shown.open.id) : shown.open
  const f = c && frameOf(c.frame)
  if (!f) return
  const { x, y, k } = shown.view
  const side = viewport.offsetLeft
  const left = side + x + (f.x + (Number(c.x) || 0)) * k + 18
  const top = y + (f.y + (Number(c.y) || 0)) * k - 10
  note.style.left = `${Math.max(side + 8, Math.min(left, side + viewport.clientWidth - note.offsetWidth - 8))}px`
  note.style.top = `${Math.max(8, Math.min(top, main.clientHeight - note.offsetHeight - 8))}px`
}

$('note-close').addEventListener('click', hideNote)
note.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') {
    event.stopPropagation()
    hideNote()
  } else if (event.key === 'Enter' && (event.ctrlKey || event.metaKey) && !$('note-save').hidden) {
    event.preventDefault()
    saveNew()
  }
})

// changeComments reads comments.json again, changes it, and writes it back: the AI may have written it
// since the panel read it.
async function changeComments(change, done) {
  let data
  try {
    data = await readJSON('comments.json')
  } catch {
    data = null
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.comments)) data = { forge_design_comments: 1, comments: [] }
  change(data.comments)
  try {
    await forge.files.write({ folder: FOLDER, path: `${shown.board}/comments.json`, text: `${JSON.stringify(data, null, 2)}\n` })
  } catch (error) {
    toast(`${done} was not saved`, error)
    return false
  }
  shown.comments = data.comments
  drawNotes()
  return true
}

async function saveNew() {
  const text = $('note-input').value.trim()
  if (!text || !shown.open || shown.open.id) return
  const pinned = { id: `n${Date.now().toString(36)}`, frame: shown.open.frame, x: shown.open.x, y: shown.open.y, text, by: 'person', at: new Date().toISOString() }
  if (await changeComments((list) => list.push(pinned), 'The note')) {
    setPinning(false)
    showNote({ id: pinned.id })
  }
}
$('note-save').addEventListener('click', saveNew)

$('note-done').addEventListener('click', async () => {
  const id = shown.open?.id
  if (!id) return
  await changeComments((list) => {
    const c = list.find((n) => n.id === id)
    if (c) c.done = !c.done
  }, 'The change')
})

$('note-delete').addEventListener('click', async () => {
  const id = shown.open?.id
  if (!id) return
  if (await changeComments((list) => list.splice(0, list.length, ...list.filter((n) => n.id !== id)), 'The delete')) hideNote()
})

// ---- Start a run from this board: the goal names the board's files, its frames and its open notes;
// the person reads it in Start a run, changes it if they like, and sends it.

function boardGoal(board, model, comments) {
  const at = `${FOLDER}/${board}`
  const lines = [`Build the screens of the design board "${model.name || board}" (${at}).`]
  if (model.about) lines.push('', String(model.about))
  lines.push('', `Its frames are the reference, one HTML page each in ${at}/frames, in the order of the flow:`)
  for (const f of model.frames) lines.push(`- ${f.title || f.id}: ${at}/${f.file} (${f.width} × ${f.height})${f.note ? `, ${f.note}` : ''}`)
  if (model.tokens) lines.push('', `The design tokens are in ${at}/${model.tokens}: use the same values.`)
  const open = comments.filter((c) => !c.done)
  if (open.length) {
    lines.push('', 'Notes still open on the board (comments.json):')
    for (const c of open) lines.push(`- On ${frameOf(c.frame)?.title ?? c.frame}: ${String(c.text ?? '').replace(/\s+/g, ' ').slice(0, 300)}`)
  }
  lines.push('', 'Match the frames: their layout, words and states. They are pictures of the product, not code to copy.')
  let goal = lines.join('\n')
  if (goal.length > 9000) goal = `${goal.slice(0, 8990)}…`
  return goal
}

$('start-run').addEventListener('click', () => {
  if (!shown.model) return
  forge.ui.startRun({ goal: boardGoal(shown.board, shown.model, shown.comments) }).catch((error) => toast('Start a run did not open', error))
})

// ---- following the folder: a frame saved by the AI redraws, a note it marks done shows done

let changed = new Set()
let later = 0
forge.on('files.changed', ({ folder, paths }) => {
  if (folder !== FOLDER) return
  for (const p of paths ?? []) changed.add(p)
  clearTimeout(later)
  later = setTimeout(follow, 120)
})

async function follow() {
  const paths = [...changed]
  changed = new Set()
  if (paths.some((p) => !p.includes('/') || p.endsWith('/board.json') && !p.startsWith(`${shown.board}/`))) {
    await loadBoards()
    return
  }
  const mine = paths.filter((p) => p.startsWith(`${shown.board}/`)).map((p) => p.slice(shown.board.length + 1))
  if (!mine.length) return
  const stamp = Date.now().toString(36)
  if (mine.some((p) => p.endsWith('.css') || !p.startsWith('frames/') && !['board.json', 'comments.json'].includes(p))) {
    // tokens or a shared file: every frame loads it
    for (const f of shown.model?.frames ?? []) shown.versions.set(f.file, stamp)
  }
  for (const p of mine) if (p.startsWith('frames/')) shown.versions.set(p, stamp)
  if (mine.includes('board.json')) {
    await openBoard(shown.board)
    return
  }
  if (mine.includes('comments.json')) {
    await loadComments()
    drawNotes()
  }
  if (shown.model) drawFrames()
  if (shown.mode === 'play' && mine.some((p) => p.startsWith('frames/') || p.endsWith('.css'))) play(shown.playing)
  window.boardFollowed = (window.boardFollowed ?? 0) + 1
}

forge.on('project.changed', () => {
  shown.model = null
  shown.board = ''
  start()
})

async function start() {
  try {
    await forge.files.watch({ folder: FOLDER })
  } catch {
    // no project or no folder yet: loadBoards says which
  }
  await loadBoards()
  window.boardReady = true
}

$('again').addEventListener('click', () => start())
new ResizeObserver(() => placeNote()).observe(viewport)
start()
