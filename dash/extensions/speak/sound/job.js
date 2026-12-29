// job.js: work that may take a while, as the app shows it: in its status bar, with a key that stops it.
const LONG = 1500 // ms of work from which on it shows
const OFTEN = 500 // ms between two words on how far it is

const wait = (ms) => new Promise((done) => setTimeout(done, ms))

// shown does some work, which gets signal, to end early by, and on, to say how far it is (0 to 1). stop says that somebody
// wants it to end: the caller's own, which the key in the status bar ends too.
export async function shown(bridge, text, work, { stop = new AbortController(), on = () => {} } = {}) {
  const { jobs } = bridge
  let busy = true
  let told = 0
  let far = 0
  const tell = (mine) => mine && busy && jobs.progress({ id: mine.id, done: far })
  const job = wait(LONG).then(() => (busy ? jobs.start({ title: 'Speak', text }) : null)).catch(() => null) // another one is at work: this one is not shown then
  job.then(tell).catch(() => {}) // it is over
  const off = bridge.on('jobs.stop', ({ id }) => job.then((mine) => mine?.id === id && stop.abort()))
  try {
    return await work({
      signal: stop.signal,
      on: (share) => {
        on(share)
        far = share
        if (Date.now() - told < OFTEN) return
        told = Date.now()
        job.then(tell).catch(() => {})
      },
    })
  } finally {
    busy = false
    off()
    job.then((mine) => mine && jobs.end({ id: mine.id })).catch(() => {}) // the app ended it
  }
}
