import { describe, expect, it } from 'vitest'
import { asked, isPlace, mentionsIn, othersBy, readsIn, writtenAs } from './mentions'

const paths = (text: string) => mentionsIn(text).map(({ path }) => path)

describe('what a message points at', () => {
  it('is a path behind a sign that begins a word', () => {
    expect(paths('Look at @src/cart.js, then (@src/pages/) and @README.md.')).toEqual(['src/cart.js', 'src/pages/', 'README.md'])
    expect(paths('@"my notes/to do.md" says it. Write to ada@example.com')).toEqual(['my notes/to do.md'])
    expect(mentionsIn('a @b/ c')).toEqual([{ path: 'b/', from: 2, to: 5 }])
    expect(paths('@ and @. alone')).toEqual([])
  })

  it('is written so that it is found again', () => {
    for (const path of ['src/cart.js', 'my notes/', 'web-dashboard', 'a(b)/c.ts']) expect(paths(`see ${writtenAs(path)} now`)).toEqual([path])
  })

  it('is asked for while one writes it, up to the caret', () => {
    expect(asked('see @src/c and more', 10)).toEqual({ from: 4, find: 'src/c' })
    expect(asked('@', 1)).toEqual({ from: 0, find: '' })
    expect(asked('see @"my no', 11)).toEqual({ from: 4, find: 'my no' })
    expect(asked('see @src done', 13)).toBeNull()
    expect(asked('ada@exa', 7)).toBeNull()
  })

  it('may be in another project, which the model is then told of', () => {
    const repos = ['/src/shop']
    const projects = [
      { root: '/src/shop', exists: true },
      { root: '/src/web', exists: true },
      { root: '/old/web', exists: true },
      { root: '/src/api', exists: true },
      { root: '/src/gone', exists: false },
    ]
    const others = othersBy(projects, repos)
    expect(others.map(({ name }) => name)).toEqual(['/src/web', '/old/web', 'api']) // two of them have one name
    expect(readsIn('@src/cart.js calls @api/server.js, @api/ and @/old/web/theme/a.css', others, repos)).toEqual([
      { name: 'api', path: '/src/api' },
      { name: '/old/web', path: '/old/web' },
    ])
    expect(readsIn('@/home/me/notes/todo.md @/src/shop/docs/ @~/x/', others, repos)).toEqual([{ name: '/home/me/notes', path: '/home/me/notes' }])
  })

  it('shows as a path only where it is one', () => {
    expect(['src/', 'README.md', 'api'].map((path) => isPlace(path, ['api']))).toEqual([true, true, true])
    expect(['media', 'giamme'].map((path) => isPlace(path, ['api']))).toEqual([false, false])
  })
})
