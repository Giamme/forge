// Forge's icon set: stroke icons on a 24 grid, 1.5 stroke, round caps, drawn in the text colour (the
// component library's Icons). Decorative by default; give the control around an icon its name. An
// extension's icon may be one of the kit's (kit:<name>, the same grid and stroke) or its own drawing
// (url:<address of an .svg>), which shows as a mask, so it takes the text colour too.
import type { CSSProperties, SVGProps } from 'react'
import { KIT_ICONS } from '@/lib/kit-icons'
import { PATHS, type IconName, type OwnIcon } from './icon-paths'

export type { IconName, OwnIcon } from './icon-paths'

export function Icon({ name, size = 16, ...props }: { name: IconName; size?: number } & SVGProps<SVGSVGElement>) {
  if (name.startsWith('url:')) return <Drawing address={name.slice(4)} size={size} className={props.className} style={props.style} />
  const kit = name.startsWith('kit:') ? KIT_ICONS[name.slice(4)] : undefined
  const grid = {
    'aria-hidden': true,
    focusable: false,
    width: size,
    height: size,
    viewBox: '0 0 24 24',
    fill: 'none',
    stroke: 'currentColor',
    strokeWidth: 1.5,
    strokeLinecap: 'round',
    strokeLinejoin: 'round',
    'data-icon': name,
    ...props,
  } as const
  // The kit's drawings are the app's own files (internal/extensions/kit/icons.js), never an extension's.
  if (kit) return <svg {...grid} dangerouslySetInnerHTML={{ __html: kit }} />
  return <svg {...grid}>{PATHS[name as OwnIcon] ?? PATHS.blocks}</svg>
}

// Drawing is an extension's own icon: its file is only ever a mask, so nothing in it runs or loads.
function Drawing({ address, size, className, style }: { address: string; size: number; className?: string; style?: CSSProperties }) {
  const mask = `url("${encodeURI(address)}") center / contain no-repeat`
  return (
    <span
      aria-hidden="true"
      data-icon="drawing"
      className={className}
      style={{ display: 'inline-block', flex: 'none', width: size, height: size, background: 'currentColor', mask, WebkitMask: mask, ...style }}
    />
  )
}
