// The document of this app: the project's notes/ folder, one Markdown file per note. The page and the
// background page (the AI's tools) both change it through here, so what a person does and what an AI does
// is told, shown and undone in the same way.

export const FOLDER = 'notes'

// nameOf turns what a person or an AI calls a note into its name, which is its file's without the .md.
export function nameOf(text) {
  const name = String(text)
    .replace(/\.md$/i, '')
    .replace(/[^\p{L}\p{N} ._-]+/gu, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^[. ]+/, '')
    .slice(0, 80)
    .trim()
  if (!name) throw new Error('a note needs a name, such as "Release plan"')
  return name
}

// aboutRun names the note about a run of forge: by its goal's first line, which is what people know it by.
export function aboutRun({ run, goal }) {
  const title = goal.split('\n')[0]
  return nameOf(/[\p{L}\p{N}]/u.test(title) ? title : `Run ${run}`)
}

// notes is the document as a bridge reaches it: forge in a page, the call in a tool's handler, which works
// in the project the AI is in.
export function notes({ files }) {
  const at = (name) => ({ folder: FOLDER, path: `${nameOf(name)}.md` })

  // read is a note's text, or null when there is no such note.
  async function read(name) {
    try {
      return (await files.read(at(name))).text ?? ''
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  // put gives a note its text, or takes it away with null, into the extension's trash. It answers the text that was there,
  // also when somebody else wrote it a moment ago: update looks again then.
  async function put(name, text) {
    let before = null
    if (text === null) {
      before = await read(name)
      if (before !== null) await files.remove(at(name))
    } else await files.update(at(name), (there = null) => ((before = there), text))
    return before
  }

  return {
    read,

    // list is every note, the one changed last first.
    async list() {
      const { entries } = await files.list({ folder: FOLDER })
      return entries
        .filter((entry) => !entry.dir && entry.path.endsWith('.md'))
        .map(({ path, size, modified }) => ({ name: path.slice(0, -3), size, modified }))
        .sort((a, b) => b.modified - a.modified)
    },

    // change gives notes new texts ({name: text}, null to delete one) and answers what it did as plain
    // data, so another page can be told of it: each note's text before and after.
    async change(title, texts) {
      const done = []
      for (const [name, after] of Object.entries(texts)) {
        const before = await put(name, after)
        if (before !== after) done.push({ name: nameOf(name), before, after })
      }
      return { title, notes: done }
    },

    // go takes a change back (to 'before') or does it again (to 'after').
    async go(change, to) {
      for (const note of change.notes) await put(note.name, note[to])
    },
  }
}
