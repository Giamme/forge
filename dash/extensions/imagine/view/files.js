// files.js: what the page does with the files that were made of pictures: they go into the project, beside what is there
// or in its place, each time as one step.
import { fileName, free } from '../library/names.js'
import { folderOf, nameOf } from '../pictures/project.js'
import { bytes, many } from './words.js'

const BY = { by: 'You' }
const NAMED = 12 // files that a question to the Art director names, at most
const bare = (path) => path.replace(/\.[^./]+$/, '')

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
  await files.write(pieces, { ...BY, title: pieces.length > 1 ? `Keep ${pieces.length} pictures` : `Keep ${nameOf(pieces[0].path)}` })
  for (const { item, path } of pieces) await studio.bell.ask('kept', { ref: item.key, project: project.id, path })
  await Promise.all([studio.reload(true), studio.reload(false)])
  studio.say(pieces.length > 1 ? `${many(pieces.length, 'picture')} are in ${project.name}` : `It is in ${project.name}`, pieces.length > 1 ? `${folder || 'The project’s own folder'}` : pieces[0].path)
  return pieces.map(({ path }) => path)
}

// lighten writes lighter files of the project's pictures: in their place, or beside them. One that would gain nothing stays
// as it is. It answers the paths of what was written, and has the pages changed that name a file which has another name
// now, when the person wants that.
export async function lighten(studio, making, { replace }) {
  const { files, bridge } = studio
  const done = (await making.ended()).filter(({ item, file }) => !replace || file.size < item.size)
  if (!done.length) throw new Error('None of them would get lighter this way.')
  const taken = new Set(files.files.map(({ path }) => path.toLowerCase()))
  const pieces = done.map(({ item, file }) => {
    const wanted = `${bare(item.key)}.${making.how.kind}`
    const path = replace && wanted.toLowerCase() === item.key.toLowerCase() ? item.key : free(wanted, (one) => taken.has(one.toLowerCase()))
    taken.add(path.toLowerCase())
    return { path, file, ...(replace && { old: item.key }) }
  })
  await files.write(pieces, { ...BY, title: pieces.length > 1 ? `Make ${pieces.length} pictures lighter` : `Make ${nameOf(done[0].item.key)} lighter` })
  await studio.reload(false)
  const spared = done.reduce((sum, { item, file }) => sum + item.size - file.size, 0)
  if (replace) studio.say(`${bytes(spared)} less to load`, pieces.length > 1 ? `${many(pieces.length, 'picture')} are lighter now.` : `${nameOf(pieces[0].path)} is lighter now.`)
  else studio.say(pieces.length > 1 ? `${many(pieces.length, 'lighter picture')} written` : `${nameOf(pieces[0].path)} is there`, `In ${folderOf(pieces[0].path) || 'the project’s own folder'}.`)
  const moved = pieces.filter(({ path, old }) => old && old !== path)
  if (moved.length) await renamed(bridge, moved)
  return pieces.map(({ path }) => path)
}

// renamed offers to have the pages changed that still name the files that went.
async function renamed(bridge, moved) {
  const [first] = moved
  const { confirmed } = await bridge.ui.confirm({
    title: moved.length > 1 ? 'They have new names' : `It is ${nameOf(first.path)} now`,
    text: `Pages that name ${moved.length > 1 ? 'the old files' : nameOf(first.old)} show nothing until they name the new ${moved.length > 1 ? 'ones' : 'one'}. The Art director can look for them and change them.`,
    confirm: 'Ask the Art director',
  })
  if (!confirmed) return
  const list = moved.slice(0, NAMED).map(({ old, path }) => `- ${old} is ${path} now`)
  if (moved.length > NAMED) list.push(`- and ${moved.length - NAMED} more, each with the new ending`)
  await bridge.chat.open({ chat: 'director', text: `These pictures were made lighter and have new names:\n${list.join('\n')}\nChange every place in the project that names an old one.` })
}

// tagOf is a picture as a page names it: an <img> with its size, so that nothing jumps while it loads.
export function tagOf({ path, width, height, alt = '' }) {
  const words = alt.replaceAll('&', '&amp;').replaceAll('"', '&quot;')
  return `<img src="${path}"${width ? ` width="${width}" height="${height}"` : ''} alt="${words}">`
}
