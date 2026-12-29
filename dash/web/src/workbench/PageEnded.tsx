// The notice that the page came anew in this window because the one before it had ended by itself (lib/page-ended.ts).
// Whoever had their hands on that one sees why it is not as they left it.
import { useEffect } from 'react'
import { toast } from '@/components/ui/toast'

export function PageEnded() {
  useEffect(() => {
    toast.add({
      id: 'page-ended',
      title: 'This window was loaded again',
      description: 'Its page had ended by itself. Your runs and terminals went on.',
      timeout: 0,
      data: { lamp: 'hollow-amber' },
    })
  }, [])
  return null
}
