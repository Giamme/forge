// What a panel that shows an extension's skill holds of it (extension-skill.tsx draws it).
import { useState } from 'react'
import { runThrough, type CommandRequest } from '@/lib/commands'
import { failureOf, useSkillPlan, type SkillPlan } from '@/lib/extension-skill'
import type { Extension } from '@/lib/extensions'
import type { Live } from '@/lib/forgedata'
import { lookAgain } from '@/lib/fresh'
import { useSocket } from '@/lib/live'
import { sentence } from '@/lib/words'
import { message } from './use-extension'

// SkillDesk is the skill of the extension that is shown, and the command for it that runs because of something else that was
// pressed: the card's key, or Remove.
export interface SkillDesk extends SkillRun {
  plan: Live<SkillPlan>
}

export interface SkillRun {
  busy: boolean
  failure: string
  run(request: CommandRequest): Promise<string | undefined> // why it came to nothing
}

export function useSkillDesk(e: Extension, scope: string): SkillDesk {
  return { plan: useSkillPlan(e, scope), ...useSkillRun() }
}

export function useSkillRun(): SkillRun {
  const socket = useSocket()
  const [state, setState] = useState({ busy: false, failure: '' })
  const run = async (request: CommandRequest) => {
    setState({ busy: true, failure: '' })
    const failure = await runThrough(socket, request).then(failureOf, message)
    setState({ busy: false, failure: failure ? sentence(failure) : '' })
    lookAgain()
    return failure
  }
  return { ...state, run }
}
