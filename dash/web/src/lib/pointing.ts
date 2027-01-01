// What a message in a talk about these repositories can point at: theirs, and the other projects, which a model reads alone.
import { useMemo } from 'react'
import { callsOf, othersBy, readsIn, type Named } from './mentions'
import { useProjects } from './projects'

export interface Pointing {
  repos: readonly string[]
  own: readonly Named[] // the names of its repositories, where it has several
  others: readonly Named[]
  readsOf: (text: string) => { name: string; path: string }[]
}

export function usePointing(repos: readonly string[]): Pointing {
  const projects = useProjects()[0].value?.projects
  const key = repos.join('\n')
  return useMemo(() => {
    const own = key.split('\n').filter(Boolean)
    const others = othersBy(projects ?? [], own)
    return { repos: own, own: callsOf(own), others, readsOf: (text) => readsIn(text, others, own) }
  }, [projects, key])
}

// readsText says in a goal where those folders are: whoever plans it, and works on it, has nothing but its words.
export const readsText = (reads: readonly { name: string; path: string }[]): string =>
  reads.length ? `Outside of where this works, to read only:\n${reads.map(({ name, path }) => `- \`${name}\`${name === path ? '' : ` is ${path}`}`).join('\n')}` : ''
