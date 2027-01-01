// writing.js: what the Writer writes with, and any other AI that wants to: the rules for a file of a change, a file, one
// requirement, a check, and a question to the person. Each tool is in forge-extension.json under its name. They write into
// openspec/changes/<name>/ and nowhere else: the specs are written by the archive, and the archive is the person's. Each
// write is a step that the page can take back.
import { Steps } from '../~kit/steps.js'
import { merge } from '../~kit/patch.js'
import { lackOf } from '../desk/stands.js'
import { cut } from '../desk/told.js'
import { clip, listed, plural, upper } from '../desk/words.js'
import { calledBy } from '../read/change.js'
import { isRefused } from '../read/check.js'
import { fits } from '../read/ways.js'
import { filled, withoutRequirement, withPurpose, withRequirement } from '../write/delta.js'
import { asIn } from '../write/lines.js'
import { isName, rulesFor, rulesIn } from '../write/paper.js'
import { changeBy, faultLines, onDesk } from './tools.js'

const ROOM = 20_000 // letters of a file that is shown again
const SEEN = 400 // files that are remembered as the Writer left them
const quoted = (names) => listed(names.map((name) => `“${name}”`))

// ---- which change, and which file of it

// openBy is the open change that is called so, letter by letter: what is written must not land in another one.
export function openBy(desk, name) {
  const found = desk.changes.get(name)
  if (found) return found
  const old = desk.past.find((one) => one.name === name)
  throw new Error(`${old ? `${name} is archived, and what was archived stays as it is.` : `There is no open change ${name}.`} The open ones: ${listed([...desk.changes.keys()]) || 'none'}. A new one begins with its ${firstFile(desk)}: give that to write, with a name such as add-gift-cards.`)
}

// firstFile is the file that a change begins with: one that waits for no other, by the way of working of the project.
const firstFile = ({ ways: [way] }) => (way.papers.find(({ after, file }) => !after.length && !file.includes('*')) ?? { file: 'proposal.md' }).file

const SAFE = /^[\p{L}\p{N}_][\p{L}\p{N}_ .-]*$/u
// fileOf is the path of a file in the folder of a change, from what an AI calls it: proposal, proposal.md, specs/orders/spec.md,
// or the whole path. Only what OpenSpec reads can be written.
function fileOf(desk, name, change, said) {
  const own = said.trim().replace(/\\/g, '/').replace(/^\.?\//, '').replace(/^(?:openspec\/)?changes\/[^/]+\//, '')
  const way = change?.way ?? desk.ways[0]
  const path = way.papers.find(({ id, file }) => id === own && !file.includes('*'))?.file ?? own
  const parts = path.split('/')
  const isSafe = parts.every((part) => SAFE.test(part) && !part.endsWith('.')) && /\.md$/i.test(path)
  // Of specs/ it reads one file for each spec.
  if (isSafe && parts[0] === 'specs' && parts.length > 2 && parts.at(-1) === 'spec.md') return specPath(desk, path).path
  const isOurs = way.papers.some(({ id, file }) => id !== 'specs' && fits(file, path)) || (parts.length === 1 && change?.texts.has(path))
  if (!isSafe || !isOurs) throw new Error(`${said} is no file of a change. In openspec/changes/${name}/ there are: ${listed(way.papers.map(fileName))}. Specs, the archive and the code are not written from here.`)
  return path
}
// fileName is what a file of a way of working is called, for an AI.
const fileName = ({ id, file }) => (id === 'specs' ? 'specs/<the spec>/spec.md' : file)

// specPath is the file of a change for a spec. A new spec has a name of small letters with dashes.
function specPath(desk, said) {
  const spec = said.trim().replace(/^(?:openspec\/)?specs\//, '').replace(/\/spec\.md$/, '')
  if (!desk.specs.has(spec) && !spec.split('/').every(isName)) throw new Error(`There is no spec ${said}, and a new one needs a name of small letters with dashes, such as discount-codes. There are: ${listed([...desk.specs.keys()]) || 'none'}.`)
  return { spec, path: `specs/${spec}/spec.md` }
}

// ---- what the Writer saw last

const seen = new Map() // the project, its talk and the file -> the text as the Writer left it
const seenKey = (project, call, path) => `${project.id} ${call.talk || call.by} ${path}`
function remember(key, text) {
  seen.delete(key)
  seen.set(key, text)
  for (const old of seen.keys()) if (seen.size > SEEN) seen.delete(old)
}

const linesIn = (text) => new Set(text.split(/\r?\n/).map((line) => line.trim()).filter(Boolean))
// joined is the text that the Writer gives a file whose text another wrote since it left it there. What that one wrote stays,
// unless the Writer's text shows that it knows of it. undefined: both wrote at the same place.
function joined(left, text, there) {
  if (left === undefined || left === there) return text
  const [before, now, own] = [linesIn(left), linesIn(there), linesIn(text)]
  const knows = [...now].every((line) => before.has(line) || own.has(line)) && [...before].every((line) => now.has(line) || !own.has(line))
  return knows ? text : merge(left, text, there)
}

// ---- what came of it

const comes = (change) => lackOf(change) || 'Nothing is lacking in it.'

// after has the desk look at what was written, and says what an AI should know of it: what OpenSpec has against the file, and
// what is still to come.
async function after(desk, name, path, call) {
  if (call.talk) await desk.writer.tie(name, call.talk)
  await desk.look()
  const change = desk.changes.get(name)
  if (!change) return ''
  const own = desk.faults(change).filter((one) => !path || one.path === path || !one.path)
  const { at, run } = desk.stand(change)
  return [
    own.length > 0 && `OpenSpec would say of it:\n${faultLines(own)}${own.some(isRefused) ? '\nMend that before you go on.' : ''}`,
    comes(change),
    run && at === 'build' && 'A run of forge builds this change now, from what it said before. Tell the person.',
  ].filter(Boolean).join('\n')
}

// ---- a requirement

const HEADING = /^\s{0,3}#{1,6}\s/m
// wrongIn says what of an AI's requirement would make the file another than it means, or ''.
function wrongIn({ name, was, text = '', scenarios = [] }) {
  if ([name, was ?? ''].some((one) => /[\n`]/.test(one))) return 'The name of a requirement is one line, with no marks in it.'
  if (HEADING.test(text.replace(/^(```|~~~)[^]*?^\1/gm, ''))) return 'The text of a requirement has no heading in it. Give each case in scenarios, with its own name, when and then.'
  const names = scenarios.map((one) => one.name)
  const twice = names.find((one, i) => names.indexOf(one) < i)
  if (twice) return `Two scenarios are called “${twice}”. Each has a name of its own: it becomes the name of a test.`
  return scenarios.some((one) => /\n/.test(one.name)) ? 'The name of a scenario is one line.' : ''
}

const trimmed = (text) => text?.trim().replace(/^#*\s*(?:Requirement|Scenario):\s*/i, '')

// meant is a requirement as an AI asked for it, with what the change says of it now and what the spec does:
// {one, own, old}. It fails where a change could not say that.
function meant(desk, change, spec, asked) {
  const now = desk.spec(spec)
  const one = { ...asked, name: trimmed(asked.name), was: trimmed(asked.was) || null, scenarios: asked.scenarios?.map((scenario) => ({ ...scenario, name: trimmed(scenario.name) })) }
  const wrong = wrongIn(one)
  if (wrong) throw new Error(wrong)
  const names = [one.name, one.was].filter(Boolean)
  const own = change.specs.find((other) => other.spec === spec)?.deltas.find(({ name, was }) => names.includes(name) || names.includes(was)) ?? null
  // Another open change may bring it: then this one has to wait for that in the archive, and may speak of it here.
  const others = [...desk.changes.values()].filter((other) => other !== change).flatMap(({ specs }) => specs.filter((other) => other.spec === spec).flatMap(({ deltas }) => deltas.filter(({ kind }) => kind === 'added' || kind === 'modified')))
  const inSpec = (name) => name && (now?.requirements.find((other) => other.name === name) ?? null)
  const old = inSpec(one.was) || inSpec(own?.was) || inSpec(one.name) || null
  const kind = one.kind ?? (own && !(own.kind === 'removed' && one.text) ? own.kind : old ? 'modified' : 'added')
  const from = old ?? others.find(({ name }) => names.includes(name)) ?? null
  if (kind === 'none') {
    if (!own) throw new Error(`The change says nothing of “${one.name}” in ${spec}.`)
    return { one: { ...one, kind }, own, old }
  }
  if (kind === 'added') {
    if (inSpec(one.name)) throw new Error(`The spec ${spec} has “${one.name}” already. Give kind modified to have it say something else.`)
    return { one: { ...one, kind, was: one.was ?? null }, own, old: null }
  }
  if (!from) throw new Error(`The spec ${spec} has no requirement “${one.was ?? one.name}”, so it cannot be ${kind}. ${now?.requirements.length ? `It has: ${quoted(now.requirements.map(({ name }) => name))}.` : 'It is a new spec: give kind added.'}`)
  const was = from.name === one.name ? null : from.name
  if (kind === 'removed') {
    const [, reason = '', migration = ''] = /^\*\*Reason\*\*:\s*([^]*?)\n\*\*Migration\*\*:\s*([^]*)$/.exec(own?.kind === 'removed' ? own.text : '') ?? []
    const why = { reason: one.reason?.trim() || reason, migration: one.migration?.trim() || migration }
    if (!why.reason || !why.migration) throw new Error('One that is removed says why (reason), and what those who rely on it do instead (migration).')
    return { one: { ...one, ...why, name: from.name, was: null, kind }, own, old: from }
  }
  if (kind === 'renamed' && !was) throw new Error('Say what it is called now in was, and its new name in name.')
  const isMore = one.text !== undefined || one.scenarios?.length || one.drop?.length
  const says = kind === 'renamed' && isMore ? 'modified' : kind
  const lost = (one.drop ?? []).filter((name) => from.scenarios.some((scenario) => scenario.name === name))
  if (lost.length) throw new Error(`The spec has ${quoted(lost)}, and OpenSpec lets no change drop a scenario that way. Change what it says, or remove the requirement and add one with another name.`)
  return { one: { ...one, kind: says, was }, own, old: from }
}

const SAID = { added: 'as new', modified: 'as changed', removed: 'as removed', renamed: 'with its new name' }

// ---- the tools

// writingOf gives the handlers, by the tools' names.
export function writingOf(desks) {
  const on = onDesk(desks)

  // written writes one file of a change as a step, or takes it away where make answers ''. make gets what the file says now,
  // null for none.
  async function written({ call, project, name, path, title, make }) {
    const at = `changes/${name}/${path}`
    const key = seenKey(project, call, at)
    const steps = await Steps.open(call, { folder: 'openspec' })
    let text = null
    const step = await steps.run({ title, by: call.by || 'An AI', join: call.talk || null }, async (work) => {
      const there = await work.read(at)
      const next = make(there, seen.get(key))
      if (next === undefined) {
        remember(key, there)
        throw new Error(`Somebody else changed ${path} since you wrote it, at the same place. What they wrote stays until you wrote it again with that in it. It says now:\n\n${cut(there, ROOM, `The rest is in openspec/${at}.`)}`)
      }
      if (next === '') {
        if (there !== null) await work.remove(at)
        return
      }
      text = asIn(there, next)
      if (there === null) await work.create(at, text)
      else if (text !== there) await work.write(at, text, there)
    })
    if (text === null) seen.delete(key)
    else remember(key, text)
    return step
  }

  return {
    rules: on(async (desk, { file, change: name }, { call }) => {
      const change = name ? changeBy(desk, name) : null
      const way = change?.way ?? desk.ways[0]
      const { context } = desk.settings
      const about = context ? `What config.yaml says of this project:\n${context}` : ''
      if (!file) {
        const papers = way.papers.map((paper) => `- ${paper.id}: ${fileName(paper)}. ${[rulesFor(paper).about, paper.after.length && `after ${listed(paper.after)}`].filter(Boolean).map((words) => `${upper(words.replace(/\.$/, ''))}.`).join(' ')}`)
        return [`A change here is a folder openspec/changes/<name>/, with a name such as add-gift-cards, and has these files, in this order:\n${papers.join('\n')}\nA run can build it once there is: ${listed(way.needs) || 'any of them'}.`, about].filter(Boolean).join('\n\n')
      }
      const paper = way.papers.find((one) => one.id === file || fits(one.file, file))
      if (!paper) throw new Error(`This project has no such file in its changes. It has: ${listed(way.papers.map(({ id }) => id))}.`)
      // The command says it for a change that is there. Before the first file of a new one, any that goes the same way will do.
      const near = change ?? [...desk.changes.values()].find((one) => one.way === way)
      const said = near && (await call.act('instructions', { paper: paper.id, change: near.name }).then(rulesIn, () => null))
      const form = !said && paper.form ? await call.files.read({ folder: 'openspec', path: `schemas/${way.name}/templates/${paper.form}` }).then(({ text }) => text, () => null) : null
      const own = said ?? { ...rulesFor(paper, form), context, rules: desk.settings.rules(paper.id) }
      return [
        `${fileName(paper)}: ${own.about || 'a file of the change'}. ${paper.id === 'specs' ? 'Write it with the tool requirement, one requirement at a time: it makes the sections, the headings and the steps.' : 'Write it with the tool write.'} What is said below of commands and of other ways to write is for agents in a terminal.`,
        own.says,
        own.rules.length > 0 && `What this project wants of it besides:\n${own.rules.map((rule) => `- ${rule}`).join('\n')}`,
        own.context && `What config.yaml says of this project:\n${own.context}`,
        own.form && `It begins as:\n${own.form.trim()}`,
      ].filter(Boolean).join('\n\n')
    }),

    write: on(async (desk, { change: name, file, text, old }, { call, project }) => {
      let change = desk.changes.get(name) ?? null
      const first = firstFile(desk)
      const path = fileOf(desk, name, change, file)
      const isNew = !change && path === first && isName(name)
      if (!change && !isNew) change = openBy(desk, path === first ? `${name} that could begin: its name has to be small letters with dashes` : name)
      if (isNew && !text.trim()) throw new Error(`A new change begins with what its ${first} says: give its text.`)
      const was = change?.texts.has(path)
      const title = !text.trim() && old === undefined ? `Take ${path} away` : was ? `Write ${path} anew` : isNew ? `Begin “${calledBy(name)}”` : `Write ${path}`
      const step = await written({
        call, project, name, path, title,
        make: (there, left) => {
          if (old === undefined) return there === null ? text.trim() && text : text.trim() ? joined(left, asIn(there, text), there) : ''
          const count = (there ?? '').split(old).length - 1
          if (count !== 1) throw new Error(`${count ? `${path} has that passage ${count} times: give more of what stands around it` : `${path} has no such passage. ${there ? `It says:\n\n${cut(there, ROOM, 'The rest is in the file.')}` : 'It is not there yet.'}`}`)
          return there.replace(old, () => text)
        },
      })
      if (isNew) await desk.writer.forget(name)
      const said = isNew ? `A new change began: openspec/changes/${name}, with its ${path}.` : !step ? `${path} says that already.` : !text.trim() && old === undefined ? `${path} is gone.` : `${path} is written.`
      return [said, await after(desk, name, path, call)].filter(Boolean).join('\n')
    }),

    requirement: on(async (desk, { change: name, spec: said, purpose, ...asked }, { call, project }) => {
      const change = openBy(desk, name)
      const { spec, path } = specPath(desk, said)
      const isNew = !desk.specs.has(spec)
      const { one, own, old } = meant(desk, change, spec, asked)
      const full = one.kind === 'none' || one.kind === 'removed' || one.kind === 'renamed' ? one : filled(one, own, old)
      const kept = one.kind === 'modified' ? full.scenarios.filter(({ raw }) => raw).map((scenario) => scenario.name) : []
      await written({
        call, project, name, path,
        title: `${{ none: 'Leave out', added: own ? 'Change' : 'Add', modified: 'Change', removed: 'Remove', renamed: 'Rename' }[one.kind]} “${clip(one.name, 60)}”`,
        make: (there) => {
          const text = one.kind === 'none' ? withoutRequirement(there ?? '', own.name) : withRequirement(there ?? '', full)
          return purpose?.trim() && isNew && text ? withPurpose(text, purpose) : text
        },
      })
      return [
        one.kind === 'none' ? `The change says nothing of “${one.name}” any more.` : `“${one.name}” is in ${path}, ${SAID[one.kind]}${one.was ? `: it was “${one.was}”` : ''}.${kept.length ? ` It keeps ${kept.length === 1 ? 'the scenario' : 'the scenarios'} ${quoted(kept)} as ${kept.length === 1 ? 'it was' : 'they were'}.` : ''}`,
        purpose?.trim() && !isNew && `${spec} has a purpose already, and OpenSpec does not read another one from a change.`,
        isNew && one.kind !== 'none' && !purpose?.trim() && !change.specs.some((other) => other.spec === spec && other.purpose) && `${spec} is a new spec: say in purpose what it is for, in one or two sentences.`,
        await after(desk, name, path, call),
      ].filter(Boolean).join('\n')
    }),

    check: on(async (desk, { change: name }) => {
      const change = changeBy(desk, name)
      await desk.ask(change)
      const faults = desk.faults(change)
      const { missing } = desk.command
      const trouble = desk.command.of(change.name, desk.stampOf(change))?.trouble
      const who = missing ? 'By the rules of OpenSpec as this page knows them, for the openspec command is not on this computer, ' : trouble ? `OpenSpec itself could not say (${trouble}). By its rules ` : ''
      return [
        faults.length ? `${who || 'OpenSpec says: '}${plural(faults.filter(isRefused).length, 'thing')} to mend, ${plural(faults.filter((one) => !isRefused(one)).length, 'hint')}.\n${faultLines(faults)}` : `${upper(`${who}nothing is wrong with it.`)}`,
        comes(change),
      ].join('\n')
    }),

    ask: on(async (desk, { change: name, questions }, { call }) => {
      if (!call.talk) throw new Error('Questions with answers to press show in the chat of the OpenSpec page, and this is not one of its talks. Ask the person in your own words.')
      const change = name ? openBy(desk, name).name : desk.writer.changeOf(call.talk)
      if (change) await desk.writer.tie(change, call.talk)
      await desk.writer.ask({ talk: call.talk, change, questions: questions.map(({ question, about = '', spec = '', options }) => ({ question: question.trim(), about: about.trim(), spec: spec.trim(), options: options.map((option) => ({ title: option.title.trim(), about: option.about?.trim() ?? '' })) })) })
      return `The person has ${questions.length === 1 ? 'the question' : 'the questions'} before them now, with the answers to press, and can say something else too. What they say comes as their next message. End your turn here, with one short sentence at most.`
    }),
  }
}
