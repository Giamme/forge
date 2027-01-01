// ShowKey is a key with an icon alone beside a path of this computer: the system's file manager shows what is there. It is not
// there where that cannot be done, as in a browser. what names the thing: "the settings file".
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { showIn, useShowWords } from '@/lib/show-in'
import { cn } from '@/lib/utils'

export function ShowKey({ path, what, className }: { path: string; what: string; className?: string }) {
  const words = useShowWords()
  if (!words) return null
  return (
    <Tip label={words}>
      <Button variant="ghost" size="icon-sm" className={cn('align-middle', className)} onClick={() => void showIn(path)} aria-label={`${words}: ${what}`}>
        <Icon name="folder" size={13} />
      </Button>
    </Tip>
  )
}
