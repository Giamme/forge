// FirstCommit says why a run needs a folder to be a repository with a commit in it, and what that commit takes in, as the app
// found it when it looked (internal/command/repository.go).
import { Lamp } from '@/components/forge/lamp'
import type { Takes } from '@/lib/commands'
import { sizeText } from '@/lib/extension-models'
import { counted, listed } from '@/lib/words'

const some = (names: string[]) => listed(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)

function takenIn({ files, bytes, out = [] }: Takes) {
  const without = some(out.map((name) => name.replace(/\/$/, '')))
  const what = files > 0 ? `takes in ${counted(files, 'file')}, ${sizeText(bytes)}` : without ? 'takes in nothing' : 'is empty, as the folder is'
  return `The first commit ${what}${without && `, and leaves out ${without}`}.`
}

export function FirstCommit({ takes }: { takes?: Takes }) {
  return (
    <div className="flex flex-col gap-1.5">
      <p className="m-0">A run needs one: each of its tasks works on a copy of its own, made from the last commit. Nothing leaves this computer.</p>
      {takes && <p className="m-0">{takenIn(takes)}</p>}
      {takes?.secrets && (
        <p className="m-0 flex items-start gap-2">
          <Lamp state="hollow-amber" decorative className="mt-[6px]" />
          <span className="min-w-0 wrap-anywhere">
            Look at {some(takes.secrets)} first: such a file often holds a password, and what is in a commit stays in the repository.
          </span>
        </p>
      )}
    </div>
  )
}
