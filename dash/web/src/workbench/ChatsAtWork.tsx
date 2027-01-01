// Which agents of the extensions' chats answer now: the extension's tile and header name them while they do
// (lib/extension-activity.ts), and its pages hear it (chat.changed). The app looks at the list of chats, now and then and
// once it hears that one changed, and a person or an agent can be faster than that: so it goes by the messages too.
import { useEffect, useRef } from 'react'
import { useAllChats, type ChatSummary } from '@/lib/chats'
import { atWork } from '@/lib/extension-activity'
import { answeringOf, setAnswering, type Answering } from '@/lib/extension-chats'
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
  const seen = useRef<ReadonlyMap<string, ChatSummary> | null>(null) // each chat as it was at the last look, null before the first
  useEffect(() => {
    const now = setAnswering(chats)
    const mine = going.current
    // A page knows its project by the root in the list, and on Windows a chat's folder is written another way.
    const rootOf = (folder: string) => projects?.find((project) => sameFolder(project.root, folder))?.root ?? folder
    const tell = (owner: string, a: Answering, running: boolean, at = a.at) => tellHere(owner, 'chat.changed', { chat: a.chat, talk: a.key, running, at, project: rootOf(a.project) })
    const ownerOf = (a: Answering) => {
      const owner = extensions?.find((e) => e.id === a.extension && e.state === 'on')
      const chat = owner?.manifest?.chats?.find((c) => c.id === a.chat)
      return owner && chat ? { key: owner.key, by: owner.manifest?.agents?.[chat.agent]?.title ?? chat.title } : null
    }
    for (const [key, a] of [...mine]) {
      // One with more messages than it began with has ended too: somebody spoke there again before the app looked.
      if (now.some((b) => b.key === key && b.count <= a.count)) continue
      mine.delete(key)
      a.ended('Answered')
      tell(a.owner, a, false, (chats?.find((c) => c.key === key)?.updated ?? 0) * 1000 || a.at)
    }
    // One that came and went since the last look has two messages more: what somebody said, and the answer. All that is
    // known of when it began is what was written there before.
    if (chats && extensions) {
      const before = seen.current
      for (const chat of before ? chats : []) {
        const was = before?.get(chat.key)
        const a = chat.state === 'idle' && chat.count >= (was?.count ?? 0) + 2 ? answeringOf(chat) : null
        const owner = a && ownerOf(a)
        if (!owner) continue
        tell(owner.key, a, true, (was?.updated ?? chat.made ?? 0) * 1000)
        tell(owner.key, a, false)
      }
      seen.current = new Map([...(before ?? []), ...chats.map((chat) => [chat.key, chat] as const)])
    }
    for (const a of now) {
      const owner = mine.has(a.key) ? null : ownerOf(a)
      if (!owner) continue
      mine.set(a.key, { ...a, owner: owner.key, ended: atWork({ extension: owner.key, by: owner.by, title: 'Answering', changes: false }) })
      tell(owner.key, a, true)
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
