import { useState } from 'react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { createExam, removeExam, updateExam, type Exam, type ExamInput, type Period } from '../../api/client'
import { EditableList } from '../../components/EditableList'
import { useT } from '../../lib/terminology/terms-context'
import { BASE_KINDS, countsAs, input, message, primary, secondary } from './shared'

type Props = { orgId: string; yearId: string; terms: Period[]; exams: Exam[]; canEdit: boolean; onOpen: (examId: string) => void }

/** Terms of the year, and under each its exams. */
export function TermsTab({ orgId, yearId, terms, exams, canEdit, onOpen }: Props) {
  const t = useT()
  const termWord = t('period.term', { lower: true })
  // Kinds the institution has used, after the three every scheme reads.
  const kinds = [...BASE_KINDS.map((k) => ({ kind: k.kind as string, kindName: k.kindName as string }))]
  for (const e of exams) if (!kinds.some((k) => k.kindName.toLowerCase() === e.kindName.toLowerCase())) kinds.push({ kind: e.kind, kindName: e.kindName })

  return (
    <div className="space-y-8">
      <section className="space-y-3">
        <div>
          <h2 className="text-base font-extrabold">{t('period.term', { count: 2 })}</h2>
          <p className="mt-1 max-w-2xl text-sm text-muted">In order, with the days each one runs. Called is your own word for them.</p>
        </div>
        <EditableList
          key={yearId}
          orgId={orgId}
          path="periods"
          scope={{ yearId }}
          canEdit={canEdit}
          noun={termWord}
          empty={`No ${t('period.term', { count: 2, lower: true })} in this ${t('period.year', { lower: true })} yet.`}
          cols={[
            { key: 'seq', label: 'Order', kind: 'number', required: true, width: '5rem' },
            { key: 'name', label: 'Name', kind: 'text', required: true, width: '26%' },
            { key: 'kind', label: 'Called', kind: 'text', width: '9rem', show: (i) => String(i.kind || 'term').replace(/^./, (c) => c.toUpperCase()) },
            { key: 'startsOn', label: 'Starts', kind: 'date', required: true },
            { key: 'endsOn', label: 'Ends', kind: 'date', required: true },
          ]}
        />
      </section>

      {terms.length > 0 && (
        <section className="space-y-3">
          <div>
            <h2 className="text-base font-extrabold">Exams of each {termWord}</h2>
            <p className="mt-1 max-w-2xl text-sm text-muted">
              An exam such as Unit test 1 holds a paper for every {t('group.level', { lower: true })} and {t('course.subject', { lower: true })}; set them next.
            </p>
          </div>
          <div className="grid gap-4 md:grid-cols-2">
            {terms.map((p) => (
              <TermExams key={p.id} orgId={orgId} term={p} exams={exams.filter((e) => e.periodId === p.id && !e.removedAt)} kinds={kinds} canEdit={canEdit} onOpen={onOpen} />
            ))}
          </div>
        </section>
      )}
    </div>
  )
}

type Kind = { kind: string; kindName: string }

function TermExams({ orgId, term, exams, kinds, canEdit, onOpen }: { orgId: string; term: Period; exams: Exam[]; kinds: Kind[]; canEdit: boolean; onOpen: (id: string) => void }) {
  const [form, setForm] = useState<{ id?: string; name: string; kindName: string; kind: string } | null>(null)
  const [error, setError] = useState('')
  const qc = useQueryClient()
  const save = useMutation({
    mutationFn: (f: NonNullable<typeof form>) => {
      const body: ExamInput = { periodId: term.id, name: f.name.trim(), kind: f.kind, kindName: f.kindName.trim() }
      return f.id ? updateExam(orgId, f.id, body) : createExam(orgId, body)
    },
    onSuccess: (e) => {
      setForm(null)
      void qc.invalidateQueries({ queryKey: ['exams', orgId] })
      if (!form?.id) onOpen(e.id)
    },
    onError: (e) => setError(message(e)),
  })
  const remove = useMutation({
    mutationFn: (id: string) => removeExam(orgId, id),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['exams', orgId] }),
    onError: (e) => setError(message(e)),
  })

  return (
    <div className="rounded-xl border border-line bg-white p-4">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="font-bold">{term.name}</h3>
        <span className="text-xs text-muted">
          {term.startsOn} to {term.endsOn}
        </span>
      </div>
      {exams.length === 0 && !form && <p className="mt-2 text-sm text-muted">No exams yet.</p>}
      <ul className="mt-2 divide-y divide-line">
        {exams.map((e) =>
          form?.id === e.id ? (
            <li key={e.id} className="py-2">
              <ExamForm form={form} setForm={setForm} kinds={kinds} busy={save.isPending} onSave={() => (setError(''), save.mutate(form))} />
            </li>
          ) : (
            <li key={e.id} className="flex items-center gap-2 py-2 text-sm">
              <button type="button" onClick={() => onOpen(e.id)} className="min-w-0 flex-1 truncate text-left font-semibold hover:text-brand">
                {e.name}
              </button>
              <span className="rounded-full bg-canvas px-2 py-0.5 text-xs text-muted" title={`Counts as ${countsAs(e.kind)}`}>
                {e.kindName}
              </span>
              <span className="text-xs text-muted">
                {e.papers} paper{e.papers === 1 ? '' : 's'}
                {(e.drafts ?? 0) > 0 && `, ${e.drafts} to publish`}
              </span>
              {canEdit && (
                <>
                  <button
                    type="button"
                    className="rounded px-1.5 text-xs font-semibold text-brand hover:bg-mist"
                    onClick={() => setForm({ id: e.id, name: e.name, kind: e.kind, kindName: e.kindName })}
                  >
                    Edit
                  </button>
                  {e.papers === 0 && (
                    <button
                      type="button"
                      className="rounded px-1.5 text-xs font-semibold text-red-700 hover:bg-red-50"
                      disabled={remove.isPending}
                      onClick={() => remove.mutate(e.id)}
                    >
                      Remove
                    </button>
                  )}
                </>
              )}
            </li>
          ),
        )}
      </ul>
      {form && !form.id && <ExamForm form={form} setForm={setForm} kinds={kinds} busy={save.isPending} onSave={() => (setError(''), save.mutate(form))} />}
      {error && (
        <p role="alert" className="mt-2 text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      {canEdit && !form && (
        <button type="button" className={`${secondary} mt-2`} onClick={() => setForm({ name: '', kind: kinds[0].kind, kindName: kinds[0].kindName })}>
          + New exam
        </button>
      )}
    </div>
  )
}

function ExamForm({
  form,
  setForm,
  kinds,
  busy,
  onSave,
}: {
  form: { id?: string; name: string; kindName: string; kind: string }
  setForm: (f: typeof form | null) => void
  kinds: Kind[]
  busy: boolean
  onSave: () => void
}) {
  const known = kinds.some((k) => k.kindName === form.kindName && k.kind === form.kind)
  const [newKind, setNewKind] = useState(!known)
  return (
    <form
      className="mt-2 space-y-2 rounded-lg bg-canvas p-3"
      onSubmit={(e) => {
        e.preventDefault()
        onSave()
      }}
    >
      <input
        autoFocus
        aria-label="Exam name"
        placeholder="Name, such as Unit test 1"
        className={`${input} w-full`}
        value={form.name}
        onChange={(e) => setForm({ ...form, name: e.target.value })}
      />
      <div className="flex flex-wrap items-center gap-2">
        {!newKind ? (
          <select
            aria-label="Kind"
            className={input}
            value={`${form.kind}|${form.kindName}`}
            onChange={(e) => {
              if (e.target.value === 'new') return (setNewKind(true), setForm({ ...form, kindName: '' }))
              const [kind, ...name] = e.target.value.split('|')
              setForm({ ...form, kind, kindName: name.join('|') })
            }}
          >
            {kinds.map((k) => (
              <option key={`${k.kind}|${k.kindName}`} value={`${k.kind}|${k.kindName}`}>
                {k.kindName}
              </option>
            ))}
            <option value="new">+ New kind…</option>
          </select>
        ) : (
          <>
            <input
              aria-label="New kind"
              placeholder="Kind, such as Weekly test"
              className={input}
              value={form.kindName}
              onChange={(e) => setForm({ ...form, kindName: e.target.value })}
            />
            <label className="flex items-center gap-1 text-xs text-muted">
              counts as
              <select aria-label="Counts in results as" className={input} value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                {BASE_KINDS.map((k) => (
                  <option key={k.kind} value={k.kind}>
                    {k.kindName}
                  </option>
                ))}
              </select>
            </label>
          </>
        )}
      </div>
      <div className="flex gap-2">
        <button type="submit" className={primary} disabled={busy || !form.name.trim() || !form.kindName.trim()}>
          {form.id ? 'Save' : 'Create'}
        </button>
        <button type="button" className={secondary} onClick={() => setForm(null)}>
          Cancel
        </button>
      </div>
    </form>
  )
}
