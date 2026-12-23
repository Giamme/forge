// What can be done to forge's model profiles, for the pages that list them (Library, the setup): make one the default
// or none, make a new one, copy one, change or delete one of yours. Each is a `forge config profile` command that the
// confirm dialog shows first. The sheet a profile is written on (profile-sheet.tsx) takes what sheet holds.
import { useState } from 'react'
import { toast } from '@/components/ui/toast'
import { useAsk } from '@/lib/ask'
import { copyName } from '@/lib/profile-draft'
import { useProfileUse, type Profile } from '@/lib/setup'
import type { SheetOf } from './profile-sheet'

export interface ProfileActions {
  use(profile: Profile | null): void
  copy(profile: Profile): void
  edit(profile: Profile): void
  remove(profile: Profile): void
}

export function useProfiles(profiles: Profile[], current: string | null, again: () => void) {
  const ask = useAsk()
  const use = useProfileUse(again)
  const [sheet, setSheet] = useState<{ of: SheetOf; open: boolean }>({ of: { edit: false, from: null, name: '' }, open: false })
  const write = (of: SheetOf) => setSheet({ of, open: true })
  const restore = ({ name, body }: Profile) =>
    ask({
      title: `Bring ${name} back?`,
      text: 'With the models and the rules it had.',
      action: 'Bring back',
      request: { kind: 'profile.create', name, body: { ...body } },
      closeOnDone: true,
      onDone: again,
    })
  const actions: ProfileActions = {
    use,
    copy: (profile) =>
      write({
        edit: false,
        from: profile,
        name: copyName(
          profile.name,
          profiles.map((p) => p.name),
        ),
      }),
    edit: (profile) => write({ edit: true, from: profile, name: profile.name }),
    remove: (profile) =>
      ask({
        title: `Delete the profile ${profile.name}?`,
        text: profile.shadowed?.includes('builtin')
          ? `forge's own ${profile.name} takes its place. Runs at work keep the models they have.`
          : profile.name === current
            ? 'It is the default: until another is, each run names its models. Runs at work keep theirs.'
            : 'Runs at work keep the models they have.',
        action: 'Delete',
        destructive: true,
        request: { kind: 'profile.rm', name: profile.name },
        closeOnDone: true,
        onDone: () => {
          again()
          toast.add({ title: `The profile ${profile.name} is deleted`, actionProps: { children: 'Undo', onClick: () => restore(profile) } })
        },
      }),
  }
  return {
    actions,
    // A new one starts from the one in use, from the one given, or from nothing.
    create: (from: Profile | null = profiles.find((p) => p.name === current) ?? profiles[0] ?? null) => write({ edit: false, from, name: '' }),
    sheet: { ...sheet, onOpenChange: (open: boolean) => setSheet((now) => ({ ...now, open })), onSaved: again },
  }
}
