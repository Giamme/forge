// One beat for every lamp of what is at work. A halo begins to beat as its lamp comes, so several of them on a page went each in
// a time of its own: a flicker rather than a beat, and at each step of each of them the screen is put together anew, for as long
// as agents work. Here they all go by the clock, in the app's pages and in those of its extensions, and so does the light that
// passes along the bar of a run's stage: it sets out with every second beat. The app's pages have this file too
// (web/src/lib/beat.ts); the beat itself is drawn in forge-kit.css and in the app's index.css, and is as long in both.

const BY_THE_CLOCK = ['fd-halo', 'fd-pass-and-rest']

// beatAsOne has the lamps of a window beat together, those that are there and those that come, until what it returns is called.
export function beatAsOne(win) {
  const keepTime = (beat) => {
    if (!BY_THE_CLOCK.includes(beat.animationName)) return
    const { duration, iterations } = beat.effect.getComputedTiming()
    // Where less motion is asked for a beat takes no time, and is over.
    if (iterations === Infinity && duration > 0) beat.startTime = -(win.performance.timeOrigin % duration)
  }
  const begins = ({ target, animationName }) => {
    if (BY_THE_CLOCK.includes(animationName)) for (const beat of target.getAnimations({ subtree: true })) keepTime(beat)
  }
  win.document.getAnimations?.().forEach(keepTime) // a test's page has none
  win.document.addEventListener('animationstart', begins)
  return () => win.document.removeEventListener('animationstart', begins)
}
