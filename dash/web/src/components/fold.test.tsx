// A part one opens: closed or open at first, and then as it was left, wherever a part of that name stands.
import { screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it } from 'vitest'
import { renderPanel } from '@/test/panel'
import { Fold } from './fold'

describe('Fold', () => {
  it('is closed until it is opened, says so, and stays as it was left', async () => {
    const h = await renderPanel(
      <Fold name="task-runs" title="How forge runs it" meta="P2 and worse">
        <p>Its settings</p>
      </Fold>,
    )
    const part = screen.getByText('How forge runs it').closest('details')!
    expect(part.open).toBe(false)
    expect(screen.getByText('P2 and worse')).toBeInTheDocument()
    await userEvent.click(screen.getByText('How forge runs it'))
    expect(part.open).toBe(true)
    h.comeBack()
    expect(screen.getByText('How forge runs it').closest('details')!.open).toBe(true)
  })

  it('is open at first where that is asked for', async () => {
    await renderPanel(
      <Fold name="task-asked" title="What it was asked to do" first>
        <p>Its text</p>
      </Fold>,
    )
    expect(screen.getByText('What it was asked to do').closest('details')!.open).toBe(true)
  })
})
