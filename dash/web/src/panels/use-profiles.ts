// What can be done to forge's model profiles, for the pages that list them (Library, the setup): make one the default
// or none, make a new one, copy one, change or delete one of yours. Each is a `forge config profile` command that the
// confirm dialog shows first. The sheet a profile is written on (profile-sheet.tsx) takes what sheet holds.
import { useState } from 'react'
import { toast } from '@/components/ui/toast'
import { useAsk } from '@/lib/ask'
import { succeeded } from '@/lib/commands'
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
  const makeDefault = useProfileUse(again)
  const [sheet, setSheet] = useState<{ of: SheetOf; open: boolean }>({ of: { edit: false, from: null, name: '' }, open: false })
  const write = (of: SheetOf) => setSheet({ of, open: true })
  // restore brings a deleted one back. forge forgot that it was the default, unless another has its name: that comes next.
  const restore = (profile: Profile, wasDefault: boolean) =>
    ask({
      title: `Bring ${profile.name} back?`,
      text: `With the models and the rules it had.${wasDefault ? ' After that, you can make it the default again.' : ''}`,
      action: 'Bring back',
      request: { kind: 'profile.create', name: profile.name, body: { ...profile.body } },
      closeOnDone: true,
      onDone: again,
      onEnd: (state) => {
        if (wasDefault && succeeded(state)) makeDefault(profile)
      },
    })
  const actions: ProfileActions = {
    use: makeDefault,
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
    remove: (profile) => {
      // forge would not take one back that it cannot use.
      const forGood = !!profile.problems?.length
      ask({
        title: `Delete the profile ${profile.name}?`,
        text: `${
          profile.shadowed?.includes('builtin')
            ? `forge's own ${profile.name} takes its place. Runs at work keep the models they have.`
            : profile.name === current
              ? 'It is the default: until another is, each run names its models. Runs at work keep theirs.'
              : 'Runs at work keep the models they have.'
        }${forGood ? ' There is no way back for this one.' : ''}`,
        action: 'Delete',
        destructive: true,
        request: { kind: 'profile.rm', name: profile.name },
        closeOnDone: true,
        onDone: () => {
          again()
          const undo = { children: 'Undo', onClick: () => restore(profile, profile.name === current && !profile.shadowed?.length) }
          toast.add({ title: `The profile ${profile.name} is deleted`, actionProps: forGood ? undefined : undo })
        },
      })
    },
  }
  return {
    actions,
    // A new one starts from the one in use, from the one given, or from nothing.
    create: (from: Profile | null = profiles.find((p) => p.name === current) ?? profiles[0] ?? null) => write({ edit: false, from, name: '' }),
    sheet: { ...sheet, onOpenChange: (open: boolean) => setSheet((now) => ({ ...now, open })), onSaved: again },
  }
}
