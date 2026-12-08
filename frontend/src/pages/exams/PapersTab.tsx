import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { putExamSchedule, removeAssessment, type Exam, type Level, type LevelSubject, type SchedulePaper, type Subject } from '../../api/client'
import { useT } from '../../lib/terminology/terms-context'
import { input, message, primary, secondary } from './shared'

type Row = { on: boolean; heldOn: string; maxMarks: string }
type Props = { orgId: string; exam: Exam; levels: Level[]; subjects: Subject[]; links: LevelSubject[]; papers: SchedulePaper[]; canEdit: boolean; onSaved: () => void }

const key = (levelId: string, subjectId: string) => `${levelId}/${subjectId}`

/**
 * The exam's papers: every subject of every level, ticked to sit the exam,
 * each with its day and total marks. Saving sets new papers as drafts.
 */
export function PapersTab({ orgId, exam, levels, subjects, links, papers, canEdit, onSaved }: Props) {
  const t = useT()
  const qc = useQueryClient()
  const [edits, setEdits] = useState<Record<string, Row>>({})
  const [fill, setFill] = useState({ maxMarks: '', heldOn: '' })
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)

  const saved = (k: string) => papers.find((p) => key(p.levelId, p.subjectId) === k)
  const rowOf = (k: string): Row => {
    if (edits[k]) return edits[k]
    const p = saved(k)
    return p ? { on: true, heldOn: p.heldOn ?? '', maxMarks: p.maxMarks } : { on: false, heldOn: '', maxMarks: '' }
  }
  const set = (k: string, r: Partial<Row>) => setEdits((e) => ({ ...e, [k]: { ...rowOf(k), ...r } }))
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? ''
  const byLevel = levels.map((lv) => ({
    lv,
    rows: links.filter((l) => l.levelId === lv.id).sort((a, b) => subjectName(a.subjectId).localeCompare(subjectName(b.subjectId))),
  }))
  const allKeys = byLevel.flatMap((g) => g.rows.map((l) => key(l.levelId, l.subjectId)))
  const ticked = allKeys.filter((k) => rowOf(k).on)
  const dirty = Object.keys(edits).length > 0

  const save = useMutation({
    mutationFn: async () => {
      const keep = ticked.map((k) => {
        const [levelId, subjectId] = k.split('/')
        const r = rowOf(k)
        return { levelId, subjectId, heldOn: r.heldOn || undefined, maxMarks: r.maxMarks.trim(), marksPlan: saved(k)?.marksPlan || undefined }
      })
      const missing = keep.filter((p) => !p.maxMarks)
      if (missing.length) throw new Error(`Give total marks for ${missing.length} ticked paper${missing.length === 1 ? '' : 's'}.`)
      const drop = papers.filter((p) => !rowOf(key(p.levelId, p.subjectId)).on)
      for (const p of drop) await removeAssessment(orgId, p.assessmentId)
      await putExamSchedule(orgId, exam.id, keep)
      return { kept: keep.length, dropped: drop.length }
    },
    onMutate: () => setNote(null),
    onSuccess: (r) => {
      setEdits({})
      setNote({ text: `Saved ${r.kept} paper${r.kept === 1 ? '' : 's'}${r.dropped ? `, took ${r.dropped} away` : ''}.` })
      onSaved()
    },
    onError: (e) => setNote({ text: e instanceof Error ? e.message : message(e), error: true }),
    onSettled: () =>
      Promise.all([
        qc.invalidateQueries({ queryKey: ['exam-schedule', orgId, exam.id] }),
        qc.invalidateQueries({ queryKey: ['exams', orgId] }),
        qc.invalidateQueries({ queryKey: ['assessments', orgId] }),
      ]),
  })

  const applyFill = () =>
    setEdits((e) => {
      const next = { ...e }
      for (const k of ticked) next[k] = { ...rowOf(k), ...(fill.maxMarks ? { maxMarks: fill.maxMarks } : {}), ...(fill.heldOn ? { heldOn: fill.heldOn } : {}) }
      return next
    })

  if (links.length === 0)
    return (
      <p className="text-sm text-muted">
        Give each {t('group.level', { lower: true })} its {t('course.subject', { count: 2, lower: true })} first, under Configuration.
      </p>
    )

  return (
    <div className="space-y-4">
      {canEdit && (
        <div className="sticky top-0 z-10 flex flex-wrap items-end gap-3 rounded-xl border border-line bg-white/95 p-3 text-sm backdrop-blur">
          <span className="font-semibold">{ticked.length} ticked</span>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            Total marks
            <input inputMode="decimal" className={`${input} w-24`} placeholder="80" value={fill.maxMarks} onChange={(e) => setFill({ ...fill, maxMarks: e.target.value })} />
          </label>
          <label className="flex flex-col gap-1 text-xs font-semibold text-muted">
            Day
            <input type="date" className={input} value={fill.heldOn} onChange={(e) => setFill({ ...fill, heldOn: e.target.value })} />
          </label>
          <button type="button" className={secondary} disabled={ticked.length === 0 || (!fill.maxMarks && !fill.heldOn)} onClick={applyFill}>
            Give every ticked paper
          </button>
          <span className="flex-1" />
          {dirty && (
            <button type="button" className={secondary} onClick={() => setEdits({})}>
              Undo changes
            </button>
          )}
          <button type="button" className={primary} disabled={!dirty || save.isPending} onClick={() => save.mutate()}>
            {save.isPending ? 'Saving…' : 'Save papers'}
          </button>
        </div>
      )}
      {note && (
        <p role={note.error ? 'alert' : 'status'} className={`text-sm font-semibold ${note.error ? 'text-red-700' : 'text-brand-700'}`}>
          {note.text}
        </p>
      )}
      <div className="grid gap-4 xl:grid-cols-2">
        {byLevel
          .filter((g) => g.rows.length > 0)
          .map(({ lv, rows }) => {
            const keys = rows.map((l) => key(l.levelId, l.subjectId))
            const all = keys.every((k) => rowOf(k).on)
            return (
              <section key={lv.id} className="rounded-xl border border-line bg-white">
                <header className="flex items-center gap-2 border-b border-line px-3 py-2">
                  <input
                    type="checkbox"
                    aria-label={`Every ${t('course.subject', { lower: true })} of ${lv.name}`}
                    className="size-4 accent-brand"
                    disabled={!canEdit}
                    checked={all}
                    onChange={(e) =>
                      setEdits((ed) =>
                        Object.fromEntries([...Object.entries(ed), ...keys.map((k) => [k, { ...rowOf(k), on: e.target.checked, maxMarks: rowOf(k).maxMarks || fill.maxMarks }])]),
                      )
                    }
                  />
                  <h3 className="flex-1 font-bold">{lv.name}</h3>
                  <span className="text-xs text-muted">{keys.filter((k) => rowOf(k).on).length} papers</span>
                </header>
                <table className="w-full text-sm">
                  <tbody className="divide-y divide-line">
                    {rows.map((l) => {
                      const k = key(l.levelId, l.subjectId)
                      const r = rowOf(k)
                      const p = saved(k)
                      const fixed = !canEdit || p?.status === 'locked'
                      return (
                        <tr key={k} className={r.on ? '' : 'text-muted'}>
                          <td className="w-8 px-3 py-1.5">
                            <input
                              type="checkbox"
                              aria-label={`${subjectName(l.subjectId)}, ${lv.name}`}
                              className="size-4 accent-brand"
                              disabled={fixed || p?.marked}
                              checked={r.on}
                              onChange={(e) => set(k, { on: e.target.checked, maxMarks: r.maxMarks || fill.maxMarks, heldOn: r.heldOn || fill.heldOn })}
                            />
                          </td>
                          <td className="py-1.5">
                            {subjectName(l.subjectId)}
                            {l.optional && <span className="ml-1 text-xs text-muted">elective</span>}
                            {p && p.status !== 'draft' && (
                              <span className="ml-1 rounded-full bg-emerald-50 px-1.5 text-xs text-emerald-800">{p.status === 'locked' ? 'locked' : 'published'}</span>
                            )}
                          </td>
                          <td className="px-1 py-1.5">
                            <input
                              type="date"
                              aria-label={`Day of ${subjectName(l.subjectId)}, ${lv.name}`}
                              className={`${input} w-36 py-1`}
                              disabled={fixed || !r.on}
                              value={r.heldOn}
                              onChange={(e) => set(k, { heldOn: e.target.value })}
                            />
                          </td>
                          <td className="py-1.5 pr-3">
                            <input
                              inputMode="decimal"
                              aria-label={`Total marks of ${subjectName(l.subjectId)}, ${lv.name}`}
                              placeholder="Marks"
                              className={`${input} w-20 py-1`}
                              disabled={fixed || !r.on || p?.paperFinal}
                              title={p?.paperFinal ? 'Set by the final question paper' : undefined}
                              value={r.maxMarks}
                              onChange={(e) => set(k, { maxMarks: e.target.value })}
                            />
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </section>
            )
          })}
      </div>
    </div>
  )
}
