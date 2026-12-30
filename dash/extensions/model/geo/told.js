// told.js: what a change says of itself while it works, such as how many faces its choice met. step (change.js) listens, and
// writes it down beside the body: { kind, ... } for each change that was done to it, with fresh true for one that made faces
// which are "new" from then on. The tools tell an AI of it.
let now = null

export const say = (what) => void (now && Object.assign(now, what))

// heard does some work and gives { out, told }: what came of it, and what was said meanwhile.
export function heard(work) {
  const before = now
  const told = {}
  now = told
  try {
    return { out: work(), told }
  } finally {
    now = before
  }
}
