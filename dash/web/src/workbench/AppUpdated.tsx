// The notice that forge was updated while this window was open (lib/updated.ts). It stays until somebody answers it: the
// window may be one that comes to the front only days later. Once it is closed, the status bar still has the way to the
// new version. The window never loads by itself, since what somebody is at would go.
import { useEffect } from 'react'
import { toast } from '@/components/ui/toast'
import { useUpdated } from '@/lib/updated'

const NOTICE = 'app-updated'

export function AppUpdated() {
  const updated = useUpdated()
  useEffect(() => {
    if (!updated) return
    toast.add({
      id: NOTICE,
      title: 'Forge was updated',
      description: 'This window still runs the version before.',
      timeout: 0,
      data: { lamp: 'hollow-amber' },
      actionProps: { children: 'Load it again', onClick: () => window.location.reload() },
    })
    return () => toast.close(NOTICE)
  }, [updated])
  return null
}
