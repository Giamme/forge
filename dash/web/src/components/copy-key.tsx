// CopyKey is a key with an icon alone that copies the text beside it: a path, a block of code. what names the
// text: "the block". A path of this computer has two keys (PathKeys).
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { useCopied } from '@/lib/use-copied'
import { cn } from '@/lib/utils'

export function CopyKey({ text, what, className }: { text: string; what: string; className?: string }) {
  const { copied, copy } = useCopied()
  return (
    <Tip label={copied ? 'Copied' : `Copy ${what}`}>
      <Button variant="ghost" size="icon-sm" className={cn('align-middle', className)} onClick={() => copy(text)} aria-label={`Copy ${what}`}>
        <Icon name={copied ? 'check' : 'copy'} size={13} />
      </Button>
    </Tip>
  )
}
