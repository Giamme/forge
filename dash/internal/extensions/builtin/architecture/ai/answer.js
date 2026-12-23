// answer.js: what the answers to an AI have in common: how long one may be, who is told to have asked, and what the page
// has to be opened for so that the person sees what is meant.
import { noteKey } from '../map/told.js'

const MOST = 60_000 // characters of one answer
export const SHOWN = 500 // ms the open page has to say that it shows what it was asked to

// cut ends an answer where it gets too long, and says how to ask for the rest.
export const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)
export const quoted = (text) => `"${text}"`

// compares says whether two versions are asked for by name.
export const compares = ({ run, task, branch, from, to }) => !!(run || task || branch || from || to)

// nameOfAI is who calls, as the map and its history name it. A shell only says that it is one.
export const nameOfAI = ({ by }) => (!by || by.startsWith('forge dash') ? 'An AI in a terminal' : by)

// placeFor is a comparison as the page opens it: a run by its key, else the two versions. Its key says whether it is the
// one that is open there already.
export const placeFor = ({ run, task, from, to, title, direct, ...compare }) => ({ key: noteKey(compare), ...(run ? { run, ...(task && { task }) } : { compare: { from, to, title, ...(direct && { direct }) } }) })
