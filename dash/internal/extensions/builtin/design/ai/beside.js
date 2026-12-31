// beside.js: the pictures that a frame can be held against, each as wide as the frame is: a file of the project or of the board, the app as
// it was brought in or as a capture has it (design/captures), and what a run built.
import { CAPTURES } from '../doc/capture.js'
import { keyFor, matched, saysPicture } from '../doc/built.js'
import { ABOUT } from '../doc/landing.js'
import { libraryOf, meant, pathIn, PICTURE } from '../doc/library.js'
import { loadPicture, pictureIn } from './look.js'

const RUNS = 8 // that are asked, for the newest one with a picture of a frame

// pictureBy is {what, canvas}: that picture, and what it is.
export async function pictureBy(sheet, call, one, { path, capture, imported, run, scheme, width }) {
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
  if (run !== undefined) return builtBy(sheet, call, one, run, width)
  if (board.assets.some((asset) => asset.path === path)) return { what: path, canvas: await loadPicture(board.address(path), width) }
  const inside = pathIn(path, sheet.project.root)
  const found = inside && PICTURE.test(inside) ? meant(await libraryOf(call), inside) : []
  if (found.length !== 1) throw new Error(found.length ? `${path} may be ${found.map((file) => file.path).join(', ')}: say which one.` : `There is no picture ${path} in the project. One that the user sent with a message is not a file of it: ask them to drop it on the canvas, and name it from there.`)
  return { what: found[0].path, canvas: await loadPicture(`${found[0].href}?v=${found[0].modified}`, width) }
}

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

// builtBy is what a run made of a frame, by the pictures that forge took of its pages (doc/built.js). name is the run, or latest for
// the newest one that has a picture of it.
async function builtBy({ board, project }, call, one, name, width) {
  const { runs } = await call.runs.list()
  const here = runs.filter((run) => (run.repo_root ?? run.repo) === project.root).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  const asked = name === 'latest' ? here.slice(0, RUNS) : here.filter(({ key, run_id: id }) => key === name || id === name)
  if (!asked.length) throw new Error(name === 'latest' ? 'This project has no run yet.' : `This project has no run ${name}. ${here.length ? `The newest are ${here.slice(0, 5).map(({ key }) => key).join(', ')}.` : 'It has none yet.'}`)
  const chosen = (await call.store.get(keyFor(board.name)).catch(() => null))?.value?.frames ?? {}
  for (const { key } of asked) {
    const { pictures } = await call.runs.pictures({ run: key })
    const found = matched(board, [one], pictures, chosen).get(one.id)
    if (!found) continue
    const { type, data } = await call.runs.picture({ run: key, id: found.id })
    return { what: `${saysPicture(found)}, as the run ${key} built it`, canvas: await pictureIn(new Blob([data], { type }), width) }
  }
  throw new Error(`${name === 'latest' ? 'No run' : `The run ${name}`} has a picture of ${one.id}: forge takes them of the pages that a run changes, and finds the frame's by its route, which set_frame says in source.`)
}
