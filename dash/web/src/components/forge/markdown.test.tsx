import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { Markdown } from './markdown'

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
})

describe('a block of code in what a model wrote', () => {
  it('is copied whole by its key, and named for a keyboard that scrolls it', async () => {
    const user = userEvent.setup()
    const written = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue()
    // Longer than its box, as far as jsdom can say so: it lays nothing out.
    vi.spyOn(HTMLElement.prototype, 'scrollWidth', 'get').mockReturnValue(900)
    render(<Markdown text={'Run it:\n\n```sh\nmake -C dash build\n./dash/bin/forge-dash\n```\n\n| Name | Port |\n| --- | --- |\n| lab | 8792 |'} />)
    const code = screen.getByRole('group', { name: 'Code, sh' })
    expect(code).toHaveTextContent('make -C dash build')
    expect(code).toHaveAttribute('tabindex', '0')
    expect(screen.getByRole('group', { name: 'Table' })).toHaveAttribute('tabindex', '0')
    await user.click(screen.getByRole('button', { name: 'Copy this code' }))
    expect(written).toHaveBeenCalledWith('make -C dash build\n./dash/bin/forge-dash')
  })
})

describe('names of code in what a model wrote', () => {
  it('keep their underscores, and bold words are bold', () => {
    const { container } = render(<Markdown text={'See tests/__init__.py and __main__, __Then this__ and **that**.'} />)
    expect(container).toHaveTextContent('See tests/__init__.py and __main__, Then this and that.')
    expect([...container.querySelectorAll('strong')].map((one) => one.textContent)).toEqual(['Then this', 'that'])
  })
})

describe('a table in what a model wrote', () => {
  it('has a pipe of a command in its cell', () => {
    render(<Markdown text={'| Input | Result |\n|---|---|\n| `ls \\| wc` | 3 |'} />)
    expect(screen.getAllByRole('cell').map((one) => one.textContent)).toEqual(['ls | wc', '3'])
  })
})

describe('words that run from right to left', () => {
  const ways = (text: string) => {
    const { container } = render(<Markdown text={text} />)
    return [...container.querySelectorAll('[role="heading"], p:not([role]), blockquote, ul, ol, li, th, td, pre')].map((block) => `${block.localName} ${block.getAttribute('dir') ?? '-'}`)
  }

  it('let each block run the way its own first letter does, but for code', () => {
    const written = '## \u062e\u0637\u0629\n\n\u0623\u0636\u0641 \u0632\u0631 "Export".\n\nThen push it.\n\n- \u0634\u063a\u0644 `npm test`\n\n1. \u05e9\u05dc\u05d5\u05dd\n\n> \u0645\u0644\u0627\u062d\u0638\u0629\n\n| \u0627\u0644\u0645\u0644\u0641 |\n| --- |\n| src/app.ts |\n\n```\nnpm test\n```'
    // The items of a list go with the list, or its bullets would stand on both sides.
    expect(ways(written)).toEqual(['p auto', 'p auto', 'p auto', 'ul auto', 'li -', 'ol auto', 'li -', 'blockquote auto', 'th auto', 'td auto', 'pre -'])
  })

  it('leave every other text as it was', () => {
    expect(new Set(ways('## Plan\n\nThen push it.\n\n- \u65e5\u672c\u8a9e\n\n> A note').map((one) => one.split(' ')[1]))).toEqual(new Set(['-']))
  })
})
