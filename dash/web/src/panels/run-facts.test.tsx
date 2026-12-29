// The numbers of a run that the Inspector, the Selected run and a task's page show.
import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { totalsOf } from '@/lib/runtotals'
import { runDetail, task } from '@/test/runs'
import { FindingCounts, RunStats } from './run-facts'

const found = (P1: number, P2: number, bare = 0) => ({ P0: 0, P1, P2, P3: 0, unlabelled: bare, plausible: 0, confirmed: P1 + P2 + bare, worst: null })

describe('the numbers of a run', () => {
  it('count every finding its reviewers confirmed, also one without a severity', () => {
    const tasks = [task({ trail: [], findings: found(2, 10) }), task({ id: 'docs', trail: [], findings: found(0, 0, 1) })]
    const totals = totalsOf(runDetail({ tasks }), 1000)
    render(
      <>
        <RunStats totals={totals} />
        <FindingCounts totals={totals} />
      </>,
    )
    expect(within(screen.getByLabelText('Run totals')).getByTitle('What its reviewers confirmed')).toHaveTextContent('findings13')
    expect(screen.getByTitle('Its reviewer gave no severity').parentElement).toHaveTextContent(/1$/)
  })

  it('say nothing of findings where there are none', () => {
    const { container } = render(<FindingCounts totals={totalsOf(runDetail({ tasks: [task({ trail: [], findings: null })] }), 1000)} />)
    expect(container).toBeEmptyDOMElement()
  })
})
