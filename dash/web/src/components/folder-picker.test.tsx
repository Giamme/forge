// The folder picker: browse to a repository instead of typing its path.
import { act, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { crumbs, folderURL, holds, startAt, type FolderListing } from '@/lib/folders'
import { appWindow, type AppWindow } from '@/test/app-window'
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

const at = (path: string, top: string): FolderListing => ({ ...home, path, top, folders: [] })
const runs = (many: number) => ({ runs: Array.from({ length: many }, (_, i) => runSummary({ key: `k${i}`, repo: `/src/r${i}`, repo_root: `/src/r${i}`, updated: 100 - i })) })
const options = () => within(screen.getByRole('listbox', { name: 'Repositories' })).getAllByRole('option').map((o) => o.textContent)

describe('Folder picker', () => {
  it('browses from home to a repository and picks it', async () => {
    const picked: string[] = []
    await renderPanel(<RepoChip repo="" onPick={(path) => picked.push(path)} />, {
      routes: {
        '/app/folders': home,
        [folderURL('/home/me/src', false)]: src,
        [folderURL('/home/me', false)]: home,
        [folderURL('/home/me/src/shop', false)]: at('/home/me/src/shop', '/home/me/src/shop'),
      },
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
    await waitFor(() => expect(picked).toEqual(['/home/me/src/shop']))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
  })

  // In the app's own window the system asks, as in any other program.
  const browse = async (repo: string, routes: Record<string, unknown>) => {
    const picked: string[] = []
    await renderPanel(<RepoChip repo={repo} onPick={(path) => picked.push(path)} />, { routes })
    const press = async () => {
      if (!screen.queryByRole('dialog')) await userEvent.click(screen.getByRole('button', { name: /repository/i }))
      await userEvent.click(await screen.findByRole('button', { name: /Browse folders/ }))
    }
    await press()
    return { picked, press }
  }
  const question = (own: AppWindow) => {
    const [said, ...more] = own.said('forge:folder:KEY7:')
    expect(more).toEqual([])
    return JSON.parse(said.slice('forge:folder:KEY7:'.length)) as { id: string }
  }

  it('leaves it to the system in the app’s own window, and takes the repository that the folder is in', async () => {
    const own = appWindow('darwin', { folders: true })
    const { picked, press } = await browse('/home/me/src/blog', { [folderURL('/home/me/src/shop/api', false)]: at('/home/me/src/shop/api', '/home/me/src/shop') })
    const first = question(own)
    expect(first).toEqual({ id: first.id, title: "Pick the repository's folder", use: 'Choose', from: '/home/me/src' })
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument()) // no list of the app's own
    own.asks({ kind: 'folder', id: first.id }) // they went back
    await press()
    const next = question(own)
    own.asks({ kind: 'folder', id: first.id, paths: ['/late'] })
    await act(async () => own.asks({ kind: 'folder', id: next.id, paths: ['/home/me/src/shop/api'] }))
    await waitFor(() => expect(picked).toEqual(['/home/me/src/shop']))
  })

  it('says of a folder picked there that it is no repository, where one can be typed', async () => {
    const own = appWindow('windows', { folders: true })
    const { picked } = await browse('', { [folderURL('/home/me/notes', false)]: at('/home/me/notes', '') })
    await act(async () => own.asks({ kind: 'folder', id: question(own).id, paths: ['/home/me/notes'] }))
    const popover = await screen.findByRole('dialog', { name: 'The folder of your repository' })
    expect(within(popover).getByRole('alert')).toHaveTextContent('notes is not a git repository, and a run needs one. Run git init in it first.')
    const field = within(popover).getByRole('textbox', { name: 'Another folder' })
    expect(field).toHaveValue('/home/me/notes')
    await waitFor(() => expect(field).toHaveFocus())
    expect(picked).toEqual([])
  })

  it('shows its own list where the system has no dialog, and in a window of before', async () => {
    const own = appWindow('linux', { folders: true })
    const { press } = await browse('', { '/app/folders': home })
    await act(async () => own.asks({ kind: 'folder', id: question(own).id, unasked: true }))
    const list = await screen.findByRole('dialog', { name: "Pick the repository's folder" })
    await userEvent.click(within(list).getByRole('button', { name: 'Cancel' }))
    await waitFor(() => expect(list).not.toBeInTheDocument())
    // From then on it does not ask the system again.
    await press()
    expect(await screen.findByRole('dialog', { name: "Pick the repository's folder" })).toBeInTheDocument()
    expect(own.said('forge:folder:')).toEqual([])
    await userEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    own.tells({})
    await press()
    expect(await screen.findByRole('dialog', { name: "Pick the repository's folder" })).toBeInTheDocument()
    expect(own.said('forge:folder:')).toEqual([])
  })

  it('finds one of many repositories by its name or its folder, with the keys alone', async () => {
    const picked: string[] = []
    const h = await renderPanel(<RepoChip repo="/src/r3" onPick={(path) => picked.push(path)} />)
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
    expect(options()).toHaveLength(30)
    expect(options()[3]).toBe('r3, picked now')
    // Enter takes nothing before a word is written or a key moved.
    await userEvent.keyboard('{Enter}')
    expect(picked).toEqual([])
    await userEvent.keyboard('src r2')
    expect(options()).toEqual(['r2', ...Array.from({ length: 10 }, (_, i) => `r2${i}`)])
    await userEvent.keyboard('nothing')
    expect(screen.getByText('No repository here is called that. The whole path of a folder works too.')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: /Browse folders/ })).toBeInTheDocument()
    await userEvent.clear(find)
    await userEvent.keyboard('r2{ArrowDown}{Enter}')
    expect(picked).toEqual(['/src/r20'])
  })

  it('has the one that is called so first, and stays where it is while the list gets shorter', async () => {
    const h = await renderPanel(<RepoChip repo="" onPick={() => {}} />)
    const names = ['n-none', 'one', 'onerous', 's-none', 'two', 'three', 'four', 'five', 'six']
    h.send('runs', { runs: names.map((name, i) => runSummary({ key: name, repo: `/src/${name}`, repo_root: `/src/${name}`, updated: 100 - i })) })
    await userEvent.click(screen.getByRole('button', { name: 'Pick a repository' }))
    const find = await screen.findByRole('combobox', { name: 'Find a repository' })
    const height = () => document.querySelector<HTMLElement>('[data-slot=found]')!.style.height
    const all = height()
    await userEvent.type(find, 'one')
    expect(options()).toEqual(['one', 'onerous', 'n-none', 's-none'])
    expect(height()).toBe(all)
    await userEvent.type(find, 'zz')
    expect(screen.getByText(/^No repository here is called that/)).toBeInTheDocument()
    expect(height()).toBe(all)
  })

  it('looks at a typed folder before it takes it: the repository it is in, or what is wrong', async () => {
    const picked: string[] = []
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

  it('takes the path of any other folder in the field that finds one of many', async () => {
    const picked: string[] = []
    const h = await renderPanel(<RepoChip repo="/src/r3" onPick={(path) => picked.push(path)} />, {
      routes: {
        [folderURL('/home/me/notes', false)]: at('/home/me/notes', ''),
        [folderURL('/home/me/src/shop/api', false)]: at('/home/me/src/shop/api', '/home/me/src/shop'),
      },
    })
    h.send('runs', runs(12))
    const open = async () => {
      await userEvent.click(screen.getByRole('button', { name: /^Repository/ }))
      return screen.findByRole('combobox', { name: 'Find a repository' })
    }
    // The folder that is written stands before what else has its letters in it.
    await userEvent.type(await open(), '/src/r1')
    expect(options()).toEqual(['Use this folder', 'r10', 'r11'])
    // It is gone the next time, but for a folder that could not be used: it may be a repository by then.
    await userEvent.keyboard('{Escape}')
    const find = await open()
    expect(find).toHaveValue('')
    await userEvent.type(find, '/home/me/notes{Enter}')
    expect(await screen.findByRole('alert')).toHaveTextContent('notes is not a git repository, and a run needs one. Run git init in it first.')
    expect(find).toHaveAttribute('aria-invalid', 'true')
    await userEvent.keyboard('{Escape}')
    const again = await open()
    expect(again).toHaveValue('/home/me/notes')
    await userEvent.clear(again)
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    await userEvent.type(again, '/home/me/src/shop/api{Enter}')
    await waitFor(() => expect(picked).toEqual(['/home/me/src/shop']))
    expect(screen.queryByRole('combobox', { name: 'Find a repository' })).not.toBeInTheDocument()
  })

  it('names the repository that a folder is in, and takes that one', async () => {
    const shop = { ...at('/home/me/src/shop', '/home/me/src/shop'), repo: true, folders: [{ name: 'api', path: '/home/me/src/shop/api', repo: false }] }
    const { picked } = await browse('', {
      '/app/folders': shop,
      [folderURL('/home/me/src/shop/api', false)]: at('/home/me/src/shop/api', '/home/me/src/shop'),
    })
    const dialog = await screen.findByRole('dialog', { name: "Pick the repository's folder" })
    expect(await within(dialog).findByText('/home/me/src/shop')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('option', { name: 'api' }))
    expect(within(dialog).getByText('/home/me/src/shop/api: in the repository shop')).toBeInTheDocument()
    await userEvent.click(within(dialog).getByRole('button', { name: 'Use this folder' }))
    await waitFor(() => expect(picked).toEqual(['/home/me/src/shop']))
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
    expect([...list.children].map((row) => row.getAttribute('role'))).toEqual(['option', 'option'])
    expect(within(dialog).getByText('/home/me: no .git here')).toBeInTheDocument()
    expect(within(dialog).getByRole('navigation', { name: 'Folders above' })).toHaveTextContent('/homeme')
    list.focus()
    await userEvent.keyboard('{Backspace}')
    // /home is not served here: the error shows, the last listing stays.
    await waitFor(() => expect(within(dialog).getByRole('alert')).toBeInTheDocument())
    expect(within(dialog).getByRole('listbox', { name: 'Folders in /home/me' })).toBeInTheDocument()
  })
})

describe('a folder with nothing in it', () => {
  it('says so as a row of the list, which cannot be picked: a screen reader goes through those alone', async () => {
    await renderPanel(<RepoChip repo="" onPick={() => {}} />, { routes: { '/app/folders': home, [folderURL('/home/me/notes', false)]: at('/home/me/notes', '') } })
    await userEvent.click(screen.getByRole('button', { name: 'Pick a repository' }))
    await userEvent.click(await screen.findByRole('button', { name: /Browse folders/ }))
    await userEvent.dblClick(await screen.findByRole('option', { name: 'notes' }))
    const list = await screen.findByRole('listbox', { name: 'Folders in /home/me/notes' })
    const [row, ...more] = within(list).getAllByRole('option')
    expect(more).toEqual([])
    expect(row).toHaveTextContent('No folders in here.')
    expect(row).toHaveAttribute('aria-disabled', 'true')
    await userEvent.click(row)
    expect(row).toHaveAttribute('aria-selected', 'false')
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
