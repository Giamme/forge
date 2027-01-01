// paper.js: what each file of a change is for, how it is to be written, and what it begins as. A project with a way of
// working of its own says that itself, in its schema, and the openspec command says it for the version that is installed
// (rulesIn). These are the words for where neither does.
import { paperOf } from '../read/paper.js'

const OWN = {
  proposal: {
    about: 'Why the change is wanted, and what will be different',
    says: `One page at most: why, and what. How it is built belongs into design.md.
- Why: in one or two sentences, what is wrong or lacking today, and for whom.
- What Changes: a list of what will be different, each as somebody notices it. Write **BREAKING** before what others have to follow.
- Out of scope: what people might expect with it, and what it leaves alone.
- Capabilities: the specs that it touches. Under New Capabilities those that get a spec of their own, each with a name in small letters with dashes for something that the system can do, and not for a piece of work. Under Modified Capabilities specs that are there, by their exact names, whose requirements will say something else.
- Impact: which code, data, interfaces and other systems feel it.
A change touches one spec at least. One that nobody outside of the code can notice, such as tidied code, touches none: OpenSpec takes it only with "skip_specs: true" in the change's .openspec.yaml, which the person has to write by hand.`,
    form: `# Proposal

## Why

<!-- What is wrong or lacking today, and for whom? -->

## What Changes

<!-- What will be different, as a list: each thing as somebody notices it. -->

## Out of scope

<!-- What this change leaves alone. -->

## Capabilities

### New Capabilities

<!-- Specs that it begins: \`name-of-the-spec\`: what it is about. -->

### Modified Capabilities

<!-- Specs whose requirements will say something else: \`name-of-the-spec\`: what changes in it. -->

## Impact

<!-- The code, the data and the other systems that feel it. -->
`,
  },
  specs: {
    about: 'What will be true once the change is in, spec by spec',
    says: `Requirements: what the system does, as somebody outside of its code can see it. No names of functions or libraries, and no steps of the work.
- A requirement says one thing, in one to three sentences with SHALL or MUST in them, 500 letters at most.
- It has one scenario at least: WHEN something happens, THEN what one sees, and GIVEN what is so before where that matters. Use real values. Add the case that goes wrong, and the one at the edge.
- The name of a scenario becomes the name of its test: the case in a few words, such as "Code too late".
- ADDED is something new. MODIFIED is a requirement of the spec that will say something else, and holds all of it, with each scenario that stays. REMOVED says the reason, and what those who relied on it do instead. RENAMED is another name for the same words.
- A new spec begins with its purpose, in one or two sentences of 50 letters at least.`,
    form: `# Spec Delta

## ADDED Requirements

### Requirement: <!-- its name -->
The system SHALL <!-- what it does -->.

#### Scenario: <!-- the case, in a few words -->
- **WHEN** <!-- what happens -->
- **THEN** <!-- what one sees -->
`,
  },
  design: {
    about: 'How it is to be built, and why in that way',
    says: `The decisions that shape the work, for who builds it. A change that is small and plain needs no design.md. Write one where several parts of the code change, where something new comes in from outside, or where data, safety or speed are at stake.
- Context: what is there today that matters for it, in the code as it is. Name files by their path, such as \`src/orders.ts\`.
- Goals / Non-Goals: what this design has to reach, and what it leaves alone.
- Decisions: each under a heading of its own, with the reason, and what else was possible.
- Risks / Trade-offs: what can go wrong, and what is done about it.
What the person has to decide is asked before this is written, and not left here as an open question.`,
    form: `# Design

## Context

<!-- What is there today that matters for it. -->

## Goals / Non-Goals

<!-- What this design has to reach, and what it leaves alone. -->

## Decisions

<!-- Each under a heading of its own, with the reason, and what else was possible. -->

## Risks / Trade-offs

<!-- What can go wrong, and what is done about it. -->
`,
  },
  tasks: {
    about: 'The work, in steps that can be ticked',
    says: `Boxes under numbered headings, in the order in which they can be done:
## 1. Codes
- [ ] 1.1 Accept a code with its last day, with a test for each scenario of "Valid codes"
- Each task is small enough for one sitting, and says by what one sees that it is done: a test, a command, something on the page.
- Tests and docs stand with the work that they belong to, and not at the end.
- All scenarios have a task that builds them. Leave the boxes empty: who builds it ticks them.`,
    form: `# Tasks

## 1. <!-- The first part -->

- [ ] 1.1 <!-- What is done, and by what one sees it -->
`,
  },
}

// rulesFor is what a paper of a way of working is for: {about, says, form}. form is the text of its template, where the
// project has one.
export const rulesFor = ({ id, about = '', says = '' }, form = null) => ({ about: about || OWN[id]?.about || '', says: says.trim() || OWN[id]?.says || '', form: form ?? OWN[id]?.form ?? '' })

// rulesIn has what `openspec instructions <paper> --change <change> --json` said, or null where it said nothing of use.
export function rulesIn({ stdout = '' }) {
  try {
    const { description = '', instruction = '', template = '', context = '', rules = [] } = JSON.parse(stdout.slice(Math.max(0, stdout.indexOf('{'))))
    return instruction || template ? { about: description, says: `${instruction}`.trim(), form: `${template}`, context: `${context ?? ''}`.trim(), rules: [rules ?? []].flat().filter((one) => typeof one === 'string') } : null
  } catch {
    return null
  }
}

// begun is a proposal to go on with by hand: the form, with the words of somebody under the heading that asks why.
export function begun(form, words) {
  const { lines, heads } = paperOf(form)
  const why = heads.find(({ depth, title }) => depth > 1 && /\b(?:why|motivation|problem|reason|background)\b/i.test(title)) ?? heads.find(({ depth }) => depth > 1)
  if (!words.trim()) return form
  if (!why) return `${form.trimEnd()}\n\n${words.trim()}\n`.trimStart()
  const next = heads.find(({ line }) => line > why.line)?.line ?? lines.length + 1
  const after = lines.slice(next - 1).join('\n').trimEnd()
  return `${[lines.slice(0, why.line).join('\n'), words.trim(), after].filter(Boolean).join('\n\n')}\n`
}

// ---- the name of a change

const FILLING = new Set('a an the to of for and or in on at by with from as is are be been was were will would should shall must can could may might do does did have has had it its this that these those there their them they we our us i my me you your he she people person user users somebody someone who when while if then so also just please want wants wanted need needs needed like let lets make'.split(' '))
const PLAIN = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', ł: 'l', đ: 'd', ð: 'd', þ: 'th', ı: 'i' }
const MOST = 40

// isName says whether OpenSpec takes a name for a change: small letters and figures, with single dashes between them.
export const isName = (name) => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name) && name.length <= 120

// nameFrom makes a name of what somebody wrote: the first words of it that say something. taken(name) is true for one that
// is there already.
export function nameFrom(words, taken = () => false) {
  const all = words.normalize('NFKD').replace(/\p{M}/gu, '').replace(/['’]/g, '').toLowerCase().replace(/[ßæœøłđðþı]/g, (one) => PLAIN[one]).split(/[^a-z0-9]+/).filter(Boolean)
  const said = all.filter((word) => !FILLING.has(word))
  let name = ''
  for (const word of (said.length ? said : all).slice(0, 5)) {
    if (`${name}-${word}`.length > MOST && name) break
    name = [name, word.slice(0, MOST)].filter(Boolean).join('-')
  }
  name ||= 'new-change'
  if (!taken(name)) return name
  for (let n = 2; ; n++) if (!taken(`${name}-${n}`)) return `${name}-${n}`
}
