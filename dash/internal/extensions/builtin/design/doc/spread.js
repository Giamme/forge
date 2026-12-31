// spread.js: the design system's components have copies on every board that uses it, and its tokens are named there. Those on
// the board where something is changed follow as a part of that step (refreshAll of components.js, renameToken of tokens.js).
// Those on the project's other boards follow here, once the step is written, and are no step there: whoever takes the change
// back does so where it was made, and they follow again.
import { Board, boardsOf, isShared, SHARED } from './board.js'
import { catchUp, lostIn, markupOf, release } from './components.js'
import { copiesOn, fileOf, rootOf } from './home.js'
import { outer, Page, setAttr } from './markup.js'
import { callMode } from './switching.js'
import { callAnew, rawOf, readCss, replaceToken, writeOut } from './tokens.js'

// onOthers does some work on each of the project's other boards that use the design system, as a change without a step: work
// gets a draft. from is the board that it comes from. With the name of a step it is one there, for what they could not follow back, and
// made is told of each: (board, step). It answers what copies there had no place for any more, [{title, lost}], of those boards alone
// where there is any: as lostIn lists it, or as work answers it.
export async function onOthers(bridge, from, work, step = null, made = () => {}) {
  const told = []
  const others = (await boardsOf(bridge)).filter((one) => one.uses && one.name !== from && !one.broken)
  for (const { name, title } of others) {
    const board = new Board(bridge, name)
    await board.load((path) => !path.endsWith('comments.json'))
    if (step) {
      const done = await board.change(step, 'You', work)
      if (done) made(board, done)
      continue
    }
    const draft = board.draft()
    const left = work(draft)
    const lost = Array.isArray(left) ? left : lostIn(draft)
    await board.bring(draft)
    if (lost.length) told.push({ title, lost })
  }
  return told
}

// partIn is a component of the design system by the text of its page, as home.js says it; null where there is none.
function partIn(name, text) {
  const page = text === null ? null : Page.of(text)
  const node = page && rootOf(page)
  return node ? { name, file: SHARED + fileOf(name), page, node } : null
}
const bodyOf = ({ page, node }) => outer(page.text, node)

// renamed pairs the components that went with those that came in the same step and are the same: a Map(was -> now).
function renamed(parts) {
  const [went, came] = [parts.filter(({ was, now }) => was && !now), parts.filter(({ was, now }) => !was && now)]
  return new Map(
    went.flatMap(({ name, was }) => {
      const to = came.find(({ now }) => bodyOf(now) === bodyOf(was))
      return to ? [[name, to.name]] : []
    }),
  )
}

const waits = new WeakMap() // a project's files -> what is on its way: {from, changes, run}

// spread has the copies on the other boards follow what became of components: changes is a Map(name -> {was, now}), the texts of
// their pages, null for none. What comes while it is at it goes together after that. It answers what was lost there (onOthers).
export function spread(bridge, from, changes) {
  const { files } = bridge
  if (!waits.has(files)) waits.set(files, { from: new Map(), run: Promise.resolve() })
  const its = waits.get(files)
  if (!its.from.has(from)) its.from.set(from, new Map())
  const mine = its.from.get(from)
  for (const [name, { was, now }] of changes) mine.set(name, { was: mine.has(name) ? mine.get(name).was : was, now })
  its.run = its.run.catch(() => {}).then(() => {
    const all = its.from.get(from)
    its.from.delete(from)
    return all?.size ? bringAll(bridge, from, all) : []
  })
  return its.run
}

async function bringAll(bridge, from, changes) {
  const parts = [...changes].filter(([, { was, now }]) => was !== now).map(([name, { was, now }]) => ({ name, was: partIn(name, was), now: partIn(name, now) }))
  const names = renamed(parts)
  const matters = parts.filter(({ was, now }) => was && (!now || markupOf(was) !== markupOf(now)))
  if (!matters.length) return []
  return onOthers(bridge, from, (draft) => {
    for (const { name, was, now } of matters) {
      // The copies on a board that has one of that name itself are of that one.
      const copies = draft.text(fileOf(name)) === null ? copiesOn(draft, name, (file) => !isShared(file)) : []
      if (now) catchUp(draft, copies, () => now, () => was)
      else for (const copy of copies) call(draft, copy, names.get(name))
    }
  })
}
// call has a copy be one of a component with another name, or of none.
function call(draft, { file, key }, name) {
  if (!name) return release(draft, file, key)
  const page = draft.page(file)
  return draft.edit(file, setAttr(page.text, page.node(key), 'data-component', name))
}

// ---- the names of tokens

const isOwn = (path) => !isShared(path)

// followed is what became of the names in the design system's sheet of tokens: names is a Map(was -> now) of the tokens that are
// called otherwise, gone are those that went, and modes, [{group, from, to, worn}], those that are called otherwise. A name
// that went and one that came are one token where they stand in the same place and say the same.
export function followed(was, now) {
  const [before, after] = [was, now].map((text) => readCss(text ?? ''))
  const [went, came] = [[before, after], [after, before]].map(([one, other]) => one.list.filter(({ name }) => !other.list.some((token) => token.name === name)))
  const names = new Map()
  const bare = (token, calls) => JSON.stringify(token.says.map(({ key, raw }) => [key, raw.replace(/--[\w-]+/g, (name) => calls.get(name) ?? name)]))
  const places = ({ list }, { name }) => list.findIndex((token) => token.name === name)
  for (let some = true; some; ) {
    some = false
    for (const token of went.filter(({ name }) => !names.has(name))) {
      const like = came.filter((one) => ![...names.values()].includes(one.name) && bare(one, new Map()) === bare(token, names))
      const [to] = like.sort((a, b) => Math.abs(places(after, a) - places(before, token)) - Math.abs(places(after, b) - places(before, token)))
      if (to) (names.set(token.name, to.name), (some = true))
    }
  }
  const modes = before.groups.flatMap(({ id, names: all }) => {
    const other = after.groups.find((group) => group.id === id)?.names ?? []
    const [lost, fresh] = [all.filter(({ name }) => !other.some((one) => one.name === name)), other.filter(({ name }) => !all.some((one) => one.name === name))]
    return lost.length === 1 && fresh.length === 1 && lost[0].changes === fresh[0].changes ? [{ group: id, from: lost[0].name, to: fresh[0].name, worn: lost[0].worn }] : []
  })
  return { names, gone: went.filter(({ name }) => !names.has(name)), modes }
}

// spreadTokens has the other boards call the design system's tokens and their modes as it does by now. One that went leaves its
// value where they used it. What a board says of a token itself goes along, or stays.
export async function spreadTokens(bridge, from, was, now) {
  if (was === null || now === null) return
  const { names, gone, modes } = followed(was, now)
  if (!names.size && !gone.length && !modes.length) return
  const values = readCss(was)
  await onOthers(bridge, from, (draft) => {
    const own = new Set(draft.board.tokenSheets.filter(({ system }) => !system).flatMap(({ text }) => readCss(text).list.map(({ name }) => name)))
    // Where the board has a token of its own by the new name, that is another one: what it used says itself then.
    const isTaken = (name) => own.has(names.get(name)) && !own.has(name)
    for (const token of [...gone, ...[...names.keys()].filter(isTaken).map((name) => values.list.find((one) => one.name === name))]) if (!own.has(token.name)) writeOut(draft, token.name, rawOf(token), isOwn)
    callAnew(draft, new Map([...names].filter(([name]) => !isTaken(name))), isOwn)
    for (const { group, from: called, to, worn } of modes) callMode(draft, group, called, to, worn, isOwn)
  })
}

// replaceOnOthers has the other boards use a token of the design system in the place of another one. Nothing in the design system
// says that this was done, so that they could follow it back: each has it as a step of its own.
export const replaceOnOthers = (bridge, from, name, to, title, made) => onOthers(bridge, from, (draft) => replaceToken(draft, name, to, isOwn), title, made)
