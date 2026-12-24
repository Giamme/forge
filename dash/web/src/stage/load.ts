// forge-ui's 3D stage, from forge-ui's own files (ui/forge_ui/static), unchanged: the app bundles them
// with three.js 0.160.0 from npm, so nothing loads from a CDN and the stage works offline. Before the
// stage module runs, the plain scripts it reads as globals run (the run model, the cloud model, the
// icons), and window.ForgeTheme tells it the app's theme, as theme.js does in forge-ui's page.
import type { Stage, StageCallbacks, StageSelection } from '@forge-ui-static/scene3d.js'
import { loadCode } from '@/lib/again'
import { faces } from '@/lib/faces'
import { step } from '@/probe'

export type {
  Cloud,
  CloudCallbacks,
  CloudInsets,
  CloudLayout,
  CloudShape,
  Stage,
  StageCallbacks,
  StageLayers,
  StageMode,
  StageOverlay,
  StageSelection,
} from '@forge-ui-static/scene3d.js'

declare global {
  interface Window {
    ForgeTheme?: { resolved(): 'light' | 'dark' }
    ForgeRunModel?: unknown
    ForgeCloudModel?: unknown
  }
}

let probed: string | null | undefined

// webglMissing says why the stage cannot draw here, or null when it can: the probe forge-ui's map3d.js
// makes, which lets go of its context at once. A page asks once.
export function webglMissing(): string | null {
  if (probed !== undefined) return probed
  probed = 'WebGL is not available in this browser.'
  try {
    const canvas = document.createElement('canvas')
    const gl = (canvas.getContext('webgl2') ?? canvas.getContext('webgl')) as WebGLRenderingContext | null
    if (gl) {
      gl.getExtension('WEBGL_lose_context')?.loseContext()
      probed = null
    }
  } catch {
    // no context: the reason stands
  }
  return probed
}

// pageTheme is the theme the page shows: <html data-theme>, or the system's when it has none.
export function pageTheme(): 'light' | 'dark' {
  const chosen = document.documentElement.dataset.theme
  if (chosen === 'light' || chosen === 'dark') return chosen
  return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark'
}

let watching = false

// followTheme tells the stage when the app's theme changes, through the event forge-ui's theme.js sends.
function followTheme() {
  window.ForgeTheme ??= { resolved: pageTheme }
  if (watching) return
  watching = true
  new MutationObserver(() => window.dispatchEvent(new Event('forge-theme'))).observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['data-theme', 'data-palette-rev'],
  })
}

let stageModule: Promise<typeof import('@forge-ui-static/scene3d.js')> | null = null

function load() {
  if (!stageModule) {
    stageModule = loadCode(async () => {
      // scene3d.js reads window.ForgeRunModel as it loads, and cloud3d.js window.ForgeCloudModel. Both
      // are plain scripts that set those globals, or CommonJS modules when the bundler gives them a
      // module object (then their export is the model): either way the stage finds them on window.
      step('code asked')
      const runModel = await import('@forge-ui-static/runmodel.js')
      step('runmodel')
      window.ForgeRunModel ??= runModel.default
      const cloudModel = await import('@forge-ui-static/cloudmodel.js')
      step('cloudmodel')
      window.ForgeCloudModel ??= cloudModel.default
      await import('@forge-ui-static/icons.js')
      step('icons')
      return import('@forge-ui-static/scene3d.js')
    })
    // a failed load is tried again the next time
    stageModule.catch(() => {
      stageModule = null
    })
  }
  return stageModule
}

// The stage prints names in the app's faces (stage.css), onto pictures that would keep another one.
const PRINTED = ['--fd-font-sans', '--fd-font-mono']
const printed = () => PRINTED.map((face) => getComputedStyle(document.documentElement).getPropertyValue(face)).join()

const REDUCED_MOTION = /prefers-reduced-motion:\s*reduce/

// createStage starts forge-ui's stage in host. The caller releases it (releaseStage).
export async function createStage(host: HTMLElement, callbacks: StageCallbacks): Promise<Stage> {
  followTheme()
  step('create')
  const old = localStorage.getItem('probe.old')
  const oldFaces = async () => {
    const styles = getComputedStyle(document.documentElement)
    await Promise.allSettled(['--fd-font-sans', '--fd-font-mono'].map((face, n) => document.fonts?.load(`600 12px ${styles.getPropertyValue(face)}`).then(() => step('old face ' + n))))
  }
  const [{ createStage: create }] = await Promise.all([load().then((m) => (step('scene3d'), m)), (old ? oldFaces() : faces(printed(), 1000)).then(() => step(old ? 'faces, the old way' : 'faces'))])
  step('both')
  // The stage asks the system about reduced motion once, as it starts (scene3d.js, before its first
  // await), and its camera, beads and fades follow the answer. The app's own "Less motion"
  // (html[data-motion=less], Settings) answers that question too, whatever the system says; a stage
  // already drawn keeps its answer until its panel opens again.
  if (document.documentElement.dataset.motion !== 'less') return create(host, callbacks)
  const system = window.matchMedia
  window.matchMedia = (query: string) => {
    const list = system.call(window, query)
    if (!REDUCED_MOTION.test(query)) return list
    return Object.create(list, { matches: { value: true } }) as MediaQueryList
  }
  try {
    return create(host, callbacks)
  } finally {
    window.matchMedia = system
  }
}

// releaseStage disposes the stage, then lets go of its WebGL context at once: three.js frees what it
// drew but keeps the context until the canvas is collected, and a browser keeps only about sixteen, so a
// panel opened and closed often would start losing them.
export function releaseStage(stage: Stage, host: HTMLElement) {
  const canvas = host.querySelector('canvas')
  stage.dispose()
  const gl = (canvas?.getContext('webgl2') ?? canvas?.getContext('webgl')) as WebGLRenderingContext | null | undefined
  gl?.getExtension('WEBGL_lose_context')?.loseContext()
}

// taskOf is the task a pick on the stage is about: a task, or an attempt of one. The finish line and the
// final review are about no task.
export function taskOf(selection: StageSelection | null): string | null {
  if (!selection) return null
  const id = selection.kind === 'task' ? selection.id : selection.kind === 'execution' ? selection.task : null
  return typeof id === 'string' ? id : null
}
