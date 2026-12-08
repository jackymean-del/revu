import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { publishAssessment, publishExam, type Exam, type Level, type SchedulePaper, type Subject } from '../../api/client'
import { Icon } from '../../components/Icon'
import { ENTRY, dayLabel, entryOf, message, primary } from './shared'

type Props = {
  orgId: string
  exam: Exam
  levels: Level[]
  subjects: Subject[]
  papers: SchedulePaper[]
  canPublish: boolean
  sectionOf: (assessmentId: string) => string | undefined
}

const status: Record<string, { label: string; look: string }> = {
  draft: { label: 'Draft', look: 'bg-amber-50 text-amber-900' },
  open: { label: 'Published', look: 'bg-emerald-50 text-emerald-800' },
  published: { label: 'Published', look: 'bg-emerald-50 text-emerald-800' },
  locked: { label: 'Locked', look: 'bg-canvas text-muted' },
}

/** The exam's timetable, day by day; each paper is published when ready, or all at once. */
export function PublishTab({ orgId, exam, levels, subjects, papers, canPublish, sectionOf }: Props) {
  const qc = useQueryClient()
  const [error, setError] = useState('')
  const levelOf = (id: string) => levels.find((l) => l.id === id)
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? ''
  const refresh = () =>
    Promise.all([
      qc.invalidateQueries({ queryKey: ['exam-schedule', orgId, exam.id] }),
      qc.invalidateQueries({ queryKey: ['exams', orgId] }),
      qc.invalidateQueries({ queryKey: ['assessments', orgId] }),
    ])
  const one = useMutation({ mutationFn: (id: string) => publishAssessment(orgId, id), onMutate: () => setError(''), onError: (e) => setError(message(e)), onSettled: refresh })
  const all = useMutation({ mutationFn: () => publishExam(orgId, exam.id), onMutate: () => setError(''), onError: (e) => setError(message(e)), onSettled: refresh })

  if (papers.length === 0) return <p className="text-sm text-muted">Set the exam's papers first.</p>
  const drafts = papers.filter((p) => p.status === 'draft').length
  const days = [...new Set(papers.map((p) => p.heldOn ?? ''))].sort((a, b) => (a || '9').localeCompare(b || '9'))
  const entry = (p: SchedulePaper) => ENTRY.find((m) => m.value === entryOf(p))?.label

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-line bg-white p-3">
        <p className="flex-1 text-sm">
          <b>{exam.name}</b>: {papers.length} papers, {drafts ? `${drafts} still drafts. Marks can be entered once a paper is published.` : 'all published.'}
        </p>
        {canPublish && drafts > 0 && (
          <button type="button" className={primary} disabled={all.isPending} onClick={() => all.mutate()}>
            {all.isPending ? 'Publishing…' : `Publish all ${drafts}`}
          </button>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Day</th>
              <th className="px-3 py-2 font-semibold">Paper</th>
              <th className="px-3 py-2 font-semibold">Marks</th>
              <th className="px-3 py-2 font-semibold">Entered by</th>
              <th className="px-3 py-2 font-semibold">State</th>
              <th className="px-3 py-2" />
            </tr>
          </thead>
          {days.map((d) => {
            const rows = papers
              .filter((p) => (p.heldOn ?? '') === d)
              .sort((a, b) => (levelOf(a.levelId)?.seq ?? 0) - (levelOf(b.levelId)?.seq ?? 0) || subjectName(a.subjectId).localeCompare(subjectName(b.subjectId)))
            return (
              <tbody key={d || 'none'} className="divide-y divide-line border-b border-line last:border-0">
                {rows.map((p, i) => {
                  const s = status[p.status] ?? status.draft
                  const section = sectionOf(p.assessmentId)
                  return (
                    <tr key={p.assessmentId}>
                      {i === 0 && (
                        <th scope="rowgroup" rowSpan={rows.length} className="w-32 bg-canvas/50 px-3 py-2 align-top font-semibold whitespace-nowrap">
                          {dayLabel(d)}
                        </th>
                      )}
                      <td className="px-3 py-2">
                        <span className="font-semibold">{subjectName(p.subjectId)}</span> <span className="text-muted">{levelOf(p.levelId)?.name}</span>
                      </td>
                      <td className="px-3 py-2 tabular-nums">{p.maxMarks}</td>
                      <td className="px-3 py-2 text-muted">{entry(p)}</td>
                      <td className="px-3 py-2">
                        <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${s.look}`}>{s.label}</span>
                      </td>
                      <td className="px-3 py-2 text-right whitespace-nowrap">
                        {p.status === 'draft'
                          ? canPublish && (
                              <button
                                type="button"
                                disabled={one.isPending || all.isPending}
                                onClick={() => one.mutate(p.assessmentId)}
                                className="rounded-lg border border-line px-3 py-1 text-xs font-semibold text-brand hover:bg-mist disabled:opacity-50"
                              >
                                Publish
                              </button>
                            )
                          : section && (
                              <Link
                                to="/marks"
                                search={{ a: `${p.assessmentId}/${section}` }}
                                className="inline-flex items-center gap-1 text-xs font-semibold text-brand hover:underline"
                              >
                                {p.status === 'locked' ? 'See marks' : 'Enter marks'}
                                <Icon name="arrow" size={13} />
                              </Link>
                            )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            )
          })}
        </table>
      </div>
    </div>
  )
}
