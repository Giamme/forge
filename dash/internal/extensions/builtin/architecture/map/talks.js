// talks.js: what an AI, or a person, presents on the map: a few scenes one after the other, each a view of the map with
// words to it, notes pinned to parts, a plan to look at, or a question. The answers are kept with it, so that both sides
// know later what was decided and why.
import { planOf } from '../read/plan.js'

export const TALKS = { key: 'talks', scope: 'project' }
const MOST = 12 // presentations that are kept
const ROOM = 800_000 // letters of all of them

const words = (value, most = 400) => (typeof value === 'string' ? value.trim().slice(0, most) : '')
const some = (value, most, make) => (Array.isArray(value) ? value.slice(0, most).map(make).filter(Boolean) : [])
const said = (one) => Object.fromEntries(Object.entries(one).filter(([, value]) => value !== undefined && value !== '' && !(Array.isArray(value) && !value.length)))

// talkOf is a presentation as it is kept: {id, title, about, by, when, system, scenes, answers, done}. A scene is {title,
// text, where, pins: [{at, text}], ask: {question, options: [{title, about}], several}}, where being what the page is
// opened for (view/wish.js). answers are by the number of the scene: {chosen: [title], text, when}.
export function talkOf(raw) {
  const { id, title, about, by, when, system, scenes, answers, done } = raw && typeof raw === 'object' ? raw : {}
  const all = some(scenes, 40, (one) => {
    if (!one || typeof one !== 'object') return null
    const question = words(one.ask?.question, 1000)
    const options = some(one.ask?.options, 12, (option) => (words(option?.title ?? option, 200) ? said({ title: words(option?.title ?? option, 200), about: words(option?.about, 600) }) : null))
    return said({
      title: words(one.title, 200),
      text: words(one.text, 8000),
      where: one.where && typeof one.where === 'object' ? one.where : undefined,
      pins: some(one.pins, 20, (pin) => (words(pin?.text, 600) && typeof pin.at === 'string' ? { at: pin.at, text: words(pin.text, 600) } : null)),
      ask: question ? said({ question, options, several: one.ask.several === true || undefined }) : undefined,
    })
  })
  if (!all.length || !words(id, 80)) return null
  const known = answers && typeof answers === 'object' ? Object.fromEntries(Object.entries(answers).filter(([i, one]) => all[i]?.ask && one && typeof one === 'object').map(([i, one]) => [i, { chosen: some(one.chosen, 12, (value) => words(value, 200)), text: words(one.text, 4000), when: Number(one.when) || 0 }])) : {}
  return { ...said({ id: words(id, 80), title: words(title, 200) || 'Untitled', about: words(about, 2000), by: words(by, 80) || 'Somebody', when: Number(when) || 0, system: system === true || undefined }), scenes: all, answers: known, done: done === true }
}

// talksIn are those the store has, the latest first.
export const talksIn = (value) => some(value?.list, MOST, talkOf)
// withTalk puts one among them, first; the oldest go where they are too many.
export function withTalk(value, talk) {
  const list = [talk, ...talksIn(value).filter(({ id }) => id !== talk.id)].slice(0, MOST)
  while (list.length > 1 && JSON.stringify(list).length > ROOM) list.pop()
  return { list }
}

// questionsOf are the scenes that ask something: [{i, scene, answer}], answer null while there is none.
export const questionsOf = ({ scenes, answers }) => scenes.flatMap((scene, i) => (scene.ask ? [{ i, scene, answer: answers[i] ?? null }] : []))
export const openIn = (talk) => (talk.done ? 0 : questionsOf(talk).filter(({ answer }) => !answer).length)

// answerWords says what was answered, for an AI and for a document.
export function answerWords({ chosen, text }) {
  return [chosen.join('; '), text && (chosen.length ? `and wrote: ${text}` : text)].filter(Boolean).join(', ') || 'nothing chosen'
}

// paperOf is a presentation as a document in Markdown, with the answers: what was decided stays with the project.
export function paperOf({ title, about, by, when, scenes, answers }) {
  const out = [`# ${title}`, '', `Presented by ${by}${when ? ` on ${new Date(when).toISOString().slice(0, 10)}` : ''} on the architecture map.`, ...(about ? ['', about] : [])]
  scenes.forEach((scene, i) => {
    out.push('', `## ${i + 1}. ${scene.title ?? 'On the map'}`)
    if (scene.text) out.push('', scene.text)
    if (scene.pins) out.push('', ...scene.pins.map(({ at, text }) => `- \`${at || '.'}\`: ${text}`))
    const plan = planOf(scene.where?.compare?.plan)
    if (plan) out.push('', ...planWords(plan).map((line) => `- ${line}`))
    if (scene.ask) out.push('', `**${scene.ask.question}**`, '', ...(scene.ask.options ?? []).map((one) => `- [${answers[i]?.chosen.includes(one.title) ? 'x' : ' '}] ${one.title}${one.about ? `: ${one.about}` : ''}`), ...(answers[i]?.text ? ['', `> ${answers[i].text.replaceAll('\n', '\n> ')}`] : answers[i] ? [] : ['', 'Not answered.']))
  })
  return `${out.join('\n')}\n`
}

// planWords says a plan in lines.
export const planWords = ({ add, remove, move, link, unlink }) => [
  ...add.map(({ path, about }) => `New: \`${path}\`${about ? `, ${about}` : ''}`),
  ...remove.map((path) => `Gone: \`${path}\``),
  ...move.map(({ from, to }) => `Moved: \`${from}\` to \`${to}\``),
  ...link.map(({ from, to }) => `\`${from}\` uses \`${to}\``),
  ...unlink.map(({ from, to }) => `\`${from}\` no longer uses \`${to}\``),
]
