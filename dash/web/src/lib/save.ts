// Files the app hands the user: a layout, the cloud's positions, a run's export. A browser downloads
// them; the desktop window's webview handles downloads its own way on each system (or not at all), so
// there the app saves them itself, in the user's Downloads folder (POST /app/save-file), says where, and shows them there.
import { toast } from '@/components/ui/toast'
import { again } from './again'
import { api } from './api'
import type { Bytes } from './bridge-host'
import { inDesktop } from './desktop'
import { showIn, showWords } from './show-in'
import { ask } from './token'
import { whyOf } from './words'

interface Saved {
  name: string // the file's name: the one asked for, or with a number when one by that name was there
  path: string // the file, ~ for the home folder
}

// saveText hands the user text as a file named name. It answers where the file is, when the app knows.
export async function saveText(name: string, text: string, type = 'application/json'): Promise<string | undefined> {
  if (inDesktop()) return saved(() => api.post<Saved>('/app/save-file', { name, text }))
  download(name, new Blob([text], { type }))
}

// saveBytes hands the user a file's bytes, such as a picture. The browser is told no type that it would
// open rather than keep.
export async function saveBytes(name: string, data: Bytes): Promise<string | undefined> {
  if (inDesktop()) {
    return saved(async () => {
      const response = await ask(`/app/save-bytes?name=${encodeURIComponent(name)}`, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream' }, body: data as BodyInit })
      const answer = (await response.json()) as Saved & { detail?: string }
      if (!response.ok) throw new Error(answer.detail ?? `the app answered ${response.status}`)
      return answer
    })
  }
  download(name, new Blob([data as BlobPart], { type: 'application/octet-stream' }))
}

function download(name: string, file: Blob) {
  const link = document.createElement('a')
  link.href = URL.createObjectURL(file)
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}

// saveDownload hands the user the file that the app answers with at href, one of its own addresses, by the name it has
// there, and says whether it did. A link to it would not do: a browser asks for it without the token.
export async function saveDownload(href: string): Promise<boolean> {
  if (inDesktop()) return (await saved(() => api.post<Saved>('/app/save-file', { from: href }))) !== undefined
  try {
    const response = await again(() => ask(href))
    if (!response.ok) throw new Error(`the app answered ${response.status}`)
    const [, name = 'forge'] = /filename="([^"]+)"/.exec(response.headers.get('Content-Disposition') ?? '') ?? []
    download(name, await response.blob())
    return true
  } catch (error) {
    notSaved(error)
    return false
  }
}

async function saved(save: () => Promise<Saved>): Promise<string | undefined> {
  try {
    const { name, path } = await save()
    const words = showWords()
    toast.add({ title: `Saved ${name}`, description: path, data: { lamp: 'green' }, actionProps: words ? { children: words, onClick: () => void showIn(path) } : undefined })
    return path
  } catch (error) {
    notSaved(error)
  }
}

function notSaved(error: unknown) {
  toast.add({ title: 'The file was not saved', description: whyOf(error), data: { lamp: 'red' } })
}
