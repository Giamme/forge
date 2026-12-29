// goal.js: what the map hands on in words: the goal of a run that starts from it, with what is picked or what is to be
// mended and the lines that show it, and what the Architect is asked to explain.
import { refOf, titleOf } from '../map/names.js'
import { spelled } from '../read/hidden.js'

const LINES = 14

const listed = (at) => {
  const all = [...new Set(at.filter(({ line }) => line > 0).map(({ path, line }) => `${path}:${line}`))]
  return all.length ? `\n\nWhere:\n${all.slice(0, LINES).map((one) => `- ${one}`).join('\n')}${all.length > LINES ? `\n- and ${all.length - LINES} more` : ''}` : ''
}

// toExplain asks for the note of a comparison.
export const toExplain = ({ title }) => `Explain what ${title} does to the architecture: what is new, what it means for the parts around it, and what to look at before it is merged. Write it down as the note of this comparison.`

// toTell asks for the story of a project, from the stops the page shows it at.
export function toTell({ past, told }) {
  const stops = past.stops.map(({ time, name, commit }, i) => `- ${new Date(time * 1000).toISOString().slice(0, 10)}${name ? ` (${name})` : ''}, ${commit.slice(0, 9)}: ${told[i]?.say.map((word) => word.name ?? word).join('') ?? ''}`)
  return `Tell me how this project grew: the few turns its architecture took, why they were taken as far as the commits say it, and what it carries along from before. These are the stops I see on the map:\n${stops.join('\n')}`
}

// startOf is what a run starts with: its goal, and the run or the branch whose work is compared. The new one has to go on
// from there, for the project may have none of it yet.
export const startOf = (studio, about) => ({ goal: spelled(goalOf(studio, about)), after: studio.compare?.run, branch: studio.compare?.branch })

export function goalOf(studio, { text = '', one = null } = {}) {
  const { atlas, picked, road, compare } = studio
  if (one?.kind === 'cut') return `Take out the dependency of \`${one.parts[0]}\` on \`${one.parts[1]}\`, without changing what the program does. Move what they share to where both may use it, or hand it in from outside.${listed(one.at)}`
  if (one) {
    const mend = typeof one.mend === 'string' ? one.mend : one.mend?.map((word) => (typeof word === 'string' ? word : `\`${word.part ?? word.name}\``)).join('')
    const why = one.kind === 'rule' && (one.broken?.rule?.why ?? one.why)
    return `Mend this in the architecture, without changing what the program does: ${[text, ...(why ? [why.replace(/\.$/, '')] : [])].join('. ')}.${mend ? ` ${mend}` : ''}${listed(one.at ?? [])}`
  }
  if (road) return `In what ${refOf(atlas, road.from)} uses of ${refOf(atlas, road.to)}: `
  const parts = picked.filter((id) => id !== '' && !atlas.get(id).outside)
  if (parts.length) return `In ${parts.map((id) => (titleOf(atlas, id) === id || atlas.get(id).kind === 'thing' || atlas.get(id).group ? refOf(atlas, id) : `${titleOf(atlas, id)} (\`${id}\`)`)).join(' and ')}: `
  return compare ? `After ${compare.title}: ` : ''
}
