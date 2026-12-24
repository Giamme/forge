// The folder picker: browse to a repository instead of typing its path.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { crumbs, folderURL, holds, startAt, type FolderListing } from '@/lib/folders'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
import { runSummary } from '@/test/runs'
import { RepoChip } from '@/panels/chat-parts'

afterEach(() => {
  vi.unstubAllGlobals()
  FakeWebSocket.all = []
})

const ROOTS = ['/']
const home: FolderListing = {
  path: '/home/me',
  parent: '/home',
  home: '/home/me',
  repo: false,
  top: '',
  folders: [
    { name: 'notes', path: '/home/me/notes', repo: false },
    { name: 'src', path: '/home/me/src', repo: false },
  ],
  more: false,
  roots: ROOTS,
}
const src: FolderListing = {
  path: '/home/me/src',
  parent: '/home/me',
  home: '/home/me',
  repo: false,
  top: '',
  folders: [
    { name: 'blog', path: '/home/me/src/blog', repo: true },
    { name: 'shop', path: '/home/me/src/shop', repo: true },
  ],
  more: false,
  roots: ROOTS,
}

describe('Folder picker', () => {
  it('browses from home to a repository and picks it', async () => {
    const picked: string[] = []
    await renderPanel(<RepoChip repo="" onPick={(path) => picked.push(path)} />, {
      routes: { '/app/folders': home, [folderURL('/home/me/src', false)]: src, [folderURL('/home/me', false)]: home },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Pick a repository' }))
    await userEvent.click(await screen.findByRole('button', { name: /Browse folders/ }))
    const dialog = await screen.findByRole('dialog', { name: "Pick the repository's folder" })
    const list = await within(dialog).findByRole('listbox', { name: 'Folders in /home/me' })
    expect(within(list).getAllByRole('option').map((o) => o.textContent)).toEqual(['notes', 'src'])
    // The keys: down twice picks src, Enter opens it.
    list.focus()
    await userEvent.keyboard('{ArrowDown}{ArrowDown}{Enter}')
    const inSrc = await within(dialog).findByRole('listbox', { name: 'Folders in /home/me/src' })
    expect(within(inSrc).getAllByRole('option')[1]).toHaveTextContent('shopRepository')
    await userEvent.click(within(inSrc).getByRole('option', { name: /shop/ }))
    expect(within(dialog).getByText('/home/me/src/shop')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use this folder' }))
    expect(picked).toEqual(['/home/me/src/shop'])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  it('finds one of many repositories by its name or its folder, with the keys alone', async () => {
    const picked: string[] = []
    const h = await renderPanel(<RepoChip repo="/src/r3" onPick={(path) => picked.push(path)} />)
    const runs = (many: number) => ({ runs: Array.from({ length: many }, (_, i) => runSummary({ key: `k${i}`, repo: `/src/r${i}`, repo_root: `/src/r${i}`, updated: 100 - i })) })
    h.send('runs', runs(8))
    await userEvent.click(screen.getByRole('button', { name: /Repository/ }))
    // A few are read at a glance: a key each, and no field to find one.
    expect(await screen.findByRole('button', { name: 'r7' })).toBeInTheDocument()
    expect(screen.queryByRole('combobox', { name: 'Find a repository' })).not.toBeInTheDocument()
    await userEvent.keyboard('{Escape}')
    h.send('runs', runs(30))
    await userEvent.click(screen.getByRole('button', { name: /Repository/ }))
    const find = await screen.findByRole('combobox', { name: 'Find a repository' })
    await waitFor(() => expect(find).toHaveFocus())
    const list = () => within(screen.getByRole('listbox', { name: 'Repositories' })).getAllByRole('option').map((o) => o.textContent)
    expect(list()).toHaveLength(30)
    expect(list()[3]).toBe('r3, picked now')
    // Enter takes nothing before a word is written or a key moved.
    await userEvent.keyboard('{Enter}')
    expect(picked).toEqual([])
    await userEvent.keyboard('src r2')
    expect(list()).toEqual(['r2', ...Array.from({ length: 10 }, (_, i) => `r2${i}`)])
    await userEvent.keyboard('nothing')
    expect(screen.getByText('No repository here is called that.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Browse folders/ })).toBeInTheDocument()
    await userEvent.clear(find)
    await userEvent.keyboard('r2{ArrowDown}{Enter}')
    expect(picked).toEqual(['/src/r20'])
  })

  it('looks at a typed folder before it takes it: the repository it is in, or what is wrong', async () => {
    const picked: string[] = []
    const at = (path: string, top: string) => ({ ...home, path, top, folders: [] })
    let slow: (listing: object) => void = () => {}
    await renderPanel(<RepoChip repo="" onPick={(path) => picked.push(path)} />, {
      routes: {
        [folderURL('~/notes', false)]: at('/home/me/notes', ''),
        [folderURL('/home/me/src/shop/api', false)]: at('/home/me/src/shop/api', '/home/me/src/shop'),
        [`GET ${folderURL('/home/me/src/blog', false)}`]: () => new Promise((done) => (slow = done)),
      },
    })
    await userEvent.click(screen.getByRole('button', { name: 'Pick a repository' }))
    const field = await screen.findByRole('textbox', { name: 'Another folder' })
    await userEvent.type(field, '~/notes{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('notes is not a git repository, and a run needs one. Run git init in it first.')
    expect(field).toHaveAttribute('aria-invalid', 'true')
    // Typing on takes the words away. A folder that is not there has its own.
    await userEvent.type(field, 'x')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.type(field, '{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('There is no folder at ~/notesx.')
    // An answer that comes after one went on typing changes nothing.
    await userEvent.clear(field)
    await userEvent.type(field, '/home/me/src/blog{Enter}/')
    slow(at('/home/me/src/blog', '/home/me/src/blog'))
    await userEvent.clear(field)
    await userEvent.type(field, '/home/me/src/shop/api{Enter}')
    await waitFor(() => expect(picked).toEqual(['/home/me/src/shop']))
    expect(screen.queryByRole('textbox', { name: 'Another folder' })).not.toBeInTheDocument()
  })

  it('goes up with Backspace and says when a folder is not a repository', async () => {
    await renderPanel(<RepoChip repo="/home/me/src/gone" onPick={() => {}} />, {
      routes: { '/app/folders': home, [folderURL('/home/me', false)]: home },
    })
    await userEvent.click(screen.getByRole('button', { name: /Repository/ }))
    await userEvent.click(await screen.findByRole('button', { name: /Browse folders/ }))
    const dialog = await screen.findByRole('dialog')
    // The repository's folder is gone: the picker opens home.
    const list = await within(dialog).findByRole('listbox', { name: 'Folders in /home/me' })
    expect(within(dialog).getByText('/home/me: no .git here')).toBeInTheDocument()
    expect(within(dialog).getByRole('navigation', { name: 'Folders above' })).toHaveTextContent('/homeme')
    list.focus()
    await userEvent.keyboard('{Backspace}')
    // /home is not served here: the error shows, the last listing stays.
    await waitFor(() => expect(within(dialog).getByRole('alert')).toBeInTheDocument())
    expect(within(dialog).getByRole('listbox', { name: 'Folders in /home/me' })).toBeInTheDocument()
  })
})

describe('a folder that holds the home folder', () => {
  it('is that folder itself and each one above it', () => {
    expect(['/home/me', '/home', '/', '/home/me/src', '/home/mel', '/srv'].map((path) => holds(path, '/home/me'))).toEqual([true, true, true, false, false, false])
    expect(['C:\\Users\\me', 'C:\\', 'C:\\Users\\me\\src', 'D:\\'].map((path) => holds(path, 'C:\\Users\\me'))).toEqual([true, true, false, false])
  })
})

describe('crumbs', () => {
  it('splits Linux, Windows and share paths', () => {
    expect(crumbs('/home/me/src')).toEqual([
      { name: '/', path: '/' },
      { name: 'home', path: '/home' },
      { name: 'me', path: '/home/me' },
      { name: 'src', path: '/home/me/src' },
    ])
    expect(crumbs('C:\\Users\\me')).toEqual([
      { name: 'C:\\', path: 'C:\\' },
      { name: 'Users', path: 'C:\\Users' },
      { name: 'me', path: 'C:\\Users\\me' },
    ])
    expect(crumbs('\\\\nas\\code\\shop').map((c) => c.path)).toEqual(['\\\\nas\\code', '\\\\nas\\code\\shop'])
    expect(crumbs('/')).toEqual([{ name: '/', path: '/' }])
  })

  it('opens beside the repository picked now', () => {
    expect(startAt('/home/me/src/shop')).toEqual({ path: '/home/me/src', selected: '/home/me/src/shop' })
    expect(startAt('C:\\src\\shop')).toEqual({ path: 'C:\\src', selected: 'C:\\src\\shop' })
    expect(startAt('')).toEqual({ path: '', selected: null })
    expect(startAt('src/shop')).toEqual({ path: '', selected: null })
  })
})
