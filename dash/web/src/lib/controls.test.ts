// @vitest-environment node
// A plan's controls: the values the panels check before asking forge, and what forge's answer means.
import { describe, expect, it } from 'vitest'
import { controlsAnswer, controlTask } from '@/test/runs'
import type { ControlChange } from './forge'
import {
  agentNameOf,
  blocking,
  canRetry,
  changesOf,
  countOf,
  finished,
  list,
  logLine,
  minutesOf,
  modelLabel,
  parallelOf,
  planAgent,
  poolOf,
  roleAgent,
  runLevel,
  secondsOf,
  skillLines,
  skillOf,
  specOf,
  taskLevel,
} from './controls'

describe('the values a control takes', () => {
  it('counts, minutes and tasks at once', () => {
    expect(countOf(' 03 ')).toEqual({ ok: true, value: '3' })
    expect(countOf('0')).toEqual({ ok: true, value: '0' })
    expect(countOf('-1').ok).toBe(false)
    expect(countOf('1.5').ok).toBe(false)
    expect(countOf('1234567890').ok).toBe(false)
    expect(secondsOf('45')).toEqual({ ok: true, value: '2700' })
    expect(secondsOf('7.5')).toEqual({ ok: true, value: '450' })
    expect(secondsOf('0')).toEqual({ ok: true, value: '0' })
    expect(secondsOf('soon').ok).toBe(false)
    expect(minutesOf(2700)).toBe('45')
    expect(minutesOf(100)).toBe('1.67')
    expect(minutesOf(null)).toBe('')
    expect(parallelOf('4')).toEqual({ ok: true, value: '4' })
    expect(parallelOf('0').ok).toBe(false)
    expect(parallelOf('65').ok).toBe(false)
  })

  it('a spec, a pool of specs, an agent and a skill', () => {
    expect(specOf(' sol:xhigh ')).toEqual({ ok: true, value: 'sol:xhigh' })
    expect(specOf('opus:high:claude')).toEqual({ ok: true, value: 'opus:high:claude' })
    expect(specOf('').ok).toBe(false)
    expect(specOf('sol xhigh').ok).toBe(false)
    expect(specOf('a,b').ok).toBe(false)
    expect(specOf('--yes').ok).toBe(false)
    expect(specOf('sol\u0007').ok).toBe(false)
    expect(poolOf('haiku:xhigh, sonnet')).toEqual({ ok: true, value: 'haiku:xhigh,sonnet', specs: ['haiku:xhigh', 'sonnet'] })
    expect(poolOf('  ')).toEqual({ ok: true, value: '', specs: [] })
    expect(poolOf('haiku,,sonnet').ok).toBe(false)
    expect(poolOf('haiku,-x').ok).toBe(false)
    expect(agentNameOf('backend')).toEqual({ ok: true, value: 'backend' })
    expect(agentNameOf('inherit').ok).toBe(true)
    expect(agentNameOf('none').ok).toBe(true)
    expect(agentNameOf('Back End').ok).toBe(false)
    expect(skillOf('pdf')).toEqual({ ok: true, value: 'pdf' })
    expect(skillOf(`anthropic:pdf${'#'}0123abcd`).ok).toBe(true) // name#id, the id in hex
    expect(skillOf('-pdf').ok).toBe(false)
    expect(skillOf('two words').ok).toBe(false)
  })
})

describe("forge's controls answer", () => {
  it('names what a spec runs, from the answer or the registry', () => {
    const controls = controlsAnswer()
    expect(modelLabel(controls, 'sol:high')).toBe('gpt-6.2-sol on codex')
    expect(modelLabel(controls, 'opus:max')).toBe('claude-opus-5-5 on claude')
    expect(modelLabel(controls, 'opus::claude')).toBe('claude-opus-5-5 on claude')
    expect(modelLabel(controls, 'nova')).toBeNull()
    expect(modelLabel(controls, 'my-model::codex')).toBe("my-model on codex (an id forge's registry does not list)")
    expect(modelLabel(controls, 'sol,opus')).toBeNull()
  })

  it("says which findings block, at the run's threshold and a task's", () => {
    expect(blocking('P0')).toEqual(['P0'])
    expect(blocking('P2')).toEqual(['P0', 'P1', 'P2'])
    expect(list(['P0', 'P1', 'P2'])).toBe('P0, P1 and P2')
    expect(list(['P0'])).toBe('P0')
    const controls = controlsAnswer({
      tasks: { a: controlTask({ qa_threshold: 'P1' }), b: controlTask({ qa_threshold: 'none' }), c: controlTask() },
    })
    expect(runLevel(controls)).toEqual({ level: 'P2', set: true })
    expect(runLevel(controlsAnswer({ run: { ...controls.run, qa_threshold_source: 'default' } }))).toEqual({ level: 'P2', set: false })
    expect(taskLevel(controls, 'a')).toEqual({ level: 'P1', own: true })
    expect(taskLevel(controls, 'b')).toEqual({ level: 'P3', own: true })
    expect(taskLevel(controls, 'c')).toEqual({ level: 'P2', own: false })
  })

  it('knows a finished run, and which task Retry now applies to', () => {
    expect(finished(controlsAnswer())).toBe(false)
    const merged = { a: controlTask({ status: 'MERGED' }), b: controlTask({ status: 'MERGED' }) }
    expect(finished(controlsAnswer({ live: false, tasks: merged }))).toBe(true)
    expect(finished(controlsAnswer({ live: true, tasks: merged }))).toBe(false)
    const tasks = {
      failed: controlTask({ status: 'FAIL' }),
      stopped: controlTask({ status: 'RUNNING', escalation_stop: true }),
      running: controlTask({ status: 'RUNNING' }),
      asks: controlTask({ status: 'NEEDS_INPUT' }),
      merged: controlTask({ status: 'MERGED' }),
    }
    const live = controlsAnswer({ tasks })
    expect(Object.keys(tasks).filter((id) => canRetry(live, id))).toEqual(['failed', 'stopped'])
    expect(canRetry(controlsAnswer({ tasks, live: false }), 'failed')).toBe(false)
    expect(canRetry(live, 'nope')).toBe(false)
  })

  it("reads a task's agents and skills, and the plan's agent it would inherit", () => {
    const controls = controlsAnswer({
      tasks: { api: controlTask({ difficulty: 'high' }), ui: controlTask({ difficulty: 'low' }) },
      agents: {
        roles: { dwarf: { any: 'generalist', high: 'backend' }, qa: { any: '-' } },
        agents: { backend: { mode: 'isolated', skills: ['tdd'] } },
        tasks: {
          api: {
            dwarf: { agent: 'frontend', from: 'task', forced: ['pdf'], blocked: [] },
            qa: { agent: null, from: null, forced: [], blocked: ['lint'] },
            skills: ['+pdf', 'qa:-lint', 'junk'],
          },
          ui: { dwarf: { agent: 'generalist', from: 'role', forced: [], blocked: [] }, qa: { agent: null, from: null, forced: [], blocked: [] }, skills: [] },
        },
      },
    })
    expect(planAgent(controls, 'api', 'dwarf')).toBe('backend')
    expect(planAgent(controls, 'ui', 'dwarf')).toBe('generalist')
    expect(planAgent(controls, 'api', 'qa')).toBeNull()
    expect(roleAgent(controls, 'api', 'dwarf')).toEqual({ agent: 'frontend', own: true, plan: 'backend' })
    expect(roleAgent(controls, 'ui', 'dwarf')).toEqual({ agent: 'generalist', own: false, plan: 'generalist' })
    expect(skillLines(controls, 'api')).toEqual([
      { role: null, sign: '+', name: 'pdf', text: '+pdf' },
      { role: 'qa', sign: '-', name: 'lint', text: 'qa:-lint' },
    ])
    expect(roleAgent(controlsAnswer(), 'docs', 'qa')).toEqual({ agent: null, own: false, plan: null })
  })
})

describe('the change log', () => {
  const said = (over: Partial<ControlChange>) => {
    const { task, what, change } = logLine({ at: 10, actor: 'ui', action: 'set', task: null, key: null, value: null, previous: null, ...over })
    return [task, what, change].filter(Boolean).join(' ')
  }

  it('says who changed what, from what to what', () => {
    expect(logLine({ at: 10, actor: 'ui', action: 'set', task: null, key: 'max-parallel', value: '4', previous: '2' })).toEqual({
      who: 'you',
      task: null,
      what: 'Tasks at once',
      change: '2 → 4',
      refused: null,
      at: 10,
    })
    expect(said({ task: 'tests', key: 'qa-threshold', value: 'P1' })).toBe("tests Reviews block from forge's own → P1")
    expect(said({ key: 'timeout', value: '2700' })).toBe("Time limit each model's own → 45 min")
    expect(said({ action: 'pin', task: 'tests', key: 'pin', value: 'opus:high' })).toBe('tests Model of its next try forge chooses → opus:high')
    expect(said({ action: 'agent', task: 'tests', key: 'agent.qa', value: '-' })).toBe("tests Agent of its reviewer the plan's → none")
    expect(said({ action: 'models', key: 'low', value: 'dwarf=haiku' })).toBe("Models of the low tasks the plan's → dwarf=haiku")
    expect(said({ action: 'stop', value: 'now' })).toBe('Stopped now')
    expect(said({ action: 'drain' })).toBe('Paused')
    expect(said({ action: 'retry', task: 'tests', value: 'opus:high' })).toBe('tests tried again with opus:high')
    expect(said({ action: 'retry', task: 'tests' })).toBe('tests tried again')
    expect(logLine({ at: null, actor: 'ayoub', action: null })).toEqual({ who: 'ayoub', task: null, what: '?', change: '', refused: null, at: null })
    expect(said({ action: 'made-up', value: 3 })).toBe('made up unset → 3')
  })

  it('puts what forge answers on the line it answers, and shows a refusal', () => {
    const ask = { at: 10, actor: 'ui', action: 'retry', task: 'tests', key: null, value: 'answer', previous: null, request: 'r1' }
    const answer = { ...ask, at: 11, actor: 'scheduler', outcome: 'applied', reason: null }
    expect(changesOf([answer, ask])).toEqual([{ who: 'you', task: 'tests', what: 'has its answer', change: '', refused: null, at: 10 }])
    expect(changesOf([{ ...answer, outcome: 'refused', reason: 'the task is running' }, ask])).toMatchObject([{ who: 'you', refused: 'the task is running' }])
    // One whose request the log has no more stands by itself.
    expect(changesOf([{ ...answer, outcome: 'refused', reason: 'the task is running' }])).toMatchObject([{ who: 'forge', refused: 'the task is running' }])
    const told = { at: 20, actor: 'ui', action: 'steer', task: 'cart', key: 'steer', value: 'live', previous: null, sha256: 'b6' }
    const sent = { at: 21, actor: 'scheduler', action: 'steer-sent', task: 'cart', key: 'steer', value: '1', previous: null, sha256: ['b6'] }
    expect(changesOf([sent, told]).map((line) => line.what)).toEqual(['told something while it works'])
    expect(changesOf([sent]).map((line) => line.what)).toEqual(['has what it was told'])
  })
})
