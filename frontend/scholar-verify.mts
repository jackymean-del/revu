// The scholar tracker colours, filters and orders as the hand-kept sheet does.
import type { components } from './src/api/schema.gen.ts'
import { keep, ordered, signed, toneOf } from './src/lib/scholar.ts'

type ScholarRow = components['schemas']['ScholarRow']

let bad = 0
const check = (what: string, got: unknown, want: unknown) => {
  if (JSON.stringify(got) !== JSON.stringify(want)) {
    bad++
    console.error(`${what}: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`)
  }
}

check('at the mark', toneOf(95, 99, 95), 'scholar')
check('above last year', toneOf(93, 92, 95), 'above')
check('below last year, above 90', toneOf(93, 96, 95), 'near')
check('90 or less', toneOf(90, undefined, 95), 'below')
check('no mark', toneOf(undefined, 90, 95), 'none')

const row = (id: string, extra: Partial<ScholarRow>): ScholarRow => ({
  studentId: id, name: id, sectionId: 's', section: 'A', previousPerfect: [], exams: [], scholar: false, cumulative: [], starred: false, ...extra,
})
const rows = [
  row('a', { average: 90, change: -2 }),
  row('b', { average: 97, change: 1, scholar: true, consistent: 'Consistent', eligible: 'Consistent' }),
  row('c', {}),
  row('d', { average: 97, change: 3, consistent: 'Not retained', exams: [{ perfect: ['Mathematics'] }] }),
]
check('by average, ties in roll order, missing last', ordered(rows, 'average').map((r) => r.studentId), ['b', 'd', 'a', 'c'])
check('by change', ordered(rows, 'change').map((r) => r.studentId), ['d', 'b', 'a', 'c'])
check('roll order untouched', ordered(rows, 'roll').map((r) => r.studentId), ['a', 'b', 'c', 'd'])
check('scholars', rows.filter((r) => keep(r, 'scholars')).map((r) => r.studentId), ['b'])
check('not retained', rows.filter((r) => keep(r, 'not_retained')).map((r) => r.studentId), ['d'])
check('perfect 100', rows.filter((r) => keep(r, 'perfect')).map((r) => r.studentId), ['d'])
check('eligible', rows.filter((r) => keep(r, 'eligible')).map((r) => r.studentId), ['b'])
check('signed', [signed(0.75), signed(-3), signed(0)], ['+0.75', '-3.00', '0.00'])

if (bad) process.exit(1)
console.log('scholar tracker view holds')
