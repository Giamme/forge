// Which agents of the extensions' chats answer now: the extension's tile and header name them while they do
// (lib/extension-activity.ts), and its pages hear it (chat.changed).
import { useEffect, useRef } from 'react'
import { useAllChats } from '@/lib/chats'
import { atWork } from '@/lib/extension-activity'
import { setAnswering, type Answering } from '@/lib/extension-chats'
import { useExtensions } from '@/lib/extensions'
import { sameFolder, useProjects } from '@/lib/projects'
import { tellHere } from './extension-frames'

interface Going extends Answering {
  owner: string // the extension's key
  ended: ReturnType<typeof atWork>
}

export function ChatsAtWork() {
  const chats = useAllChats().value
  const extensions = useExtensions()?.extensions
  const projects = useProjects()[0].value?.projects
  const going = useRef(new Map<string, Going>())
  useEffect(() => {
    const now = setAnswering(chats)
    const mine = going.current
    // A page knows its project by the root in the list, and on Windows a chat's folder is written another way.
    const rootOf = (folder: string) => projects?.find((project) => sameFolder(project.root, folder))?.root ?? folder
    const tell = (a: Going, running: boolean, at = a.at) => tellHere(a.owner, 'chat.changed', { chat: a.chat, talk: a.key, running, at, project: rootOf(a.project) })
    for (const [key, a] of [...mine]) {
      if (now.some((b) => b.key === key)) continue
      mine.delete(key)
      a.ended('Answered')
      tell(a, false, (chats?.find((c) => c.key === key)?.updated ?? 0) * 1000 || a.at)
    }
    for (const a of now) {
      const owner = mine.has(a.key) ? undefined : extensions?.find((e) => e.id === a.extension && e.state === 'on')
      const chat = owner?.manifest?.chats?.find((c) => c.id === a.chat)
      if (!owner || !chat) continue
      const by = owner.manifest?.agents?.[chat.agent]?.title ?? chat.title
      const started: Going = { ...a, owner: owner.key, ended: atWork({ extension: owner.key, by, title: 'Answering', changes: false }) }
      mine.set(a.key, started)
      tell(started, true)
    }
  }, [chats, extensions, projects])
  useEffect(() => {
    const mine = going.current
    return () => {
      for (const a of mine.values()) a.ended()
      mine.clear()
    }
  }, [])
  return null
}
