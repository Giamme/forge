// ready.js: a movement of acts.js in a clip of a scene, for whoever asks for it by a word: how long it is, how often it is
// done, which bones it is for, and what to say of it. Also what a face does by its forms.
import { Cannot } from '../doc/edit.js'
import { find } from '../doc/scene.js'
import { add, anglesOf, mul, rounded } from '../geo/vec.js'
import { ACTS, keysOf } from './acts.js'

const ms = (n) => Math.round(n * 1000) / 1000

// performed is an act of a figure in a clip that is so long, or in a new one: { tracks, length, play, says }. how says
//   amount, speed, time, side, height, arms    see acts.js and gaits.js
//   count    how often
//   from, lasts    where in the clip it is, and how long
//   bones    only these: a region or a list
//   travel   whether it goes on over the ground instead of staying where it is
//   whole    how long the clip is, or null for a new one; busy says that others move in it already
export function performed(figure, kind, { count, from = 0, lasts, length, bones, travel = false, whole = null, busy = false, ...how }) {
  const { label, make, takes, counts } = ACTS[kind]
  const attempt = (more) => {
    try {
      return make(figure, more)
    } catch (error) {
      throw new Cannot(`${figure.root}: ${error.message}`, { cause: error })
    }
  }
  const given = Object.fromEntries(Object.entries(how).filter(([, value]) => value !== undefined))
  const idle = Object.keys({ ...given, ...(travel ? { travel } : {}) }).filter((key) => key !== 'amount' && key !== 'time' && !takes.includes(key))
  if (idle.length) throw new Cannot(`${kind} takes no ${idle.join(' and no ')}: ${takes.length ? `beside amount, count and times it takes ${takes.join(', ')}` : 'it takes only amount, count and times'}`)
  if (given.amount !== undefined && !(given.amount > 0 && given.amount <= 4)) throw new Cannot(`the amount of what a skeleton does is a part of what is usual, 0 to 4: 1 is as usual, 0.5 half of it. ${given.amount} is not`)
  let natural = attempt(given)
  if (counts && count !== undefined) {
    // So many waves are one movement with so many waves in it.
    Object.assign(given, { count })
    natural = attempt({ ...given, time: natural.length * (0.35 + (0.65 * count) / counts) })
    count = undefined
  }
  const loops = (natural.play ?? 'loop') === 'loop'
  const room = lasts ?? (whole ?? length ?? Infinity) - from
  if (!(room > 0)) throw new Cannot(`the clip ends at ${ms(whole ?? length)} s: say from before that, or a length`)
  let [act, times] = [natural, count ?? 1]
  if (loops && !counts) {
    // As often as it goes into the time there is, and just as long that it comes out even.
    if (room < Infinity) {
      times = count ?? Math.max(1, Math.round(room / natural.length))
      act = attempt({ ...given, time: room / times })
    }
  } else if (room < Infinity && (lasts !== undefined || natural.length * times > room + 1e-9)) act = attempt({ ...given, time: room / times })
  const only = bones !== undefined ? figure.chosen(bones) : busy && act.roles ? figure.chosen(act.roles[0]) : null
  const tracks = keysOf(figure, act, { from, count: travel ? 1 : times, only })
  const done = act.length * times
  const says = []
  if (travel) {
    if (!act.speed) throw new Cannot(`${label.toLowerCase()} goes nowhere: travel is for what goes`)
    if (only && !only.has(figure.root)) throw new Cannot(`to travel, ${figure.root} has to be among its bones`)
    travels(figure, tracks, act, { from, times })
  }
  if (act.speed) {
    const way = figure.scened(act.ahead ?? [0, 0, 1])
    const toward = rounded(way, 3)
    says.push(`The feet stand still on a ground that goes by at ${ms(act.speed)} m/s, ${ms(act.speed * act.length)} m each time it comes round, ${ms(act.length)} s${travel ? `: it goes ${ms(act.speed * done)} m along [${toward.join(', ')}]` : `. It stays in its place: move it along [${toward.join(', ')}] as fast as that, or say travel`}.`)
    if (act.short) says.push('Its legs are too short for longer steps: it goes slower than was asked for.')
  }
  if (act.high) says.push(`It jumps ${ms(act.high)} m high.`)
  if (act.seat !== undefined) says.push(`It sits on what is ${ms(act.seat)} m high.`)
  if (act.hit) says.push(`It strikes at ${ms(from + act.hit)} s.`)
  return { tracks, length: whole ?? length ?? ms(from + done), play: loops && !travel ? undefined : 'once', says, label, names: Object.keys(tracks) }
}

// travels has the way over the ground be in the keys of the innermost bone, and all of them as often as it is done.
function travels(figure, tracks, act, { from, times }) {
  const { root } = figure
  const own = figure.places.get(root).object.position ?? [0, 0, 0]
  const still = figure.gone([0, 0, 0])
  const step = figure.gone(mul(act.ahead ?? [0, 0, 1], act.speed * act.length)).map((n, k) => n - still[k])
  for (const [name, fields] of Object.entries(tracks)) {
    for (const [field, keys] of Object.entries(fields)) {
      if (name === root && field === 'position') continue
      if (keys.length > 1) fields[field] = Array.from({ length: times }, (_, n) => keys.slice(n ? 1 : 0).map(([time, value]) => [ms(time + n * act.length), value])).flat()
    }
  }
  const keys = tracks[root]?.position ?? [[from, own]]
  const goes = keys.length > 1 ? keys : [[from, keys[0][1]], [from + act.length, keys[0][1]]]
  tracks[root] = {
    ...tracks[root],
    position: Array.from({ length: times }, (_, n) => goes.slice(n ? 1 : 0).map(([time, value]) => [ms(time + n * act.length), rounded(add(value, mul(step, n + (time - from) / act.length)), 5)])).flat(),
  }
}

// ---- faces

const EYES = [/blink/, /eyes? ?_?clos/, /clos\w* ?_?eyes?/, /eyelids?/, /shut/]
const MOUTH = [/talk/, /jaw ?_?open/, /mouth ?_?open/, /open ?_?mouth/, /viseme.*(aa|ah)\b/, /^(aa|ah|a)$/, /mouth/, /\boh?\b/]
const pick = (forms, words) => {
  const plain = (name) => name.replace(/([a-z])([A-Z])/g, '$1 $2').toLowerCase()
  for (const word of words) {
    const found = forms.filter((name) => word.test(plain(name)))
    // Both eyes, where each has a form of its own; one form for them where there is one.
    const both = found.filter((name) => !/\b(left|right|l|r)\b/.test(plain(name).replace(/_/g, ' ')))
    if (found.length) return both.length ? both.slice(0, 1) : found.slice(0, 2)
  }
  return []
}

// Where in some seconds somebody blinks, and how wide a mouth opens for one sound after the other: as it came once and stays.
const BLINKS = [0.9, 3.7, 6.1, 6.45, 9.6, 12.2, 15.8, 18.1, 18.4, 21.5, 25.2, 27.9]
const SOUNDS = [0.75, 0.25, 0.9, 0.45, 0.15, 0.7, 1, 0.35, 0.05, 0.6, 0.85, 0.2, 0.5, 0.95, 0.3, 0.05]

export const FACES = {
  blink: { label: 'Blink', about: 'closes its eyes now and then, by a form such as "blink"' },
  talk: { label: 'Talk', about: 'moves its mouth as if it spoke, by a form such as "mouth open", or a bone called Jaw' },
}

// faced are the keys of a face: { tracks, length, says, label, names }. figure is there where the object has bones.
export function faced(scene, name, kind, { amount = 1, from = 0, lasts, length, whole = null, count }, figure) {
  const { object } = find(scene, name)
  const forms = pick(Object.keys(object.forms ?? {}), kind === 'blink' ? EYES : MOUTH)
  const jaw = kind === 'talk' && !forms.length && figure?.bones.get('jaw')
  if (!forms.length && !jaw) throw new Cannot(`${name} has no form to ${kind} with${object.forms ? `: it has ${Object.keys(object.forms).join(', ')}` : ''}. Give it one, "${kind === 'blink' ? 'blink' : 'mouth open'}", with changes that move its points there`)
  const long = lasts ?? (whole ?? length ?? 4) - from
  const keys = [[from, 0]]
  const put = (time, value) => time > keys.at(-1)[0] + 0.004 && time <= from + long + 1e-9 && keys.push([ms(time), ms(value * amount)])
  if (kind === 'blink') {
    const times = count ? Array.from({ length: count }, (_, i) => (long * (i + 0.5)) / count - 0.1) : BLINKS.filter((at) => at < long - 0.3)
    for (const at of times.length ? times : [long * 0.45]) for (const [off, much] of [[0, 0], [0.07, 1], [0.11, 1], [0.24, 0]]) put(from + at + off, much)
  } else {
    const beats = count ?? Math.max(2, Math.round(long * 5.5))
    for (let i = 0; i < beats; i++) put(from + (long * (i + 0.5)) / beats, SOUNDS[i % SOUNDS.length])
  }
  if (keys.at(-1)[0] >= from + long - 0.005) keys.pop()
  put(from + long, 0)
  const tracks = {}
  if (jaw) {
    const turn = (much) => figure.told(jaw, [Math.sin(((much * 14) / 2) * (Math.PI / 180)), 0, 0, Math.cos(((much * 14) / 2) * (Math.PI / 180))])
    tracks[jaw] = { rotation: keys.map(([time, much]) => [time, rounded(anglesOf(turn(much)), 3)]) }
  } else tracks[name] = Object.fromEntries(forms.map((form) => [`form ${form}`, keys]))
  return { tracks, length: whole ?? length ?? ms(from + long), says: [jaw ? `It opens the bone ${jaw}.` : `It goes by ${forms.length > 1 ? 'the forms' : 'the form'} ${forms.join(' and ')}.`], label: FACES[kind].label, names: Object.keys(tracks) }
}

