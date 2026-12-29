// Who has the keys on the first step of a new run: the field, as soon as one goes there to write the goal or to talk it over,
// also in another chat in the place of the one before; and once a goal has been drafted, the key that plans it.
import { useEffect, useRef, type RefObject } from 'react'
import { focusPanel, onPanelFocus } from '@/workbench/panel-focus'

// useKeysInField has a panel take the keys in its field, while one can write there; the ref is of an element around it.
export function useKeysInField(panel: string, canWrite: boolean): RefObject<HTMLDivElement | null> {
  const around = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!canWrite) return
    return onPanelFocus(panel, () => {
      const field = around.current?.querySelector('textarea')
      field?.focus()
      return !!field && document.activeElement === field
    })
  }, [panel, canWrite])
  return around
}

// useKeysInNext gives them to the chat that comes in the place of the one that had them: the one that a first message began,
// or one of the latest that was pressed below it.
export function useKeysInNext(chat: string | null) {
  const shown = useRef(chat)
  useEffect(() => {
    if (shown.current === chat) return
    shown.current = chat
    if (document.activeElement === document.body) focusPanel('chat')
  }, [chat])
}

// useGoesOn gives them, once the model has done what a key of the chat asked for, to the key that goes on with it
// (data-goes-on), unless the person went elsewhere meanwhile: that key was off, and is left alone or has lost them. asks is
// told of the press; last is the number of the newest message.
export function useGoesOn(chat: RefObject<HTMLElement | null>, busy: boolean, last: number) {
  const asked = useRef<{ key: Element; last: number }>(null)
  useEffect(() => {
    const ask = asked.current
    if (busy || !ask) return
    asked.current = null
    const at = document.activeElement
    if (last === ask.last || (at !== document.body && at !== ask.key)) return
    const keys = chat.current?.querySelectorAll<HTMLElement>('[data-goes-on]:enabled')
    keys?.item(keys.length - 1)?.focus({ preventScroll: true })
  }, [chat, busy, last])
  return {
    asks: (key: Element) => {
      asked.current = { key, last }
    },
  }
}
