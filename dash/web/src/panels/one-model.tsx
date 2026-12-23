// OneModel asks for one model for something (what): a key that opens the models of this machine and says what holds while
// none is picked (children). The one picked stands as a chip, its model, its effort and a key that takes it out.
import { useMemo, useRef, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { Icon } from '@/components/icons'
import { keysIn } from '@/lib/dialog-keys'
import { useModels } from '@/lib/model-scan'
import { choicesOf } from '@/lib/profile-draft'
import { ModelsHere, PickModel } from './model-picker'

export function OneModel({ what, value, onChange, children }: { what: string; value: string; onChange: (spec: string) => void; children: ReactNode }) {
  const label = `The model for ${what}`
  // The key that asks makes room for the model picked, and the one that takes it out goes with it: somebody without a mouse
  // goes on from what stands there then.
  const home = useRef<HTMLDivElement>(null)
  const change = (spec: string) => {
    if (spec) return onChange(spec)
    flushSync(() => onChange(spec))
    home.current?.querySelector('button')?.focus()
  }
  return (
    <div ref={home} className="contents">
      {value ? (
        <Picked what={what} value={value} onChange={change} />
      ) : (
        <PickModel label={label} aria-label={label} onPick={onChange} finalFocus={() => keysIn(home.current)}>
          {children}
          <Icon name="chev-d" size={12} />
        </PickModel>
      )}
    </div>
  )
}

function Picked({ what, value, onChange }: { what: string; value: string; onChange: (spec: string) => void }) {
  const { scan } = useModels()
  const choices = useMemo(() => choicesOf(scan), [scan])
  return <ModelsHere one label={what} specs={[value]} scan={scan} choices={choices} onChange={([spec = '']) => onChange(spec)} />
}
