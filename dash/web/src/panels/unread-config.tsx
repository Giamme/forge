// UnreadConfig says what forge could not take of its settings files, on the pages whose settings are in them. With one
// slip in a file forge counts all of it as not set, so what one chose there seems gone.
import { Banner } from '@/components/banner'
import { CopyKey } from '@/components/copy-key'
import { Lamp } from '@/components/forge/lamp'
import { PathWords } from '@/components/forge/path-words'
import { ShowKey } from '@/components/show-key'
import { Button } from '@/components/ui/button'
import { unreadOf } from '@/lib/config'
import { cn } from '@/lib/utils'

export function UnreadConfig({ errors, onAgain, className }: { errors: string[] | undefined; onAgain: () => void; className?: string }) {
  const unread = unreadOf(errors ?? [])
  if (!unread.length) return null
  const whole = unread.some((one) => one.whole)
  return (
    <Banner
      role="note"
      aria-label="What forge could not read"
      tone="warn"
      className={cn('items-start', className)}
      lamp={<Lamp state="hollow-amber" decorative className="mt-[7px]" />}
      title={whole ? 'forge cannot read a file of its settings.' : 'forge leaves out a part of its settings.'}
      action={
        <Button size="sm" variant="outline" onClick={onAgain}>
          Read again
        </Button>
      }
    >
      {whole && 'Until it is mended, all of it counts as not set: your profiles, your default and what you chose. The file still has them.'}
      <span className="mt-1 flex flex-col gap-0.5 text-[12.5px] leading-[18px]">
        {unread.map(({ file, why }) => (
          <span key={`${file}:${why}`} className="flex flex-col">
            <span className="wrap-anywhere text-ink-2">{why}</span>
            {file && (
              <span className="flex items-center gap-1">
                <code className="min-w-0 mono-code wrap-anywhere text-ink"><PathWords text={file} /></code>
                <CopyKey text={file} what="the file’s path" />
                <ShowKey path={file} what="the file" className="-ml-1" />
              </span>
            )}
          </span>
        ))}
      </span>
    </Banner>
  )
}
