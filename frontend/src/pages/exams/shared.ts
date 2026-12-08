import { ApiError } from '../../api/problem'

export const primary = 'rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50'
export const secondary = 'rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-brand hover:bg-mist disabled:opacity-50'
export const input = 'rounded-md border border-line bg-white px-2 py-1.5 text-sm focus:border-brand focus:outline-none'

/** The kinds a scheme reads, each with the word it starts with. */
export const BASE_KINDS = [
  { kind: 'periodic_test', kindName: 'Periodic test' },
  { kind: 'midterm', kindName: 'Midterm' },
  { kind: 'term_end', kindName: 'Term end' },
] as const

export const countsAs = (kind: string) => BASE_KINDS.find((k) => k.kind === kind)?.kindName ?? kind

export const message = (e: unknown) => (e instanceof ApiError ? e.message : 'That did not save. Try again.')

/** How marks are entered: the plan before a final question set, the fact after. */
export const ENTRY = [
  { value: 'questions', label: 'Per question' },
  { value: 'sections', label: 'Per section' },
  { value: 'total', label: 'Total only' },
] as const

/** A paper with no choice yet is entered per question once its set is final. */
export const entryOf = (p: { paperFinal: boolean; marksBy: string; marksPlan: string }): (typeof ENTRY)[number]['value'] => {
  const m = p.paperFinal ? p.marksBy : p.marksPlan
  return m === 'total' || m === 'sections' ? m : 'questions'
}

export const dayLabel = (iso?: string) => (iso ? new Date(iso + 'T00:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' }) : 'No date')
