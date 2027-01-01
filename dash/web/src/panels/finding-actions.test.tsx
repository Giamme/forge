// What a finding's keys do: an issue shows as it will stand on GitHub before anything goes there, and where none can go, a
// draft is kept.
import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { CommandState } from '@/lib/commands'
import type { Finding } from '@/lib/projects'
import { renderPanel } from '@/test/panel'
import { FindingActions } from './finding-actions'

const ONE = 'aaaaaaaaaaaa'
const TWO = 'bbbbbbbbbbbb'

const finding = (fp: string, over: Partial<Finding> = {}): Finding =>
  ({ fp, record_fp: fp, status: 'open', severity: 'P2', summary: 'Refund retries reuse the key', fileable: true, ...over }) as Finding

const command = (id: string, body: Record<string, unknown>): CommandState => ({
  id,
  kind: String(body.kind),
  line: `forge ${id}`,
  copy: `forge ${id}`,
  state: 'prepared',
  output: [],
  prepared: 1,
  timeout: 300,
  ...(body.dry_run ? { dry_run: true } : {}),
})

async function render(rows: Finding[], repo: string | null | undefined = 'lantern/shop') {
  const bodies: Record<string, unknown>[] = []
  const onDone = vi.fn()
  const h = await renderPanel(<FindingActions project="1a2b3c4d" repo={repo} id="detail" rows={rows} onDone={onDone} />, {
    routes: {
      'POST /app/commands': (body: Record<string, unknown>) => {
        bodies.push(body)
        return command(body.dry_run ? 'dry' : 'real', body)
      },
      'POST /app/commands/dry/run': { ...command('dry', { kind: 'findings.file', dry_run: true }), state: 'running' },
      'POST /app/commands/real/run': { ...command('real', { kind: 'findings.file' }), state: 'running' },
    },
  })
  // says ends a command that was started, with its answer.
  const says = async (id: 'dry' | 'real', answer: unknown) => {
    await waitFor(() => expect(h.fetch.mock.calls.map(([path]) => String(path))).toContain(`/app/commands/${id}/run`))
    h.event(`command:${id}`, { ...command(id, { kind: 'findings.file', dry_run: id === 'dry' }), state: 'done', exit: 0, started: 2, ended: 3, output: [{ stream: 'out', text: JSON.stringify(answer) }] })
  }
  return { h, bodies, onDone, says }
}

const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }))
const DRAFT = { title: 'Refunds can be paid twice', body: '## Finding\n> Refund retries reuse the `key`\n\n<!-- forge:finding fp=aaaaaaaaaaaa source=forge:plan/refunds -->', same_title: null }

describe('the keys of a finding', () => {
  it('shows an issue as it will stand on GitHub, files it once you confirm, and leads to it', async () => {
    const { bodies, onDone, says } = await render([finding(ONE)])
    press('File as an issue')
    const title = screen.getByRole('textbox', { name: 'Issue title (optional)' })
    expect(title).toHaveAttribute('placeholder', 'forge writes one from the finding')
    fireEvent.change(title, { target: { value: ' Refunds can be paid twice ' } })
    press('Continue')
    const dialog = within(await screen.findByRole('alertdialog', { name: 'File this finding on GitHub?' }))
    expect(dialog.getByText('lantern/shop')).toBeInTheDocument()
    const request = { kind: 'findings.file', project: '1a2b3c4d', fps: [ONE], title: 'Refunds can be paid twice' }
    await waitFor(() => expect(bodies).toEqual([{ ...request, dry_run: true }]))

    await says('dry', { repo: 'lantern/shop', already_filed: [], drafts: [DRAFT] })
    expect(await dialog.findByText('Refunds can be paid twice')).toBeInTheDocument()
    const text = within(dialog.getByRole('group', { name: 'What the issue “Refunds can be paid twice” says' }))
    expect(text.getByRole('heading', { name: 'Finding' })).toBeInTheDocument()
    expect(text.getByText('key').tagName).toBe('CODE')
    expect(text.queryByText(/forge:finding/)).toBeNull() // the mark that forge knows it by is for forge
    await waitFor(() => expect(dialog.getByRole('button', { name: 'File on GitHub' })).toBeEnabled())
    expect(bodies[1]).toEqual(request)
    expect(onDone).not.toHaveBeenCalled()

    fireEvent.click(dialog.getByRole('button', { name: 'File on GitHub' }))
    await says('real', { repo: 'lantern/shop', already_filed: [], drafts: [{ title: DRAFT.title }], created: [{ title: DRAFT.title, url: 'https://github.com/lantern/shop/issues/12' }] })
    const filed = within(await dialog.findByRole('list', { name: 'Filed' }))
    expect(filed.getByRole('link', { name: '#12' })).toHaveAttribute('href', 'https://github.com/lantern/shop/issues/12')
    expect(onDone).toHaveBeenCalledTimes(1)
  })

  it('files of several only those that forge can, under a title for all or one of each', async () => {
    const { bodies, says } = await render([finding(ONE), finding(TWO, { fileable: false }), finding('cccccccccccc')])
    press('File as an issue')
    expect(screen.getByText('forge can file 2 of these 3: the tasks of the others have not passed yet, or their runs are gone.')).toBeInTheDocument()
    expect(screen.getByRole('textbox', { name: 'One title for all (optional)' })).toHaveAttribute('placeholder', 'without it, an issue for each')
    press('Continue')
    const dialog = within(await screen.findByRole('alertdialog', { name: 'File 2 findings on GitHub?' }))
    await waitFor(() => expect(bodies).toEqual([{ kind: 'findings.file', project: '1a2b3c4d', fps: [ONE, 'cccccccccccc'], dry_run: true }]))
    await says('dry', { drafts: [DRAFT, { title: 'The key is logged', body: 'Said twice', same_title: 'https://github.com/lantern/shop/issues/7' }], already_filed: [] })
    expect(await dialog.findByText(/“The key is logged” stays out: an open issue has that title already/)).toBeInTheDocument()
    expect(dialog.getByRole('link', { name: '#7' })).toBeInTheDocument()
    expect(await dialog.findByRole('button', { name: 'File on GitHub' })).toBeInTheDocument()
  })

  it('offers nothing to confirm where all of it is on GitHub', async () => {
    const { bodies, says } = await render([finding(ONE)])
    press('File as an issue')
    press('Continue')
    const dialog = within(await screen.findByRole('alertdialog'))
    await waitFor(() => expect(bodies).toHaveLength(1))
    await says('dry', { drafts: [], already_filed: [{ finding: 'x', issue: 'https://github.com/lantern/shop/issues/3', state: 'OPEN' }] })
    expect(await dialog.findByRole('link', { name: '#3' })).toBeInTheDocument()
    expect(dialog.queryByRole('button', { name: 'File on GitHub' })).toBeNull()
    expect(bodies).toHaveLength(1)
  })

  it('keeps a draft for later, and where a project is not on GitHub only that', async () => {
    const { bodies } = await render([finding(ONE, { status: 'to-file', draft: { title: 'Refunds twice', body: '' } })])
    press('File as an issue')
    expect(screen.getByRole('textbox')).toHaveAttribute('placeholder', 'Refunds twice') // the title it has
    press('Only keep a draft')
    expect(await screen.findByRole('alertdialog', { name: 'Keep a draft of this finding?' })).toHaveTextContent('Nothing goes to GitHub')
    await waitFor(() => expect(bodies).toEqual([{ kind: 'findings.to-file', project: '1a2b3c4d', fps: [ONE] }]))
  })

  it.each([
    ['', true, 'This project is not on GitHub, so forge can only keep a draft.'],
    [null, false, 'forge could not find out where on GitHub this project is, so it can only keep a draft now.'],
    ['lantern/shop', false, 'Its task has not passed yet, or its run is gone: forge can only keep a draft now.'],
  ])('says why only a draft can be kept (%s, %s)', async (repo, fileable, why) => {
    const { bodies } = await render([finding(ONE, { fileable })], repo)
    press('File as an issue')
    expect(screen.getByText(why)).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Continue' })).toBeNull()
    fireEvent.change(screen.getByRole('textbox'), { target: { value: 'Refunds twice' } })
    press('Keep a draft')
    await waitFor(() => expect(bodies).toEqual([{ kind: 'findings.to-file', project: '1a2b3c4d', fps: [ONE], title: 'Refunds twice' }]))
  })

  it('closes one for a reason, or by the commit that mended it, and opens it again', async () => {
    const { bodies } = await render([finding(ONE), finding(TWO, { status: 'fixed' })])
    press('Mark fixed')
    expect(screen.getByRole('button', { name: 'Continue' })).toBeDisabled()
    fireEvent.change(screen.getByRole('textbox', { name: 'Why, or the commit that fixed it' }), { target: { value: '3f9a0c1' } })
    press('Continue')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'findings.fix', project: '1a2b3c4d', fps: [ONE, TWO], commit: '3f9a0c1' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    press('Dismiss')
    fireEvent.change(screen.getByRole('textbox', { name: 'Why it needs no work' }), { target: { value: 'not ours' } })
    press('Continue')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'findings.dismiss', project: '1a2b3c4d', fps: [ONE, TWO], reason: 'not ours' }))
    fireEvent.click(await screen.findByRole('button', { name: 'Cancel' }))
    press('Reopen')
    await waitFor(() => expect(bodies.at(-1)).toEqual({ kind: 'findings.reopen', project: '1a2b3c4d', fps: [ONE, TWO] }))
  })
})
