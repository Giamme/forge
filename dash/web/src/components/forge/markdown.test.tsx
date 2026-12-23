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
