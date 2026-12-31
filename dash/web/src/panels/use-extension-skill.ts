// What a panel that shows an extension's skill holds of it (extension-skill.tsx draws it).
import { useState } from 'react'
import { runThrough, type CommandRequest } from '@/lib/commands'
import { failureOf, useSkillPlan, type SkillPlan } from '@/lib/extension-skill'
import type { Extension } from '@/lib/extensions'
import type { Live } from '@/lib/forgedata'
import { lookAgain } from '@/lib/fresh'
import { useSocket } from '@/lib/live'
import { sentence } from '@/lib/words'
import { change, message } from './use-extension'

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

// useTurn turns an extension on or off, or allows what its card asks for, and does with its skill what the person said there.
export function useTurn(e: Extension, scope: string) {
  const skill = useSkillRun()
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState('')
  const turn = async (to: 'allow' | 'enable' | 'disable', then?: CommandRequest) => {
    setBusy(true)
    setFailure('')
    try {
      await change(`/app/extensions/${to}`, { key: e.key, project: scope, ...(to === 'allow' ? { digest: e.digest } : {}) })
      if (then) await skill.run(then)
    } catch (error) {
      setFailure(message(error))
    } finally {
      setBusy(false)
    }
  }
  return { busy, skillBusy: skill.busy, failure: failure || skill.failure, turn }
}
