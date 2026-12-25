// The page that the app does not take: how to go on, by the command or by the key of the app's own window.
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { whenLetIn } from '@/lib/token'
import { inFull } from '@/test/in-full'
import { NeedsLink } from './NeedsLink'

vi.mock('@/lib/token')

afterEach(cleanup)

describe('a page that needs the link', () => {
  it('says how to open the app', () => {
    render(<NeedsLink />)
    expect(screen.getByRole('heading', { level: 1, name: 'This page needs Forge’s link' })).toBeInTheDocument()
    expect(screen.getByText('Run this in a terminal for a new link, and close this page:')).toBeInTheDocument()
    expect(screen.getByText(inFull('forge dash open'))).toBeInTheDocument()
    expect(whenLetIn).toHaveBeenCalledOnce() // and goes on by itself then
  })
})
