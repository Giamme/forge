// signs.js: what the app's own pages show of the architecture: a mark on a run that does something to it, the sections
// of a run and of a project, and which rows have an entry that leads to the map. The background page answers with these;
// each question holds the rows of one project.
import { many } from './map/names.js'

const BUDGET = 6000 // ms one question may take: what is left is told the next time it is asked

// signsOf gives the handlers for forge.pieces.handle, by the pieces' names in the manifest.
export function signsOf(desks) {
  // each asks something of every row, one after the other, as long as there is time.
  const each = (say) => (rows, call) =>
    desks.at(call, async (desk) => {
      const until = Date.now() + BUDGET
      const out = []
      for (const row of rows) out.push(await say(desk, row, () => Date.now() < until && !call.signal.aborted).catch(() => null))
      return out
    })

  // toldOf is what a run does: null when there is nothing to compare, undefined when that is not known yet. Only a
  // project somebody has looked at on the map is read for a mark.
  async function toldOf(desk, row, hasTime) {
    const pair = await desk.pairOf(row)
    if (!pair || pair.from === pair.to) return null
    return (await desk.told(pair, { known: true })) ?? (hasTime?.() && (await desk.mapped()) ? desk.told(pair) : undefined)
  }

  return {
    'run-mark': each(async (desk, row, hasTime) => signOf(await toldOf(desk, row, hasTime))),
    // In a list only what wants a look is marked.
    'runs-mark': each(async (desk, row, hasTime) => {
      const said = await toldOf(desk, row, hasTime)
      return said?.bad ? signOf(said) : null
    }),
    'run-part': each(async (desk, row) => {
      const said = await toldOf(desk, row)
      // Its page says what.
      return said === null ? null : said?.bad ? { lamp: 'red' } : {}
    }),
    // Where the mark shows, the row's menu has that one.
    'runs-entry': each(async (desk, row) => {
      const said = await toldOf(desk, row)
      return said === null || said?.bad ? null : {}
    }),
    'task-entry': each(async (desk, row) => ((await desk.taskPair(await desk.run(row.run), row.task)) ? {} : null)),
    'finding-entry': each(async (_desk, { file }) => (file ? {} : null)),
    'project-part': each(async (desk) => ((await desk.first(['HEAD'])) ? {} : null)),
  }
}

// signOf is a mark for what the desk tells of a comparison: the first of its words, red when it wants a look.
function signOf(said) {
  if (!said?.count) return null
  const [first] = said.words.split(', ')
  return { ...(said.bad && { lamp: 'red' }), text: first.length <= 24 ? first : many(said.count, 'change'), title: `Architecture: ${said.words}`.slice(0, 200) }
}
