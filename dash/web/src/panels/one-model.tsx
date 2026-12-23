// OneModel asks for one model for something (what): a key that opens the models of this machine and says what holds while
// none is picked (children). The one picked stands as a chip, its model, its effort and a key that takes it out.
import { useMemo, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { useModels } from '@/lib/model-scan'
import { choicesOf } from '@/lib/profile-draft'
import { ModelsHere, PickModel } from './model-picker'

export function OneModel({ what, value, onChange, children }: { what: string; value: string; onChange: (spec: string) => void; children: ReactNode }) {
  if (value) return <Picked what={what} value={value} onChange={onChange} />
  const label = `The model for ${what}`
  return (
    <PickModel label={label} aria-label={label} onPick={onChange}>
      {children}
      <Icon name="chev-d" size={12} />
    </PickModel>
  )
}

function Picked({ what, value, onChange }: { what: string; value: string; onChange: (spec: string) => void }) {
  const { scan } = useModels()
  const choices = useMemo(() => choicesOf(scan), [scan])
  return <ModelsHere one label={what} specs={[value]} scan={scan} choices={choices} onChange={([spec = '']) => onChange(spec)} />
}
