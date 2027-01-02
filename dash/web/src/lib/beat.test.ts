import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { afterEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { beatAsOne } from './beat'

// What one element's beat tells of itself, and when it was told to have begun. jsdom draws no movement at all.
const beatOf = (animationName: string, timing = { duration: 2000, iterations: Infinity }) => ({
  animationName,
  effect: { getComputedTiming: () => timing },
  startTime: 480,
})
type Beat = ReturnType<typeof beatOf>

// comes puts a lamp on the page whose movements begin.
function comes(...beats: Beat[]) {
  const lamp = document.body.appendChild(document.createElement('span'))
  lamp.getAnimations = () => beats as unknown as Animation[]
  for (const { animationName } of beats) lamp.dispatchEvent(Object.assign(new Event('animationstart', { bubbles: true }), { animationName }))
}

function pageOpenedAt(time: number) {
  vi.spyOn(performance, 'timeOrigin', 'get').mockReturnValue(time)
}

afterEach(() => {
  vi.restoreAllMocks()
  document.body.replaceChildren()
  Reflect.deleteProperty(document, 'getAnimations')
})

describe('the lamps of what is at work', () => {
  it('beat by the clock, whenever each of them came', () => {
    pageOpenedAt(1_000_500) // half a second into a beat of two seconds
    const [there, first, second, light] = [beatOf('fd-halo'), beatOf('fd-halo'), beatOf('fd-halo'), beatOf('fd-pass-and-rest', { duration: 4000, iterations: Infinity })]
    document.getAnimations = () => [there] as unknown as Animation[]
    onTestFinished(beatAsOne(window))
    comes(first)
    comes(second, light)
    expect([there, first, second].map((beat) => beat.startTime)).toEqual([-500, -500, -500])
    expect(light.startTime).toBe(-500) // it sets out with every second beat
  })

  it('leave every other movement alone, and their own where less motion is asked for', () => {
    pageOpenedAt(1_000_500)
    const others = [beatOf('fd-read'), beatOf('fd-halo', { duration: 0.01, iterations: 1 }), beatOf('fd-halo', { duration: 0, iterations: Infinity })]
    onTestFinished(beatAsOne(window))
    comes(...others)
    expect(others.map((beat) => beat.startTime)).toEqual([480, 480, 480])
  })

  it('are left alone once nobody looks after them any more', () => {
    const stop = beatAsOne(window)
    stop()
    const late = beatOf('fd-halo')
    comes(late)
    expect(late.startTime).toBe(480)
  })
})

// The keyframes of a name in a sheet, and how long each of what moves by them takes.
function drawn(sheet: string, name: string) {
  const css = readFileSync(join(import.meta.dirname, sheet), 'utf8')
  const steps = new RegExp(`@keyframes ${name} \\{[\\s\\S]*?\\n\\}`).exec(css)?.[0]
  return { steps, times: [...css.matchAll(new RegExp(`animation: ${name} ([^;]+);`, 'g'))].map(([, time]) => time) }
}

// When something changes, in hundredths of the way through.
function momentsOf(keyframes: string): number[] {
  const parts = [...keyframes.matchAll(/([\d.]+)%(?:,\s*100%)? \{[^}]*steps\((\d+)\)/g)].map(([, at, steps]) => ({ at: Number(at), steps: Number(steps) }))
  return parts.slice(0, -1).flatMap(({ at, steps }, i) => Array.from({ length: steps }, (_, k) => Math.round((at + ((parts[i + 1].at - at) * (k + 1)) / steps) * 1000) / 1000))
}

describe('the beat', () => {
  const app = drawn('../index.css', 'fd-halo')
  const kit = drawn('../../../internal/extensions/kit/forge-kit.css', 'fd-halo')
  const light = drawn('../index.css', 'fd-pass-and-rest')

  it('is the same in the app and in an extension, or they could not go together', () => {
    expect(app.steps).toBeTruthy()
    expect(app).toEqual(kit)
    expect(app.times).toEqual(['calc(var(--fd-motion-slow) * 9) infinite'])
    expect(light.times).toEqual(['calc(var(--fd-motion-slow) * 18) infinite'])
  })

  // In WebKit whatever does not go in steps is drawn anew at every turn of the screen, also while nothing changes.
  it('goes in steps, and rests between two of them', () => {
    for (const { steps } of [app, light]) {
      const parts = steps!.match(/\{[^{}]+\}/g)!
      expect(parts.length).toBeGreaterThan(4)
      for (const part of parts) expect(part).toMatch(/animation-timing-function: steps\(\d+\);/)
      expect(parts.at(-1)).toContain('steps(1)')
    }
  })

  // On a run's page both go on for hours. In the window on Linux each picture is carried over whole: 24 a second took a third
  // of a processor.
  it('takes the steps of a halo and of the light at the same moments, and few of them', () => {
    const halo = momentsOf(app.steps!)
    const both = new Set([...halo.map((at) => at / 2), ...halo.map((at) => 50 + at / 2), ...momentsOf(light.steps!)])
    expect([...both].filter((at) => at % 1)).toEqual([])
    expect(halo.length).toBeLessThan(18)
    expect(both.size).toBeLessThan(60) // in 4.3 seconds
  })
})
