// What lies behind Home goes by the day: the molten metal, and in the last days of the year snow. A season comes and goes by
// its dates, and the one switch (use-effects.ts) is for all of them, those to come too.
export type EffectName = 'molten' | 'snow'

interface Season {
  effect: EffectName
  from: readonly [month: number, day: number]
  to: readonly [month: number, day: number]
}

const SEASONS: readonly Season[] = [{ effect: 'snow', from: [12, 20], to: [12, 31] }]

export function effectOf(day: Date): EffectName {
  const at = (day.getMonth() + 1) * 100 + day.getDate()
  return SEASONS.find(({ from, to }) => at >= from[0] * 100 + from[1] && at <= to[0] * 100 + to[1])?.effect ?? 'molten'
}
