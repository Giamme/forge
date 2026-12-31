// talks.js: the tools with which an AI presents something on the map and hears what the person says to it: scenes one after
// the other, each with a view of the map, notes at its parts, a plan or a question (map/talks.js). The person goes through
// them at their own pace, and the answers wait until the AI asks for them.
import { many } from '../map/names.js'
import { answerWords, questionsOf, talkOf, TALKS, talksIn, withTalk } from '../map/talks.js'
import { cut, nameOfAI, quoted, SHOWN } from './answer.js'
import { partOf } from './ask.js'
import { whereOf } from './see.js'

const LOOKS = 800 // ms between two looks whether there is an answer
const PAIR = ['run', 'task', 'branch', 'from', 'to', 'direct', 'plan']

const wait = (ms, signal) =>
  new Promise((done) => {
    const timer = setTimeout(done, ms)
    signal?.addEventListener('abort', () => (clearTimeout(timer), done()), { once: true })
  })

export function talksFor(desks, { shown }) {
  const kept = async (call) => talksIn((await call.store.get(TALKS)).value)

  return {
    present: ({ title, about, scenes, ...asked }, call) =>
      desks.at(call, async (desk, project) => {
        // What all of it compares goes for each scene that names no versions of its own.
        const all = Object.fromEntries(PAIR.filter((name) => asked[name] !== undefined).map((name) => [name, asked[name]]))
        const made = []
        for (const [i, { title: name, text, pins = [], ask, ...view }] of scenes.entries()) {
          try {
            const own = PAIR.some((key) => view[key] !== undefined) || view.past ? view : { ...all, ...view }
            const { where, atlas } = await whereOf(desk, project, call, own)
            const at = pins.map((pin) => ({ at: partOf(atlas, pin.at), text: pin.text }))
            made.push({ title: name, text, where, pins: at, ask })
          } catch (error) {
            throw Object.assign(new Error(`Scene ${i + 1}${name ? `, ${quoted(name)}` : ''}: ${error.message}`), { kind: error.kind })
          }
        }
        const by = nameOfAI(call)
        const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
        const talk = talkOf({ id, title, about, by, when: Date.now(), system: !!desk.system, scenes: made })
        await call.store.update(TALKS, (value) => withTalk(value, talk))
        const where = { talk: id, ...(desk.system && { system: true }) }
        const there = await shown(call, { project: project.id, by, title: `presents ${quoted(title)}`, where }, SHOWN)
        if (!there) await call.ui.open({ panel: 'map', context: where })
        const asks = questionsOf(talk).length
        return `${quoted(title)} is ready (${id}), ${many(talk.scenes.length, 'scene')}. ${there ? 'It is on the user’s map now, or behind a key there while they are at something else.' : 'The map is not open: the user has a key in the app that opens it there.'}${asks ? ` It asks ${many(asks, 'question')}: answers waits for what the user says. Do not go on as if they had agreed.` : ''}`
      }),

    answers: async ({ id, wait: seconds = 0 }, call) => {
      const until = Date.now() + seconds * 1000
      for (;;) {
        const all = await kept(call)
        const talk = id ? all.find((one) => one.id === id) : all[0]
        if (!talk) throw new Error(id ? `There is no presentation ${id}. ${all.length ? `Kept are ${all.map((one) => `${one.id} (${one.title})`).join(', ')}.` : 'None is kept here.'}` : 'Nothing was presented in this project yet.')
        const asked = questionsOf(talk)
        const open = asked.filter(({ answer }) => !answer)
        if ((open.length || !asked.length) && !talk.done && Date.now() < until && !call.signal?.aborted) {
          await wait(LOOKS, call.signal)
          continue
        }
        const rows = asked.map(({ i, scene, answer }) => `- Scene ${i + 1}, ${scene.ask.question} ${answer ? `Answer: ${answerWords(answer)}` : 'No answer yet.'}`)
        const state = !asked.length ? (talk.done ? 'The user has gone through it.' : 'It asks nothing, and the user has not said yet that they are done.') : !open.length ? 'Every question has its answer.' : talk.done ? `The user is done, and left ${many(open.length, 'question')} open: ask in the chat if you need to know.` : `${many(open.length, 'question')} ${open.length === 1 ? 'has' : 'have'} no answer yet: ask again with wait, or go on with what does not hang on it.`
        return cut([`${quoted(talk.title)} (${talk.id}), presented by ${talk.by}.`, state, ...rows].join('\n'), 'Ask for another one.')
      }
    },
  }
}
