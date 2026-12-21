// The bridge between the app's page and an extension's frame (Contract 2 of the extensions plan): one
// MessagePort per frame, JSON-RPC 2.0 over it. This part is the hello the frame gets first, with the
// port; the calls are lib/bridge-host.ts's.

// The bridge's contract version.
export const BRIDGE_VERSION = 1

// The sandbox an extension's frame runs in. Never allow-same-origin, allow-popups or allow-top-navigation.
export const FRAME_SANDBOX = 'allow-scripts allow-forms'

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

// readyNonce is the request's name when a message a frame posted on the window is the kit's request
// for the hello ({forge: 'ready', nonce}), or null.
export function readyNonce(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const { forge, nonce } = data as { forge?: unknown; nonce?: unknown }
  return forge === 'ready' && typeof nonce === 'string' && /^[a-z0-9]{1,64}$/.test(nonce) ? nonce : null
}
