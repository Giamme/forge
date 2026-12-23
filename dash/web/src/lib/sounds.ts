// What an extension says by itself is heard from the app's own page. A browser lets a page be heard once somebody has
// pressed something in it. Safari, and WebKitGTK, which draws the app's own window on Linux, ask that of each page for
// itself, and what plays has to be started by a press: an extension's background page, which nobody sees or presses,
// would stay silent for good. So the app's page keeps one AudioContext, starts it at a press, and plays in it whatever
// comes later.
import type { Bytes } from './bridge-host'

const PATIENCE = 400 // ms a browser gets to start the context: where it does not let it, it never answers
const REST = 10_000 // ms without a sound after which the sound card is let go of

let context: AudioContext | null = null
let playing = 0
let resting: ReturnType<typeof setTimeout> | undefined
let hears = false

// running starts the context, as part of the press where there is one. Null: the browser does not let it.
async function running(): Promise<AudioContext | null> {
  clearTimeout(resting)
  context ??= new AudioContext()
  if (context.state !== 'running') await Promise.race([context.resume().catch(() => {}), new Promise((done) => setTimeout(done, PATIENCE))])
  rest()
  return context.state === 'running' ? context : null
}

function rest() {
  clearTimeout(resting)
  if (playing === 0) resting = setTimeout(() => void context?.suspend(), REST)
}

const PRESSES = ['click', 'keydown'] as const
let press: (() => void) | null = null

// hearPresses waits for the press that lets the page be heard, from then on.
export function hearPresses() {
  if (hears) return
  hears = true
  const listener = async () => {
    if (!(await running())) return
    press = null
    for (const name of PRESSES) document.removeEventListener(name, listener, true)
  }
  press = () => void listener()
  for (const name of PRESSES) document.addEventListener(name, listener, true)
}

// pressedInFrame is a press in an extension's page, which its kit tells of in a message to the window. In Safari it counts
// for that page alone, and the message carries it over: so this has to be called as the message is heard.
export const pressedInFrame = () => press?.()

export interface Sound {
  seconds: number
  stop: () => void
}

// playSound plays a sound once, from its beginning, and calls over when it has ended or was stopped. Null: the browser
// lets nothing be heard yet. It rejects for bytes that are no sound.
export async function playSound(data: Bytes, over: () => void): Promise<Sound | null> {
  const bytes = await new Response(data as BodyInit).arrayBuffer()
  const on = await running()
  if (!on) return null
  const buffer = await on.decodeAudioData(bytes)
  const node = new AudioBufferSourceNode(on, { buffer })
  let going = true
  const end = () => {
    if (!going) return
    going = false
    playing--
    node.disconnect()
    rest()
    over()
  }
  node.onended = end
  node.connect(on.destination)
  playing++
  clearTimeout(resting)
  node.start()
  return {
    seconds: buffer.duration,
    stop: () => {
      if (going) node.stop()
      end()
    },
  }
}
