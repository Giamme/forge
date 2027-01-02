// The pictures that forge took of a run's pages, for a frame that may read the runs (runs.pictures, runs.picture): each page
// once, as it was before the run and as it is now, which is what the app shows of a whole run (lib/looks.ts). A frame knows
// them by their ids: an address of the app's own is nothing that it could ask for.
import { again } from '@/lib/again'
import { BridgeError, flag, text, type CallContext, type PageMethods, type Params } from '@/lib/bridge-host'
import { FinalReviewDetail, GroupDetail, TaskDetail, type RunDetail } from '@/lib/forge'
import type { ForgeData } from '@/lib/forgedata'
import { pictured, screensOfRun, type Pictures, type Screen } from '@/lib/looks'
import { ownRepo } from '@/lib/run-repos'
import type { Shape } from '@/lib/shape'
import { ask } from '@/lib/token'

const MOST = 24 // tasks, groups and reviews that are read: of a run with more, those whose work came in last
const SHAPES = { task: TaskDetail, group: GroupDetail, run: FinalReviewDetail }

const nowOf = ({ looks }: Screen) => looks[looks.length - 1]
const beforeOf = ({ looks }: Screen) => looks.find(({ of }) => of === 'before')

interface Asked {
  run: RunDetail
  project: string // the folder of the one that the frame is about
}

export function pictureMethods(data: ForgeData, askedOf: (params: Params, call: CallContext) => Promise<Asked>): PageMethods {
  const screensFor = async (params: Params, call: CallContext): Promise<Screen[]> => {
    const { run, project } = await askedOf(params, call)
    // Of a run in several repositories a project has its own pages, under the ids that they have in a run of it alone.
    const own = ownRepo(run, project)?.name
    const sources = pictured(run)
      .filter(({ is, repo }) => !own || is === 'run' || repo === own)
      .slice(-MOST)
    await Promise.all(sources.map(({ is, path, from }) => data.read(path, SHAPES[is] as Shape<unknown>, from)))
    // One that cannot be read lacks its pictures, and the others are there.
    const screens = screensOfRun(run, new Map(sources.flatMap(({ path }): [string, Pictures][] => {
      const { value } = data.readState(path)
      return value ? [[path, value as Pictures]] : []
    })))
    return own ? screens.flatMap((screen) => (screen.repo === own ? [{ ...screen, id: screen.id.slice(own.length + 1) }] : [])) : screens
  }

  return {
    'runs.pictures': async (params, call) => ({
      pictures: (await screensFor(params, call)).map((screen) => {
        const { state, about, notes } = nowOf(screen)
        const { id, name, route, width, wide } = screen
        return { id, name, route, width, wide, state, about, notes, before: !!beforeOf(screen) }
      }),
    }),

    'runs.picture': async (params, call) => {
      const id = text(params, 'id', 2000)
      const screen = (await screensFor(params, call)).find((one) => one.id === id)
      const look = screen && (flag(params, 'before', false) ? beforeOf(screen) : nowOf(screen))
      if (!look) throw new BridgeError('unavailable', 'That run has no such picture: runs.pictures lists those that it has')
      const answer = await again(() => ask(look.address, { signal: call.signal }))
      if (!answer.ok) throw new BridgeError('unavailable', 'That picture is not there any more')
      return { type: answer.headers.get('content-type')?.split(';')[0] || 'image/png', data: await answer.arrayBuffer() }
    },
  }
}
