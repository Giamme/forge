// A library list's pick in the address (Z27): #/library/models/registry?model=sonnet shows Models with
// sonnet picked, #/library/skills/installed?skill=db-migrations the Skills list with that skill picked.
// The palette's Models and Skills results go to such addresses, and a link or a reload keeps the pick.
import { useEffect } from 'react'
import { useAddress } from './context'

// useAddressPick calls pick with the address's query value for key whenever it changes to one.
export function useAddressPick(key: string, pick: (value: string) => void) {
  const wanted = useAddress().query[key]
  useEffect(() => {
    if (wanted) pick(wanted)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only a new value in the address picks
  }, [wanted])
}
