// menu.js: what the app's own menu offers at a line, at a script and at a sound.
import { block, people, sayBy, someone } from '../doc/cast.js'
import { itemOf, speaker } from '../doc/edit.js'
import { line, other, PAUSE, tidyText } from '../doc/script.js'

const PAUSES = [
  ['None', 0],
  [`${PAUSE} s, as usual`, null],
  ['0.8 s', 0.8],
  ['1.5 s', 1.5],
  ['3 s', 3],
  ['5 s', 5],
]

export function pauseMenu(studio, ids) {
  const now = itemOf(studio.script, ids.at(-1))?.pause
  return PAUSES.map(([title, pause]) => ({
    title,
    checked: now === pause,
    run: () =>
      studio.edit('Change the silence', (script) => {
        for (const id of ids) if (itemOf(script, id).kind === 'line') itemOf(script, id).pause = pause
      }),
  }))
}

// lineMenu is for some lines of the open script. on: {page, another(word), save(ids)}
export function lineMenu(studio, ids, word, { page, another, save }) {
  const { script, readOnly, model } = studio
  const items = ids.map((id) => itemOf(script, id))
  const [first] = items
  const some = items.filter(({ kind }) => kind === 'line')
  const [whole, one] = [ids.length > 1, ids[0]]
  const add = (title, make) => ({
    title,
    run: () =>
      studio.edit(title === 'Line' ? 'Add a line' : `Add a ${title.toLowerCase()}`, (now) => {
        const i = now.items.findIndex(({ id }) => id === ids.at(-1))
        const fresh = make(now, i + 1)
        now.items.splice(i + 1, 0, fresh)
        return { id: fresh.id, at: 0 }
      }),
  })
  const by = (who) => ({ title: who(script), checked: some.every((item) => item.who === who(script)), run: () => studio.edit('Change who speaks', (now) => sayBy(now, some.map(({ id }) => id), who(now))) })
  return [
    model.ready && { title: 'Play from here', icon: 'play', keys: 'Ctrl Enter', run: () => studio.play(one) },
    model.ready && some.length === 1 && { title: 'Play only this', run: () => studio.play(one, { only: true }) },
    model.ready && null,
    some.length && { title: 'Said by', icon: 'users', disabled: readOnly, items: [...people(script).map((name) => by(() => name)), null, { title: 'Somebody else', run: () => studio.edit('Change who speaks', (now) => sayBy(now, whole ? some.map(({ id }) => id) : block(now, one), someone(now))) }] },
    some.length && { title: 'Silence after it', icon: 'timer', disabled: readOnly, items: pauseMenu(studio, some.map(({ id }) => id)) },
    word && { title: `Say “${word.length > 24 ? `${word.slice(0, 23)}…` : word}” another way`, icon: 'book-a', disabled: studio.locked, run: () => another(word) },
    null,
    { title: 'Add below', icon: 'plus', disabled: readOnly, items: [add('Line', (now, i) => line('', speaker(now, i))), add('Part', () => other('part', '')), add('Note', () => other('note', ''))] },
    { title: 'Move up', icon: 'arrow-up', keys: 'Alt ↑', disabled: readOnly || first === script.items[0], run: () => page.shift(ids, -1) },
    { title: 'Move down', icon: 'arrow-down', keys: 'Alt ↓', disabled: readOnly || items.at(-1) === script.items.at(-1), run: () => page.shift(ids, 1) },
    null,
    { title: 'Copy', icon: 'copy', keys: 'Ctrl C', run: () => studio.bridge.ui.copy({ text: items.map(({ text }) => tidyText(text)).join('\n\n') }) },
    model.ready && some.length && { title: whole ? 'Save these as sounds' : 'Save this as a sound', icon: 'download', disabled: readOnly, run: () => save(some.map(({ id }) => id)) },
    null,
    { title: 'Delete', icon: 'trash', keys: 'Delete', danger: true, disabled: readOnly, run: () => page.remove(ids) },
  ]
}

// scriptMenu is for one of the project's scripts.
export function scriptMenu(studio, entry, { rename }) {
  const { path } = entry
  return [
    { title: 'Open', icon: 'file-text', run: () => studio.open(path) },
    { title: 'Rename', icon: 'pencil', disabled: studio.locked, run: () => rename(path) },
    { title: 'Duplicate', icon: 'copy-plus', disabled: studio.locked, run: () => studio.copy(entry) },
    { title: 'Copy its path', icon: 'copy', run: () => studio.bridge.ui.copy({ text: `voice/${path}` }) },
    null,
    { title: 'Delete', icon: 'trash', danger: true, disabled: studio.locked, run: () => studio.remove(entry) },
  ]
}

export function docMenu(studio, { path }, { listen }) {
  return [
    { title: 'Listen', icon: 'book-open', run: () => listen(path) },
    { title: 'Make it a script', icon: 'file-plus', disabled: studio.locked, run: async () => (await studio.read(path)) && studio.keep() },
    { title: 'Copy its path', icon: 'copy', run: () => studio.bridge.ui.copy({ text: path }) },
  ]
}

const MADE = /\.(ogg|wav)$/i // what may be deleted from here

export function soundMenu(studio, sound, { hear }) {
  return [
    { title: studio.tape.id === sound.path ? 'Stop' : 'Play', icon: studio.tape.id === sound.path ? 'pause' : 'play', run: () => hear(sound) },
    { title: 'Copy its path', icon: 'copy', run: () => studio.bridge.ui.copy({ text: sound.path }) },
    {
      title: 'Save a copy',
      icon: 'download',
      run: async () => {
        const got = await fetch(sound.href)
        if (!got.ok) throw new Error(`${sound.name} is not there any more`)
        return studio.bridge.ui.save({ name: sound.name, data: await got.blob() })
      },
    },
    null,
    { title: 'Delete', icon: 'trash', danger: true, disabled: studio.locked || !MADE.test(sound.path), run: () => studio.throwAway(sound) },
  ]
}
