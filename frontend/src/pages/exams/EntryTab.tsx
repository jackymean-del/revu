import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { putExamSchedule, putMarksBy, type Exam, type Level, type SchedulePaper, type Subject } from '../../api/client'
import { ENTRY, entryOf, message } from './shared'

type Props = { orgId: string; exam: Exam; levels: Level[]; subjects: Subject[]; papers: SchedulePaper[]; canEdit: boolean }
type Mode = (typeof ENTRY)[number]['value']

/**
 * How each paper's marks are entered: per question, per section or the
 * total only. Before a question set is final this is the plan, and marks go
 * in as one total; the final set then lays out the columns.
 */
export function EntryTab({ orgId, exam, levels, subjects, papers, canEdit }: Props) {
  const qc = useQueryClient()
  const [error, setError] = useState('')
  const levelName = (id: string) => levels.find((l) => l.id === id)?.name ?? ''
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? ''
  const order = (a: SchedulePaper, b: SchedulePaper) =>
    (levels.find((l) => l.id === a.levelId)?.seq ?? 0) - (levels.find((l) => l.id === b.levelId)?.seq ?? 0) || subjectName(a.subjectId).localeCompare(subjectName(b.subjectId))
  const list = [...papers].sort(order)

  const change = useMutation({
    mutationFn: async ({ rows, mode }: { rows: SchedulePaper[]; mode: Mode }) => {
      const later = rows.filter((p) => !p.paperFinal && !p.marked)
      const now = rows.filter((p) => p.paperFinal && !p.marked)
      if (later.length)
        await putExamSchedule(
          orgId,
          exam.id,
          later.map((p) => ({ levelId: p.levelId, subjectId: p.subjectId, heldOn: p.heldOn || undefined, maxMarks: p.maxMarks, marksPlan: mode })),
        )
      for (const p of now) await putMarksBy(orgId, p.assessmentId, mode)
    },
    onMutate: () => setError(''),
    onError: (e) => setError(message(e)),
    onSettled: () => qc.invalidateQueries({ queryKey: ['exam-schedule', orgId, exam.id] }),
  })

  if (list.length === 0) return <p className="text-sm text-muted">Set the exam's papers first.</p>
  const open = list.filter((p) => !p.marked && p.status !== 'locked')

  return (
    <div className="space-y-4">
      <p className="max-w-3xl text-sm text-muted">
        {ENTRY[0].label} and {ENTRY[1].label.toLowerCase()} follow the question paper once it is final; until then marks go in as one total. Once a mark is entered, the way stays.
      </p>
      {canEdit && open.length > 1 && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-white p-3 text-sm">
          <span className="font-semibold">Every paper:</span>
          {ENTRY.map((m) => (
            <button
              key={m.value}
              type="button"
              disabled={change.isPending}
              onClick={() => change.mutate({ rows: open, mode: m.value })}
              className="rounded-lg border border-line px-3 py-1.5 font-semibold text-brand hover:bg-mist disabled:opacity-50"
            >
              {m.label}
            </button>
          ))}
        </div>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      <div className="overflow-x-auto rounded-xl border border-line bg-white">
        <table className="w-full text-left text-sm">
          <thead className="border-b border-line bg-canvas text-xs text-muted">
            <tr>
              <th className="px-3 py-2 font-semibold">Paper</th>
              <th className="px-3 py-2 font-semibold">Marks</th>
              <th className="px-3 py-2 font-semibold">Entered by</th>
              <th className="px-3 py-2 font-semibold">Question paper</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-line">
            {list.map((p) => {
              const mode = entryOf(p)
              const fixed = !canEdit || p.marked || p.status === 'locked'
              return (
                <tr key={p.assessmentId}>
                  <td className="px-3 py-2">
                    <span className="font-semibold">{subjectName(p.subjectId)}</span> <span className="text-muted">{levelName(p.levelId)}</span>
                  </td>
                  <td className="px-3 py-2 tabular-nums">{p.maxMarks}</td>
                  <td className="px-3 py-2">
                    <div
                      role="radiogroup"
                      aria-label={`How marks of ${subjectName(p.subjectId)}, ${levelName(p.levelId)} are entered`}
                      className="inline-flex rounded-lg border border-line p-0.5"
                    >
                      {ENTRY.map((m) => (
                        <button
                          key={m.value}
                          type="button"
                          role="radio"
                          aria-checked={mode === m.value}
                          disabled={fixed || change.isPending}
                          onClick={() => mode !== m.value && change.mutate({ rows: [p], mode: m.value })}
                          className={`rounded-md px-2.5 py-1 text-xs font-semibold ${mode === m.value ? 'bg-brand text-white' : 'text-muted hover:text-ink'} disabled:cursor-default`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                    {p.marked && <span className="ml-2 text-xs text-muted">marks entered</span>}
                  </td>
                  <td className="px-3 py-2 text-xs text-muted">{p.paperFinal ? 'Final' : 'Not final yet'}</td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
    </div>
  )
}
