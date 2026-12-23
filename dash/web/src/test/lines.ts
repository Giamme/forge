// lineOf finds a command's line, whose words are elements of their own so that each stays whole at the end of a line:
// screen.getByText(lineOf('forge runs rm /runs/p1 --yes')).
export function lineOf(line: string | RegExp) {
  return (_: string, element: Element | null) => {
    const text = element?.tagName === 'CODE' ? (element.textContent ?? '') : null
    return text !== null && (typeof line === 'string' ? text === line : line.test(text))
  }
}
