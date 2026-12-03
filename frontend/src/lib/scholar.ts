/**
 * How the scholar tracker reads at a glance: the colour of each exam's
 * percentage, the filters over the list, and its order. The figures
 * themselves are worked out on the server.
 */
import type { components } from '../api/schema.gen'

type ScholarRow = components['schemas']['ScholarRow']

/** What a percentage says against the scholar mark and the figure before. */
export type Tone = 'scholar' | 'above' | 'near' | 'below' | 'none'

export function toneOf(pct: number | undefined, previous: number | undefined, mark: number): Tone {
  if (pct === undefined) return 'none'
  if (pct >= mark) return 'scholar'
  if (previous !== undefined && pct > previous) return 'above'
  if (pct > 90) return 'near'
  return 'below'
}

export const toneClass: Record<Tone, string> = {
  scholar: 'bg-emerald-100 text-emerald-900',
  above: 'bg-sky-100 text-sky-900',
  near: 'bg-amber-100 text-amber-900',
  below: 'bg-rose-50 text-rose-900',
  none: 'text-muted',
}

export const toneWord: Record<Exclude<Tone, 'none'>, (mark: number) => string> = {
  scholar: (m) => `At ${m}% or more`,
  above: () => 'Above the figure before',
  near: () => 'Below the figure before, still above 90%',
  below: () => '90% or less',
}

export type Filter = 'all' | 'scholars' | 'consistent' | 'eligible' | 'not_retained' | 'perfect'

export const filters: { key: Filter; label: string }[] = [
  { key: 'all', label: 'Everyone' },
  { key: 'scholars', label: 'Scholars' },
  { key: 'consistent', label: 'Consistent' },
  { key: 'not_retained', label: 'Not retained' },
  { key: 'perfect', label: 'Perfect 100' },
  { key: 'eligible', label: 'Eligible' },
]

export function keep(r: ScholarRow, f: Filter): boolean {
  switch (f) {
    case 'scholars':
      return r.scholar
    case 'consistent':
      return r.consistent === 'Consistent'
    case 'not_retained':
      return r.consistent === 'Not retained'
    case 'perfect':
      return r.previousPerfect.length > 0 || r.exams.some((e) => e.perfect.length > 0)
    case 'eligible':
      return !!r.eligible
  }
  return true
}

export type Order = 'roll' | 'average' | 'change'

/** The list in the chosen order; ties and missing figures keep roll order. */
export function ordered(rows: ScholarRow[], order: Order): ScholarRow[] {
  if (order === 'roll') return rows
  const pick = (r: ScholarRow) => (order === 'average' ? r.average : r.change)
  return rows
    .map((r, i) => ({ r, i }))
    .sort((a, b) => {
      const x = pick(a.r)
      const y = pick(b.r)
      if (x === undefined || y === undefined) return x === y ? a.i - b.i : x === undefined ? 1 : -1
      return y - x || a.i - b.i
    })
    .map((x) => x.r)
}

/** A change in percentage points, signed. */
export const signed = (n: number) => (n > 0 ? `+${n.toFixed(2)}` : n.toFixed(2))
