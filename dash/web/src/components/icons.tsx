// Forge's icon set: stroke icons on a 24 grid, 1.5 stroke, round caps, drawn in the text colour (the
// component library's Icons). Decorative by default; give the control around an icon its name.
import type { SVGProps } from 'react'
import { PATHS, type IconName } from './icon-paths'

export type { IconName } from './icon-paths'

export function Icon({ name, size = 16, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      data-icon={name}
      {...props}
    >
      {PATHS[name]}
    </svg>
  )
}
