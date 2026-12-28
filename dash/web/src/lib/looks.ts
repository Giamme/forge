// The pictures that forge takes of a task's pages, with the project's own .forge/screenshots: of what was there before
// it, for its implementer who asked to see its work, for its review, and once it is merged. Here they are by page: each
// page in one state and one width, with its looks from the oldest to the newest.
import type { RunDetail, Shot, Shots, Task, TaskDetail } from './forge'
import { everyTask, homeOf } from './parts'
import { isDone } from './status'
import { capital } from './transcript'
import { begun, ended, joined } from './words'

export interface Look {
  of: 'before' | 'work' | 'review' | 'merged' | 'now' | 'wanted'
  name: string // what the key says that shows it
  about: string // when it was taken, in a sentence
  address: string
  state: string | null // what the project's script said of the page as it took it
}

export interface Screen {
  id: string
  name: string
  route: string | null
  width: string | null // "390 wide"
  wide: number | null // the same as a number, where it is one
  narrow: boolean // a phone's
  looks: Look[] // the oldest first: the last is how it looks now
  wanted?: Look // the picture its brief shows for it
}

const PHONE = 600 // the width under which a window is a phone's

const enc = encodeURIComponent
const stemOf = (file: string) => file.replace(/\.[a-z]+$/i, '')

// A file is often named after its page. One that is only numbered says nothing.
function named({ title, route, file }: Pick<Shot, 'title' | 'route' | 'file'>): string {
  const words = stemOf(file).replace(/^\d+[-_. ]+/, '').replace(/[-_ ]+/g, ' ').trim()
  return begun(title?.trim() ?? '') || (/^(screen|screenshot|shot|image|picture|page)?\s*\d*$/i.test(words) ? route || file : capital(words))
}

function screenOf(shot: Shot): Screen {
  const wide = typeof shot.width === 'number' ? shot.width : /^\d+(px)?$/.test(shot.width ?? '') ? parseInt(shot.width as string, 10) : null
  return {
    id: shot.file,
    name: named(shot),
    route: shot.route,
    width: wide === null ? (shot.width as string | null) : `${wide} wide`,
    wide,
    narrow: wide !== null && wide < PHONE,
    looks: [],
  }
}

interface Place {
  run: string
  task: string
}

const at = ({ run, task }: Place, folder: string, file: string, taken: number | null | undefined) =>
  `/api/runs/${enc(run)}/tasks/${enc(task)}/${folder}/${enc(file)}${taken ? `?v=${taken}` : ''}`

// screensOf are the pages of a task that there are pictures of, in the order in which the newest of them were taken, and
// after them the pictures that its brief names.
export function screensOf(place: Place, detail: TaskDetail): { screens: Screen[]; wanted: Screen[] } {
  const { screenshots: merged, review_screens: review, capture_request: asked } = detail
  const reviewed = review?.ended ?? review?.started
  const try_ = review?.attempt && review.attempt !== '1' ? `try ${review.attempt}` : null
  const sets = [
    { of: 'before', name: 'Before', about: 'As it was before the task.', folder: 'qa-screens/before', shots: review?.before.images, taken: reviewed },
    { of: 'work', name: 'At work', about: joined('Its implementer asked to see it.', asked?.request && `“${asked.request}”`)!, folder: 'capture-request', shots: asked?.images, taken: asked?.ended },
    { of: 'review', name: 'In review', about: `What the reviewer${try_ ? ` of ${try_}` : ''} saw.`, folder: 'qa-screens/after', shots: review?.after.images, taken: reviewed },
    { of: 'merged', name: 'Merged', about: 'With the task merged, and all that was merged before it.', folder: 'screenshots', shots: merged?.images, taken: merged?.ended ?? merged?.started },
  ] as const
  const screens = new Map<string, Screen>()
  for (const { shots } of [...sets].reverse()) for (const shot of shots ?? []) if (!screens.has(shot.file)) screens.set(shot.file, screenOf(shot))
  for (const { folder, shots, taken, ...look } of sets) {
    for (const shot of shots ?? []) screens.get(shot.file)!.looks.push({ ...look, address: at(place, folder, shot.file, taken), state: shot.state })
  }
  const wanted = (review?.references ?? []).map(({ file, path, note }): Screen => {
    const about = `From its brief${path ? `: ${path}` : ''}.`
    const look: Look = { of: 'wanted', name: 'Wanted', about, address: at(place, 'qa-screens/reference', file, reviewed), state: null }
    return { ...screenOf({ file, route: null, width: null, state: null, title: note }), id: `wanted ${file}`, looks: [look] }
  })
  // The brief's picture belongs to the page of the same name. Where there is but one, all of them are held against it.
  for (const screen of screens.values()) {
    screen.wanted = (wanted.length === 1 ? wanted[0] : wanted.find(({ id }) => stemOf(id) === `wanted ${stemOf(screen.id)}`))?.looks[0]
  }
  return { screens: [...screens.values()], wanted }
}

// failed is a set that did not come, or not all of it. What the script printed is in the run's folder.
function failed(set: Shots | null | undefined, when: string, log: string): string | false {
  if (!set || (set.status !== 'failed' && set.status !== 'timeout')) return false
  const came = `${set.images.length ? 'Not all pictures came' : 'No picture came'} ${when}`
  if (!set.reason) return `${came}.`
  const script = set.reason.startsWith('the hook ')
  return joined(`${came}: ${ended(script ? set.reason.replace('the hook', '.forge/screenshots') : set.reason)}`, script && `What it printed is in ${log} in the run's folder.`)!
}

// aboutPictures is what there is to say of them: that forge takes more, which did not come and why, and what the brief
// names that was not found.
export function aboutPictures(task: Pick<Task, 'id' | 'screens'>, detail: TaskDetail): string[] {
  const { screenshots: merged, review_screens: review } = detail
  const folder = `tasks/${task.id.split('/').join('/sub/tasks/')}`
  return [
    task.screens?.taking && 'forge takes pictures of it now.',
    failed(merged, 'after the merge', `${folder}/screenshots/hook.log`),
    // What its review lacked is of no matter once there is a newer one.
    !merged?.images.length && failed(review?.after, 'for its review', `${folder}/qa-screens/after.log`),
    !!review?.after.images.length && failed(review.before, 'of how it was before', `${folder}/qa-screens/before.log`),
    ...(review?.missing_references ?? []).map(({ path, reason }) => `Its brief names ${path ?? 'a picture'}, which cannot be shown: ${ended(reason ?? 'it was not found')}`),
  ].filter((one): one is string => !!one)
}

// pictured are the tasks of the run whose work is in and that have pictures, in the order in which they were merged.
export const pictured = (run: Pick<RunDetail, 'tasks'>): Task[] =>
  everyTask(run.tasks)
    .filter((task) => isDone(task.status) && task.screens?.images)
    .sort((a, b) => (a.merged_at ?? 0) - (b.merged_at ?? 0))

// screensOfRun are the pages that a run's tasks have pictures of, each as it was before the first of them and as it is
// now. Two tasks that look at the same page have it under the same name, for one script takes them all.
export function screensOfRun(run: Pick<RunDetail, 'key' | 'tasks'>, details: ReadonlyMap<string, TaskDetail>): Screen[] {
  const found = new Map<string, Screen>()
  for (const task of pictured(run)) {
    const detail = details.get(task.id)
    if (!detail) continue
    for (const screen of screensOf(homeOf(run, task), detail).screens) {
      const id = [screen.id, screen.route, screen.width, screen.name].join('\n')
      const now = screen.looks.at(-1)!
      if (now.of === 'before') continue
      const first = found.get(id)
      const before = first ? first.looks.slice(0, -1) : screen.looks.filter((look) => look.of === 'before').map((look) => ({ ...look, about: `As it was before ${task.id}.` }))
      const about = now.of === 'merged' ? `With ${task.id} merged.` : `In the review of ${task.id}.`
      found.delete(id) // the page looked at last comes last
      found.set(id, { ...screen, id, wanted: undefined, looks: [...before, { ...now, of: 'now', name: 'Now', about }] })
    }
  }
  return [...found.values()]
}
