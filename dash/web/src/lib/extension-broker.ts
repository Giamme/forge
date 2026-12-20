// The broker's route, as the page calls it for a frame (POST /app/extensions/call): the page knows
// whose frame a call comes from and says so; confirmed is the page's own word that the user confirmed
// a change in the app's dialog, never a frame's.
import { BridgeError, type BrokerAnswer } from './bridge-host'

export async function brokerCall(key: string, project: string, method: string, params: unknown, signal?: AbortSignal, confirmed = false): Promise<BrokerAnswer> {
  const response = await fetch('/app/extensions/call', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
    body: JSON.stringify(confirmed ? { key, project, method, params, confirmed } : { key, project, method, params }),
    signal,
  })
  const answer = (await response.json().catch(() => null)) as (BrokerAnswer & { detail?: string }) | null
  if (!response.ok || !answer) throw new BridgeError('unavailable', answer?.detail ?? `the app answered ${response.status}`)
  return answer
}
