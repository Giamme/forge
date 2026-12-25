// What an extension's page tells the app a moment after it is there, such as the number on its tab and what the next
// message to its agent is about, has its room from the start: the room that it had for this run or project the last time
// (section-last.ts). So what is beside it stays where it is.
import { useEffect, useState } from 'react'
import { keepLast, lastOf, type Last } from './section-last'

const READ = 4000 // ms after which a page has told it: what is not there by then is not coming

// useLast is how name was the last time that it was about this run or project, for as long as its page may still be on
// its way to tell. After that it keeps how it is now.
export function useLast(name: string, about: string, now: Last): Last | undefined {
  const place = JSON.stringify([name, about])
  const [here, setHere] = useState({ place, read: false })
  if (here.place !== place) setHere({ place, read: false })
  useEffect(() => {
    const timer = setTimeout(setHere, READ, { place, read: true })
    return () => clearTimeout(timer)
  }, [place])
  const read = here.place === place && here.read
  useEffect(() => {
    if (read) keepLast(name, about, now)
  })
  return read ? undefined : lastOf(name, about)
}
