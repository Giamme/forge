// plan.js: what a model has to have before it is done, written down before it is built: for what it is meant, what the real thing
// is like, and all that it consists of. It stands at the head of the file, so whoever goes on with the model, a person or an AI,
// sees what is still missing, and the check says so.
//
//   "plan": { "level": "game", "story": "An army's field crate, ten years in lorries", "details": { "Hex bolts": ["Guard bolts"], "Gasket": [] } }
//
// An entry of a list is done when something of its name is there: an object, a material, a layer, or words that are written on it.
// What became of it under other names stands behind it.
import { readAll } from './fields.js'

// LEVELS are what a model can be meant for. least is how many entries each list has at the least, for a thing that looks as if
// somebody had made it for a living; finest is how small the smallest things on it are, as a part of its length; pixels how many a
// texture has along its longest side; and triangles how many its light version may have.
export const LEVELS = {
  simple: { label: 'Simple', about: 'a stand-in, an icon, a toy or a low-poly look: its outline and its colours are all there is to it' },
  phone: { label: 'For a phone', about: 'seen small, on a phone or in a web page', least: { forms: 2, parts: 5, details: 7, materials: 3, marks: 2, wear: 2 }, finest: 60, pixels: 500, triangles: 2000 },
  game: { label: 'For a game', about: 'one walks up to it', least: { forms: 2, parts: 8, details: 14, materials: 4, marks: 4, wear: 4 }, finest: 120, pixels: 1000, triangles: 8000 },
  hero: { label: 'From near', about: 'held in one’s own hands, talked to, or seen in a picture of its own', least: { forms: 3, parts: 12, details: 22, materials: 5, marks: 6, wear: 6 }, finest: 250, pixels: 2000, triangles: 30_000 },
}

// LISTS are what a thing consists of, from the largest to what has happened to it. asks are the questions that find what a list
// lacks, of a machine and of a garment, and alive those of somebody or of a creature.
export const LISTS = {
  forms: { label: 'Large forms', about: 'what makes its outline', asks: 'What makes its outline from the front, from the side and from above? What breaks up each large face of it: a frame, a sunk panel, ribs, a step, a bend?', alive: 'What makes its outline: skull, ears, nose, chin, horns, neck, shoulders? What fills the planes between: cheekbones, cheeks, temples, jaw, pads of fat, hollows, cords?' },
  parts: { label: 'Parts', about: 'what is put on, set in or stands out of these', asks: 'What is put on, set in or stands out, on each of its sides, behind, on top and beneath? What does a hand take hold of, what does it stand or hang on, what opens?', alive: 'What does it have, wear or stand on: eyes, teeth, a tongue, horns, claws, rings, a collar, a base?' },
  details: { label: 'Details', about: 'what holds the parts, moves, closes or folds: screws, seams, hinges, slots, creases', asks: 'What holds each part on: screws, rivets, welds, stitches, straps? What turns or slides, and on what? Where do two sheets, boards or skins meet, and what closes the gap? What lets air, light or water through?', alive: 'Where does it fold, crease and swell, and where does a bone, a sinew or a vein show?' },
  materials: { label: 'Materials', about: 'each stuff that it is made of', asks: 'What is each part made of, and what was put on it: paint, varnish, glaze, oil? What is soft on it, what is clear, what shines?', alive: 'What of it is wet, greasy, dry or horny, and where is it so thin that light goes into it?' },
  marks: { label: 'Marks', about: 'what is written, printed, stamped or drawn on it, or grew there', asks: 'What is it called, who made it, what is its number? What warns, what explains, what shows which way is up? What did somebody add by hand?', alive: 'Which spots, moles, patterns or paint does it have?' },
  wear: { label: 'Wear', about: 'what has happened to it, where, and why', asks: 'How old is it, and where do hands, feet, the ground, rain and sun touch it? What was hit, rubbed, bent, burnt, mended? Where does dirt stay?', alive: 'What has happened to it: scars, torn ears, broken teeth or claws, dirt?' },
}

export const PLAN = {
  level: { kind: 'choice', of: null, from: Object.keys(LEVELS), about: 'for what it is meant' },
  story: { kind: 'text', of: null, most: 1000, about: 'what it is, how large, who made and uses it, and how old it is' },
  goal: { kind: 'names', of: null, most: 12, about: 'pictures of the project that show what is wanted' },
  ...Object.fromEntries(Object.entries(LISTS).map(([name, { about }]) => [name, { kind: 'entries', of: null, about }])),
}

// readPlan is a plan as somebody wrote it, or undefined where it says nothing. say(field, message) hears what is wrong in it.
export function readPlan(raw, say) {
  const plan = readAll(PLAN, raw, say)
  return Object.keys(plan).length ? plan : undefined
}

// changedPlan is a plan with other fields: what is not said stays, and null takes away. Of a list it is the same with each entry,
// { "Gasket": null }, and a list of names alone puts those to the ones that are there.
export function changedPlan(plan = {}, fields, say) {
  const next = { ...plan }
  for (const [key, value] of Object.entries(fields)) {
    if (value === undefined) continue
    if (value === null || !(key in LISTS)) {
      next[key] = value
      continue
    }
    const all = Array.isArray(value) ? Object.fromEntries(value.map((name) => [name, plan[key]?.[name] ?? []])) : value
    const gone = Object.keys(all).filter((name) => all[name] === null)
    next[key] = Object.fromEntries(Object.entries({ ...plan[key], ...all }).filter(([name]) => !gone.includes(name)))
  }
  return readPlan(Object.fromEntries(Object.entries(next).filter(([, value]) => value !== null && !(typeof value === 'object' && !Object.keys(value).length))), say)
}

// namedPlan is a plan in which what became of something has its new name.
export function namedPlan(plan, from, to) {
  if (!Object.keys(LISTS).some((list) => Object.values(plan?.[list] ?? {}).some((by) => by.includes(from)))) return plan
  const own = (entries) => Object.fromEntries(Object.entries(entries).map(([name, by]) => [name, by.map((one) => (one === from ? to : one))]))
  return Object.fromEntries(Object.entries(plan).map(([key, value]) => [key, key in LISTS ? own(value) : value]))
}

// leastOf says how many entries each list wants for the level of a plan, and shortOf how many more: { details: 4 }. Somebody or a creature,
// alive, is of one piece: it has fewer parts, and nobody put his name on it.
const OF_LIFE = { forms: 1, parts: 0.4, details: 0.6, materials: 0.75, marks: 0.25, wear: 0.25 }
export function leastOf(plan, alive = false) {
  return Object.fromEntries(Object.entries(LEVELS[plan?.level]?.least ?? {}).map(([list, many]) => [list, Math.ceil(alive ? many * OF_LIFE[list] : many)]))
}
export function shortOf(plan, alive = false) {
  return Object.fromEntries(Object.entries(leastOf(plan, alive)).flatMap(([list, many]) => {
    const more = many - Object.keys(plan[list] ?? {}).length
    return more > 0 ? [[list, more]] : []
  })) // prettier-ignore
}
