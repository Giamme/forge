// comments.js: what was said about a change: comments.json in its folder. Each comment is on words of one of its files, with
// the answers under it. People and agents both write there, and it goes along with the change to whoever gets its branch:
// OpenSpec takes no notice of it.

export const COMMENTS = 'comments.json'
const ABOUT = 'What was said about this change, each on words of one of its files. The OpenSpec page of Forge shows it there. An answer goes into the answers of its comment: by, at, text, and agent: true where an AI wrote it.'

const isMap = (value) => !!value && typeof value === 'object' && !Array.isArray(value)
const words = (value) => (typeof value === 'string' ? value : '')
const time = (value) => Date.parse(words(value)) || 0
const isNumber = (n) => Number.isSafeInteger(n) && n > 0
const isSaid = (one) => isMap(one) && !!words(one.text).trim()

// fileOf takes the file apart: {whole, wrong}. What is strange in it stays. wrong says why it cannot be read, and then
// nobody writes into it either.
function fileOf(text) {
  if (!text?.trim()) return { whole: { about: ABOUT, comments: [] }, wrong: '' }
  if (/^(?:<{7}|>{7})/m.test(text)) return { whole: null, wrong: 'Two versions of it are to be merged by hand' }
  try {
    const whole = JSON.parse(text.replace(/^\ufeff/, ''))
    if (!Array.isArray(whole?.comments)) return { whole: null, wrong: 'It has no list of comments' }
    number(whole.comments)
    return { whole, wrong: '' }
  } catch (error) {
    return { whole: null, wrong: `It is no JSON: ${error.message}` }
  }
}

// number gives each comment a number of its own. Two that came from two branches can have the same: the later one gets the
// next that is free.
function number(comments) {
  const said = comments.filter(isSaid)
  let most = said.reduce((n, one) => (isNumber(one.n) ? Math.max(n, one.n) : n), 0)
  const taken = new Set()
  for (const one of said.toSorted((a, b) => time(a.at) - time(b.at))) {
    if (!isNumber(one.n) || taken.has(one.n)) one.n = ++most
    taken.add(one.n)
  }
}

const answerOf = ({ by, agent, at, text }) => ({ by: words(by), agent: agent === true, at: time(at), text })
// commentOf is one as the rest of the extension has it, from how it stands in the file.
export const commentOf = (one) => ({
  ...Object.fromEntries(['file', 'requirement', 'words', 'before', 'after', 'by', 'text'].map((name) => [name, words(one[name])])),
  ...Object.fromEntries(['at', 'sent', 'done'].map((name) => [name, time(one[name])])),
  n: one.n,
  answers: (Array.isArray(one.answers) ? one.answers : []).filter(isSaid).map(answerOf),
})

// commentsOf are those of a change, in the order of the file, and why the file cannot be read where it cannot:
//   {list: [{n, file, requirement, words, before, after, by, at, text, sent, answers: [{by, agent, at, text}], done}], wrong}
// n is the number that it is called by. words are those that it is on, with a little of what stands before and after them;
// none where it is on the requirement as a whole. at, sent and done are times, 0 for never.
export function commentsOf(text) {
  const { whole, wrong } = fileOf(text)
  return { list: (whole?.comments ?? []).filter(isSaid).map(commentOf), wrong }
}

// changed is the file with what work does to its comments, as they stand in it. work answers false where there is nothing to
// do: then it is undefined.
export function changed(text, work) {
  const { whole, wrong } = fileOf(text)
  if (wrong) throw new Error(`The comments of this change cannot be read, so nothing was written there. ${wrong}.`)
  return work(whole.comments) === false ? undefined : `${JSON.stringify(whole, null, 2)}\n`
}

// stateOf is how one stands: open while what was said last was not handed on, sent while that waits for an answer, answered,
// or done.
export function stateOf({ done, sent, at, answers }) {
  const last = answers.at(-1)
  return done ? 'done' : last?.agent ? 'answered' : sent && sent >= (last?.at ?? at) ? 'sent' : 'open'
}

// those are the comments of a list that stand in one of some ways.
export const those = (list, ...states) => list.filter((one) => states.includes(stateOf(one)))
