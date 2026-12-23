// StripToCome stands where the strip of a run or a project comes, as high as it is: the page under it does not move when
// the strip has been read.
import type { ReactNode } from 'react'

export function StripToCome({ slot, reading, words, children }: { slot: string; reading: boolean; words: string; children?: ReactNode }) {
  return (
    <div data-slot={slot} className="flex flex-col gap-3 px-4 pt-1 pb-3">
      <div className="flex flex-col gap-0.5">
        <span aria-hidden="true" className="text-screen">
          &nbsp;
        </span>
        <p aria-busy={reading} className="m-0 pl-5 mono-meta text-muted-foreground">
          {words}
        </p>
      </div>
      {children && (
        <div aria-hidden="true" className="flex flex-col gap-3">
          {children}
        </div>
      )}
    </div>
  )
}
