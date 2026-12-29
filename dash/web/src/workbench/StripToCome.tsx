// StripToCome stands where the strip of a run or a project comes, as high as it is: as it was when the window last showed it
// (height), or else about so. In that case the page's tabs wait out of sight until it has been read (index.css,
// data-to-come), and come at their place.
import type { ReactNode } from 'react'

export function StripToCome({ slot, reading, words, height, children }: { slot: string; reading: boolean; words: string; height?: number; children?: ReactNode }) {
  return (
    <div data-slot={slot} data-to-come={(reading && height === undefined) || undefined} style={{ height }} className="flex flex-col gap-3 overflow-hidden px-4 pt-1 pb-3">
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
