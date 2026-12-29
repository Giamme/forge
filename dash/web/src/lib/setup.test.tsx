import { fireEvent, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { renderPanel } from '@/test/panel'
import { useProfiles } from './plans'
import { readable, useSetup, type Profile } from './setup'

afterEach(() => vi.unstubAllGlobals())

// A profile as its file holds it, which nothing has checked.
const profile = (body: unknown, problems?: string[]) => ({ name: 'odd', level: 'user', default: false, problems, body }) as Profile

describe('readable', () => {
  it('keeps a profile that forge can use as it is', () => {
    const body = { source: '#86', routing: { dwarf: { low: ['haiku'], any: ['opus:high'] }, planner: 'opus:high', escalate_after: 2 }, policy: { timeout: 900 }, gates: { drift: 'on' }, note: 'mine' }
    expect(readable(profile(body, [])).body).toEqual(body)
  })

  it('leaves out what the pages cannot show, also where forge named no problem', () => {
    const body = { routing: { dwarf: 'opus', qa: { low: 'x', high: ['opus:high'], any: [7] }, planner: 7, final_reviewer: '' }, policy: ['x'] }
    expect(readable(profile(body)).body).toEqual({ routing: { qa: { high: ['opus:high'] } } })
    expect(readable(profile({ routing: 'opus' })).body).toEqual({ routing: {} })
    for (const none of [null, 'x', 7, ['x']]) expect(readable(profile(none)).body).toBeUndefined()
  })

  it('leaves out each thing forge names as a problem, so that what is left can be saved', () => {
    const problems = ['routing.dwarfs: unknown key (known: dwarf, qa)', 'routing.qa.low: not a non-empty list of specs', "gates.drift.mode: 'maybe' is not one of off, shadow, on", 'gates.forward.force: not true or false', 'budget: not an object']
    const body = { routing: { dwarfs: {}, dwarf: { any: ['opus'] }, qa: { low: [], high: ['opus'] } }, gates: { drift: 'maybe', forward: { mode: 'on', force: 'x' } }, budget: 7 }
    expect(readable(profile(body, problems)).body).toEqual({ routing: { dwarf: { any: ['opus'] }, qa: { high: ['opus'] } }, gates: { forward: { mode: 'on' } } })
    expect(body.routing.dwarfs).toEqual({}) // the answer itself stays as it came
  })
})

describe("forge's setup", () => {
  const setup = (name: string, ...more: string[]) => ({
    setup: { answers: {}, done: true },
    profiles: { default: { name, level: 'user' }, profiles: ['mine', 'lite', ...more].map((one) => ({ name: one, level: 'user', default: one === name })) },
  })

  function ProfilesPage() {
    const { value, again } = useSetup()
    return (
      <button type="button" onClick={again}>
        {`default ${value?.profiles.default?.name}`}
      </button>
    )
  }
  function NewRun() {
    return <p>{`offers ${useProfiles().value?.map((p) => (p.default ? `${p.name}*` : p.name)).join(' ')}`}</p>
  }

  it('is one answer: a profile made or made the default on its page is so in New run at once', async () => {
    let answer = setup('mine')
    const h = await renderPanel(
      <>
        <ProfilesPage />
        <NewRun />
      </>,
      { routes: { 'GET /app/setup': () => answer } },
    )
    expect(await screen.findByText('offers mine* lite')).toBeInTheDocument()
    expect(h.fetch.mock.calls.filter(([path]) => path === '/app/setup')).toHaveLength(1)
    answer = setup('lite', 'fast')
    fireEvent.click(screen.getByRole('button', { name: 'default mine' }))
    expect(await screen.findByText('offers mine lite* fast')).toBeInTheDocument()
    await waitFor(() => expect(screen.getByRole('button', { name: 'default lite' })).toBeInTheDocument())
  })
})
