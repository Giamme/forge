// The bridge between the app's page and an extension's frame (Contract 2 of the extensions plan): one
// MessagePort per frame, JSON-RPC 2.0 over it. This part is the hello the frame gets first; the methods
// come with #362.
import type { ExtensionPanelDef } from '@/workbench/registry'

// The bridge's contract version.
export const BRIDGE_VERSION = 1

// The sandbox an extension's frame runs in. Never allow-same-origin, allow-popups or allow-top-navigation.
export const FRAME_SANDBOX = 'allow-scripts allow-forms'

export interface FrameHello {
  jsonrpc: '2.0'
  method: 'hello'
  params: { version: number; extension: string; panel: string; nonce: string }
}

// helloFor is what a frame is told first, in answer to its kit's request (nonce names the request).
// Nothing secret goes in it.
export function helloFor(def: Pick<ExtensionPanelDef, 'extension' | 'panel'>, nonce: string): FrameHello {
  return { jsonrpc: '2.0', method: 'hello', params: { version: BRIDGE_VERSION, extension: def.extension, panel: def.panel, nonce } }
}

// readyNonce is the request's name when a message a frame posted on the window is the kit's request
// for the hello ({forge: 'ready', nonce}), or null.
export function readyNonce(data: unknown): string | null {
  if (!data || typeof data !== 'object') return null
  const { forge, nonce } = data as { forge?: unknown; nonce?: unknown }
  return forge === 'ready' && typeof nonce === 'string' && /^[a-z0-9]{1,64}$/.test(nonce) ? nonce : null
}

// answerUnavailable answers a request on port with the error "unavailable"; a notification gets nothing.
export function answerUnavailable(port: MessagePort, data: unknown) {
  const message = data as { jsonrpc?: string; id?: unknown } | null
  if (!message || message.jsonrpc !== '2.0' || message.id === undefined || message.id === null) return
  port.postMessage({ jsonrpc: '2.0', id: message.id, error: { code: -32601, message: 'unavailable', data: { kind: 'unavailable' } } })
}
