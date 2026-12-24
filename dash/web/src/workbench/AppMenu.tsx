// The app menu: the theme, the terminals' and harnesses' settings, the first-launch setup again, which forge
// the app uses, and Quit. The new shell reaches the same settings from its Settings area; this menu stays
// where there is no shell: over the page that says forge is missing or too old.
import { PathWords } from '@/components/forge/path-words'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { isChecks, isUpdates } from '@/lib/harnesses'
import { useAppStatus } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { askQuit } from '@/lib/quit'
import { cn } from '@/lib/utils'
import { SETUP_DONE_KEY } from '@/lib/setup'
import { upper } from '@/lib/words'
import {
  DEFAULT_FONT_SIZE,
  DEFAULT_SCROLLBACK,
  FONT_SIZE_KEY,
  FONT_SIZES,
  isFontSize,
  isScrollback,
  SCROLLBACK_KEY,
  SCROLLBACKS,
} from '@/lib/terminals'
import { useHarnessSettings } from '@/panels/harness-logic'
import { isThemeChoice, useTheme } from '@/theme/theme'
import { FOUND_BY } from './blockers'

export function AppMenu() {
  const [theme, setTheme] = useTheme()
  return (
    <DropdownMenu>
      <Tip label="Settings">
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Settings" className="text-ink-2" />}>
          <Icon name="sliders" size={16} />
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuItem onClick={() => askQuit()}>Quit the app…</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Theme</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={theme} onValueChange={(value) => isThemeChoice(value) && setTheme(value)}>
            <DropdownMenuRadioItem value="dark" closeOnClick>
              Dark
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="light" closeOnClick>
              Light
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="system" closeOnClick>
              As the system
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <TerminalSettings />
        <DropdownMenuSeparator />
        <HarnessSettings />
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>forge</DropdownMenuLabel>
          <ForgeAbout className="px-3 pb-2" />
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ForgeAbout says which forge the app uses: its version, where it is and how it was found.
export function ForgeAbout({ className }: { className?: string }) {
  const forge = useAppStatus()?.forge
  if (!forge) return null
  return (
    <div data-slot="forge-about" className={cn('flex flex-col gap-0.5 text-body text-ink', className)}>
      {forge.state === 'missing' ? (
        <span>Not found</span>
      ) : (
        <>
          <span>
            forge {forge.version}
            {forge.state === 'too-old' && <span className="text-alert-ink"> (too old: {forge.min_version} or later)</span>}
          </span>
          <span className="mono-code wrap-anywhere text-ink-2"><PathWords text={forge.root} /></span>
          {forge.source && FOUND_BY[forge.source] && <span className="mono-meta text-muted-foreground">{upper(FOUND_BY[forge.source])}</span>}
        </>
      )}
    </div>
  )
}

// The harnesses' update settings (also the Update settings panel), and the first-launch setup again.
function HarnessSettings() {
  const { checks, setChecks, updates, setUpdates } = useHarnessSettings()
  const [, setSetupDone] = usePref(SETUP_DONE_KEY, false)
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Harnesses</DropdownMenuLabel>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          Look for updates
          <DropdownMenuShortcut>{checks === 'daily' ? 'Daily' : 'Off'}</DropdownMenuShortcut>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-52">
          <DropdownMenuRadioGroup value={checks} onValueChange={(value) => isChecks(value) && setChecks(value)}>
            <DropdownMenuRadioItem value="daily" closeOnClick>
              Once a day
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="off" closeOnClick>
              Only on Check now
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          Install updates
          <DropdownMenuShortcut>{updates === 'ask' ? 'Ask' : 'When idle'}</DropdownMenuShortcut>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-60">
          <DropdownMenuRadioGroup value={updates} onValueChange={(value) => isUpdates(value) && setUpdates(value)}>
            <DropdownMenuRadioItem value="ask" closeOnClick>
              When I say so
            </DropdownMenuRadioItem>
            <DropdownMenuRadioItem value="idle" closeOnClick>
              When no session uses it
            </DropdownMenuRadioItem>
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuItem onClick={() => setSetupDone(false)}>Show the setup again</DropdownMenuItem>
    </DropdownMenuGroup>
  )
}

// The terminals' text size and scrollback, for every terminal in every window.
function TerminalSettings() {
  const [fontSize, setFontSize] = usePref(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const [scrollback, setScrollback] = usePref(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  return (
    <DropdownMenuGroup>
      <DropdownMenuLabel>Terminals</DropdownMenuLabel>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          Text size
          <DropdownMenuShortcut>{fontSize} px</DropdownMenuShortcut>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-36">
          <DropdownMenuRadioGroup value={fontSize} onValueChange={(value) => isFontSize(value) && setFontSize(value)}>
            {FONT_SIZES.map((size) => (
              <DropdownMenuRadioItem key={size} value={size} closeOnClick>
                {size} px
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
      <DropdownMenuSub>
        <DropdownMenuSubTrigger>
          Scrollback
          <DropdownMenuShortcut>{scrollback.toLocaleString('en')} lines</DropdownMenuShortcut>
        </DropdownMenuSubTrigger>
        <DropdownMenuSubContent className="w-44">
          <DropdownMenuRadioGroup value={scrollback} onValueChange={(value) => isScrollback(value) && setScrollback(value)}>
            {SCROLLBACKS.map((lines) => (
              <DropdownMenuRadioItem key={lines} value={lines} closeOnClick>
                {lines.toLocaleString('en')} lines
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuSubContent>
      </DropdownMenuSub>
    </DropdownMenuGroup>
  )
}
