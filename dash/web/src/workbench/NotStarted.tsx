// What stands in the place of an extension's page that did not start: what kept it from that, a key that loads it
// again, and one to all that is wrong with the extension.
import { Button, buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { listedAddress } from '@/lib/extensions'

export function NotStarted({ extension, name, why, again, compact }: { extension: string; name: string; why: string; again: () => void; compact?: boolean }) {
  const problems = listedAddress(extension)
  return (
    <div data-slot="extension-stopped" role="status" className="absolute inset-0 overflow-auto">
      <Empty compact={compact} className="min-h-full">
        <EmptyIcon name="blocks" />
        <EmptyTitle>{name} did not start</EmptyTitle>
        <EmptyDescription className="font-mono wrap-anywhere">{why}</EmptyDescription>
        <EmptyContent>
          <Button size="sm" variant="outline" onClick={again}>
            Try again
          </Button>
          {problems && (
            <a href={problems} className={buttonVariants({ size: 'sm', variant: 'ghost' })}>
              See its problems
            </a>
          )}
        </EmptyContent>
      </Empty>
    </div>
  )
}
