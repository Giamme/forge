// The pictures that forge takes of the pages a change shows on, with a browser of its own or with the project's
// .forge/screenshots: of what was there before the change, for a dwarf who asked to see its work, for a review, and once a
// task is merged. Here they are by page: each page in one state and one width, with its looks from the oldest to the newest.
import type { FinalReviewSummary, PlanGroup, RunDetail, Screens, Shot, Shots, Task, TaskDetail, Unseen } from './forge'
import { everyTask, homeOf } from './parts'
import { isDone } from './status'
import { capital } from './transcript'
import { begun, ended, joined, listed, quoted, shortened } from './words'

export interface Look {
  of: 'before' | 'work' | 'review' | 'merged' | 'now' | 'wanted'
  name: string // what the key says that shows it
  about: string // when it was taken, in a sentence
  address: string
  state: string | null // what was said of the page as it was taken: what was pressed on it, how far down it is
  notes: readonly string[] // what stood out as it was taken, in forge's own sentences
}

export interface Screen {
  id: string
  name: string
  repo?: string // whose page it is, where they are those of several repositories
  route: string | null
  width: string | null // "390 wide"
  wide: number | null // the same as a number, where it is one
  narrow: boolean // a phone's
  looks: Look[] // the oldest first: the last is how it looks now
  wanted?: Look // the picture its brief shows for it
}

// Pictures is what the detail of a task has of them, and that of a group or of a final review, which have only a review's.
export type Pictures = Pick<TaskDetail, 'screenshots' | 'review_screens' | 'capture_request'>

const PHONE = 600 // the width under which a window is a phone's

const enc = encodeURIComponent
const stemOf = (file: string) => file.replace(/\.[a-z]+$/i, '')

// ownFile is a picture's file without the name of its repository, which is in front of it in a review of several.
const ownFile = ({ file, repo }: Pick<Shot, 'file' | 'repo'>) => (repo && file.startsWith(`${repo}/`) ? file.slice(repo.length + 1) : file)

// A file is often named after its page, and then after the window it was taken in, which is told beside the name. One that is
// only numbered says nothing.
function named(shot: Shot): string {
  const { title, route, width } = shot
  if (title?.trim()) return begun(title.trim())
  const file = ownFile(shot)
  const stem = stemOf(file).replace(/^\d+[-_. ]+/, '')
  const window = typeof width === 'number' ? stem.search(new RegExp(`(^|[-_. ])${width}(?!\\d)`)) : -1
  const words = (window < 0 ? stem : stem.slice(0, window)).replace(/[-_ ]+/g, ' ').replace(/ html?$/i, '').trim()
  if (/^(index|screen|screenshot|shot|image|picture|page)?\s*\d*$/i.test(words)) return route === '/' ? 'Start page' : route || file
  return capital(words)
}

// told is what goes with a picture. The state "default" says nothing.
const told = ({ state, notes = [] }: Shot): Pick<Look, 'state' | 'notes'> => ({ state: state === 'default' ? null : state, notes })

function screenOf(shot: Shot): Screen {
  const wide = typeof shot.width === 'number' ? shot.width : /^\d+(px)?$/.test(shot.width ?? '') ? parseInt(shot.width as string, 10) : null
  return {
    id: shot.file,
    name: named(shot),
    ...(shot.repo && { repo: shot.repo }),
    route: shot.route,
    width: wide === null ? (shot.width as string | null) : `${wide} wide`,
    wide,
    narrow: wide !== null && wide < PHONE,
    looks: [],
  }
}

type Words = Partial<Record<Look['of'], string>>

// screensOf are the pages that there are pictures of, in the order in which the newest of them were taken, and after them
// the pictures that a task's brief names. path is where their detail was read, words when its looks were taken where they
// are not one task's.
export function screensOf(path: string, pictures: Pictures, words: Words = {}): { screens: Screen[]; wanted: Screen[] } {
  const { screenshots: merged, review_screens: review, capture_request: asked } = pictures
  const reviewed = review?.ended ?? review?.started
  const try_ = review?.attempt && review.attempt !== '1' ? `try ${review.attempt}` : null
  const at = (folder: string, file: string, taken: number | null | undefined) => `${path}/${folder}/${file.split('/').map(enc).join('/')}${taken ? `?v=${taken}` : ''}`
  const sets = [
    { of: 'before', name: 'Before', about: 'As it was before the task.', folder: 'qa-screens/before', shots: review?.before.images, taken: reviewed },
    { of: 'work', name: 'At work', about: joined('Its implementer asked to see it.', asked?.request && `“${asked.request}”`)!, folder: 'capture-request', shots: asked?.images, taken: asked?.ended },
    { of: 'review', name: 'In review', about: `What the reviewer${try_ ? ` of ${try_}` : ''} saw.`, folder: 'qa-screens/after', shots: review?.after.images, taken: reviewed },
    { of: 'merged', name: 'Merged', about: 'With the task merged, and all that was merged before it.', folder: 'screenshots', shots: merged?.images, taken: merged?.ended ?? merged?.started },
  ] as const
  const screens = new Map<string, Screen>()
  for (const { shots } of [...sets].reverse()) for (const shot of shots ?? []) if (!screens.has(shot.file)) screens.set(shot.file, screenOf(shot))
  for (const { folder, shots, taken, ...look } of sets) {
    for (const shot of shots ?? []) screens.get(shot.file)!.looks.push({ ...look, about: words[look.of] ?? look.about, address: at(folder, shot.file, taken), ...told(shot) })
  }
  const wanted = (review?.references ?? []).map(({ file, path: from, note, repo }): Screen => {
    const about = `From its brief${from ? `: ${from}` : ''}.`
    const look: Look = { of: 'wanted', name: 'Wanted', about, address: at('qa-screens/reference', file, reviewed), state: null, notes: [] }
    return { ...screenOf({ file, repo, route: null, width: null, state: null, title: note }), id: `wanted ${file}`, looks: [look] }
  })
  // The brief's picture belongs to the page of the same name. Where there is but one, all of them are held against it.
  for (const screen of screens.values()) {
    const its = wanted.filter(({ repo }) => repo === screen.repo)
    screen.wanted = (its.length === 1 ? its[0] : its.find(({ id }) => stemOf(id) === `wanted ${stemOf(screen.id)}`))?.looks[0]
  }
  return { screens: [...screens.values()], wanted }
}

const BEFORE_RUN = 'As it was before the run.'
const WHOLE: Words = { before: BEFORE_RUN, review: 'In the review of the whole run.' }

// Where the detail of a group and of a final review is read, which has the pictures that this review was given.
export const groupPath = (run: string, id: string) => `/api/runs/${enc(run)}/groups/${enc(id)}`
export const reviewPath = (run: string, name: string) => `/api/runs/${enc(run)}/final-reviews/${enc(name)}`

function groupWords({ id, title }: PlanGroup): Words {
  const name = `the group ${title ? quoted(title) : id}`
  return { before: `As it was before ${name}.`, review: `In the review of ${name}.` }
}

// seenWith is the group whose one review looked at the pages of a task, with the work of all its tasks in them.
export const seenWith = (run: Pick<RunDetail, 'groups'>, task: Pick<Task, 'id'>): PlanGroup | undefined =>
  run.groups?.find(({ review, screens, members }) => review === 'group' && screens && members?.includes(task.id))

// screensOfGroup and screensOfReview are the pages that one review saw of the work of several tasks.
export const screensOfGroup = (run: string, group: PlanGroup, detail: Pictures) => screensOf(groupPath(run, group.id), detail, groupWords(group))
export const screensOfReview = (run: string, name: string, detail: Pictures) => screensOf(reviewPath(run, name), detail, WHOLE)

// screensNow are the pages of one look that belongs to no task: as they are in the project's folder now.
export const screensNow = (images: readonly Shot[], addressOf: (file: string) => string): Screen[] =>
  images.map((shot) => ({ ...screenOf(shot), looks: [{ of: 'now', name: 'Now', about: 'As it is in the folder now.', address: addressOf(shot.file), ...told(shot) }] }))

// ---- what stands out

// Note is something that stands out on some pages as they are now. before: it did so before the change too.
export interface Note {
  text: string
  screens: Screen[]
  before: boolean
}

const isNow = ({ of }: Look) => of !== 'before' && of !== 'wanted'

// oldNotes is what stood out on these pages before the change, on whichever of them.
export const oldNotes = (screens: readonly Screen[]): ReadonlySet<string> =>
  new Set(screens.flatMap(({ looks }) => looks.filter(({ of }) => of === 'before').flatMap(({ notes }) => notes)))

// notesOf is each thing that stands out on these pages once, with the pages it stands out on: first what did not before.
export function notesOf(screens: readonly Screen[]): Note[] {
  const old = oldNotes(screens)
  const found = new Map<string, Note>()
  for (const screen of screens) {
    const now = screen.looks[screen.looks.length - 1]
    if (!isNow(now)) continue
    for (const text of now.notes) {
      const note = found.get(text) ?? { text, screens: [], before: old.has(text) }
      found.set(text, { ...note, screens: [...note.screens, screen] })
    }
  }
  return [...found.values()].sort((a, b) => Number(a.before) - Number(b.before))
}

// pageName is what a page is called, and whose it is where there are those of several repositories.
export const pageName = ({ name, repo }: Pick<Screen, 'name' | 'repo'>): string => (repo ? `${name} of ${repo}` : name)

// whereOf names the pages that something stands out on.
export function whereOf(screens: readonly Screen[]): string {
  const names = [...new Set(screens.map(pageName))]
  if (names.length > 1) return listed([...names.slice(0, 2), ...(names.length > 2 ? [`${names.length - 2} more`] : [])])
  const wide = [...new Set(screens.flatMap(({ wide }) => (wide === null ? [] : [String(wide)])))]
  const states = [...new Set(screens.map(({ looks }) => looks[looks.length - 1].state))]
  return [names[0], wide.length > 0 && `${listed(wide)} wide`, states.length === 1 && states[0]].filter(Boolean).join(', ')
}

// notesInWords is what a run that is done says of them: the one new thing itself, or how many there are.
export function notesInWords(notes: readonly Note[]): string | null {
  const news = notes.filter(({ before }) => !before)
  if (!news.length) return null
  return news.length > 1 ? `${news.length} things stand out on its pages that did not before.` : `One thing stands out on its pages: ${ended(shortened(news[0].text, 200))}`
}

// ---- what there is to say beside them

// failed is a set that did not come, or not all of it: of several repositories, those of one. What the script printed is in
// the run's folder.
function failed(set: Shots | null | undefined, when: string, log: string): string | false {
  if (!set || (set.status !== 'failed' && set.status !== 'timeout')) return false
  const came = `${set.images.some(({ repo }) => repo === set.repo) ? 'Not all pictures' : 'No picture'}${set.repo ? ` of ${set.repo}` : ''} came ${when}`
  if (!set.reason) return `${came}.`
  const script = set.reason.startsWith('the hook ')
  return joined(`${came}: ${ended(script ? set.reason.replace('the hook', '.forge/screenshots') : set.reason)}`, script && `What it printed is in ${log} in the run's folder.`)!
}

// Places are the folders of a run that hold the pictures of one of its tasks, or what one review of several was given.
interface Places {
  merged?: string
  review: string
}

export function placesOf(run: Pick<RunDetail, 'kind'>, task: Pick<Task, 'id'>): Places {
  const folder = `tasks/${task.id.split('/').join('/sub/tasks/')}`
  return run.kind === 'solo' ? { review: 'screens' } : { merged: `${folder}/screenshots`, review: `${folder}/qa-screens` }
}
export const placesOfGroup = ({ id }: Pick<PlanGroup, 'id'>): Places => ({ review: `groups/${id}/screens` })
export const placesOfReview = ({ name, source }: Pick<FinalReviewSummary, 'name' | 'source'>): Places => ({ review: `${name}/${source === 'integrate' ? 'final-review/' : ''}screens` })

// aboutPictures is what there is to say of them: that forge takes more, which did not come and why, that there was no
// difference to see, and what a task's brief names that was not found.
export function aboutPictures(pictures: Pictures, places: Places, taking = false): string[] {
  const { screenshots: merged, review_screens: review } = pictures
  // Of several repositories each has its own folder of them.
  const log = (set: Shots | undefined, file: string) => `${set?.repo ? places.review.replace(/screens$/, `repos/${set.repo}/screens`) : places.review}/${file}`
  return [
    taking && 'forge takes pictures of it now.',
    failed(merged, 'after the merge', `${places.merged}/hook.log`),
    // What its review lacked is of no matter once there is a newer one.
    !merged?.images.length && failed(review?.after, 'for its review', log(review?.after, 'after.log')),
    !merged?.images.length && review?.status === 'same' && 'Its reviewer got no pictures: the pages look the same with the change and without it.',
    !!review?.after.images.length && failed(review.before, 'of how it was before', log(review.before, 'before.log')),
    ...(review?.missing_references ?? []).map(
      ({ path, repo, reason }) => `Its brief names ${path ?? 'a picture'}${repo ? ` of ${repo}` : ''}, which cannot be shown: ${ended(reason ?? 'it was not found')}`,
    ),
  ].filter((one): one is string => !!one)
}

// unseenOf is why nobody saw the pages, where there is no picture of them for that reason.
export function unseenOf({ screenshots: merged, review_screens: review }: Pictures): Unseen | null {
  if (review?.status !== 'unseen' || merged?.images.length) return null
  return { reason: review.reason ?? null, offer: review.offer ?? null, ...(review.repo && { repo: review.repo }) }
}

// ---- a whole run's

// Source is who had pictures taken in a run, and whose work is in: a task, a group with one review for all of its tasks, and
// the review of the whole run.
export interface Source {
  is: 'task' | 'group' | 'run'
  id: string
  path: string // where its detail is read, and under which its pictures are
  from: Task | PlanGroup | FinalReviewSummary // as the run tells of it: once that is another, its detail is
  at: number
  screens: Screens
  words: Words // when each of its looks was taken
  repo?: string // whose pages they are, in a run of several repositories; those of the whole run say it themselves
}

// sourcesOf are all those of the run whose pages forge looked for, in the order in which their work came in. Of the reviews
// of the whole run only the last counts.
function sourcesOf(run: Pick<RunDetail, 'key' | 'kind' | 'tasks' | 'groups' | 'final_reviews'>): Source[] {
  const solo = run.kind === 'solo'
  const tasks = everyTask(run.tasks).flatMap((task): Source[] => {
    if (!task.screens || !isDone(task.status)) return []
    const home = homeOf(run, task)
    const words = solo
      ? { before: BEFORE_RUN, review: 'In its review.' }
      : { before: `As it was before ${task.id}.`, work: `As the dwarf of ${task.id} saw it.`, review: `In the review of ${task.id}.`, merged: `With ${task.id} merged.` }
    return [
      { is: 'task', id: task.id, path: `/api/runs/${enc(home.run)}/tasks/${enc(home.task)}`, from: task, at: task.merged_at ?? 0, screens: task.screens, words, ...(task.repo && { repo: task.repo }) },
    ]
  })
  const groups = (run.groups ?? []).flatMap((group): Source[] => {
    if (!group.screens || !group.merged) return []
    const repo = run.tasks.find(({ id }) => id === group.members?.[0])?.repo // all of them work in the same one
    return [
      { is: 'group', id: group.id, path: groupPath(run.key, group.id), from: group, at: group.screens.at ?? 0, screens: group.screens, words: groupWords(group), ...(repo && { repo }) },
    ]
  })
  const last = run.final_reviews.reduce<FinalReviewSummary | null>((last, review) => (review.screens && review.at > (last?.at ?? -1) ? review : last), null)
  const whole: Source[] = last?.screens ? [{ is: 'run', id: last.name, path: reviewPath(run.key, last.name), from: last, at: last.screens.at ?? last.at, screens: last.screens, words: WHOLE }] : []
  return [...tasks, ...groups, ...whole].sort((a, b) => a.at - b.at)
}

type Looked = Parameters<typeof sourcesOf>[0]

// pictured are those that there are pictures of.
export const pictured = (run: Looked): Source[] => sourcesOf(run).filter(({ screens }) => screens.images > 0)

// screensOfRun are the pages that a run has pictures of, each as it was before the first who changed it and as it is now.
// Two that look at the same page have it under the same name, for one script takes them all.
export function screensOfRun(run: Looked, details: ReadonlyMap<string, Pictures>): Screen[] {
  const found = new Map<string, Screen>()
  for (const { path, words, repo: its } of pictured(run)) {
    const detail = details.get(path)
    if (!detail) continue
    for (const one of screensOf(path, detail, words).screens) {
      const repo = one.repo ?? its
      const screen = repo ? { ...one, repo } : one
      const id = [...(repo ? [repo] : []), ownFile({ file: screen.id, repo }), screen.route, screen.width, screen.name].join('\n')
      const now = screen.looks[screen.looks.length - 1]
      if (!isNow(now)) continue
      const first = found.get(id)
      const before = first ? first.looks.slice(0, -1) : screen.looks.filter((look) => look.of === 'before')
      found.delete(id) // the page looked at last comes last
      found.set(id, { ...screen, id, wanted: undefined, looks: [...before, { ...now, of: 'now', name: 'Now' }] })
    }
  }
  return [...found.values()]
}

// UnseenIn is a reason for which nobody saw the pages of some tasks of a run, or of its review as a whole.
export interface UnseenIn extends Unseen {
  tasks: string[]
}

// unseenIn is each such reason once. What a task's review lacked is of no matter once the pages of the whole run were seen,
// and the other way round.
export function unseenIn(run: Looked): UnseenIn[] {
  const sources = sourcesOf(run)
  if (sources.some(({ is, screens }) => is === 'run' && screens.images)) return []
  const seen = sources.some(({ screens }) => screens.images)
  const found = new Map<string, UnseenIn>()
  for (const { is, from, id, screens, repo } of sources) {
    if (!screens.unseen || (is === 'run' && seen)) continue
    const unseen: Unseen = { ...screens.unseen, ...(repo && { repo }) } // each project says for itself how its pages are seen
    const key = JSON.stringify(unseen)
    const one = found.get(key) ?? { ...unseen, tasks: [] }
    const tasks = is === 'task' ? [id] : is === 'group' ? ((from as PlanGroup).members ?? []) : []
    found.set(key, { ...one, tasks: [...new Set([...one.tasks, ...tasks])] })
  }
  return [...found.values()]
}

// pagesBy names the pages of some tasks, with what these do to them: change, or changed.
export function pagesBy(tasks: readonly string[], done: boolean): string {
  if (!tasks.length) return 'its pages'
  const names = tasks.length > 4 ? [...tasks.slice(0, 3), `${tasks.length - 3} more`] : tasks
  return `the pages that ${listed(names)} ${done ? 'changed' : tasks.length === 1 ? 'changes' : 'change'}`
}

// unseenInWords is what a run that is done says of the pages that nobody saw. Why is on its page.
export function unseenInWords(run: Looked): string | null {
  const unseen = unseenIn(run)
  return unseen.length ? `Nobody saw ${pagesBy([...new Set(unseen.flatMap(({ tasks }) => tasks))], true)}.` : null
}
