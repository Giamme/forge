// The replay of a run on the Run map, as forge-ui replays one (app.js): Replay plays the run from its
// start, or from where it was paused, at the chosen speed; the slider jumps to a moment; Live goes back
// to the run as it is now. The stage moves every frame, the panel's readouts four times a second. All of it
// goes by the run's own clock (runmodel.js runClock), which passes over the hours in which nothing ran.
import { useCallback, useEffect, useRef, useState, type RefObject } from 'react'
import type { Stage } from '@/stage/load'
import type { RunDetail } from './forge'
import type { RunClock, RunModel } from './runmap'

export interface Replay {
  // seconds since the epoch, or null: the run as it is now
  at: number | null
  playing: boolean
  // what the slider spans, or null while the run has not started
  clock: RunClock | null
  toggle(): void
  // jumps to a share of the clock, from 0 (its start) to 1 (its end); stops a replay that plays
  scrub(share: number): void
  live(): void
}

const now = () => Date.now() / 1000

export function useReplay(run: RunDetail | null, model: RunModel, speed: number, stageRef: RefObject<Stage | null>): Replay {
  const [at, setAt] = useState<number | null>(null)
  const [playing, setPlaying] = useState(false)
  const frame = useRef<number | null>(null)
  // the replay's time and what a frame reads, at frame rate, outside React's state
  const time = useRef<number | null>(null)
  const current = useRef({ run, model, speed })
  useEffect(() => {
    current.current = { run, model, speed }
  }, [run, model, speed])

  const stop = useCallback(() => {
    if (frame.current !== null) cancelAnimationFrame(frame.current)
    frame.current = null
    setPlaying(false)
  }, [])

  // another run, or none: back to live (a frame of the replay that plays stops by itself)
  const key = run?.key ?? null
  const [replayed, setReplayed] = useState(key)
  if (replayed !== key) {
    setReplayed(key)
    setAt(null)
    setPlaying(false)
  }
  useEffect(() => {
    time.current = null
  }, [key])

  useEffect(() => stop, [stop])

  const clock = run ? model.runClock(run, { now: now() }) : null

  const toggle = useCallback(() => {
    if (frame.current !== null) {
      // paused: the readouts catch up with the stage, which moved every frame
      stop()
      setAt(time.current)
      return
    }
    const { run: shown, model: rm } = current.current
    const from = shown ? rm.runClock(shown, { now: now() }) : null
    if (!from) return
    const playedKey = shown!.key
    let t = time.current === null || time.current >= from.end ? from.start : time.current
    let last = performance.now()
    let painted = 0
    const step = (stamp: number) => {
      const { run: latest, speed: pace } = current.current
      const clock = latest && latest.key === playedKey ? rm.runClock(latest, { now: now() }) : null
      if (!clock) {
        stop()
        return
      }
      t = Math.min(clock.end, clock.time(clock.at(t) + pace * Math.min(0.25, (stamp - last) / 1000)))
      last = stamp
      time.current = t
      stageRef.current?.setReplay(t)
      const ended = t >= clock.end
      if (ended || stamp - painted > 250) {
        painted = stamp
        setAt(t)
      }
      if (ended) {
        frame.current = null
        setPlaying(false)
        return
      }
      frame.current = requestAnimationFrame(step)
    }
    time.current = t
    setAt(t)
    setPlaying(true)
    frame.current = requestAnimationFrame(step)
  }, [stageRef, stop])

  const scrub = useCallback(
    (share: number) => {
      const { run: shown, model: rm } = current.current
      const clock = shown ? rm.runClock(shown, { now: now() }) : null
      if (!clock) return
      stop()
      const t = clock.time(clock.total * Math.min(1, Math.max(0, share)))
      time.current = t
      setAt(t)
    },
    [stop],
  )

  const live = useCallback(() => {
    stop()
    time.current = null
    setAt(null)
  }, [stop])

  return { at, playing, clock, toggle, scrub, live }
}
