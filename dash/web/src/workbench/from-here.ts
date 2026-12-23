// What a person waits for (an install, a new terminal, a chat that starts) may end when they have gone elsewhere. It
// then takes them nowhere: a notice says that it is there, with a key that goes to it.
import { toast } from '@/components/ui/toast'
import { sentence } from '@/lib/words'
import { sameAddress, withQuery, type Address } from './address'
import type { WorkbenchStore } from './store'

export interface Way {
  // here says whether the person is still where they were when the wait began.
  here(): boolean
  // go goes on now that what they waited for is there: at once while they are still here, else by the notice's key.
  go(on: () => void, notice: string): void
  // failed says why it did not come, when the page that would have said so is no longer shown.
  failed(notice: string, why: string): void
}

// Another run or task picked on the page is no going away.
const place = (a: Address) => withQuery(a, { run: null, task: null })

// fromHere remembers where the person is: called when the wait begins.
export function fromHere(store: Pick<WorkbenchStore, 'address'>): Way {
  const start = place(store.address())
  const here = () => sameAddress(place(store.address()), start)
  return {
    here,
    go(on, notice) {
      if (here()) on()
      else toast.add({ title: notice, data: { lamp: 'green' }, actionProps: { children: 'Show', onClick: on } })
    },
    failed(notice, why) {
      if (!here()) toast.add({ title: notice, description: sentence(why), data: { lamp: 'red' } })
    },
  }
}
