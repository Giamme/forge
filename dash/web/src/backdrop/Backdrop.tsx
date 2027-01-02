// What lies behind Home, under all of the window's frame: the effect itself, and over the page the light that it throws on
// what stands there. Neither takes a press. It is made when Home is first seen, and kept for the next time.
//
// It fades where it can be seen to: in as Home opens, and away and back with what Home shows. With Home itself it goes at
// once, for the frame has its own ground again then and covers it; a fade that nobody saw had WebKit sort the window into
// layers and back, and draw it whole twice, while the next page was coming. On Home both are layers from the start (the
// will-change), so the fade's end takes nothing either.
import { useEffect, useLayoutEffect, useRef } from 'react'
import { usePrefsLoaded } from '@/lib/prefs'
import { useWorkbench } from '@/workbench/context'
import { useIsAway } from './away'
import { SHINE_SIZE } from './cast'
import { scene, type Scene } from './scene'
import { onStruck, useEffects } from './use-effects'

const FADES =
  'pointer-events-none absolute inset-0 opacity-0 in-data-under:will-change-[opacity] in-data-under:transition-opacity in-data-under:duration-[450ms] in-data-under:ease-out in-data-under:data-seen:opacity-100'

export function Backdrop() {
  const home = useWorkbench().resolved?.page.id === 'home'
  const loaded = usePrefsLoaded()
  const wanted = useEffects().value && loaded && home
  const away = useIsAway()
  const behind = useRef<HTMLDivElement>(null)
  const over = useRef<HTMLCanvasElement>(null)
  const kept = useRef<Scene | null>(null)
  // The frame says that it has something behind it: its parts have no ground of their own then (index.css).
  useLayoutEffect(() => {
    const frame = behind.current?.parentElement
    frame?.toggleAttribute('data-under', wanted)
    return () => frame?.removeAttribute('data-under')
  }, [wanted])
  useEffect(() => {
    if (wanted && behind.current && over.current) kept.current ??= scene(behind.current, over.current)
    kept.current?.show(wanted && !away, !wanted)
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
      <div ref={behind} data-slot="backdrop" aria-hidden="true" className={`${FADES} -z-10 overflow-hidden`} />
      <canvas ref={over} data-slot="backdrop-light" aria-hidden="true" {...SHINE_SIZE} className={`${FADES} z-10 size-full`} />
    </>
  )
}
