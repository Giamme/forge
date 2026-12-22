// The run events an extension's trigger may wait for (its manifest's on), in words: "When a run ends, if its
// outcome is finished".
const EVENTS: Record<string, string> = {
  'plan.ready': 'a plan waits for your approval',
  'task.status': 'a task changes state',
  'task.needs_you': 'a task needs you',
  'task.failed': 'a task fails',
  'run.verification': 'a run’s checks end',
  'run.review': 'a run’s final review ends',
  'run.ended': 'a run ends',
}

export function whenWords(event: string, when?: Record<string, string> | null): string {
  const only = Object.entries(when ?? {}).map(([field, value]) => `its ${field.replace(/_/g, ' ')} is ${value}`)
  return `When ${EVENTS[event] ?? event}${only.length ? `, if ${only.join(' and ')}` : ''}`
}
