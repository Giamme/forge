// goal.js: the goal of a run that starts from the map: what is picked, or what is to be mended, with the lines that
// show it, so that the run begins where the person was looking.
import { titleOf } from '../map/names.js'

const LINES = 14

const listed = (at) => {
  const all = [...new Set(at.filter(({ line }) => line > 0).map(({ path, line }) => `${path}:${line}`))]
  return all.length ? `\n\nWhere:\n${all.slice(0, LINES).map((one) => `- ${one}`).join('\n')}${all.length > LINES ? `\n- and ${all.length - LINES} more` : ''}` : ''
}

export function goalOf(studio, { text = '', one = null } = {}) {
  const { atlas, picked, road, compare } = studio
  if (one?.kind === 'cut') return `Take out the dependency of \`${one.parts[0]}\` on \`${one.parts[1]}\`, without changing what the program does. Move what they share to where both may use it, or hand it in from outside.${listed(one.at)}`
  if (one) {
    const mend = typeof one.mend === 'string' ? one.mend : one.mend?.map((word) => (typeof word === 'string' ? word : `\`${word.part ?? word.name}\``)).join('')
    return `Mend this in the architecture, without changing what the program does: ${text}.${mend ? ` ${mend}` : ''}${listed(one.at ?? [])}`
  }
  if (road) return `In what \`${road.from}\` uses of \`${road.to}\`: `
  const parts = picked.filter((id) => id !== '' && !atlas.get(id).outside)
  if (parts.length) return `In ${parts.map((id) => (titleOf(atlas, id) === id ? `\`${id}\`` : `${titleOf(atlas, id)} (\`${id}\`)`)).join(' and ')}: `
  return compare ? `After ${compare.title}: ` : ''
}
