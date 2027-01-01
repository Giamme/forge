// draft.js: what somebody changes by hand, before its file has it: a requirement in fields, what a new spec is for, or a whole
// paper. A draft knows its file as that was when they began. So what others write there meanwhile is not lost, and where
// they changed the same words, the person hears of it before anything is written.
//
//   kind     requirement, purpose or paper
//   ground   the file as it was then, '' for none
//   of       the name of the requirement in the change, null for one that is new
//   old      its name in the spec, null for one that the spec does not have
//   block    all of it as the spec has it, where the change did not say that yet
//   form     the fields (hand.js), with goes, reason and migration for one that the spec is to lose; or {text}
//   first    the fields at the beginning
import { merge } from '../~kit/patch.js'
import { linesOf, paperOf, partOf } from '../read/paper.js'
import { rowsOf } from '../read/since.js'
import { deltaOf, partsOf } from '../read/spec.js'
import { requirementText, withName, withPurpose, withRequirement } from './delta.js'
import { caseText, fieldsOf, isCase, noFields, stepLike, written } from './hand.js'
import { laid, spared } from './lines.js'

const isSame = (a, b) => JSON.stringify({ ...a, n: 0 }) === JSON.stringify({ ...b, n: 0 })
const isWhole = ({ kind }) => kind === 'added' || kind === 'modified'
const wholeIn = (text, name) => partsOf(text).deltas.find((one) => isWhole(one) && one.name === name) ?? null
const plain = (text) => text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n')
const purposeIn = (text) => partOf(paperOf(text), 'purpose')

// ---- how one begins

const begun = (draft) => ({ ...draft, first: draft.form })
const REASON = /^\s*\*\*Reason:?\*\*:?\s*([^]*?)(?:\n\s*\*\*Migration:?\*\*:?\s*([^]*))?$/i
function goneOf(text) {
  const [, reason = text, migration = ''] = REASON.exec(text) ?? []
  return { reason: reason.trim(), migration: migration.trim() }
}

// draftOf is one of a requirement. delta is what the change says of it so far, or null, and old the requirement as the spec
// has it, or null.
export function draftOf(ground, delta, old) {
  const goes = delta?.kind === 'removed'
  const own = {
    kind: 'requirement',
    ground,
    of: delta?.name ?? old.name,
    old: old?.name ?? (delta && delta.kind !== 'added' ? (delta.was ?? delta.name) : null),
    ...((!delta || !isWhole(delta)) && old && { block: requirementText(old) }),
  }
  const one = wholeIn(sourceOf(own) ?? '', own.of)
  return begun({ ...own, form: { ...(one ? fieldsOf(one) : { name: own.of, text: '', cases: [], n: 0 }), goes, ...goneOf(goes ? delta.text : '') } })
}
// newDraft is one of a requirement that nobody has written yet. In a spec that is new too, that one says what it is for.
export const newDraft = (ground, { isSpec = false } = {}) => begun({ kind: 'requirement', ground, of: null, old: null, form: { ...noFields(), goes: false, ...(isSpec && { purpose: '' }) } })
export const purposeDraft = (ground) => begun({ kind: 'purpose', ground, form: { text: purposeIn(ground) } })
// paperDraft is one of a whole file. form is what it begins with where there is no such file yet.
export const paperDraft = (ground, form = null) => begun({ kind: 'paper', ground, form: { text: plain(form ?? ground) } })

export const isTouched = ({ form, first }) => !isSame(form, first)

// ---- the file that comes of it

// sourceOf is its file with the requirement in it as a change says it, or null for one that is new.
function sourceOf({ ground, of, old, block }) {
  if (!block) return of === null || !wholeIn(ground, of) ? null : ground
  const { text, scenarios } = wholeIn(`## MODIFIED Requirements\n\n${block}`, old)
  return spared(ground, withRequirement(ground, { kind: 'modified', name: of, was: of === old ? null : old, text, scenarios }))
}

const HELD = '\u2063new\u2063' // stands for the name of a new one until it is in its place: another may have that name already
const NONE = '…' // the name of a new one that has none yet
const nameOf = ({ form, first }) => (form.name === first.name ? form.name : form.name.trim().replace(/\s+/g, ' '))
// calledIn is the name of its requirement in the file that comes of a draft.
export const calledIn = (draft) => (draft.form.goes ? draft.old : nameOf(draft) || NONE)
const goneAs = ({ old, form }) => ({ kind: 'removed', name: old, was: null, reason: form.reason, migration: form.migration })

// aboutIn is what a file says of the requirement of a draft, and saysOf the same by the letter, to tell whether somebody wrote
// something else there.
const aboutIn = (text, { of, old }) => partsOf(text).deltas.filter(({ name, was }) => [of, old].some((one) => one && (one === name || one === was)))
const saysOf = (text, draft) => JSON.stringify(aboutIn(text, draft).map(({ kind, name, was, raw }) => [kind, name, was, plain(raw)]))

// becomes is the file as a draft makes it, or '' where it has nothing to say any more.
export function becomes(draft) {
  const { kind, ground, of, old, form, first } = draft
  if (kind === 'paper') return isTouched(draft) || !ground ? spared(ground, form.text) : ground
  if (kind === 'purpose') return isTouched(draft) ? spared(ground, withPurpose(ground, form.text)) : ground
  const source = sourceOf(draft)
  if (!isTouched(draft)) return aboutIn(ground, draft).length ? ground : (source ?? ground)
  if (form.goes) return spared(ground, withRequirement(ground, goneAs(draft)))
  const name = nameOf(draft)
  if (of === null) {
    const like = stepLike(ground)
    const now = withRequirement(ground, { kind: 'added', name: HELD, text: form.text, scenarios: form.cases.filter(isCase).map((one) => ({ name: one.name, raw: caseText(one, like) })) }).replace(HELD, () => name || NONE)
    return spared(ground, form.purpose?.trim() ? withPurpose(now, form.purpose) : now)
  }
  // One of the spec that gets another name, and no other words, is renamed and nothing else.
  const isOnlyName = old && !first.goes && !wholeIn(ground, of) && isSame({ ...form, name: '' }, { ...first, name: '' })
  const text = isOnlyName ? ground : written(source, wholeIn(source, of), { ...form, name })
  const now = old && name !== of ? spared(text, withName(text, old, name)) : text
  return partsOf(now).deltas.length ? now : ''
}

// ---- with what somebody else wrote there meanwhile

// onto is what a draft makes of its file as that is by now: {text, met, row}. met is '' where nobody wrote in the same place,
// 'both' where what they wrote there stays beside this, 'over' where both changed the same words, which are this one's then,
// and 'gone' where they took it out, which puts it back. row is theirs held against how it was, as read/since.js has it, and
// for a text {was, now}.
export function onto(draft, theirs) {
  if (theirs === draft.ground) return { text: becomes(draft), met: '' }
  return { paper: paperOnto, purpose: purposeOnto, requirement: requirementOnto }[draft.kind](draft, theirs)
}

function paperOnto(draft, theirs) {
  const { ground } = draft
  const mine = becomes(draft)
  const both = ground && theirs ? merge(ground, mine, theirs) : undefined
  if (both !== undefined) return { text: both, met: 'both' }
  return { text: ground && theirs ? merge(ground, mine, theirs, { wins: true }) : mine, met: theirs ? 'over' : 'gone', row: { was: plain(ground), now: plain(theirs) } }
}

function purposeOnto(draft, theirs) {
  const [was, now] = [purposeIn(draft.ground), purposeIn(theirs)]
  return { text: becomes({ ...draft, ground: theirs }), ...(was === now || now === draft.form.text.trim() ? { met: '' } : { met: 'over', row: { was, now } }) }
}

function requirementOnto(draft, theirs) {
  const { ground, of, old, block, form } = draft
  const again = () => ({ text: becomes({ ...draft, ground: theirs }), met: '' })
  // Nobody wrote anything about it meanwhile, or what was there about it is gone and this has it from the spec.
  if (of === null || saysOf(ground, draft) === saysOf(theirs, draft) || (block && !aboutIn(theirs, draft).length)) return again()
  const rows = rowsOf(deltaOf(sourceOf(draft) ?? ground).deltas, deltaOf(theirs).deltas)
  const row = rows.find(({ how, delta, old: was }) => how !== 'gone' && (was ?? delta).name === of) ?? null
  const name = nameOf(draft)
  const mine = becomes(draft)
  const there = row && wholeIn(theirs, row.delta.name)
  if (there && !block && !form.goes) {
    const [was, own, now] = [wholeIn(ground, of), wholeIn(mine, name), there].map(({ raw }) => `${plain(raw)}\n`)
    const both = merge(was, own, now)
    if (both !== undefined) {
      const text = laid(linesOf(theirs), there.line, there.end, both.trimEnd().split('\n')).join('\n')
      return { text: spared(theirs, old && name !== of ? withName(text, old, name) : text), met: 'both', row }
    }
  }
  const own = form.goes ? goneAs(draft) : deltaOf(mine).deltas.find((one) => one.name === name)
  // Under a name that they gave it meanwhile it would stand there twice.
  const text = there && !form.goes && there.name !== own.name ? written(theirs, there, { ...fieldsOf(there), name: own.name }) : theirs
  return { text: spared(theirs, withRequirement(text, own)), met: row ? 'over' : 'gone', row }
}
