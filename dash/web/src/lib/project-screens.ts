// How the reviews of a project see its web pages (`forge screens`). forge opens pages of plain files by itself, and those that
// need the project's own server once the user lets it start that; a project's own .forge/screenshots takes the pictures
// instead; or nobody sees them. And a look at the pages as they are now (`forge screens try`).
import { useCallback } from 'react'
import type { Ask } from './ask'
import { outputJSON, type CommandState } from './commands'
import type { Shot } from './forge'
import type { Live } from './forgedata'
import { useFresh } from './fresh'
import { useKept } from './kept'
import { pagesBy, screensNow, type Screen } from './looks'
import type { ProjectRow } from './projects'
import { arr, bool, nullable, num, obj, optional, problemsOf, str, type Infer } from './shape'

const how = {
  by: nullable(str), // hook, server or files; null: nobody sees them
  start: nullable(str), // the command that starts its server
  pages: bool, // forge knows of pages in it
  off: bool, // the user turned it off
  why: nullable(str), // why nobody sees them, as the end of a sentence
  offer: nullable(str), // the command that would start its server, once forge may
  browser: nullable(str), // the browser of this computer that forge would use
}

// ProjectScreens is how it stands now, and setting what the user said: auto, off or a command.
export const ProjectScreens = obj('ProjectScreens', { ...how, setting: str })
export type ProjectScreens = Infer<typeof ProjectScreens>

// PlanScreens is how it stood when a plan was read: tasks are those that change a page, unasked those of them that the
// project's own script passes over.
export const PlanScreens = obj('PlanScreens', { ...how, tasks: arr(str), unasked: arr(str) })
export type PlanScreens = Infer<typeof PlanScreens>

type Stands = Pick<ProjectScreens, 'by' | 'start' | 'pages' | 'off' | 'why' | 'offer'>

// useProjectScreens is how it stands for a project. changed() reads it again after the app changed it, and it is read again
// when the person comes back, since a line in a terminal changes it too.
export function useProjectScreens(id: string | null): [Live<ProjectScreens>, () => void] {
  const [version, setVersion] = useKept(`screens:${id}:version`, 0)
  const [live] = useFresh(id ? `/app/screens?project=${id}` : null, ProjectScreens, version)
  return [live, useCallback(() => setVersion((n) => n + 1), [setVersion])]
}

// becauseOf is why nobody sees some pages, after a colon. forge says it of the project.
const becauseOf = (why: string) => why.replace(/^its pages need /, 'they need ').replace(/^it has /, 'the project has ')

// unseen is a sentence on pages that nobody sees, or saw, with the reason.
export const unseen = (pages: string, reason: string | null): string => `Nobody ${pages}${reason ? `: ${becauseOf(reason)}` : ''}.`

// willSee is how the reviews of a plan's tasks will see the pages that these change, in a sentence.
export function willSee(tasks: readonly string[], { by, start }: Pick<Stands, 'by' | 'start'>): string {
  const pages = pagesBy(tasks, false)
  if (by === 'hook') return `The project’s own .forge/screenshots takes pictures of ${pages}, for their reviews.`
  return `forge opens ${pages} and tries their buttons, for the reviews.${start ? ` It starts \`${start}\` for that, in a throwaway copy of the project.` : ''}`
}

// passedOver says of tasks that change a page that the project's own script takes no picture of it.
export const passedOver = (tasks: readonly string[]): string =>
  `The project’s own .forge/screenshots takes no picture of ${pagesBy(tasks, false)}: ${tasks.length === 1 ? 'its brief has' : 'their briefs have'} no Screens section.`

// howSeen is who opens a project's pages for its reviews, in a sentence.
export function howSeen({ by, start, pages, off, why, offer }: Stands): string {
  if (by === 'hook') return 'The project’s own .forge/screenshots takes them, for each task with a Screens section in its brief.'
  if (by === 'server') return `forge starts \`${start}\` in a throwaway copy of the project for that, and opens the pages there.`
  if (by) return `forge opens the pages from their files.${offer ? ` Do they need the project’s own server, \`${offer}\`? Then pick Server.` : ''}`
  if (off) return 'That is turned off here: its reviewers read the code alone.'
  if (!pages && !offer) return 'forge knows of no web pages in this one.'
  return unseen('sees them now', why)
}

// ---- what the user can change

type Named = Pick<ProjectRow, 'id' | 'name'>

const KEPT = 'It is kept in the git settings of this copy of the project, so it is for you alone.'

// letStart asks to let forge start the project's server for its reviews, with this command.
export const letStart = ({ id, name }: Named, start: string, onDone?: () => void): Ask => ({
  title: `Let forge start the server of ${name}?`,
  text: `For each review of a change to a page forge runs this command in a throwaway copy of the project, opens the page in a browser without a window, and ends it again. It counts from the next review on. ${KEPT}`,
  action: 'Let forge start it',
  request: { kind: 'screens.on', project: id, start },
  closeOnDone: true,
  onDone,
})

// startNothing asks for the way that forge comes with: it opens pages of plain files, and starts no server. off: the user
// had turned all of it off.
export const startNothing = ({ id, name }: Named, off: boolean, onDone?: () => void): Ask => ({
  title: off ? `Look at the pages of ${name} again?` : `Look at the pages of ${name} without its server?`,
  text: `forge opens those that are plain files, for each review of a change to one, and starts nothing of the project. ${KEPT}`,
  action: off ? 'Turn it on again' : 'Look at its files',
  request: { kind: 'screens.auto', project: id },
  closeOnDone: true,
  onDone,
})

export const lookNoMore = ({ id, name }: Named, onDone?: () => void): Ask => ({
  title: `Look at no page of ${name}?`,
  text: `Its reviewers read the code of a page then, and do not see it. ${KEPT}`,
  action: 'Turn it off',
  request: { kind: 'screens.off', project: id },
  closeOnDone: true,
  onDone,
})

// ---- a look now

// Tried is what a look at the pages found, as forge prints it: ok with the pictures, or the reason for which none opened.
const Taken = obj('picture', { file: str, route: nullable(str), width: num, state: optional(str), notes: arr(str) })
export const Tried = obj('look', { status: str, reason: nullable(str), images: arr(Taken) })
export type Tried = Infer<typeof Tried>

// lookNow asks for one, as a reviewer would get it of the project as it is in its folder.
export const lookNow = ({ id, name }: Named, start: string | null, onEnd: (state: CommandState) => void): Ask => ({
  title: `Look at the pages of ${name} now?`,
  text: start
    ? 'forge copies the project as it is in its folder, starts its server there with this command, opens its pages in a browser without a window, and ends all of it again. You see what a reviewer would get.'
    : 'forge copies the project as it is in its folder and opens its pages in a browser without a window. You see what a reviewer would get.',
  action: 'Look now',
  request: { kind: 'screens.try', project: id, ...(start ? { start } : {}) },
  closeOnDone: true,
  answered: (state) => !!triedIn(state),
  onEnd: (state) => state && onEnd(state),
})

// triedIn is what such a command found; null when it never came to look.
export function triedIn(state: CommandState): Tried | null {
  const [found] = outputJSON(state)
  return found && !problemsOf(Tried, found).length ? (found as Tried) : null
}

const lookOf = (id: string, file: string, of: string) => `/app/screens/${id}/look/${encodeURIComponent(file)}?of=${of}`

// pagesOf are the pages of a look. The next one names its pictures the same, so command, which took these, tells them apart.
export function pagesOf(id: string, command: string, { images }: Tried): Screen[] {
  const shots = images.map((taken): Shot => ({ title: null, ...taken, state: taken.state ?? null }))
  return screensNow(shots, (file) => lookOf(id, file, command))
}

// serverSaid is where the output of the project's server lies after a look.
export const serverSaid = (id: string, command: string): string => lookOf(id, 'look.log', command)
