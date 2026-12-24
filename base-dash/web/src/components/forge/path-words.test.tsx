import { render, screen } from '@testing-library/react'
import { expect, it } from 'vitest'
import { CommandWords } from '../command-line'
import { PathWords } from './path-words'

const shown = (text: string) => {
  const { container, unmount } = render(<PathWords text={text} />)
  const html = container.innerHTML
  expect(container.textContent).toBe(text)
  unmount()
  return html.replaceAll('<wbr>', '|')
}

it('lets a path go on in the next line after a slash, and nowhere inside a name', () => {
  expect(shown('/home/dev/code/payments-api')).toBe('/|home/|dev/|code/|payments-api')
  expect(shown('https://x.ai/cli/install.sh')).toBe('https://|x.ai/|cli/|install.sh')
  expect(shown('C:\\Users\\dev\\forge\\')).toBe('C:\\|Users\\|dev\\|forge\\')
  expect(shown('src/api/auth.ts, src/api/token.ts')).toBe('src/|api/|auth.ts, src/|api/|token.ts')
  expect(shown('forge')).toBe('forge')
  expect(shown('')).toBe('')
})

it('is how a word of a command goes on that is longer than its line', () => {
  render(
    <code data-testid="line">
      <CommandWords text="curl -fsSL https://x.ai/install.sh | bash" />
    </code>,
  )
  const line = screen.getByTestId('line')
  expect(line).toHaveTextContent('curl -fsSL https://x.ai/install.sh | bash')
  expect([...line.children].map((word) => word.innerHTML)).toEqual(['curl', '-fsSL', 'https://<wbr>x.ai/<wbr>install.sh', '|', 'bash'])
})
