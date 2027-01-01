// Who answers in a chat: Forge, or the agent of an extension that has it now (the chat's `about`). Lists and the chat itself
// show it by its icon and its name.
import type { IconName } from '@/components/icons'
import type { Chat } from './chats'
import { extensionIcon, iconOf } from './extension-icons'
import type { Extension } from './extensions'

export interface Who {
  name: string // "Design", "Forge"
  icon: IconName
  extension?: string // its id; none for Forge
}

export const FORGE: Who = { name: 'Forge', icon: 'chat' }

// whoIn is who answers in a chat, by the extensions there are. One that is gone keeps the name of the chat it had.
export function whoIn({ about }: Pick<Chat, 'about'>, extensions: readonly Extension[] = []): Who {
  if (!about?.extension) return FORGE
  const from = extensions.find((e) => (about.key ? e.key === about.key : e.id === about.extension))
  if (!from) return { name: about.title ?? about.extension, icon: 'blocks', extension: about.extension }
  const own = from.manifest?.chats?.find((c) => c.id === about.chat)?.icon
  return { name: from.name, icon: extensionIcon(from) ?? iconOf(own, from.frame), extension: from.id }
}
