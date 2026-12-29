// How a command is typed in a terminal of the computer that the app runs on. For PowerShell npm puts scripts there, and PowerShell
// runs none as Windows comes: "forge.ps1 cannot be loaded because running scripts is disabled on this system". The .cmd beside each
// runs in every terminal of Windows. And the PowerShell that comes with it does not know &&, so two commands are two lines.
import { platform } from '@/workbench/keys'
import { useHostOS } from './live'

const SCRIPT = /^(forge|npm|npx)(?=\s|$)/

// typed is one command, or several of which each runs once the one before it has gone well.
export function typed(command: string | string[], os: string): string {
  const lines = typeof command === 'string' ? [command] : command
  return os === 'windows' ? lines.map((line) => line.replace(SCRIPT, '$1.cmd')).join('\n') : lines.join(' && ')
}

// useTyped is how it is typed here. While the app has not said on what it runs, the page goes by its browser.
export function useTyped(command: string | string[]): string {
  const os = useHostOS()
  return typed(command, os || (platform() === 'windows' ? 'windows' : ''))
}
