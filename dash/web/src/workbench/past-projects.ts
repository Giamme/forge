// What an extension's page changes in a file takes a moment: it reads the file, waits for the change before this one, and
// writes. Meanwhile the person, or another window, may pick another project, and the rest would go to a file of the same
// name there. So a call may name the project that it was begun in (forge.for of the kit), and goes to that one for a while
// longer: as long as a page that could not write yet may try again (last-moment.ts).
import { BridgeError, type CallScope } from '@/lib/bridge-host'
import type { FrameEnv, FrameProject } from './extension-methods'

const LATE = 600_000 // ms after another project was picked

export class PastProjects {
  private readonly env: Pick<FrameEnv, 'project' | 'onProject'>
  private readonly past = new Map<string, { root: string; until: number }>() // by id
  private last: FrameProject | null
  private readonly others: (id: string) => string | undefined
  readonly leave: () => void

  // others is the root of a project that the extension may read in though it is not picked (the permission projects), by
  // its id.
  constructor(env: Pick<FrameEnv, 'project' | 'onProject'>, others: (id: string) => string | undefined = () => undefined) {
    this.env = env
    this.others = others
    this.last = env.project()
    this.leave = env.onProject(() => {
      const now = env.project()
      if (this.last && this.last.id !== now?.id) this.past.set(this.last.id, { root: this.last.root, until: Date.now() + LATE })
      this.last = now
    })
  }

  // scopeOf is where a call for the project of that id goes: undefined for the picked one.
  scopeOf(id: string): CallScope | undefined {
    if (this.env.project()?.id === id) return undefined
    const was = this.past.get(id)
    if (was && was.until >= Date.now()) return { project: was.root }
    const root = this.others(id)
    if (root) return { project: root, other: true }
    throw new BridgeError('cancelled', 'the project this call was for is not the picked one any more')
  }
}
