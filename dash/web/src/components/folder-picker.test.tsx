// The folder picker: browse to a repository instead of typing its path.
import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { crumbs, folderURL, startAt, type FolderListing } from '@/lib/folders'
import { FakeWebSocket } from '@/test/fakes'
import { renderPanel } from '@/test/panel'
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
    expect(within(inSrc).getAllByRole('option')[1]).toHaveTextContent('shoprepository')
    await userEvent.click(within(inSrc).getByRole('option', { name: /shop/ }))
    expect(within(dialog).getByText('/home/me/src/shop')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use this folder' }))
    expect(picked).toEqual(['/home/me/src/shop'])
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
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
