import { useEffect, useState } from 'react'
import { again } from './again'
import { dataUrl } from './chat-desk'
import { ask } from './token'

// useAppPicture is the address at which the page can show a picture that the app has at one of its own: a browser asks for
// an <img> without the token, so the page asks for it. "" until it is there. Any other address stays as it is, such as the
// picture itself (data:).
export function useAppPicture(address: string): string {
  const own = address.startsWith('/app/')
  const [come, setCome] = useState({ address: '', url: '' })
  useEffect(() => {
    if (!own) return
    const left = new AbortController()
    again(() => ask(address, { signal: left.signal }))
      .then(async (answer) => {
        const url = answer.ok ? await dataUrl(await answer.blob()) : ''
        if (!left.signal.aborted) setCome({ address, url })
      })
      .catch(() => {})
    return () => left.abort()
  }, [address, own])
  if (!own) return address
  return come.address === address ? come.url : ''
}
