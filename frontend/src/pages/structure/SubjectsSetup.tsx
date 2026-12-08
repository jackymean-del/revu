import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createStructure, listStructure, removeStructure, updateStructure, type Level, type LevelSubject, type Subject } from '../../api/client'
import { ApiError } from '../../api/problem'
import { EditableList } from '../../components/EditableList'
import { useT } from '../../lib/terminology/terms-context'

type Props = { orgId: string; canEdit: boolean; levels: Level[]; subjects: Subject[] }

const chip = 'rounded-full border px-2.5 py-0.5 text-xs font-semibold transition-colors disabled:cursor-default'

/**
 * Subjects and where they are taught: each subject picks its levels, and
 * below, each level lists its subjects, where they can be added, removed or
 * made elective. Both views change the same level-subject links.
 */
export function SubjectsSetup({ orgId, canEdit, levels, subjects }: Props) {
  const t = useT()
  const qc = useQueryClient()
  const links =
    useQuery({
      queryKey: ['structure', orgId, 'level-subjects', {}],
      queryFn: ({ signal }) => listStructure<LevelSubject>(orgId, 'level-subjects', {}, signal),
    }).data ?? []
  const [error, setError] = useState('')

  const change = useMutation({
    mutationFn: async (op: { add?: { levelId: string; subjectId: string }; remove?: string; elective?: { link: LevelSubject; optional: boolean } }) => {
      if (op.add) await createStructure(orgId, 'level-subjects', { ...op.add, optional: false })
      if (op.remove) await removeStructure(orgId, 'level-subjects', op.remove)
      if (op.elective)
        await updateStructure(orgId, 'level-subjects', op.elective.link.id, {
          levelId: op.elective.link.levelId,
          subjectId: op.elective.link.subjectId,
          optional: op.elective.optional,
        })
    },
    onMutate: () => setError(''),
    onError: (e) => setError(e instanceof ApiError ? e.message : 'That did not save. Try again.'),
    onSettled: () => qc.invalidateQueries({ queryKey: ['structure', orgId] }),
  })

  const linkOf = (levelId: string, subjectId: string) => links.find((l) => l.levelId === levelId && l.subjectId === subjectId)
  const toggle = (levelId: string, subjectId: string) => {
    const l = linkOf(levelId, subjectId)
    change.mutate(l ? { remove: l.id } : { add: { levelId, subjectId } })
  }
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? ''
  const levelWord = t('group.level', { lower: true })
  const subjectWord = t('course.subject', { lower: true })

  const taughtIn = (subjectId: string) =>
    levels.length === 0 ? (
      <span className="text-xs text-muted">Add {levelWord}s first</span>
    ) : (
      <div className="flex flex-wrap gap-1" role="group" aria-label={`${t('group.level', { count: 2 })} taking ${subjectName(subjectId)}`}>
        {levels.map((lv) => {
          const on = !!linkOf(lv.id, subjectId)
          return (
            <button
              key={lv.id}
              type="button"
              aria-pressed={on}
              disabled={!canEdit || change.isPending}
              onClick={() => toggle(lv.id, subjectId)}
              className={`${chip} ${on ? 'border-brand bg-brand text-white' : 'border-line bg-white text-muted hover:border-brand hover:text-ink'}`}
            >
              {lv.name}
            </button>
          )
        })}
      </div>
    )

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-extrabold">{t('course.subject', { count: 2 })}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">
            Click a {levelWord} to add or take away the {subjectWord} there. The lists below follow at once.
          </p>
        </div>
        {error && (
          <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-sm font-semibold text-red-800">
            {error}
          </p>
        )}
        <EditableList
          orgId={orgId}
          path="subjects"
          canEdit={canEdit}
          noun={subjectWord}
          empty={`No ${t('course.subject', { count: 2, lower: true })} yet.`}
          cols={[
            { key: 'name', label: 'Name', kind: 'text', required: true, width: '22%' },
            { key: 'code', label: 'Code', kind: 'text', width: '6rem' },
            {
              key: 'kind',
              label: 'Type',
              kind: 'select',
              required: true,
              width: '9rem',
              options: [
                { value: 'academic', label: 'Academic' },
                { value: 'co_curricular', label: 'Co-curricular' },
              ],
            },
            { key: 'taughtIn', label: `Taught in`, kind: 'text', readOnly: true, show: (i) => (i.removedAt ? null : taughtIn(i.id)) },
          ]}
        />
      </section>

      {levels.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-extrabold">
              {t('course.subject', { count: 2 })} of each {levelWord}
            </h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">Mark a {subjectWord} elective when only those who choose it take it.</p>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {levels.map((lv) => {
              const mine = links.filter((l) => l.levelId === lv.id).sort((a, b) => subjectName(a.subjectId).localeCompare(subjectName(b.subjectId)))
              const rest = subjects.filter((s) => !s.removedAt && !linkOf(lv.id, s.id))
              return (
                <div key={lv.id} className="rounded-xl border border-line bg-white p-3">
                  <div className="flex items-baseline justify-between gap-2">
                    <h3 className="font-bold">{lv.name}</h3>
                    <span className="text-xs text-muted">{mine.length}</span>
                  </div>
                  {mine.length === 0 ? (
                    <p className="mt-2 text-sm text-muted">No {t('course.subject', { count: 2, lower: true })} yet.</p>
                  ) : (
                    <ul className="mt-2 divide-y divide-line">
                      {mine.map((l) => (
                        <li key={l.id} className="flex items-center gap-2 py-1.5 text-sm">
                          <span className="min-w-0 flex-1 truncate">{subjectName(l.subjectId)}</span>
                          {l.applicability === 'selected' && !l.optional ? (
                            <span className="rounded-full bg-sky-50 px-1.5 text-xs text-sky-900" title={`Chosen in a ${subjectWord} group`}>
                              In a group
                            </span>
                          ) : (
                            <label className="flex items-center gap-1 text-xs text-muted">
                              <input
                                type="checkbox"
                                className="size-3.5 accent-brand"
                                checked={l.optional}
                                disabled={!canEdit || change.isPending}
                                onChange={(e) => change.mutate({ elective: { link: l, optional: e.target.checked } })}
                              />
                              Elective
                            </label>
                          )}
                          {canEdit && (
                            <button
                              type="button"
                              aria-label={`Take ${subjectName(l.subjectId)} away from ${lv.name}`}
                              disabled={change.isPending}
                              onClick={() => change.mutate({ remove: l.id })}
                              className="rounded px-1.5 text-muted hover:bg-red-50 hover:text-red-700"
                            >
                              ×
                            </button>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                  {canEdit && rest.length > 0 && (
                    <select
                      aria-label={`Add a ${subjectWord} to ${lv.name}`}
                      value=""
                      disabled={change.isPending}
                      onChange={(e) => e.target.value && change.mutate({ add: { levelId: lv.id, subjectId: e.target.value } })}
                      className="mt-2 w-full rounded-md border border-dashed border-line bg-white px-2 py-1.5 text-sm text-muted"
                    >
                      <option value="">+ Add a {subjectWord}</option>
                      {rest.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </select>
                  )}
                </div>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
