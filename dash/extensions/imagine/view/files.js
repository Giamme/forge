// files.js: what the page does with the files that were made of pictures: they go into the project, beside what is there
// or in its place, each time as one step. Imagine writes pictures only: what goes on in the project's pages is for a run.
import { fileName, free, made } from '../library/names.js'
import { gains } from '../pictures/fit.js'
import { folderOf, nameOf } from '../pictures/project.js'
import { bytes, many } from './words.js'

const BY = { by: 'You' }
const NAMED = 12 // files that the goal of a run names one by one, at most

// keep writes the files of pictures that were drawn here, and has the library note where they are now. names are those they
// get, without an ending; the words of each picture make one otherwise. It answers their paths.
export async function keep(studio, making, { names = [] } = {}) {
  const { files, project } = studio
  const done = await making.ended()
  const taken = new Set(files.files.map(({ path }) => path.toLowerCase()))
  const folder = files.goes
  const pieces = done.map(({ item, file }, i) => {
    const name = (names[i] ?? fileName(item.drawing.words)).replace(/^[./]+/, '').replace(/\.(webp|jpe?g|png)$/i, '')
    const path = free(`${folder ? `${folder}/` : ''}${name}.${making.how.kind}`, (one) => taken.has(one.toLowerCase()))
    taken.add(path.toLowerCase())
    return { item, path, file }
  })
  await files.write(pieces, { ...BY, title: () => (pieces.length > 1 ? `Keep ${pieces.length} pictures` : `Keep ${nameOf(pieces[0].path)}`) })
  for (const { item, path } of pieces) await studio.background.ask('kept', { ref: item.key, project: project.id, path })
  await Promise.all([studio.reload(true), studio.reload(false)])
  studio.say(pieces.length > 1 ? `${many(pieces.length, 'picture')} are in ${project.name}` : `It is in ${project.name}`, pieces.length > 1 ? `${folder || 'The project’s own folder'}` : pieces[0].path)
  return pieces.map(({ path }) => path)
}

// lighten writes lighter files of the project's pictures: in their place, or beside them. Of several, those that would gain
// little stay as they are. The picture that was open shows as it is now before anything is asked, for an undo goes by what is
// open. It answers the paths of what was written, and offers a run for the pages that name a file which has another name now.
export async function lighten(studio, making, { replace }) {
  const { files, bridge, one } = studio
  const all = await making.ended()
  const done = all.filter(({ item, file }) => !replace || (all.length > 1 ? gains(file.size, item.size) : file.size < item.size))
  if (!done.length) throw new Error('None of them would get lighter this way.')
  const taken = new Set(files.files.map(({ path }) => path.toLowerCase()))
  const pieces = done.map(({ item, file, width }) => {
    const path = made(item.key, { kind: making.how.kind, width, was: item.width, instead: replace }, (one) => taken.has(one.toLowerCase()))
    taken.add(path.toLowerCase())
    return { path, file, ...(replace && { old: item.key }) }
  })
  await files.write(pieces, { ...BY, title: pieces.length > 1 ? `Make ${pieces.length} pictures lighter` : `Make ${nameOf(done[0].item.key)} lighter` })
  await studio.reload(false)
  const open = pieces[done.findIndex(({ item }) => item.key === one)]
  if (open) studio.open(open.path)
  const spared = done.reduce((sum, { item, file }) => sum + item.size - file.size, 0)
  if (replace) studio.say(`${bytes(spared)} less to load`, pieces.length > 1 ? `${many(pieces.length, 'picture')} are lighter now.` : `${nameOf(pieces[0].path)} is lighter now.`)
  else studio.say(pieces.length > 1 ? `${many(pieces.length, 'lighter picture')} written` : `${nameOf(pieces[0].path)} is there`, `In ${folderOf(pieces[0].path) || 'the project’s own folder'}.`)
  const moved = pieces.filter(({ path, old }) => old && old !== path)
  if (moved.length) await renamed(bridge, moved)
  return pieces.map(({ path }) => path)
}

// back gives the project a picture as it was before a run changed it, or took it away.
export async function back(studio, one) {
  const { files, changed } = studio
  const { was } = one
  const file = await changed.file(`${one.from}:${was}`)
  await files.write([{ path: was, file, ...(files.find(was) && { old: was }) }], { ...BY, title: `Put ${nameOf(was)} back` })
  await studio.reload(false)
  studio.say(`${nameOf(was)} is back as it was`, 'Undo takes that back.')
}

// renamed offers a run that changes the pages which still name the files that went.
async function renamed(bridge, moved) {
  const [first] = moved
  const { confirmed } = await bridge.ui.confirm({
    title: moved.length > 1 ? 'They have new names' : `It is ${nameOf(first.path)} now`,
    text: `Pages that name ${moved.length > 1 ? 'the old files' : nameOf(first.old)} show nothing until they name the new ${moved.length > 1 ? 'ones' : 'one'}. A run can look for them and change them: its goal is written, for you to send.`,
    confirm: 'Start a run',
  })
  if (!confirmed) return
  const list = moved.slice(0, NAMED).map(({ old, path }) => `- ${old} is ${path} now`)
  const more = moved.slice(NAMED)
  if (more.length) list.push(`- and ${more.length} more, each with the new ending, in ${[...new Set(more.map(({ path }) => `${folderOf(path) || '.'}/`))].slice(0, NAMED).join(', ')}`)
  await bridge.ui.start_run({ goal: `Change every place that names a picture by its old name\n\nThese were made lighter and have a new ending:\n${list.join('\n')}` })
}

// toPage is the goal of a run that puts a picture into a page.
export const toPage = ({ path, width, height, alt = '' }) =>
  `Put the picture ${path} into the page where it belongs\n\n${alt ? `It shows this: ${alt}\n\n` : ''}Give it its width and height${width ? ` (${width} × ${height})` : ''}, so that nothing jumps while it loads, and words for those who cannot see it.`

// tagOf is a picture as a page names it: an <img> with its size, so that nothing jumps while it loads.
export function tagOf({ path, width, height, alt = '' }) {
  const words = alt.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  return `<img src="${path}"${width ? ` width="${width}" height="${height}"` : ''} alt="${words}">`
}
