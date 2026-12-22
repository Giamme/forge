// useCopied copies a text, and says for a moment that it did. Where the page has no clipboard (it is not a
// secure context, or the browser refused) nothing is said: the text stays there to select.
import { useCallback, useEffect, useRef, useState } from 'react'
import { copyText } from './clipboard'

const SAID = 1600 // ms

export function useCopied(): { copied: boolean; copy(text: string): void } {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(timer.current), [])
  const copy = useCallback((text: string) => {
    void copyText(text).then(
      () => {
        setCopied(true)
        clearTimeout(timer.current)
        timer.current = setTimeout(() => setCopied(false), SAID)
      },
      () => undefined,
    )
  }, [])
  return { copied, copy }
}
