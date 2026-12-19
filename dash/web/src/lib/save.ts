// Files the app hands the user: a layout, the cloud's positions, a run's export. A browser downloads
// them; the desktop window's webview handles downloads its own way on each system (or not at all), so
// there the app saves them itself, in the user's Downloads folder (POST /app/save-file), and says where.
import { toast } from '@/components/ui/toast'
import { api } from './api'
import { inDesktop } from './desktop'

interface Saved {
  name: string // the file's name: the one asked for, or with a number when one by that name was there
  path: string // the file, ~ for the home folder
}

// saveText hands the user text as a file named name.
export function saveText(name: string, text: string, type = 'application/json') {
  if (inDesktop()) {
    void save({ name, text })
    return
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(new Blob([text], { type }))
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  window.setTimeout(() => URL.revokeObjectURL(link.href), 2000)
}

// saveDownload hands the user what href, an address of the app's /api/ that answers with a file,
// downloads; it returns false when the browser downloads it itself (a link's own default).
export function saveDownload(href: string): boolean {
  if (!inDesktop()) return false
  void save({ from: href })
  return true
}

async function save(body: { name?: string; text?: string; from?: string }) {
  try {
    const saved = await api.post<Saved>('/app/save-file', body)
    toast.add({ title: `Saved ${saved.name}`, description: saved.path, data: { lamp: 'green' } })
  } catch (error) {
    toast.add({ title: 'The file was not saved', description: error instanceof Error ? error.message : String(error), data: { lamp: 'red' } })
  }
}
