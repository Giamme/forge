// What lies behind Home, under all of the window's frame: the effect itself, and over the page the light that it throws on
// what stands there. Neither takes a press. It is made when Home is first seen, and kept for the next time.
import { useEffect, useRef } from 'react'
import { usePrefsLoaded } from '@/lib/prefs'
import { useWorkbench } from '@/workbench/context'
import { useIsAway } from './away'
import { SHINE_SIZE } from './molten'
import { scene, type Scene } from './scene'
import { onStruck, useCanShow, useEffects } from './use-effects'

const FADES = 'pointer-events-none absolute inset-0 opacity-0 transition-opacity duration-[450ms] ease-out data-seen:opacity-100'

export function Backdrop() {
  const home = useWorkbench().resolved?.page.id === 'home'
  const loaded = usePrefsLoaded()
  const can = useCanShow()
  const wanted = useEffects().value && loaded && can && home
  const away = useIsAway()
  const behind = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLCanvasElement>(null)
  const kept = useRef<Scene | null>(null)
  useEffect(() => {
    if (wanted && behind.current && over.current) kept.current ??= scene(behind.current, over.current)
    kept.current?.show(wanted && !away)
  }, [wanted, away])
  useEffect(() => onStruck((at) => kept.current?.strike(at)), [])
  useEffect(
    () => () => {
      kept.current?.end()
      kept.current = null
    },
    [],
  )
  return (
    <>
      <div ref={behind} data-slot="backdrop" data-under={wanted || undefined} aria-hidden="true" className={`${FADES} -z-10`} />
      <canvas ref={over} data-slot="backdrop-light" aria-hidden="true" {...SHINE_SIZE} className={`${FADES} z-10 size-full`} />
    </>
  )
}
