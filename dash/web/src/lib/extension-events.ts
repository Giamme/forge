// The run events an extension's trigger may wait for (its manifest's on), in words: "When a run ends, if its
// outcome is finished", and "after a run ended" once one did.
const EVENTS: Record<string, [happens: string, happened: string]> = {
  'plan.ready': ['a plan waits for your approval', 'a plan was ready'],
  'task.status': ['a task changes state', 'a task changed state'],
  'task.needs_you': ['a task needs you', 'a task needed you'],
  'task.failed': ['a task fails', 'a task failed'],
  'run.verification': ['a run’s checks end', 'a run’s checks ended'],
  'run.review': ['a run’s final review ends', 'a run’s final review ended'],
  'run.ended': ['a run ends', 'a run ended'],
}

export function whenWords(event: string, when?: Record<string, string> | null): string {
  const only = Object.entries(when ?? {}).map(([field, value]) => `its ${field.replace(/_/g, ' ')} is ${value}`)
  return `When ${EVENTS[event]?.[0] ?? event}${only.length ? `, if ${only.join(' and ')}` : ''}`
}

// afterWords is what an action followed, from the name the log keeps of the event: "run.ended #12".
export const afterWords = (label: string): string => `after ${EVENTS[label.replace(/ #\d+$/, '')]?.[1] ?? label}`
