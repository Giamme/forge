// plan.js: the plan of a model as an AI writes and reads it (doc/plan.js): what it is to become and all that the real thing consists
// of, what of it is there by now, and the questions that find what is missing.
import * as edit from '../doc/edit.js'
import { LEVELS, LISTS, PLAN } from '../doc/plan.js'
import { entriesOf, wantsOf } from '../doc/wants.js'
import { clip, count, headOf, listed } from './words.js'

const SHORT = 6 // entries that are named in a line of the whole

// wantsIn is what a model on the desk still wants.
export const wantsIn = (bench, scene) => wantsOf(scene, bench.builder, { dotsOf: (object, made, over) => bench.coats.dots(object, made, over, scene) })

// planLine is how far a plan has come, in a line; '' without one.
export function planLine(scene) {
  const all = entriesOf(scene)
  if (!all.length) return ''
  const open = all.filter(({ done }) => !done).map(({ name }) => name)
  return `Of its plan ${all.length - open.length} of ${all.length} are there${open.length ? `; still to be made: ${listed(open, SHORT)}` : ''}.`
}

// planSay tells a plan in full, each list with what of it is there.
export function planSay(scene) {
  const { plan } = scene
  if (!plan) return []
  const all = entriesOf(scene)
  const { label, least = {} } = LEVELS[plan.level] ?? {}
  return [
    `The plan: ${label ? label.toLowerCase() : 'it does not say for what'}${plan.story ? `. ${plan.story}` : ''}${plan.goal ? ` It is to look like ${listed(plan.goal)}.` : ''}`,
    ...Object.entries(LISTS).flatMap(([list, { label: name }]) => {
      const own = all.filter((one) => one.list === list)
      const wants = least[list] ? ` (${least[list]} or more)` : ''
      if (!own.length) return wants ? [`- ${name}${wants}: none yet`] : []
      const [done, open] = [own.filter((one) => one.done), own.filter((one) => !one.done)]
      return [`- ${name}, ${own.length}${wants}: ${[done.length && `there: ${listed(done.map(({ name: one, by }) => (by.length ? `${one} (${listed(by, 3)})` : one)), 40)}`, open.length && `still to be made: ${listed(open.map(({ name: one }) => one), 40)}`].filter(Boolean).join('; ')}`]
    }),
  ] // prettier-ignore
}

// asksSay are the questions that fill a plan.
const asksSay = () => Object.values(LISTS).map(({ label, about, asks }) => `- ${label}: ${about}. ${asks}`)

export const planTools = ({ desk }) => ({
  plan({ model, ...fields }, call) {
    return desk.on(call, async (bench) => {
      const said = Object.fromEntries(Object.entries(fields).filter(([key]) => key in PLAN))
      const writes = Object.keys(said).length > 0
      const doc = await bench.doc(model, { reads: !writes })
      const done = writes ? await bench.change(doc, `Plan ${clip(Object.keys(said).join(', '), 60)}`, (scene) => edit.planned(scene, said)) : null
      const { scene } = doc
      const lines = [headOf(doc.name, scene, bench.measured(scene)), ...(writes && !done ? ['Nothing changed: the plan said so already.'] : []), ...planSay(scene)]
      if (!scene.plan) lines.push('It has no plan yet. Think of the real thing, or look at pictures of it, and answer these, each with names that the parts will have:', ...asksSay(), `level says for what it is: ${Object.entries(LEVELS).map(([key, { about }]) => `${key}, ${about}`).join('; ')}. story says what has happened to it.`)
      const wants = wantsIn(bench, scene).filter(({ kind }) => kind === 'short' || (kind === 'plan' && scene.plan))
      if (wants.length) lines.push(...wants.map(({ say }) => `- ${say}`))
      else if (scene.plan) lines.push('The plan is as full as such a thing needs. An entry counts as there when an object, a material, a layer or a text has its words in the name; where it has another name, say what it became: { "details": { "Hex bolts": ["Guard bolts"] } }.')
      return lines.join('\n')
    })
  },
})

// wantsSay tells what a model still wants, for the tools check and review.
export function wantsSay(scene, wants) {
  if (!wants.length) return []
  const { label } = LEVELS[scene.plan?.level] ?? LEVELS.game
  return [`What it still wants${scene.plan?.level ? `, ${label.toLowerCase()}` : ''}: ${count(wants.length, 'thing')}.`, ...wants.map(({ say }) => `- ${say}`)]
}
