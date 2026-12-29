// A live tool's call (Contract 7) in the page that runs the extension's background page: what the AI is answered when that
// page did not start, or has no such tool.
import { afterEach, expect, it, vi } from 'vitest'
import { BridgeError, type BridgeHost } from '@/lib/bridge-host'
import { BACKGROUND, didNotStart, joined } from './extension-frames'
import { answerCall } from './live-tools'

const call = { id: '1', key: 'user:notes', tool: 'list', title: 'List the notes', project: '/p', seconds: 30, input: {} }

afterEach(() => didNotStart(call.key, BACKGROUND, null))

it('says at once why the page that answers it did not start', async () => {
  didNotStart(call.key, BACKGROUND, 'background.js:9: SyntaxError: Unexpected token')
  await expect(answerCall(call)).resolves.toEqual({
    error: { kind: 'unavailable', message: 'the extension cannot answer: its background page did not start: background.js:9: SyntaxError: Unexpected token' },
  })
})

it('hands on what the page answers, and what it refuses', async () => {
  const ask = vi.fn().mockResolvedValueOnce({ content: [{ type: 'text', text: 'none' }] }).mockRejectedValueOnce(new BridgeError('invalid', 'no such note'))
  const leave = joined({ key: call.key, panel: BACKGROUND, host: { ask, emit: vi.fn() } as unknown as BridgeHost })
  await expect(answerCall(call)).resolves.toEqual({ content: [{ type: 'text', text: 'none' }] })
  await expect(answerCall({ ...call, changes: true })).resolves.toEqual({ error: { kind: 'invalid', message: 'no such note' } })
  // The page answers in the project the AI works in, and a tool that says of itself that it only reads is held to that.
  expect(ask.mock.calls.map((asked) => (asked[2] as { scope: object }).scope)).toEqual([{ project: '/p', reads: true }, { project: '/p', reads: false }])
  leave()
})
