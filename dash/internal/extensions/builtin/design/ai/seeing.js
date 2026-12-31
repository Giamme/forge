// seeing.js: what an AI gets to see: frames and elements as pictures it can read, all frames at a glance, a component or a frame in
// every way that it can be, and one picture beside another, with what is not the same in words.
import { contentHeight } from '../doc/box.js'
import { addFrame, setHeight, spotFor } from '../doc/edit.js'
import { isHome } from '../doc/framing.js'
import { isPlain } from '../doc/guise.js'
import { componentOf, nameIn, rootOf } from '../doc/home.js'
import { libraryOf, meant, pathIn, PICTURE } from '../doc/library.js'
import { ABOUT } from '../doc/landing.js'
import { on, pageOf, pagesOf, sectionOf } from '../doc/leaves.js'
import { backTo, doneOf } from '../doc/past.js'
import { bringBack } from '../doc/versions.js'
import { sheetOf, wantedSize } from '../doc/sizes.js'
import { guisesOf } from '../doc/variants.js'
import { inside } from '../doc/markup.js'
import { hasDark } from '../view/check.js'
import { SAYS } from '../view/states.js'
import { against, measured, whereOf } from './against.js'
import { apartOf, boardShots, frameShot, lightBlob, loadPicture, planOf, sayScale, sheetShot, tableShot } from './look.js'
import { pageNamed, putInSection, spotIn } from './areas.js'
import { VERSION, versionOf } from './history.js'
import { said, sizeSay, tell } from './told.js'
import { guiseSay, wantedGuise } from './variants.js'
import { boxOf, count, quoted } from './words.js'
import { statesPage } from './states.js'

const PICTURES = 7 // of one answer: the app takes eight parts, and one is the words
const MANY = 24 // variants of a component in one picture
const STATES = ['hover', 'focus', 'active', 'disabled']
const SHEETS = 'States' // the section that has the sheets of all states
const FEW = 2 // frames that a change which is only tried shows

export function seeing(desk, { picture }) {
  const partOf = async (canvas) => picture(await lightBlob(canvas))
  const sayPart = ({ y, height }) => `y ${Math.round(y)} to ${Math.round(y + height)}`

  // A change that is only tried comes with pictures of the frames that it is about.
  desk.seen = async (sheet, { frames }) => {
    const parts = []
    for (const id of frames.slice(0, FEW)) {
      const one = sheet.board.frame(id) ?? (/^component:/.test(id) ? sheet.frame(id) : null)
      if (!one || !sheet.board.page(one.file)) continue
      const view = await sheet.draw(one)
      const canvas = await frameShot(view, { key: nameIn(one.file) ? (rootOf(view.page)?.key ?? null) : null, scale: 1 }).catch(() => null) // nothing of it shows
      if (canvas) parts.push(await partOf(canvas))
    }
    return parts
  }

  // whole shows a frame to be read: in slices where one picture would be too small, as many as there is room for.
  async function whole(view, one, { scale, room, area }) {
    const part = area ? { x: area.x ?? 0, y: area.y ?? 0, width: Math.min(area.width ?? view.width, view.width - (area.x ?? 0)), height: Math.min(area.height ?? view.height, Math.max(1, view.height - (area.y ?? 0))) } : { x: 0, y: 0, width: view.width, height: view.height }
    if (part.width < 1 || part.height < 1) throw new Error(`That area is outside of ${one.id}, which is ${view.width}×${view.height}.`)
    const { scale: at, slices } = planOf(part.width, part.height, scale)
    const shown = slices.slice(0, room)
    const parts = []
    for (const slice of shown) parts.push(await partOf(await frameShot(view, { area: { ...part, y: part.y + slice.y, height: slice.height }, scale: at })))
    const about = `${one.id}${area ? `, ${part.width}×${part.height} at ${part.x},${part.y}` : `, ${view.width}×${view.height}`}`
    const cut = slices.length > 1 ? `, in ${slices.length} slices from the top: ${shown.map((slice) => sayPart({ ...slice, y: part.y + slice.y })).join('; ')}` : ''
    const rest = slices.slice(room)
    return { parts, says: `${about}${cut}, at ${sayScale(at)} dots a pixel.${rest.length ? ` Not shown for lack of room: from y ${Math.round(part.y + rest[0].y)}. look with area {"y": ${Math.round(part.y + rest[0].y)}} goes on there.` : ''}${scale && at < scale ? ` More than that is too large for one picture: element, or area {x, y, width, height}, shows a part closer.` : ''}` }
  }

  async function overviewOf(sheet, { scheme, page: title }) {
    const { board } = sheet
    const there = pageNamed(board, title)
    if (!board.frames.length) return 'The board has no frames yet: add_frame makes one.'
    const pages = pagesOf(board)
    const frames = on(board, board.frames, there?.id)
    if (!frames.length) return `The page ${quoted(there.title)} has no frames yet.`
    const { sheets, left } = await boardShots(groupsOf({ data: board.data, frames }), (one) => sheet.draw(one, { scheme }), (one) => `${one.id}, ${one.width}×${one.height}`, { dark: scheme === 'dark', most: PICTURES })
    const text = said(`The board ${board.name}${there ? `, its page ${quoted(there.title)}` : ''}, ${count(frames.length, 'frame')}, ${scheme}, small, each by its id${sheets.length > 1 ? `, in ${sheets.length} pictures` : ''}. A frame with … goes on below. look with frames shows some of them to be read.`, left.length ? `Not shown: ${left.map(({ id }) => id).join(', ')}.` : '', pages.length > 1 ? `Its pages are ${pages.map((one) => quoted(one.title)).join(', ')}: page looks at another.` : '')
    return { content: [text, ...(await Promise.all(sheets.map(({ canvas }) => partOf(canvas))))] }
  }

  // variantsShown is a component as it is and as each of its variants, side by side in one picture.
  async function variantsShown(sheet, one, all, { scheme, modes, state, scale }) {
    const shots = []
    const hidden = []
    for (const guise of [null, ...all.slice(0, MANY - 1)]) {
      const canvas = await wayShot(sheet, one, { scheme, modes, guise, state, scale })
      const name = guise ? guiseSay(guise) : 'as it is'
      if (canvas) shots.push({ name: `${name}, ${canvas.box.width}×${canvas.box.height}`, canvas: canvas.canvas })
      else hidden.push(name)
    }
    if (!shots.length) throw new Error('It cannot be seen: it is hidden, or has no size.')
    const canvas = sheetShot(shots, { dark: scheme === 'dark' })
    const left = all.length - MANY + 1
    const says = [
      `${one.id} as it is and as ${all.length > 1 ? 'each of its variants' : 'its variant'}, ${scheme}${state ? `, ${state}` : ''}: ${shots.map(({ name }) => name).join('; ')}.`,
      hidden.length ? `Not to be seen: ${hidden.join('; ')}.` : '',
      left > 0 ? `${left} more are not shown: say one in variant.` : '',
      `The picture is ${canvas.width}×${canvas.height}; variant shows one alone, and matrix all of them in each state.`,
    ]
    return { content: [says.filter(Boolean).join(' '), await partOf(canvas)] }
  }

  // wayShot is a component in one way that it can be, {canvas, box}, or null where that cannot be seen.
  async function wayShot(sheet, one, { scheme = 'light', modes, guise = null, state = null, scale }) {
    const view = await sheet.draw(one, { scheme, modes, guise })
    const { key } = rootOf(view.page)
    const box = view.box(key)
    if (!box?.width || !box.height) return null
    return seenIn(view, key, state, async () => ({ canvas: await frameShot(view, { key, scale }), box: { width: Math.round(box.width), height: Math.round(box.height) } }), { all: true })
  }

  return {
    look(input, call) {
      const { board, frame, frames, page, element, elements, area, scheme = 'light', modes, state, scale, variant } = input
      return desk.on(call, board, async (sheet) => {
        const names = frames ?? (frame === undefined ? [] : [frame])
        const selectors = elements ?? (element === undefined ? [] : [element])
        if (!names.length) {
          if (selectors.length) throw new Error('Say which frame the element is in.')
          return overviewOf(sheet, { scheme, page })
        }
        const things = names.flatMap((name) => (selectors.length ? selectors.map((selector) => ({ name, selector })) : [{ name, selector: null }]))
        const [says, parts] = [[], []]
        for (const [i, { name, selector }] of things.entries()) {
          const room = Math.max(1, Math.floor((PICTURES - parts.length) / (things.length - i)))
          if (parts.length >= PICTURES) {
            says.push(`Not shown, for an answer has ${PICTURES} pictures at most: ${things.slice(i).map((one) => [one.name, one.selector].filter(Boolean).join(' ')).join(', ')}.`)
            break
          }
          const one = sheet.frame(name)
          const own = nameIn(one.file)
          if (variant !== undefined && !own) throw new Error('A variant is of a component: look at component:<name>, or at a copy that is one.')
          const all = own && variant === undefined && !selector && !area ? guisesOf(sheet.board, own) : []
          if (all.length) {
            const { content: [text, ...shown] } = await variantsShown(sheet, one, all, { scheme, modes, state, scale })
            says.push(text)
            parts.push(...shown)
            continue
          }
          const guise = variant === undefined ? null : wantedGuise(sheet.board, own, variant)
          const view = await sheet.draw(one, { scheme, modes, guise })
          // A component is shown, and not the page it stands on.
          const key = selector ? sheet.key(view, one, selector) : own && !area ? (rootOf(view.page)?.key ?? null) : null
          if (state && !key) throw new Error('A state is of an element: say which.')
          const as = `${isPlain(guise) ? '' : `, as ${guiseSay(guise)}`}, ${scheme}${state ? `, ${state}` : ''}`
          if (key) {
            const canvas = await seenIn(view, key, state, () => frameShot(view, { key, scale }), { all: !selector })
            says.push(`${selector ? `${selector} in ` : ''}${one.id}, ${boxOf(view, key)}${as}. The picture is ${canvas.width}×${canvas.height}.`)
            parts.push(await partOf(canvas))
            continue
          }
          const got = await whole(view, one, { scale, room, area })
          says.push(said(`${got.says.replace(/, at ([\d.]+) dots/, `${as}, at $1 dots`)} ${sizeSay(sheet, view, one)}`.trim()))
          parts.push(...got.parts)
        }
        return { content: [says.join('\n'), ...parts] }
      })
    },

    matrix({ board, frame, variants, states, sizes, schemes, modes, put = false, title }, call) {
      return desk.on(call, board, async (sheet) => {
        const one = sheet.frame(frame)
        const own = nameIn(one.file)
        const lights = schemes ?? (hasDark(sheet.board) ? ['light', 'dark'] : ['light'])
        if (!own) return sizesShown(sheet, one, { sizes, lights, modes, put, title })
        if (sizes) throw new Error('A component is as large as what it stands in: sizes are for frames.')
        const guises = variants?.length ? variants.map((said) => wantedGuise(sheet.board, own, said)) : [null, ...guisesOf(sheet.board, own)]
        const seen = states ?? STATES.filter((state) => state !== 'disabled' || componentOf(sheet.board, own).node.tag === 'button')
        if (put) return putStates(sheet, own, guises, seen, title)
        const [parts, says] = [[], []]
        for (const scheme of lights) {
          const rows = guises.slice(0, MANY).map((guise) => (isPlain(guise) ? 'as it is' : guiseSay(guise)))
          const cells = []
          for (const guise of guises.slice(0, MANY)) {
            const row = []
            for (const state of [null, ...seen]) row.push((await wayShot(sheet, one, { scheme, modes, guise, state, scale: 2 }))?.canvas ?? null)
            cells.push(row)
          }
          const { canvas } = tableShot(rows, ['at rest', ...seen], cells, { dark: scheme === 'dark' })
          parts.push(await partOf(canvas))
          says.push(scheme)
        }
        return { content: [said(`${own} as ${count(guises.length, 'variant')} (rows) and ${seen.length ? `at rest, ${seen.map((state) => SAYS[state]).join(', ')}` : 'at rest'} (columns), ${says.join(' and then ')}.`, guises.length > MANY ? `${guises.length - MANY} more variants are not shown: say some in variants.` : '', 'put true draws them on the board, in a frame of their own.'), ...parts] }
      })
    },

    compare({ board, frame, element, step, other, picture: path, imported = false, capture, scheme = 'light' }, call) {
      return desk.on(call, board, async (sheet) => {
        const ways = [step, other, path, imported || undefined, capture].filter((one) => one !== undefined)
        if (ways.length !== 1) throw new Error('Say one thing to compare it with: step, other (a frame), picture, imported or capture.')
        const one = sheet.frame(frame)
        const read = async (at) => {
          const view = await sheet.draw(at, { scheme })
          const key = element ? sheet.key(view, at, element) : nameIn(at.file) ? (rootOf(view.page)?.key ?? null) : null
          return { view, key, is: measured(view), canvas: await frameShot(view, { key, scale: 1 }), size: key ? null : { width: view.width, height: view.height } }
        }
        const now = await read(one)
        const lines = []
        let was
        let what
        if (other !== undefined) {
          what = `the frame ${sheet.frame(other).id}`
          was = await read(sheet.frame(other))
        } else if (step !== undefined) {
          const draft = sheet.board.draft()
          what = await earlier(sheet, draft, one, step)
          sheet.board.show(draft)
          try {
            const then = sheet.board.frame(one.id) ?? one
            if (!sheet.board.page(then.file)) throw new Error(`${one.id} was not there ${what}.`)
            was = await read(then)
          } finally {
            sheet.board.show(null)
          }
        } else {
          const found = await pictureBy(sheet, call, one, { path, capture, imported, scheme, width: now.canvas.width })
          what = found.what
          was = { canvas: found.canvas }
        }
        const { canvas: before } = was
        const { canvas, share, places } = apartOf(before, now.canvas)
        const scale = now.canvas.width / (now.size?.width ?? now.canvas.width)
        const [x, y] = now.key ? [now.view.box(now.key).x, now.view.box(now.key).y] : [0, 0]
        if (was.is) lines.push(...against(was.is, now.is))
        else if (places.length) {
          await sheet.draw(one, { scheme })
          lines.push('It is another at:', ...whereOf(now.view, places.slice(0, 40).map((box) => ({ x: x + box.x / scale, y: y + box.y / scale, width: box.width / scale, height: box.height / scale }))).slice(0, 16))
        }
        if (now.size && was.size && (now.size.width !== was.size.width || now.size.height !== was.size.height)) lines.unshift(`The frame is ${was.size.width}×${was.size.height} there, and ${now.size.width}×${now.size.height} now.`)
        const head = `${element ? `${element} in ` : ''}${one.id} beside ${what}: ${share < 0.00005 ? 'they look the same' : `${share < 0.001 ? 'under 0.1' : (share * 100).toFixed(1)} % of it is another`}. The pictures: ${what}; as it is now; and what is another, in magenta.`
        const pictures = share < 0.00005 ? [] : await Promise.all([before, now.canvas, canvas].map(partOf))
        return { content: [said(pictures.length ? head : head.replace(/ The pictures.*/, ''), lines), ...pictures] }
      })
    },
  }

  // sizesShown is a frame's page at several sizes, light and dark. put has them stand on the board as frames of that page.
  async function sizesShown(sheet, one, { sizes, lights, modes, put, title }) {
    const list = (sizes ?? ['phone', 'tablet', 'laptop']).map(wantedSize)
    if (put) {
      const draft = sheet.board.draft()
      const made = []
      for (const size of list) {
        if (sheet.board.frames.some(({ file, width }) => file === one.file && width === size.width)) continue
        const { frames } = draft.data
        const id = addFrame(draft, { title: `${one.title || one.id}, ${size.title.toLowerCase()}`.slice(0, 80), width: size.width, height: size.height, x: 0, y: 0, file: one.file })
        if (size.width < one.width && !isHome(one)) await sheet.giveWay(draft, id, one)
        if (!sheetOf(size)) setHeight(draft, id, Math.max(size.height, await sheet.heightIn(draft, id)))
        const now = draft.data.frames.find((frame) => frame.id === id)
        draft.set(id, spotFor({ data: { frames } }, now, one))
        made.push(id)
      }
      if (!made.length) return 'The board has a frame of that page at each of these sizes already.'
      await sheet.commit(draft, title ?? `${one.title || one.id} at ${count(made.length, 'more size')}`, made.map((id) => ({ frame: { id } })))
      return `On the board, each a window on the same page: ${made.map((id) => sheet.frame(id)).map(({ id, width, height }) => `${id} ${width}×${height}`).join(', ')}. What had no room gave way at that width alone: look at them.`
    }
    const cells = []
    for (const scheme of lights) {
      const row = []
      for (const size of list) {
        const at = { ...one, id: `${one.id} at ${size.id}`, width: size.width, height: size.height }
        let view = await sheet.draw(at, { scheme, modes })
        if (!sheetOf(size)) view = await sheet.draw({ ...at, height: Math.min(size.width * 2.4, Math.max(size.height, contentHeight(view))) }, { scheme, modes })
        row.push(await frameShot(view, { scale: Math.min(1, 700 / size.width) }))
      }
      cells.push(row)
    }
    const { canvas } = tableShot(lights.length > 1 ? lights : [''], list.map(({ id, width }) => `${id}, ${width}`), cells)
    return { content: [`The page of ${one.id} at ${list.map(({ id }) => id).join(', ')}${lights.length > 1 ? ', in the light and in the dark' : `, ${lights[0]}`}, as it stands: nothing has given way. put true makes frames of these sizes, where it does.`, await partOf(canvas)] }
  }

  // putStates draws a component on the board in every way that it can be, in a frame of its own, or draws that one anew.
  async function putStates(sheet, own, guises, states, title) {
    const draft = sheet.board.draft()
    const words = `${own}, states`
    const there = sheet.board.frames.find((frame) => frame.title === words && !nameIn(frame.file))
    const html = statesPage(sheet.board, own, guises, states)
    const { frames } = draft.data
    const id = there?.id ?? addFrame(draft, { title: words, width: Math.max(480, 200 + (states.length + 1) * 200), height: 200, x: 0, y: 0, html, note: `Every variant and state of ${own}, drawn from its rules. matrix with put draws it anew when they change.` })
    if (there) draft.write(there.file, html)
    setHeight(draft, id, Math.max(120, await sheet.heightIn(draft, id)))
    const now = draft.data.frames.find((frame) => frame.id === id)
    if (!there) {
      draft.set(id, spotIn({ data: { ...draft.data, frames } }, SHEETS, pageOf(draft, now)))
      putInSection(draft, SHEETS, [id])
    }
    const done = await sheet.commit(draft, title ?? `Show every state of ${own}`, [{ frame: { id } }])
    if (!done) return `The frame ${id} shows them as they are already.`
    const one = sheet.frame(id)
    return said(`The frame ${id} shows ${own} as ${count(guises.length, 'variant')}${states.length ? `, each at rest and ${states.join(', ')}` : ''}: ${one.width}×${one.height} at ${one.x},${one.y}. The copies follow ${own}; how it looks in a state is copied from its rules, so draw it anew after you change those.`, await tell(sheet, one, [], done))
  }
}

// seenIn has an element be in a state while work looks at it. Of a component, so are the things in it that a person presses.
async function seenIn(view, key, state, work, { all = false } = {}) {
  const keys = [key, ...(all ? view.find('button, a[href], input, select, textarea, summary, [tabindex]').filter((one) => one !== key && inside(view.page.node(one), view.page.node(key))) : [])]
  const turn = (on) => {
    for (const one of keys) {
      const el = view.el(one)
      if (state !== 'disabled') view.pretend(one, on ? state : null)
      else if (el && 'disabled' in el) {
        el.toggleAttribute('disabled', on)
        view.said.delete(el)
      }
    }
  }
  if (!state) return work()
  turn(true)
  try {
    return await work()
  } finally {
    turn(false)
  }
}

// groupsOf are the frames of a board as they stand, row by row: [name, frames].
function groupsOf(board) {
  const rows = []
  for (const frame of board.frames.toSorted((a, b) => a.y - b.y || a.x - b.x)) {
    const row = rows.find(({ at }) => frame.y < at.y + at.height / 2)
    if (row) row.list.push(frame)
    else rows.push({ at: frame, list: [frame] })
  }
  // A row that stands in one section goes by its title.
  const titleOf = ([first, ...others]) => {
    const section = sectionOf(board, first)
    return section && others.every((one) => sectionOf(board, one)?.id === section.id) ? section.title : ''
  }
  return rows.map(({ list }) => [titleOf(list), list.toSorted((a, b) => a.x - b.x)])
}

// earlier has a draft say what a board did at some moment, and answers how that is called.
async function earlier(sheet, draft, one, step) {
  const { board } = sheet
  if (VERSION.test(step)) {
    const version = await versionOf(board, step)
    bringBack(draft, version)
    return `the version “${version.title}”`
  }
  const done = doneOf(board)
  const at = step === 'mine' ? done.findLastIndex(({ by }) => by === sheet.by) : done.findIndex(({ id }) => id === step)
  if (at < 0) throw new Error(step === 'mine' ? 'You have made no step on this board yet.' : `There is no step ${step}: history lists them.`)
  const lost = backTo(draft, at + 1)
  if (lost.includes(one.file)) throw new Error(`${one.file} was written by somebody else at the same place since: it cannot be read back.`)
  return `the board after “${done[at].title}”`
}

// pictureBy is a picture to compare a frame with, as wide as that: of the project, of the board, or one that was taken of a running
// app (design/captures).
async function pictureBy(sheet, call, one, { path, capture, imported, scheme, width }) {
  const { board } = sheet
  if (imported) {
    // Its picture is kept beside the page when a screen of the app is brought in.
    const about = JSON.parse((await board.readAside(ABOUT)) ?? '{}')
    const kept = about.frames?.[one.id]?.picture
    if (!kept) throw new Error(`${one.id} did not come from an app, or its picture was not kept.`)
    return { what: 'the app, as it was brought in', canvas: await loadPicture(board.address(kept), width) }
  }
  if (capture !== undefined) {
    const { address, what } = await capturedOf(sheet, call, one, capture, scheme)
    return { what, canvas: await loadPicture(address, width) }
  }
  if (board.assets.some((asset) => asset.path === path)) return { what: path, canvas: await loadPicture(board.address(path), width) }
  const inside = pathIn(path, sheet.project.root)
  const found = inside && PICTURE.test(inside) ? meant(await libraryOf(call), inside) : []
  if (found.length !== 1) throw new Error(found.length ? `${path} may be ${found.map((file) => file.path).join(', ')}: say which one.` : `There is no picture ${path} in the project. One that the user sent with a message is not a file of it: ask them to drop it on the canvas, and name it from there.`)
  return { what: found[0].path, canvas: await loadPicture(`${found[0].href}?v=${found[0].modified}`, width) }
}

const CAPTURES = 'design/captures'
async function capturedOf(sheet, call, one, name, scheme) {
  const [folder, screen] = String(name).split('/')
  const { text } = await call.files.read({ folder: CAPTURES, path: `${folder}/capture.json` }).catch(() => ({}))
  if (!text) throw new Error(`There is no capture ${folder}. take_screens takes one of a running app, once the user confirms it.`)
  const { screens = [], from } = JSON.parse(text)
  const at = screen ? screens.find(({ id, route }) => id === screen || route === `/${screen}`) : screens.length === 1 ? screens[0] : screens.find(({ id }) => id === one.id)
  if (!at) throw new Error(`Say which screen of ${folder}, as ${folder}/<screen>: ${screens.map(({ id }) => id).join(', ')}.`)
  const views = at.views.filter((view) => view.picture)
  const view = views.toSorted((a, b) => (a.scheme !== scheme) - (b.scheme !== scheme) || Math.abs(a.width - one.width) - Math.abs(b.width - one.width))[0]
  if (!view) throw new Error(`${folder}/${at.id} has no picture.`)
  return { what: `${from ?? folder}${at.route ?? ''}, ${view.width} wide, ${view.scheme}`, address: `${sheet.board.root}${[CAPTURES, folder, view.picture].join('/').split('/').map(encodeURIComponent).join('/')}` }
}
