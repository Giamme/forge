// icons.js: the picture a change stands with in a list.
const ICONS = {
  rule: ['shield-alert', 'shield-check'],
  gap: ['phone-missed', 'phone-call'],
  cycle: ['refresh-cw', 'refresh-cw'],
  system: ['plug-zap', 'unplug'],
  part: ['package-plus', 'package-minus'],
  link: ['link', 'unlink'],
  moved: ['folder-input'],
  route: ['globe', 'globe'],
  page: ['app-window', 'app-window'],
  command: ['terminal', 'terminal'],
  take: ['inbox', 'inbox'],
  table: ['database', 'database'],
  package: ['package', 'package'],
  setting: ['settings', 'settings'],
  size: ['trending-up'],
  small: ['ellipsis', 'ellipsis'],
}
export const iconOfChange = ({ kind, was, tone }) => (kind === 'size' && tone === 'good' ? 'trending-down' : (ICONS[kind][was === 'gone' ? 1 : 0] ?? ICONS[kind][0]))
