// history.js: undo and redo for an extension that is an app: import { history } from './~kit/history.js'.
//
//   const h = history({ most: 200, changed: () => draw() })
//   await h.do({ title: 'Move', by: 'You', undo: async () => …, redo: async () => … })
//   h.undo(), h.redo(), h.steps, h.at
//
// A step that names the same thing as the last one within a moment (join: 'move:hero') joins it, so a
// drag is one step.

export function history({ most = 200, changed = () => {}, window: within = 600 } = {}) {
  let steps = []
  let at = 0
  let busy = Promise.resolve()

  // One after the other: an undo waits for what is still being done.
  const next = (work) => {
    const run = busy.then(work)
    busy = run.catch(() => {})
    return run
  }

  return {
    get steps() {
      return steps
    },
    // at is how many of the steps are done: the rest were undone.
    get at() {
      return at
    },
    get canUndo() {
      return at > 0
    },
    get canRedo() {
      return at < steps.length
    },
    // do keeps a step, and carries it out first unless it says it was done already.
    do: (step) =>
      next(async () => {
        if (!step.done) await step.redo()
        const last = steps[at - 1]
        const now = Date.now()
        steps = steps.slice(0, at)
        if (last && step.join && last.join === step.join && last.by === step.by && now - last.when < within) {
          steps[at - 1] = { ...last, redo: step.redo, when: now }
        } else {
          steps.push({ ...step, when: now })
          if (steps.length > most) steps.shift()
          at = steps.length
        }
        changed()
      }),
    undo: () =>
      next(async () => {
        if (!at) return null
        const step = steps[at - 1]
        await step.undo()
        at--
        changed()
        return step
      }),
    redo: () =>
      next(async () => {
        if (at >= steps.length) return null
        const step = steps[at]
        await step.redo()
        at++
        changed()
        return step
      }),
    // to goes back or on until `count` steps are done, for a list of the steps to pick from.
    async to(count) {
      while (at > count) await this.undo()
      while (at < count && at < steps.length) await this.redo()
    },
    clear() {
      steps = []
      at = 0
      changed()
    },
  }
}
