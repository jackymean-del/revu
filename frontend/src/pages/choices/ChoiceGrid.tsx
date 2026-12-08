import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createStructure, getChoiceOverview, listStructure, removeStructure, updateStructure, type Level, type LevelSubject, type Section, type Subject } from '../../api/client'
import { ApiError } from '../../api/problem'
import { useT } from '../../lib/terminology/terms-context'

type Props = {
  orgId: string
  yearId: string
  canEdit: boolean
  levels: Level[]
  sections: Section[]
  /** Opens the student-by-student view of one section. */
  onOpen: (sectionId: string) => void
}

type State = 'none' | 'all' | 'elective' | 'group'

const cell = 'h-8 min-w-12 rounded-md px-1.5 text-xs font-semibold transition-colors disabled:cursor-default'
const look: Record<State, string> = {
  none: 'text-line hover:bg-mist hover:text-muted',
  all: 'bg-brand/10 text-brand-700 hover:bg-brand/20',
  elective: 'bg-amber-100 text-amber-900 hover:bg-amber-200',
  group: 'bg-sky-100 text-sky-900 hover:bg-sky-200',
}

/**
 * Every level and its sections against every subject, on one screen. A
 * level's cell says whether everyone takes the subject, only those who
 * choose it, or no one; clicking it moves to the next. A section's cell
 * counts who takes an elective there and opens the section's students.
 */
export function ChoiceGrid({ orgId, yearId, canEdit, levels, sections, onOpen }: Props) {
  const t = useT()
  const qc = useQueryClient()
  const subjects = (useQuery({ queryKey: ['structure', orgId, 'subjects', {}], queryFn: ({ signal }) => listStructure<Subject>(orgId, 'subjects', {}, signal) }).data ?? []).sort(
    (a, b) => a.name.localeCompare(b.name),
  )
  const links =
    useQuery({ queryKey: ['structure', orgId, 'level-subjects', {}], queryFn: ({ signal }) => listStructure<LevelSubject>(orgId, 'level-subjects', {}, signal) }).data ?? []
  const counts = useQuery({ queryKey: ['choices', orgId, 'overview', yearId], queryFn: ({ signal }) => getChoiceOverview(orgId, yearId, signal), enabled: !!yearId }).data
  const [error, setError] = useState('')

  const linkOf = (levelId: string, subjectId: string) => links.find((l) => l.levelId === levelId && l.subjectId === subjectId)
  const stateOf = (levelId: string, subjectId: string): State => {
    const l = linkOf(levelId, subjectId)
    if (!l) return 'none'
    if (l.optional) return 'elective'
    return l.applicability === 'selected' ? 'group' : 'all'
  }

  const step = useMutation({
    mutationFn: async ({ levelId, subjectId }: { levelId: string; subjectId: string }) => {
      const l = linkOf(levelId, subjectId)
      const s = stateOf(levelId, subjectId)
      if (!l) return createStructure(orgId, 'level-subjects', { levelId, subjectId, optional: false })
      if (s === 'all') return updateStructure(orgId, 'level-subjects', l.id, { levelId, subjectId, optional: true })
      return removeStructure(orgId, 'level-subjects', l.id)
    },
    onMutate: () => setError(''),
    onError: (e) => setError(e instanceof ApiError ? e.message : 'That did not save. Try again.'),
    onSettled: () => Promise.all([qc.invalidateQueries({ queryKey: ['structure', orgId] }), qc.invalidateQueries({ queryKey: ['choices', orgId] })]),
  })

  const live = subjects.filter((s) => !s.removedAt)
  const yearSections = sections.filter((s) => s.yearId === yearId && !s.removedAt)
  const studentsIn = (sectionId: string) => counts?.sections.find((c) => c.sectionId === sectionId)?.students ?? 0
  const taking = (sectionId: string, subjectId: string) => counts?.taking.find((c) => c.sectionId === sectionId && c.subjectId === subjectId)?.students ?? 0
  const subjectWord = t('course.subject', { lower: true })
  const label: Record<State, string> = { none: 'Not taught', all: 'Everyone', elective: 'Elective: those who choose it', group: `Chosen in a ${subjectWord} group` }

  if (live.length === 0 || levels.length === 0)
    return (
      <p className="text-sm text-muted">
        Add {t('group.level', { count: 2, lower: true })} and {t('course.subject', { count: 2, lower: true })} first.
      </p>
    )

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1">
          <span className={`${cell} inline-flex items-center ${look.all}`}>✓</span> Everyone
        </span>
        <span className="flex items-center gap-1">
          <span className={`${cell} inline-flex items-center ${look.elective}`}>E</span> Elective
        </span>
        <span className="flex items-center gap-1">
          <span className={`${cell} inline-flex items-center ${look.group}`}>G</span> In a group
        </span>
        <span>
          {canEdit
            ? `Click a ${t('group.level', { lower: true })}'s cell to change it; click a count to choose ${t('person.student', { lower: true })} by ${t('person.student', { lower: true })}.`
            : ''}
        </span>
      </div>
      {error && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
          {error}
        </p>
      )}
      <div className="relative max-h-[70vh] overflow-auto rounded-xl border border-line bg-white">
        <table className="w-full border-separate border-spacing-0 text-sm">
          <thead className="sticky top-0 z-20 bg-canvas text-xs text-muted">
            <tr>
              <th scope="col" className="sticky left-0 z-30 border-b border-line bg-canvas px-3 py-2 text-left font-semibold">
                {t('group.level')} / {t('group.section')}
              </th>
              {live.map((s) => (
                <th key={s.id} scope="col" title={s.name} className="border-b border-line px-1 py-2 text-center font-semibold whitespace-nowrap">
                  {s.code || (s.name.length > 10 ? s.name.slice(0, 9) + '…' : s.name)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {levels.map((lv) => {
              const own = yearSections.filter((s) => s.levelId === lv.id).sort((a, b) => a.name.localeCompare(b.name))
              return [
                <tr key={lv.id} className="bg-white">
                  <th scope="row" className="sticky left-0 z-10 border-t border-line bg-white px-3 py-1.5 text-left font-bold whitespace-nowrap">
                    {lv.name}
                  </th>
                  {live.map((s) => {
                    const st = stateOf(lv.id, s.id)
                    return (
                      <td key={s.id} className="border-t border-line px-1 py-1 text-center">
                        <button
                          type="button"
                          title={`${s.name} in ${lv.name}: ${label[st]}`}
                          aria-label={`${s.name} in ${lv.name}: ${label[st]}`}
                          disabled={!canEdit || step.isPending}
                          onClick={() => step.mutate({ levelId: lv.id, subjectId: s.id })}
                          className={`${cell} ${look[st]}`}
                        >
                          {st === 'none' ? '·' : st === 'all' ? '✓' : st === 'elective' ? 'E' : 'G'}
                        </button>
                      </td>
                    )
                  })}
                </tr>,
                ...own.map((sec) => {
                  const n = studentsIn(sec.id)
                  return (
                    <tr key={sec.id} className="bg-canvas/40">
                      <th scope="row" className="sticky left-0 z-10 bg-canvas/95 py-1 pr-3 pl-7 text-left text-xs font-semibold whitespace-nowrap text-muted">
                        <button type="button" onClick={() => onOpen(sec.id)} className="hover:text-brand hover:underline">
                          {lv.name} {sec.name}
                        </button>
                        <span className="ml-1 font-normal">· {n}</span>
                      </th>
                      {live.map((s) => {
                        const st = stateOf(lv.id, s.id)
                        if (st === 'none') return <td key={s.id} />
                        if (st === 'all')
                          return (
                            <td key={s.id} className="px-1 py-1 text-center text-xs text-muted" title={`Everyone in ${lv.name} ${sec.name} takes ${s.name}`}>
                              {n}
                            </td>
                          )
                        const k = taking(sec.id, s.id)
                        return (
                          <td key={s.id} className="px-1 py-1 text-center">
                            <button
                              type="button"
                              onClick={() => onOpen(sec.id)}
                              title={`${k} of ${n} in ${lv.name} ${sec.name} take ${s.name}`}
                              className={`${cell} ${k === 0 ? 'text-muted hover:bg-mist' : 'text-ink hover:bg-mist'}`}
                            >
                              {k}/{n}
                            </button>
                          </td>
                        )
                      })}
                    </tr>
                  )
                }),
              ]
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
