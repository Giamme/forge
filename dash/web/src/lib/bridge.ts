// The bridge between the app's page and an extension's frame (Contract 2 of the extensions plan): one
// MessagePort per frame, JSON-RPC 2.0 over it. This part is the hello the frame gets first, with the
// port; the calls are lib/bridge-host.ts's.

// The bridge's contract version.
export const BRIDGE_VERSION = 1

// The sandbox an extension's frame runs in, by what its manifest's capabilities open (the server's CSP
// says the same: extensions.Sandbox). Never allow-same-origin, allow-popups or allow-top-navigation.
export function sandboxOf(capabilities: readonly string[] | undefined): string {
  return capabilities?.includes('pointer-lock') ? 'allow-scripts allow-forms allow-pointer-lock' : 'allow-scripts allow-forms'
}

// What lets a frame play sound with no click in it, once the person has clicked anywhere in the app: a key in the
// app's header is such a click, and so is the one that began a run which now has ended.
const SOUND = 'autoplay *'

// allowOf is the frame's permissions policy: nothing, but what a capability gives it. The frame's origin
// is opaque, which only * names; the address is the extension's own, and it cannot navigate away. None may read the
// clipboard: what the browser once allowed the app, it would let each of them do at any time. A page has what the person
// pastes, with the keys or with the app's own Paste (lib/extension-menu.ts).
export function allowOf(capabilities: readonly string[] | undefined): string {
  const allow: string[] = []
  if (capabilities?.includes('fullscreen')) allow.push('fullscreen *')
  if (capabilities?.includes('clipboard')) allow.push('clipboard-write *')
  if (capabilities?.includes('sound')) allow.push(SOUND)
  return allow.join('; ')
}

// allowUnseen is the same for a page nobody sees: at most to be heard.
export function allowUnseen(capabilities: readonly string[] | undefined): string {
  return capabilities?.includes('sound') ? SOUND : ''
}

export interface FrameHello<P> {
  jsonrpc: '2.0'
  method: 'hello'
  params: P & { nonce: string }
}

// helloFor is what a frame is told first, in answer to its kit's request (nonce names the request).
// Nothing secret goes in it.
export function helloFor<P extends object>(params: P, nonce: string): FrameHello<P> {
  return { jsonrpc: '2.0', method: 'hello', params: { ...params, nonce } }
}

// isHere says that a message on the window is the first word of a page: the app's own script at its head says it.
export const isHere = (data: unknown): boolean => !!data && typeof data === 'object' && (data as { forge?: unknown }).forge === 'here'

// isPress says that a message on the window is the kit's word of a press in its page (lib/sounds.ts).
export const isPress = (data: unknown): boolean => !!data && typeof data === 'object' && (data as { forge?: unknown }).forge === 'pressed'

// isKey says that it was a key.
export const isKey = (data: unknown): boolean => isPress(data) && (data as { key?: unknown }).key === true

// readyNonce is the request's name when a message a frame posted on the window is the kit's request
// for the hello ({forge: 'ready', nonce}), or null.
export function readyNonce(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const { forge, nonce } = data as { forge?: unknown; nonce?: unknown }
  return forge === 'ready' && typeof nonce === 'string' && /^[a-z0-9]{1,64}$/.test(nonce) ? nonce : null
}

// problemText is a script error that a page tells of itself, as the extension's problems have it: where, then what.
export function problemText({ message, where }: { message?: unknown; where?: unknown }): string {
  return `${typeof where === 'string' && where ? `${where.slice(0, 200)}: ` : ''}${typeof message === 'string' ? message.slice(0, 300) : 'an error'}`
}

// Broken is what the kit's watch.js posts on the window: a script error of a page whose kit does not run, and whether it
// kept the page from running at all (stopped); or that a page shows nothing since an error (empty), and shows something
// after all (empty: false).
export interface Broken {
  text: string
  stopped: boolean
  empty?: boolean
}

// brokenOf reads one, {forge: 'broken', message, where, stopped, empty}; null is any other message.
export function brokenOf(data: unknown): Broken | null {
  if (!data || typeof data !== 'object') return null
  const { forge, stopped, empty, ...problem } = data as { forge?: unknown; stopped?: unknown; empty?: unknown; message?: unknown; where?: unknown }
  return forge === 'broken' ? { text: problemText(problem), stopped: stopped === true, empty: typeof empty === 'boolean' ? empty : undefined } : null
}
