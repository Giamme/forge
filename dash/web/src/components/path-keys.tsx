// PathKeys are the keys after a path of this computer: one copies it, and in the app's own window another has the system's file
// manager show what is there. what names the thing: "the settings file".
import { CopyKey } from '@/components/copy-key'
import { ShowKey } from '@/components/show-key'

export function PathKeys({ path, what }: { path: string; what: string }) {
  return (
    <span className="flex flex-none">
      <CopyKey text={path} what={`the path of ${what}`} />
      <ShowKey path={path} what={what} />
    </span>
  )
}
