// What stands in the place of an extension's page that is not there: what kept it from starting, or what of it did not
// come, a key that loads it again, and one to all that is wrong with the extension.
import { PathWords } from '@/components/forge/path-words'
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { listedAddress } from '@/lib/extensions'
import type { Stopped } from './frame-bridge'
import type { PageLoss } from './whole-page'

export function NotStarted({ extension, name, stopped, again, compact }: { extension: string; name: string; stopped: Stopped; again: () => void; compact?: boolean }) {
  const problems = listedAddress(extension)
  const { why, loss } = stopped
  return (
    <div data-slot="panel-error" role="status" className="absolute inset-0 overflow-auto">
      <Empty compact={compact} className="min-h-full">
        <EmptyIcon name={loss ? 'refresh' : 'blocks'} />
        <EmptyTitle>
          {name} did not {loss ? 'load' : 'start'}
        </EmptyTitle>
        {loss ? <EmptyDescription>{whyNot(loss)}</EmptyDescription> : <EmptyDescription className="font-mono wrap-anywhere">{why}</EmptyDescription>}
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={again}>
            Try again
          </Button>
          {problems && loss?.file !== '' && (
            <a href={problems} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
              See its problems
            </a>
          )}
        </EmptyContent>
      </Empty>
    </div>
  )
}

function whyNot({ file, gone }: PageLoss) {
  if (!file) return gone ? 'The extension no longer has this page.' : 'Its page did not come.'
  const name = <span className="mono-code wrap-anywhere"><PathWords text={file} /></span>
  return gone ? <>Its page asks for {name}, which is not in the extension’s folder.</> : <>{name} did not come, or a script that it imports.</>
}
