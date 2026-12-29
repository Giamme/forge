// PathWords is a path or an address shown in full, where it may be longer than its line: it goes on after a slash, where
// a browser would part a name in two. What is selected and copied is the path as it is.
import { Fragment } from 'react'

export function PathWords({ text = '' }: { text?: string }) {
  const parts = text.match(/[^/\\]*[/\\]+|[^/\\]+$/g) ?? []
  return parts.map((part, i) => (
    <Fragment key={i}>
      {i > 0 && <wbr />}
      {part}
    </Fragment>
  ))
}
