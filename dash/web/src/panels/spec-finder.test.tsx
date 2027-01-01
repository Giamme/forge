// SpecFinder: a model at an effort, found by typing, for the chats, a plan's planner and a triage.
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { forgetSharedScan } from '@/lib/model-scan'
import type { ModelScan } from '@/lib/profile-draft'
import { FakeWebSocket } from '@/test/fakes'
import { SCAN } from '@/test/models'
import { renderPanel } from '@/test/panel'
import { ModelChip, SpecField } from './chat-parts'

afterEach(() => {
  cleanup()
  forgetSharedScan()
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const field = () => screen.findByRole('combobox', { name: 'Find a model' })
const options = () => screen.queryAllByRole('option').map((one) => one.textContent)
const read = () => waitFor(() => expect(screen.queryByText('Reading the models of this machine.')).toBeNull())

// open renders the chat's key with its list open, and gives the field as somebody finds it.
async function open(models: unknown, { model = 'opus:high', profiles = ['opus:high', 'sol:high:codex'] } = {}) {
  const onPick = vi.fn()
  const m = await renderPanel(<ModelChip model={model} models={profiles} onPick={onPick} />, { routes: { 'GET /app/models': models } })
  fireEvent.click(screen.getByRole('button', { name: model ? /^Model/ : 'Pick a model' }))
  return { ...m, onPick, field: await field() }
}

describe('finding a model for a chat', () => {
  it('offers what the profiles name first, then what else runs here, and says what is picked', async () => {
    const { field } = await open(SCAN)
    await waitFor(() => expect(field).toHaveFocus())
    await read()
    expect(options()).toEqual([
      'opus highclaude-opus-5-5 on claude, picked now',
      'sol highcodex is not on this machine',
      'github-copilot/gpt-7-sol mediumgpt-sol on opencode',
      'ollama/llama4 mediumLlama 4 on opencode',
    ])
    expect(within(screen.getByRole('group', { name: 'Also on this machine' })).getAllByRole('option')).toHaveLength(2)
    // An older version comes on asking, and the keys stay in the field.
    await userEvent.click(screen.getByRole('button', { name: 'Show 1 older version' }))
    expect(options()).toContain('sol mediumgithub-copilot/gpt-6.2-sol on opencode · older')
    expect(field).toHaveFocus()
    expect(screen.queryByRole('button', { name: /older/ })).toBeNull()
  })

  it('takes the first one found with Enter, at the effort typed with it', async () => {
    const { field, onPick } = await open(SCAN)
    await read()
    await userEvent.type(field, '{Enter}') // nothing is typed, and nothing is picked
    expect(onPick).not.toHaveBeenCalled()
    await userEvent.type(field, 'opus xh')
    expect(options()).toEqual(['opus xhigh'])
    await userEvent.type(field, '{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('opus:xhigh')
    await waitFor(() => expect(screen.queryByRole('combobox')).toBeNull())
  })

  it('goes through what it found with the arrow keys', async () => {
    const { field, onPick } = await open(SCAN)
    await read()
    await userEvent.type(field, 'opencode')
    expect(screen.queryByText('Also on this machine')).toBeNull()
    expect(options()).toEqual(['github-copilot/gpt-7-sol mediumgpt-sol on opencode', 'sol mediumgithub-copilot/gpt-6.2-sol on opencode · older', 'ollama/llama4 mediumLlama 4 on opencode'])
    await userEvent.type(field, '{ArrowDown}')
    expect(field).toHaveAttribute('aria-activedescendant', screen.getAllByRole('option')[1].id)
    await userEvent.type(field, '{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('sol:medium:opencode')
  })

  it('gives the model that is picked another effort with a key, and the one that was found instead', async () => {
    const { field, onPick } = await open({ ...SCAN, catalog: SCAN.catalog!.map((row) => (row.alias === 'sol' ? { ...row, efforts: ['low', 'medium', 'high'] } : row)) })
    await read()
    const efforts = (alias: string) => screen.getByRole('group', { name: `Effort of ${alias}` })
    expect(within(efforts('opus')).getByRole('button', { name: 'high' })).toHaveAttribute('aria-pressed', 'true')
    await userEvent.type(field, 'gpt-6.2')
    expect(within(efforts('sol')).getAllByRole('button').map((key) => key.textContent)).toEqual(['low', 'medium', 'high'])
    await userEvent.clear(field)
    await userEvent.click(within(efforts('opus')).getByRole('button', { name: 'max' }))
    expect(onPick).toHaveBeenLastCalledWith('opus:max')

    fireEvent.click(screen.getByRole('button', { name: /^Model/ }))
    await userEvent.type(await screen.findByRole('combobox', { name: 'Find a model' }), 'gpt-6.2')
    await userEvent.click(within(efforts('sol')).getByRole('button', { name: 'medium' })) // the one it has there already
    expect(onPick).toHaveBeenLastCalledWith('sol:medium:opencode')
  })

  it('goes on with the efforts of the one that is written out, and then with where it runs', async () => {
    const both = SCAN.catalog!.map((row) => (row.key === 'gpt-6.2-sol@codex' ? { ...row, here: true, live: true } : row))
    const { field, onPick } = await open({ ...SCAN, harnesses: { ...SCAN.harnesses, codex: { binary: 'codex', path: '/usr/bin/codex' } }, catalog: both })
    await read()
    const ghost = () => document.querySelector('[data-slot="ghost"]')?.textContent ?? ''
    await userEvent.type(field, 'so')
    expect(ghost()).toBe('sol') // what is written, and the letter that Tab writes
    await userEvent.tab()
    expect(field).toHaveValue('sol ')
    expect(field).toHaveFocus()
    expect(options()).toEqual(['sol low', 'sol mediumthe usual one', 'sol high', 'sol xhigh', 'sol max'])
    expect(field).toHaveAttribute('aria-activedescendant', screen.getByRole('option', { name: /medium/ }).id)
    await userEvent.type(field, 'hi')
    await userEvent.tab()
    expect(field).toHaveValue('sol high ')
    expect(options()).toEqual(['sol highcodex · forge’s own choice', 'sol highopencode'])
    await userEvent.type(field, '{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('sol:high')
  })

  it('asks where a model runs that no list has, keeps it, and changes and deletes it', async () => {
    const { field: first, onPick, saved, comeBack } = await open(SCAN)
    await read()
    await userEvent.type(first, 'nova')
    expect(options()).toEqual(['nova mediumclaude', 'nova mediumopencode'])
    await userEvent.tab()
    expect(first).toHaveValue('nova claude ') // and the efforts that it takes there
    expect(options()).toEqual(['nova low', 'nova mediumthe usual one', 'nova high', 'nova xhigh', 'nova max'])
    await userEvent.type(first, 'max{Enter}')
    expect(onPick).toHaveBeenLastCalledWith('nova:max:claude')
    await waitFor(() => expect(saved.get('models.own')).toEqual(['nova:max:claude']))

    comeBack()
    fireEvent.click(screen.getByRole('button', { name: /^Model/ }))
    await field()
    await read()
    const yours = screen.getByRole('group', { name: 'Yours' })
    expect(within(yours).getAllByRole('option').map((one) => one.textContent)).toEqual(['nova maxon claude'])
    // The keys for it stand under the list once the arrows are on it, for who has no pointer.
    await userEvent.type(await field(), '{ArrowDown}')
    await userEvent.click(screen.getByRole('button', { name: 'Change nova' }))
    expect(await field()).toHaveValue('nova claude max')
    expect(screen.getByRole('status')).toHaveTextContent('Changing nova')
    await userEvent.clear(await field())
    await userEvent.type(await field(), 'nova-2 opencode{Enter}')
    await waitFor(() => expect(saved.get('models.own')).toEqual(['nova-2:medium:opencode']))
    expect(onPick).toHaveBeenCalledTimes(1) // it was not the one that is picked
    expect(await field()).toHaveFocus()

    await userEvent.type(await field(), '{ArrowDown}')
    await userEvent.click(screen.getByRole('button', { name: 'Delete nova-2' }))
    await waitFor(() => expect(saved.get('models.own')).toEqual([]))
    expect(screen.queryByRole('group', { name: 'Yours' })).toBeNull()
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    await waitFor(() => expect(saved.get('models.own')).toEqual(['nova-2:medium:opencode']))
  })

  it('has one that was picked before such were kept among them, and talks with another once it is deleted', async () => {
    function Chip() {
      const [model, setModel] = useState('nova:low:opencode')
      return <ModelChip model={model} models={['opus:high']} onPick={setModel} />
    }
    await renderPanel(<Chip />, { routes: { 'GET /app/models': SCAN } })
    fireEvent.click(screen.getByRole('button', { name: /^Model/ }))
    await field()
    await read()
    expect(within(screen.getByRole('group', { name: 'Yours' })).getByRole('option')).toHaveTextContent('nova lowon opencode, picked now')
    fireEvent.click(screen.getByTitle('Delete nova'))
    expect(screen.getByRole('button', { name: /^Model\s*opus\s*(at\s*)?high/, hidden: true })).toBeInTheDocument()
    expect(await field()).toBeInTheDocument() // the list stays, for the way back
    await userEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(screen.getByRole('button', { name: /^Model\s*nova\s*(at\s*)?low/, hidden: true })).toBeInTheDocument()
  })

  it('asks whether another was meant, where a letter or two are wrong', async () => {
    const { field, onPick } = await open(SCAN)
    await read()
    await userEvent.type(field, 'opsu')
    expect(screen.queryByRole('group', { name: 'Did you mean' })).toBeNull() // two letters of four
    await userEvent.type(field, '{Backspace}{Backspace}{Backspace}pjs')
    expect(within(screen.getByRole('group', { name: 'Did you mean' })).getByRole('option')).toHaveTextContent('opus medium')
    await userEvent.type(field, '{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('opus:medium')
  })

  it('has those of the profiles before the models are read, and picks nothing that may yet be found', async () => {
    let answer = (_: ModelScan) => {}
    const { field, onPick } = await open(() => new Promise<ModelScan>((done) => (answer = done)))
    expect(options()).toEqual(['opus high, picked now', 'sol highon codex'])
    expect(screen.getByText('Reading the models of this machine.')).toBeInTheDocument()
    await userEvent.type(field, 'llama{Enter}')
    expect(options()).toEqual([])
    expect(screen.queryByText(/No model here/)).toBeNull()
    await act(async () => answer(SCAN))
    await waitFor(() => expect(options()).toEqual(['ollama/llama4 mediumLlama 4 on opencode']))
    await userEvent.type(field, '{Enter}')
    expect(onPick).toHaveBeenCalledExactlyOnceWith('ollama/llama4:medium:opencode')
  })

  it('goes on without them where they cannot be read, and reads them again on asking', async () => {
    let answers = 0
    const { field } = await open(() => (answers++ ? SCAN : new Response('{"error":"unavailable","detail":"forge gave no answer"}', { status: 503 })))
    expect(await screen.findByRole('alert')).toHaveTextContent('The models of this machine could not be read: forge gave no answer')
    expect(options()).toEqual(['opus high, picked now', 'sol highon codex'])
    await userEvent.type(field, 'nova')
    expect(options()).toEqual(['novaas it is written'])
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }))
    await waitFor(() => expect(screen.queryByRole('alert')).toBeNull())
    expect(options()).toEqual(['nova mediumclaude', 'nova mediumopencode'])
  })

  it('has the picked one in its list whoever picked it, and says when no model runs here', async () => {
    await open({ ...SCAN, catalog: [] }, { model: 'nova:low:opencode', profiles: [] })
    await read()
    expect(options()).toEqual(['nova lowon opencode, picked now'])
    cleanup()
    forgetSharedScan()
    await open({ ...SCAN, catalog: [] }, { model: '', profiles: [] })
    expect(await screen.findByText('No model runs on this machine yet: install a harness first, in the Library.')).toBeInTheDocument()
  })
})

describe('a setting that names a model', () => {
  it('goes back to the one that stands in, and gives that one another effort', async () => {
    function Planner() {
      const [spec, setSpec] = useState('')
      return <SpecField label="Planner" value={spec} standard="opus:high" models={['opus:high']} onPick={setSpec} />
    }
    await renderPanel(<Planner />, { routes: { 'GET /app/models': SCAN } })
    fireEvent.click(screen.getByRole('button', { name: "Planner: opus high, the profile's" }))
    await field()
    await read()
    expect(options().slice(0, 2)).toEqual(["The profile'sopus high, picked now", 'opus highclaude-opus-5-5 on claude'])
    await userEvent.click(within(screen.getByRole('group', { name: 'Effort of opus' })).getByRole('button', { name: 'low' }))
    await userEvent.click(await screen.findByRole('button', { name: 'Planner: opus low' }))
    expect(within(await screen.findByRole('option', { name: /^opus low/ })).getByText(', picked now')).toBeInTheDocument()
    await userEvent.type(await field(), '{ArrowDown}{Enter}')
    expect(await screen.findByRole('button', { name: "Planner: opus high, the profile's" })).toBeInTheDocument()
  })
})
