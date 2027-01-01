// news.js: when a page reads its project anew: at once where the app tells of something and somebody looks, and once they
// look again where they did not. Nothing tells of a commit, or of another branch, so it looks for those now and then.

const GIT = 20_000 // ms between two such looks

// soon does something a moment later, once for all who ask until then.
export function soon(work, ms) {
  let timer = 0
  return () => {
    timer ||= setTimeout(() => {
      timer = 0
      work()
    }, ms)
  }
}

export class News {
  // mine says that what an action of the extension changed is read already, by whoever asked for it.
  constructor(forge, desk, { mine = () => false } = {}) {
    Object.assign(this, { desk, visible: true, behind: false, at: Date.now() })
    const files = soon(() => this.anew(), 150)
    forge.on('files.changed', files)
    forge.on('action.ended', ({ project }) => project === desk.project?.root && !mine() && files())
    forge.on('runs.changed', ({ runs }) => runs && this.isThere && desk.ran(runs).catch(() => {}))
    forge.on('visible.changed', ({ visible }) => {
      this.visible = visible
      if (this.behind) this.anew()
      else this.look()
    })
    addEventListener('focus', () => Date.now() - this.at > 2000 && this.anew())
    setInterval(() => this.look(), 4000)
    forge.runs.follow({}).catch(() => {}) // runs.changed comes from here on
  }

  get isThere() {
    const { project } = this.desk
    return !!project && !project.missing
  }

  anew() {
    this.behind = !this.visible
    if (!this.visible || !this.isThere) return null
    this.at = Date.now()
    return this.desk.look()
  }
  look() {
    return this.visible && document.visibilityState !== 'hidden' && Date.now() - this.at > GIT ? this.anew() : null
  }
}
