// tools.js: what an AI can do with a project's scripts and sounds. Each tool is in forge-extension.json under its name,
// with what it takes; here is what it does. A tool that changes a script makes one step of it, in the AI's name, which the
// person sees at once and can take back. An AI hears nothing: each answer says in words how it sounds.
import { check, sentences } from '../doc/check.js'
import { giveVoice, people, someone, understand } from '../doc/cast.js'
import { carry, insert, remove } from '../doc/edit.js'
import { FOLDER, nameOf } from '../doc/library.js'
import { cleanName, empty, lines, names, pauseAfter, saidBy, spoken, tidyText, voiceOfName } from '../doc/script.js'
import { titleOf } from '../doc/text.js'
import { MODEL } from '../engine/about.js'
import { VOICES, voiceOf } from '../engine/voices.js'
import { shown } from '../sound/job.js'
import { bare, record } from '../sound/record.js'
import { bytes, many } from '../view/words.js'
import { castSay, entrySay, itemSay, listed, mendSay, pathOf, quoted, scriptSay, soundSay } from './words.js'

const LATE = 560_000 // ms that the making of a sound may take: a call ends after 600 s
const READ = 20 // lines told of that are read out otherwise than they are written
const TIMES = 60 // lines of a sound whose times are said

const heard = (script) => lines(script).filter(({ text }) => text.trim())
const toSay = (script, item) => ({ id: item.id, who: item.who, ...spoken(script, item), pause: pauseAfter(item) })
const letters = (text) => text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()

export function toolsOf(desk, { forge, engine, crier }) {
  // here says whether the voices are on this computer.
  const here = async () => {
    const { models } = await forge.models.list()
    return models.find(({ id }) => id === MODEL) ?? {}
  }
  const must = async () => {
    const { state, size, have } = await here()
    if (state === 'ready') return
    throw new Error(
      state === 'getting' || state === 'waiting' || state === 'paused'
        ? `The voices are still arriving on this computer: ${bytes(have)} of ${bytes(size)}${state === 'paused' ? ', and the user has paused it' : ''}. Scripts can be written meanwhile.`
        : `The voices are not on this computer yet. The user gets them on Speak’s page: one key, ${bytes(size)}, once. Ask them to, and go on with the script meanwhile: that needs no voices.`,
    )
  }

  // readsOf says how lines are read out: those that sound otherwise than they are written, and the words whose sound the
  // voices had to guess.
  async function readsOf(some, words) {
    if ((await here()).state !== 'ready') return { other: [], guessed: new Map() }
    const [other, guessed] = [[], new Map()]
    for (const { n, voice, text } of some) {
      const read = await engine.reads(text, voice, { words })
      if (letters(read.text) !== letters(text)) other.push({ n, text: read.text })
      for (const word of read.guessed) guessed.set(word, [...new Set([...(guessed.get(word) ?? []), n])])
    }
    return { other, guessed }
  }
  const guessSay = (guessed, at = true) =>
    guessed.size ? `The voices had to guess ${listed([...guessed].map(([word, all]) => (at && all[0] ? `${word} (line ${listed(all, 3)})` : word)), 20)}. If one is a name or a term, tell pronounce how it sounds.` : ''

  // about is what is worth saying after a script was written: what will not be said well, and what was guessed.
  async function about(bench, script, ids = null) {
    const some = script.items.flatMap((item, i) => (item.kind === 'line' && item.text.trim() && (!ids || ids.includes(item.id)) ? [{ n: i + 1, ...spoken(script, item) }] : []))
    const mend = check(script, ids)
    const { guessed } = await readsOf(some, bench.library.words)
    return [mend.length ? `To mend for the ear:\n${mendSay(mend)}` : '', guessSay(guessed)].filter(Boolean).join('\n')
  }

  // make makes the files, with the key that stops it in the app's status bar.
  async function make(call, bench, some, how) {
    const stop = new AbortController()
    const late = setTimeout(() => stop.abort('late'), LATE)
    call.signal?.addEventListener('abort', () => stop.abort(), { once: true })
    try {
      return await shown(forge, `Making ${how.path.split('/').at(-1)}`, ({ on, signal }) => record(call.files, bench.sounds, some, { ...how, on, signal }), { stop })
    } catch (error) {
      if (error.kind !== 'cancelled') throw error
      throw new Error(stop.signal.reason === 'late' ? 'It took too long. Make it in parts: some lines at a time, or each: true.' : 'The user stopped it.', { cause: error })
    } finally {
      clearTimeout(late)
    }
  }

  const madeSay = (made, { captions }) =>
    `${made.length > 1 ? `${many(made.length, 'sound')}, ${bytes(made.reduce((n, { size }) => n + size, 0))} together:\n${made.map((one) => `- ${soundSay(one)}`).join('\n')}` : `${soundSay(made[0])}.`}${captions ? `\n${made.length > 1 ? `Each has its captions beside it, as .${captions}` : `Its captions are in ${bare(made[0].path)}.${captions}`}.` : ''}`

  // voiceSaid is the voice that a field names.
  const voiceSaid = (said, usual) => {
    if (said === undefined) return usual
    const found = voiceOf(said)
    if (found) return found
    throw new Error(`There is no voice ${said}. They are ${VOICES.map(({ name }) => name).join(', ')}.`)
  }

  // castOf makes people of a field {"Host": "Kenzie"}.
  const castOf = (said = {}) => Object.fromEntries(Object.entries(said).map(([name, voice]) => [cleanName(name), voiceSaid(voice).name]))

  // whoIs is somebody of a script, or a voice, by name.
  const whoIs = (script, said) => {
    const found = [...people(script), ...names(script)].find((name) => name.toLowerCase() === said.trim().toLowerCase())
    if (found) return found
    throw new Error(`Nobody is called ${said} in this script. It has ${castSay(script)}. Add somebody with cast: {"${said}": "${someone(script)}"}.`)
  }

  const itemAt = (items, n) => {
    if (items[n - 1]) return items[n - 1]
    throw new Error(`There is no item ${n}: the script has ${items.length}. read_script numbers them.`)
  }

  return {
    async voices(_, call) {
      const [{ state, size }, places] = [await here(), await desk.on(call, (bench) => ({ ...bench.library, where: bench.where }))]
      return [
        `Ten voices, all made up: they are nobody’s. They speak English.${state === 'ready' ? '' : ` They are not on this computer yet: the user gets them on Speak’s page, ${bytes(size)}. Scripts can be written without them.`}`,
        '',
        ...VOICES.map(({ name, about: how, accent }) => `${name}: ${how.toLowerCase()}. ${accent}.`),
        '',
        `The project has ${many(places.scripts.length, 'script')} in ${FOLDER}/ and ${many(places.sounds.length, 'sound')}. A new sound goes to ${places.where}.`,
      ].join('\n')
    },

    scripts(_, call) {
      return desk.on(call, ({ library, picked }) => {
        if (!library.scripts.length) return 'The project has no script yet. write_script makes one.'
        const sounds = new Map(library.sounds.map((one) => [one.path, one]))
        return library.scripts
          .map((entry) => {
            const { to, each } = entry.script.file
            const sound = to && !each ? sounds.get(to) : null
            const said = !to ? ', no sound yet' : each ? `, its sounds are in ${bare(to)}/` : !sound ? `, its sound ${to} is not there` : `, its sound is ${to}${sound.modified < entry.modified ? ', older than the script' : ''}`
            return entrySay(entry, `${said}${entry.path === picked?.script ? '. The user has it open' : ''}`)
          })
          .join('\n')
      })
    },

    read_script({ script: which, from }, call) {
      return desk.on(call, async (bench) => {
        const { path, script } = await bench.doc(bench.script(which))
        return scriptSay(path, script, { from })
      })
    },

    write_script({ name, text, cast, script: which }, call) {
      return desk.on(call, async (bench) => {
        const people = castOf(cast)
        const was = which === undefined ? null : await bench.doc(bench.script(which))
        const { script, came } = understand(text, { cast: { ...was?.script.cast, ...people } })
        if (!heard(script).length) throw new Error('Nothing in it is spoken. Write what is said, a paragraph for each line.')
        // The text may say its name itself, as the first heading of a file does.
        script.title = (name ?? (script.title || (was?.script.title ?? titleOf(heard(script)[0].text)))).trim()
        let path
        if (was) {
          ;({ path } = was)
          const file = was.script.file
          await was.change(`Write ${script.title} anew`, (now) => void Object.assign(now, script, { file, extra: was.script.extra }), { by: bench.by })
        } else {
          path = await bench.library.make(bench.steps, { ...empty(), ...script }, bench.by)
        }
        await bench.library.load()
        const doc = await bench.doc({ path })
        const more = [came.length ? `New here: ${came.map((one) => `${one}, with ${voiceOfName(doc.script, one).name}’s voice`).join('; ')}. cast gives others.` : '', await about(bench, doc.script)].filter(Boolean)
        return [scriptSay(path, doc.script), ...(more.length ? ['', ...more] : [])].join('\n')
      })
    },

    change_script({ script: which, changes = [], cast, name, step }, call) {
      return desk.on(call, async (bench) => {
        const doc = await bench.doc(bench.script(which))
        const before = doc.script.items
        // All numbers are those that the items had before the first change.
        for (const { item, was, before: to } of changes) {
          if (item > 0) {
            const one = itemAt(before, item)
            if (was !== undefined && !letters(one.text).startsWith(letters(was).slice(0, 60))) throw new Error(`Item ${item} is not that any more: nothing was changed. It is now ${itemSay(one, item)}`)
          }
          if (to !== undefined && to !== before.length + 1) itemAt(before, to)
        }
        const [touched, came] = [new Set(), []]
        const done = await doc.change(
          step ?? (changes.length === 1 && changes[0].text !== undefined ? `Rewrite line ${changes[0].item}` : `Change ${many(Math.max(1, changes.length), 'line')}`),
          (script) => {
            for (const [one, voice] of Object.entries(castOf(cast))) {
              if (people(script).includes(one)) giveVoice(script, one, voiceOf(voice))
              else script.cast[one] = voice
            }
            if (name !== undefined) script.title = name.trim()
            for (const change of changes) one(script, change)
          },
          { by: bench.by },
        )
        function one(script, { item: n, text, who, pause, delete: gone, before: to, add }) {
          const id = n > 0 ? before[n - 1].id : null
          const item = id && script.items.find((other) => other.id === id)
          if (id && !item) throw new Error(`Item ${n} was deleted by a change before this one.`)
          if (!item && [text, who, pause, gone, to].some((field) => field !== undefined)) throw new Error('Item 0 is the place before all others: it takes only add.')
          if (text !== undefined) {
            const said = item.kind === 'line' ? saidBy(script, text) : null
            item.text = tidyText(said?.text ?? text)
            if (said) item.who = said.who
          }
          if ((who !== undefined || pause !== undefined) && item.kind !== 'line') throw new Error(`Item ${n} is ${item.kind === 'part' ? 'the name of a part' : 'a note'}: nobody says it.`)
          if (who !== undefined) item.who = whoIs(script, who)
          if (pause !== undefined) item.pause = pause
          if (item) touched.add(id)
          if (add !== undefined) {
            const new_ = insert(script, id, add)
            for (const each of new_.ids) touched.add(each)
            came.push(...new_.came)
          }
          if (to !== undefined) carry(script, [id], before[to - 1]?.id ?? null)
          if (gone) remove(script, [id])
        }
        if (!done) return `Nothing is different.\n\n${scriptSay(doc.path, doc.script)}`
        await bench.library.load()
        const more = [came.length ? `New here: ${came.map((who) => `${who}, with ${voiceOfName(doc.script, who).name}’s voice`).join('; ')}.` : '', await about(bench, doc.script, [...touched])].filter(Boolean)
        return [scriptSay(doc.path, doc.script), ...(more.length ? ['', ...more] : [])].join('\n')
      })
    },

    async record({ script: which, file, lines: numbers, each = false, captions, replace }, call) {
      await must()
      const what = await desk.on(call, async (bench) => {
        const doc = await bench.doc(bench.script(which))
        const { items, title, file: own } = doc.script
        const some = numbers ? numbers.map((n) => itemAt(items, n)) : items
        const all = some.filter(({ kind, text }) => kind === 'line' && text.trim())
        if (!all.length) throw new Error('None of these is spoken.')
        const whole = !numbers
        // Some lines alone are another sound than the script's own.
        const name = whole ? title || nameOf(doc.path) : titleOf(all[0].text)
        const path = bench.place(file, { title: name, own: whole ? own.to : null, replace })
        const how = { path, each: each && all.length > 1, captions: captions ?? (whole ? own.captions : null) ?? null, title: name, voices: people(doc.script).join(', ') }
        return { bench, doc, whole, how, some: all.map((item) => toSay(doc.script, item)), numbers: all.map((item) => items.indexOf(item) + 1) }
      })
      const { bench, whole, how, some } = what
      const made = await make(call, bench, some, how)
      // The script keeps where its sound is, for the next time.
      if (whole) {
        await desk.on(call, async () => {
          const doc = await bench.doc(what.doc)
          const to = { to: how.path, ...(how.each && { each: true }), ...(how.captions && { captions: how.captions }) }
          if (JSON.stringify(doc.script.file) !== JSON.stringify(to)) await doc.change('Say where the sound goes', (script) => void (script.file = to), { by: bench.by })
        })
      }
      const { guessed } = await readsOf(some.map((one, i) => ({ ...one, n: what.numbers[i] })), bench.library.words)
      return [madeSay(made, how), how.each ? '' : timesSay(bench, some, what.numbers), guessSay(guessed)].filter(Boolean).join('\n')
    },

    async say({ text, voice, file, captions, replace }, call) {
      await must()
      const usual = voiceSaid(voice, VOICES[0])
      const { script, came } = understand(text, { who: usual.name })
      const all = heard(script)
      if (!all.length) throw new Error('There is nothing in it to say.')
      const title = titleOf(all[0].text)
      const { bench, path } = await desk.on(call, (one) => ({ bench: one, path: one.place(file, { title, replace }) }))
      const some = all.map((item) => toSay(script, item))
      const how = { path, captions: captions ?? null, title, voices: people(script).join(', ') }
      const made = await make(call, bench, some, how)
      const { other, guessed } = await readsOf(some.map((one, i) => ({ ...one, n: i + 1 })), bench.library.words)
      return [
        madeSay(made, how),
        `Said by ${castSay(script)}.${came.length ? ' Keep a dialogue as a script, with write_script: then each line can be changed.' : ''}`,
        other.length ? `Read out as ${listed(other.slice(0, 3).map((one) => quoted(one.text, 300)), 3)}` : '',
        guessSay(guessed, false),
      ]
        .filter(Boolean)
        .join('\n')
    },

    check({ script: which, lines: numbers }, call) {
      return desk.on(call, async (bench) => {
        const { path, script } = await bench.doc(bench.script(which))
        const ids = numbers?.map((n) => itemAt(script.items, n).id) ?? null
        const some = script.items.flatMap((item, i) => (item.kind === 'line' && item.text.trim() && (!ids || ids.includes(item.id)) ? [{ n: i + 1, ...spoken(script, item) }] : []))
        const [mend, { other, guessed }] = [check(script, ids), await readsOf(some, bench.library.words)]
        const ready = (await here()).state === 'ready'
        const words = some.reduce((n, { text }) => n + text.split(/\s+/).length, 0)
        const long = some.flatMap(({ text }) => sentences(text)).length
        return [
          `${pathOf(path)}: ${many(some.length, 'line')}, ${many(long, 'sentence')}, ${words} words${long ? `, ${Math.round(words / long)} to a sentence` : ''}.`,
          mend.length ? `To mend for the ear:\n${mendSay(mend)}` : 'Nothing in it is hard to follow by ear.',
          guessSay(guessed),
          other.length ? `Read out otherwise than written:\n${other.slice(0, READ).map(({ n, text }) => `- line ${n}: ${quoted(text, 400)}`).join('\n')}${other.length > READ ? `\n- and ${other.length - READ} more` : ''}` : '',
          ready ? '' : 'The voices are not on this computer yet, so what they would guess is not said here.',
        ]
          .filter(Boolean)
          .join('\n')
      })
    },

    pronounce({ words }, call) {
      return desk.on(call, async (bench) => {
        const { library, steps, by } = bench
        const changes = Object.fromEntries(Object.entries(words ?? {}).map(([word, said]) => [word.trim(), said?.trim() || null]).filter(([word, said]) => word && (said ?? library.words[word] ?? null) !== (said === null ? null : library.words[word])))
        if (Object.keys(changes).length) await library.sayAll(steps, changes, by)
        const all = Object.entries(library.words)
        if (!all.length) return 'Every word is said as it is written: the project has no way of its own yet.'
        const { guessed } = await readsOf(Object.values(changes).filter(Boolean).map((text) => ({ n: 0, voice: VOICES[0].id, text })), {})
        return [`How this project says its words, in every script and sound from now on:`, ...all.map(([word, said]) => `- ${word}: ${said}`), guessed.size ? `Of what you wrote, ${listed([...guessed.keys()])} is guessed again: use plain English words or syllables, such as “cube control”.` : ''].filter(Boolean).join('\n')
      })
    },

    selection(_, call) {
      return desk.on(call, async (bench) => {
        const { picked } = bench
        if (picked?.reading) return `The user has ${picked.reading} read aloud to them.`
        const entry = picked?.script && bench.library.scripts.find(({ path }) => path === picked.script)
        if (!entry) return 'The user has no script open.'
        const { path, script } = await bench.doc(entry)
        const some = (picked.items ?? []).filter((n) => script.items[n - 1])
        return some.length ? `The user has ${pathOf(path)} open, with this ${picked.at ? 'under their hands' : 'picked'}:\n${some.map((n) => itemSay(script.items[n - 1], n)).join('\n')}` : `The user has ${pathOf(path)} open, with nothing picked.\n\n${scriptSay(path, script)}`
      })
    },

    async tell({ text, voice }, call) {
      const how = await crier.cry('ai', text, { voice: voice === undefined ? undefined : voiceSaid(voice).id })
      if (how === 'said') return 'The user hears it now.'
      if (how === 'later') return 'The user is listening to something. They hear it after that.'
      await forge.ui.toast({ title: quoted(text, 200).slice(1, -1), description: call.by || 'An AI' }).catch(() => {}) // read-only, or no window
      return {
        off: 'It was shown, not said: the user has not switched on “An AI has something to tell you”, on Speak’s page Announcements. Do not ask them to, unless they want to hear you.',
        away: 'It was shown, not said: the voices are not on this computer yet.',
        still: 'It was shown, not said: the browser lets nothing be heard before the user has clicked in the app once.',
        wrong: 'It was shown, not said: the voices did not work.',
      }[how]
    },

    show({ script: which, file }, call) {
      return desk.on(call, async (bench) => {
        const context = file === undefined ? { script: bench.script(which).path } : { file: bench.inside(file) }
        await call.ui.open({ panel: 'speak', context })
        return file === undefined ? 'The user has a key in the app that opens it in Speak.' : 'The user has a key in the app that opens it in Speak, where one key reads it aloud.'
      })
    },

    delete({ script: which, sound }, call) {
      return desk.on(call, async (bench) => {
        if ((which === undefined) === (sound === undefined)) throw new Error('Say one: script, or sound.')
        if (which !== undefined) {
          const { path, title } = bench.script(which)
          await bench.steps.run({ title: `Delete ${title}`, by: bench.by }, (work) => work.remove(path))
          return `${pathOf(path)} is deleted. undo brings it back.`
        }
        const { path } = bench.sound(sound)
        await call.files.remove({ folder: '.', path })
        return `${path} is deleted. The app keeps what an extension deletes for a while.`
      })
    },

    undo({ steps: n = 1 }, call) {
      return desk.on(call, async ({ steps, by }) => {
        const done = []
        while (done.length < n) {
          const last = steps.undoes((step) => step.by === by)
          if (!last) break
          await steps.undo((step) => step.id === last.id)
          done.push(last)
        }
        if (!done.length) throw new Error(steps.undoes() ? 'You have no step to undo. What the user did, only they take back.' : 'There is nothing to undo.')
        return `Undone: ${done.map((step) => quoted(step.title, 80)).join(', ')}.`
      })
    },
  }

  // timesSay is when each line begins, for something that is to go with the sound.
  function timesSay(bench, some, numbers) {
    if (some.length < 2 || some.length > TIMES) return ''
    let at = 0
    const rows = some.map((line, i) => {
      const { seconds } = bench.sounds.of(line)
      const row = `- line ${numbers[i]}: ${at.toFixed(1)} to ${(at + seconds).toFixed(1)} s`
      at += seconds + line.pause
      return row
    })
    return `When each line is said:\n${rows.join('\n')}`
  }
}
