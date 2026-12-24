// menu.js: what the app's menu offers for pictures: those that were drawn here, those of the project, those that a run
// changed, and a file that goes into a page.
import { tagOf } from './files.js'
import { canLighten } from './wall.js'
import { many } from './words.js'

// pictureMenu is for one picture or for all that are picked. on has what the page does: copy, save, keep, lighter, use, placed.
export function pictureMenu(studio, items, on) {
  const { locked, files, project, engine } = studio
  const [item] = items
  const one = items.length === 1
  const made = items.every((each) => each.drawing)
  const count = many(items.length, 'picture')
  if (item.change) {
    const { path } = item.change
    return [
      { title: 'Open', icon: 'maximize', run: () => studio.open(item.key) },
      files?.find(path) && { title: 'Open the project’s own', icon: 'image', run: () => studio.open(path) },
      null,
      { title: 'Copy the path', icon: 'link', run: () => studio.attempt(() => studio.bridge.ui.copy({ text: path }).then(() => studio.say('Copied', path))) },
    ]
  }
  if (made) {
    const starred = items.every(({ picture }) => picture.star)
    return [
      one && { title: 'Open', icon: 'maximize', run: () => studio.open(item.key) },
      { title: starred ? 'Take the star away' : 'Star', icon: 'star', keys: 'S', disabled: locked, run: () => studio.star(items) },
      files && { title: one ? `Keep in ${project.name}…` : `Keep ${count} in ${project.name}…`, icon: 'folder-input', keys: 'K', disabled: locked, run: () => on.keep(items) },
      null,
      one && { title: 'Change the words', icon: 'pencil', disabled: locked, run: () => on.use(item) },
      one && { title: 'Same words again', icon: 'rotate-cw', disabled: locked || !engine, run: () => studio.attempt(() => studio.again(item)) },
      one && { title: 'Same words, four more', icon: 'copy-plus', disabled: locked || !engine, run: () => studio.attempt(() => studio.again(item, 4)) },
      one && null,
      one && { title: 'Copy the picture', icon: 'copy', keys: 'Ctrl C', run: () => on.copy(item) },
      one && { title: 'Copy the words', icon: 'text-cursor', run: () => studio.attempt(() => studio.bridge.ui.copy({ text: item.drawing.words })) },
      one && { title: 'Save on this computer', icon: 'download', run: () => on.save(item) },
      null,
      { title: one ? 'Delete' : `Delete ${count}`, icon: 'trash', keys: 'Delete', danger: true, disabled: locked, run: () => studio.remove(items) },
    ]
  }
  const light = items.filter(canLighten)
  return [
    one && { title: 'Open', icon: 'maximize', run: () => studio.open(item.key) },
    { title: one ? 'Make lighter…' : `Make ${many(light.length, 'picture')} lighter…`, icon: 'feather', disabled: locked || !light.length, run: () => on.lighter(light) },
    one && { title: 'Use it in a page', icon: 'file-image', items: placedMenu(studio, item.key, item) },
    one && { title: 'Copy the picture', icon: 'copy', keys: 'Ctrl C', run: () => on.copy(item) },
    null,
    { title: one ? 'Delete' : `Delete ${count}`, icon: 'trash', keys: 'Delete', danger: true, disabled: locked, run: () => studio.remove(items) },
  ]
}

// placedMenu is for a file of the project: how a page names it, and to have it put in one.
export function placedMenu(studio, path, { width, height, drawing }) {
  const { bridge } = studio
  const file = studio.files.find(path) ?? { width, height }
  const alt = drawing?.words ?? ''
  const copy = (text) => () => studio.attempt(async () => {
    await bridge.ui.copy({ text })
    studio.say('Copied', text)
  })
  return [
    { title: 'Copy the path', icon: 'link', run: copy(path) },
    { title: 'Copy as HTML', icon: 'code', run: copy(tagOf({ path, width: file.width, height: file.height, alt })) },
    { title: 'Copy as Markdown', icon: 'file-text', run: copy(`![${alt.replace(/[[\]]/g, '')}](${encodeURI(path)})`) },
    null,
    { title: 'Have it put in a page…', icon: 'sparkles', disabled: studio.locked, run: () => studio.attempt(() => bridge.chat.open({ chat: 'director', text: `Put ${path} in the page where it belongs, with words for those who cannot see it.` })) },
  ]
}
