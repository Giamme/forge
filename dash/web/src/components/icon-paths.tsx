// The icon set's drawings, by name. Icon (icons.tsx) draws them.
export const PATHS = {
  search: <><circle cx="11" cy="11" r="6.5" /><path d="M16 16l4.5 4.5" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  bell: <><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15l1.5-2z" /><path d="M10 20.5a2 2 0 0 0 4 0" /></>,
  sliders: <><path d="M4 7h10M18 7h2M4 17h2M10 17h10" /><circle cx="16" cy="7" r="2" /><circle cx="8" cy="17" r="2" /></>,
  layout: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15M9.5 12h11" /></>,
  'dock-l': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9 4.5v15" /></>,
  'dock-b': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M3.5 14h17" /></>,
  'dock-r': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M15 4.5v15" /></>,
  // The same three with their part filled: the region is on the page.
  'dock-l-on': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9 4.5v15H5.5a2 2 0 0 1-2-2v-11a2 2 0 0 1 2-2z" fill="currentColor" /></>,
  'dock-b-on': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M3.5 14h17v3.5a2 2 0 0 1-2 2h-13a2 2 0 0 1-2-2z" fill="currentColor" /></>,
  'dock-r-on': <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M15 4.5h3.5a2 2 0 0 1 2 2v11a2 2 0 0 1-2 2H15z" fill="currentColor" /></>,
  grip: (
    <>
      {[6, 12, 18].map((y) => (
        <g key={y}>
          <circle cx="9" cy={y} r="1.3" fill="currentColor" stroke="none" />
          <circle cx="15" cy={y} r="1.3" fill="currentColor" stroke="none" />
        </g>
      ))}
    </>
  ),
  more: (
    <>
      <circle cx="6" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="12" cy="12" r="1.3" fill="currentColor" stroke="none" />
      <circle cx="18" cy="12" r="1.3" fill="currentColor" stroke="none" />
    </>
  ),
  max: <path d="M5 9V5h4M19 9V5h-4M5 15v4h4M19 15v4h-4" />,
  restore: <path d="M9 5v4H5M15 5v4h4M9 19v-4H5M15 19v-4h4" />,
  close: <path d="M6 6l12 12M18 6L6 18" />,
  'chev-r': <path d="M9 6l6 6-6 6" />,
  'chev-d': <path d="M6 9l6 6 6-6" />,
  check: <path d="M5 12.5l4.5 4.5L19 7.5" />,
  refresh: <path d="M19 12a7 7 0 1 1-2.05-4.95M19 5v4h-4" />,
  play: <path d="M8 5.5v13l10.5-6.5z" />,
  pause: <path d="M8.5 5.5v13M15.5 5.5v13" />,
  arrow: <path d="M5 12h14M13 6l6 6-6 6" />,
  minus: <path d="M5 12h14" />,
  float: <><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><rect x="10" y="10" width="7.5" height="6" rx="1" /></>,
  popout: <><path d="M13.5 4.5h6v6M19.5 4.5l-8 8" /><path d="M17.5 14v4.5a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1v-11a1 1 0 0 1 1-1H10" /></>,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6l1.4 1.4M17 17l1.4 1.4M5.6 18.4L7 17M17 7l1.4-1.4" /></>,
  moon: <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10z" />,
  monitor: <><rect x="3.5" y="4.5" width="17" height="12" rx="1.5" /><path d="M9 20.5h6M12 16.5v4" /></>,
  inbox: <><path d="M4 13l2.2-8h11.6L20 13v6H4z" /><path d="M4 13h5a3 3 0 0 0 6 0h5" /></>,
  pulse: <path d="M3 12h4l3-7 4 14 3-7h4" />,
  folder: <path d="M3.5 7a1 1 0 0 1 1-1h4.6l2 2h8.4a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1h-15a1 1 0 0 1-1-1z" />,
  term: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M7 10l3 2.5L7 15M12.5 15H17" /></>,
  chat: <><path d="M4.5 6.5a2 2 0 0 1 2-2h11a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-6.5l-4 3.5v-3.5h-.5a2 2 0 0 1-2-2z" /><path d="M8.5 9.5h7M8.5 12.5h4.5" /></>,
  split: <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M12 5v14" /></>,
  'split-down': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 12h17" /></>,
  'tile-1': <rect x="3.5" y="5" width="17" height="14" rx="2" />,
  'tile-cols': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M12 5v14" /></>,
  'tile-rows': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M3.5 12h17" /></>,
  'tile-4': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M12 5v14M3.5 12h17" /></>,
  'tile-main': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M13 5v14M13 12h7.5" /></>,
  'tile-3cols': <><rect x="3.5" y="5" width="17" height="14" rx="2" /><path d="M9.17 5v14M14.83 5v14" /></>,
  chipset: <><rect x="7" y="7" width="10" height="10" rx="1.5" /><path d="M10 3.5V7M14 3.5V7M10 17v3.5M14 17v3.5M3.5 10H7M3.5 14H7M17 10h3.5M17 14h3.5" /></>,
  blocks: <><rect x="4" y="4" width="7" height="7" rx="1" /><rect x="4" y="13" width="7" height="7" rx="1" /><rect x="13" y="13" width="7" height="7" rx="1" /><path d="M16.5 3.5l3.5 3.5-3.5 3.5L13 7z" /></>,
  puzzle: <path d="M4 7h4a2 2 0 1 1 4 0h4v4a2 2 0 1 1 0 4v4h-4a2 2 0 1 0-4 0H4v-4a2 2 0 1 0 0-4z" />,
  book: <><path d="M5 5.5A2.5 2.5 0 0 1 7.5 3H19v14H7.5A2.5 2.5 0 0 0 5 19.5z" /><path d="M5 19.5A2.5 2.5 0 0 0 7.5 21H19v-4" /></>,
  person: <><circle cx="12" cy="8" r="4" /><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0" /></>,
  branch: <><circle cx="7" cy="5.5" r="2" /><circle cx="7" cy="18.5" r="2" /><circle cx="17" cy="8.5" r="2" /><path d="M7 7.5v9M17 10.5c0 3.5-4 3-7.5 4.5" /></>,
  'pull-request': <><circle cx="6" cy="5.5" r="2" /><circle cx="6" cy="18.5" r="2" /><circle cx="18" cy="18.5" r="2" /><path d="M6 7.5v9M18 16.5V9a2 2 0 0 0-2-2h-4.5M13.5 4.5L11 7l2.5 2.5" /></>,
  disk: <><ellipse cx="12" cy="6" rx="7" ry="3" /><path d="M5 6v12c0 1.7 3.1 3 7 3s7-1.3 7-3V6M5 12c0 1.7 3.1 3 7 3s7-1.3 7-3" /></>,
  map: <><path d="M3.5 6.5l5.5-2 6 2 5.5-2v13l-5.5 2-6-2-5.5 2z" /><path d="M9 4.5v13M15 6.5v13" /></>,
  filter: <path d="M4 5.5h16l-6.2 7.3v5.4l-3.6 1.8v-7.2z" />,
  list: <><path d="M9 6.5h11M9 12h11M9 17.5h11" /><circle cx="5" cy="6.5" r="1" fill="currentColor" stroke="none" /><circle cx="5" cy="12" r="1" fill="currentColor" stroke="none" /><circle cx="5" cy="17.5" r="1" fill="currentColor" stroke="none" /></>,
  inspect: <><rect x="4" y="3.5" width="12" height="17" rx="1.5" /><path d="M7 8h6M7 11.5h6M7 15h3" /><circle cx="16.5" cy="16.5" r="3" /><path d="M18.7 18.7l2 2" /></>,
  target: <><circle cx="12" cy="12" r="7.5" /><circle cx="12" cy="12" r="3" /></>,
  sparkle: <path d="M12 3.5l1.9 5.2 5.1 1.8-5.1 1.8-1.9 5.2-1.9-5.2L5 10.5l5.1-1.8zM18.5 15.5l.8 2 2 .8-2 .8-.8 2-.8-2-2-.8 2-.8z" />,
  copy: <><rect x="8.5" y="8.5" width="11" height="11" rx="1.5" /><path d="M15.5 8.5v-3a1 1 0 0 0-1-1h-9a1 1 0 0 0-1 1v9a1 1 0 0 0 1 1h3" /></>,
  home: <path d="M4 11l8-7 8 7v8.5a1 1 0 0 1-1 1h-4.5v-6h-5v6H5a1 1 0 0 1-1-1z" />,
  layers: <><path d="M4 7l8-3.5L20 7l-8 3.5z" /><path d="M4 12l8 3.5 8-3.5M4 16.5L12 20l8-3.5" /></>,
  'chev-l': <path d="M15 6l-6 6 6 6" />,
  'chev-u': <path d="M6 15l6-6 6 6" />,
  undo: <><path d="M9 7L5 11l4 4" /><path d="M5 11h9a5 5 0 0 1 0 10h-2" /></>,
  redo: <><path d="M15 7l4 4-4 4" /><path d="M19 11h-9a5 5 0 0 0 0 10h2" /></>,
  lock: <><rect x="5.5" y="11" width="13" height="9" rx="1.5" /><path d="M8.5 11V8a3.5 3.5 0 0 1 7 0v3" /></>,
  pin: <><path d="M9 4h6l-1 6 3 3H7l3-3z" /><path d="M12 13v7" /></>,
  save: <><path d="M5 4h11l3 3v13H5z" /><path d="M8 4v5h7V4M8 20v-6h8v6" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.5" /></>,
  pen: <><path d="M4 20l4-1 11-11-3-3L5 16z" /><path d="M14 7l3 3" /></>,
  star: <path d="M12 4l2.5 5.2 5.5.8-4 4 1 5.6-5-2.7-5 2.7 1-5.6-4-4 5.5-.8z" />,
  flag: <path d="M6 21V4M6 5h11l-2 4 2 4H6" />,
  plug: <path d="M9 3v5M15 3v5M6.5 8h11v4a5.5 5.5 0 0 1-11 0zM12 17.5V21" />,
  gear: <><circle cx="12" cy="12" r="3" /><path d="M12 3v3M12 18v3M3 12h3M18 12h3M5.6 5.6l2.1 2.1M16.3 16.3l2.1 2.1M5.6 18.4l2.1-2.1M16.3 7.7l2.1-2.1" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1" /></>,
  at: <><circle cx="12" cy="12" r="3.8" /><path d="M15.8 8.4v4.7a2.6 2.6 0 0 0 5.2 0V12a9 9 0 1 0-3.6 7.2" /></>,
} as const

// OwnIcon is one of the app's drawings.
export type OwnIcon = keyof typeof PATHS

// An extension's icon is one of the app's, else one of the kit's (kit:<name>) or a drawing of its own
// (url:/ext/<id>/<key>/<file>.svg): lib/extension-icons.ts tells which.
export type IconName = OwnIcon | `kit:${string}` | `url:/ext/${string}`

export const ICON_NAMES = Object.keys(PATHS) as OwnIcon[]
