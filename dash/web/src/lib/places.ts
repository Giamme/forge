// Files and folders of projects, by a piece of their path (GET /app/places), for what a message points at and for the folder
// that a talk is about.
import { useEffect, useMemo, useState } from 'react'
import { api } from './api'
import { wordsOf } from './chat-desk'

export interface Place {
  path: string // in its project
  folder: boolean
}

export interface PlacesFound {
  top: string
  places: Place[]
  more: boolean
}

export const placesURL = (folder: string, find: string, folders = false) => `/app/places?${new URLSearchParams({ folder, find, ...(folders ? { folders: '1' } : {}) })}`

const PAUSE = 60 // ms between letters in which nothing is asked

interface Found {
  key: string
  urls: string
  places: readonly (readonly Place[])[]
  error: string | null
}

const NONE: Found = { key: '', urls: '', places: [], error: null }

// usePlaces finds them in each of some folders; of none it asks nothing. What was found for the letters before stays until the
// new ones are answered (late), so that a list does not flicker as one writes.
export function usePlaces(folders: readonly string[], find: string, foldersAlone = false): { places: readonly (readonly Place[])[]; late: boolean; error: string | null } {
  const [found, setFound] = useState(NONE)
  const key = folders.join('\n')
  const urls = folders.map((folder) => placesURL(folder, find, foldersAlone)).join('\n')
  useEffect(() => {
    if (!urls) return
    let gone = false
    const timer = setTimeout(async () => {
      const answers = await Promise.allSettled(urls.split('\n').map((url) => api.get<PlacesFound>(url)))
      const failed = answers.find((answer) => answer.status === 'rejected')
      if (!gone) setFound({ key, urls, places: answers.map((answer) => (answer.status === 'fulfilled' ? (answer.value.places ?? []) : [])), error: failed ? wordsOf(failed.reason) : null })
    }, PAUSE)
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [key, urls])
  return useMemo(() => {
    const same = key !== '' && found.key === key
    return { places: same ? found.places : [], late: key !== '' && found.urls !== urls, error: same ? found.error : null }
  }, [key, urls, found])
}
