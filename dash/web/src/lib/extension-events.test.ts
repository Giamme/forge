import { expect, it } from 'vitest'
import { afterWords, whenWords } from './extension-events'

it('says a run event in words, before it happens and after', () => {
  expect(whenWords('run.ended', { outcome: 'finished' })).toBe('When a run ends, if its outcome is finished')
  expect(afterWords('run.ended #12')).toBe('after a run ended')
  expect(afterWords('task.needs_you #3')).toBe('after a task needed you')
})

it('names an event it does not know as the extension does', () => {
  expect(whenWords('run.moved')).toBe('When run.moved')
  expect(afterWords('run.moved #4')).toBe('after run.moved #4')
})
