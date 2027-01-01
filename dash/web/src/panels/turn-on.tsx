// TurnOn turns an extension on from where it is wanted: in the list of who answers, or where Forge suggests it. One that was
// allowed before comes on at once; one that nobody allowed yet shows its card first, the same as on its own page, for nothing
// of it runs before that was accepted.
import { useEffect, useRef } from 'react'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogTitle } from '@/components/ui/dialog'
import { useSkillPlan } from '@/lib/extension-skill'
import { useInstalledExtensions, type Extension } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import { ConsentCard } from './extension-consent'
import { waitsForOk } from './extension-words'
import { READ_ONLY } from './use-extension'
import { useTurn } from './use-extension-skill'

interface TurnOnProps {
  extension: Extension
  onClose: () => void
  onOn: (extension: Extension) => void // it is on now
}

export function TurnOn({ extension: given, onClose, onOn }: TurnOnProps) {
  const list = useInstalledExtensions()
  const now = list?.extensions.find(({ key }) => key === given.key) ?? given
  const scope = now.source === 'project' ? (now.project ?? list?.project ?? '') : ''
  const { busy, failure, turn } = useTurn(now, scope)
  const readOnly = !!useAppStatus()?.read_only
  const off = readOnly ? READ_ONLY : undefined
  const skill = useSkillPlan(now, scope)
  const asks = waitsForOk(now)
  const on = now.state === 'on'
  const began = useRef(false)
  useEffect(() => {
    if (on) onOn(now)
    else if (!asks && !began.current && !off) {
      began.current = true
      void turn('enable')
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once it is on, and once to turn it on
  }, [on, asks, off])
  // What needs no question needs no dialog either, unless it does not work.
  if (on || (!asks && !failure)) return null
  return (
    <Dialog open onOpenChange={(open) => open || onClose()}>
      <DialogContent className="w-[min(680px,100%)]">
        <div className="flex flex-col gap-1 px-4 pt-4 pb-3">
          <DialogTitle>Turn on {now.name}?</DialogTitle>
          {now.about && <DialogDescription className="text-pretty">{now.about}</DialogDescription>}
        </div>
        <div className="flex min-h-0 flex-col gap-2.5 overflow-auto px-4">
          <Problem text={failure} />
          {asks && <ConsentCard extension={now} scope={scope} skill={skill} busy={busy} off={off} onAllow={(wanted) => void turn('allow', wanted)} />}
        </div>
        <div className="flex justify-end px-4 py-3">
          <Button size="sm" variant="ghost" onClick={onClose}>
            Not now
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  )
}
