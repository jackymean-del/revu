import { useCallback, useState } from 'react'
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query'
import { bulkStudents, createStructure, download, listStudents, putRollNumbers, removeStructure, restoreStructure, updateStructure, type Student } from '../../api/client'
import { ApiError } from '../../api/problem'
import { EditableList } from '../../components/EditableList'
import { Icon } from '../../components/Icon'
import { Dialog, Drawer } from '../../components/Overlay'
import { toBody, toDraft, type Draft, type FieldSpec } from '../../lib/forms'
import { useT } from '../../lib/terminology/terms-context'
import { useStudentFields } from './fields'
import { useSectionNames } from './sections'
import { Import } from './Import'
import { ShareToDirectory } from './ShareToDirectory'
import { DetailFields } from './StudentFields'

const input = 'w-full rounded-md border border-line bg-white px-2 py-1.5 text-sm focus:border-brand focus:outline-none'
const STATUS: Record<string, string> = {
  active: 'Active',
  left: 'Left',
  graduated: 'Completed',
}

const studentFields: FieldSpec[] = [
  { key: 'admissionNo', kind: 'text', required: true },
  { key: 'name', kind: 'text', required: true },
  { key: 'preferredName', kind: 'text' },
  { key: 'dob', kind: 'date' },
  { key: 'status', kind: 'select' },
]

function StudentForm({ fields, draft, setDraft, errors }: { fields: Record<string, string>; draft: Draft; setDraft: (d: Draft) => void; errors: Record<string, string> }) {
  return (
    <div className="grid gap-3 sm:grid-cols-2">
      {studentFields.map((f) => (
        <label key={f.key} className="text-sm">
          <span className="mb-1 block font-semibold">{fields[f.key]}</span>
          {f.kind === 'select' ? (
            <select aria-label={fields[f.key]} className={input} value={String(draft[f.key] || 'active')} onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}>
              {Object.entries(STATUS).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          ) : (
            <input
              aria-label={fields[f.key]}
              className={input}
              type={f.kind === 'date' ? 'date' : 'text'}
              value={String(draft[f.key] ?? '')}
              onChange={(e) => setDraft({ ...draft, [f.key]: e.target.value })}
              aria-invalid={errors[f.key] ? true : undefined}
            />
          )}
          {errors[f.key] && <span className="mt-1 block text-xs font-semibold text-red-700">{errors[f.key]}</span>}
        </label>
      ))}
    </div>
  )
}

function useSave() {
  const qc = useQueryClient()
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setErrors({})
    setMessage('')
    try {
      const out = await work()
      await qc.invalidateQueries()
      return out
    } catch (e) {
      if (e instanceof ApiError) {
        const f = Object.fromEntries((e.fields ?? []).map((x) => [x.field, x.message]))
        setErrors(f)
        if (!Object.keys(f).length) setMessage(e.message)
      } else setMessage('Could not reach the server. Try again.')
      return null
    } finally {
      setBusy(false)
    }
  }
  return { run, errors, setErrors, message, busy }
}

function StudentPanel({ orgId, student, canEdit }: { orgId: string; student: Student; canEdit: boolean }) {
  const t = useT()
  const names = useSectionNames(orgId)
  const [draft, setDraft] = useState<Draft>(() => toDraft(studentFields, student as unknown as Record<string, unknown>))
  const save = useSave()
  const fields = useStudentFields(orgId)?.fields ?? []
  // Values of hidden fields ride along untouched, so hiding a field loses nothing.
  const [details, setDetails] = useState<Record<string, string>>(student.details ?? {})
  const removed = !!student.removedAt
  const labels = {
    admissionNo: t('person.admission_no'),
    name: 'Name',
    preferredName: 'Preferred name',
    dob: 'Date of birth',
    status: 'Status',
  }
  const submit = () => {
    const conv = toBody(studentFields, draft)
    if (!conv.ok) return save.setErrors(conv.errors)
    void save.run(() => updateStructure(orgId, 'students', student.id, { ...conv.body, details }))
  }
  return (
    <div className="space-y-6">
      <p className="flex flex-wrap items-center gap-2 text-sm text-muted">
        {t('person.admission_no')} {student.admissionNo} <Pill s={student} />
        {student.familyUsername && <span className="font-mono text-xs">Family sign-in: {student.familyUsername}</span>}
      </p>
      <fieldset disabled={!canEdit || removed} className="space-y-3 rounded-xl border border-line bg-white p-4">
        <StudentForm fields={labels} draft={draft} setDraft={setDraft} errors={save.errors} />
        <DetailFields fields={fields} details={details} onChange={setDetails} errors={save.errors} />
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            {!removed && (
              <button type="button" disabled={save.busy} onClick={submit} className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600">
                Save
              </button>
            )}
          </div>
        )}
      </fieldset>
      {canEdit && (
        <div className="flex flex-wrap items-center gap-2">
          {removed ? (
            <button
              type="button"
              disabled={save.busy}
              onClick={() => void save.run(() => restoreStructure(orgId, 'students', student.id))}
              className="rounded-md px-2 py-1 text-sm font-semibold text-brand hover:bg-mist"
            >
              Restore
            </button>
          ) : (
            <button
              type="button"
              disabled={save.busy}
              onClick={() => void save.run(() => removeStructure(orgId, 'students', student.id))}
              className="rounded-md px-2 py-1 text-sm font-semibold text-red-700 hover:bg-red-50"
            >
              Remove
            </button>
          )}
        </div>
      )}
      {save.message && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {save.message}
        </p>
      )}

      <section className="space-y-2">
        <h3 className="font-extrabold">Placements</h3>
        <EditableList
          orgId={orgId}
          path="enrolments"
          scope={{ studentId: student.id }}
          canEdit={canEdit && !removed}
          noun="placement"
          empty={`Not placed in any ${t('period.year', { lower: true })} yet.`}
          cols={[
            {
              key: 'sectionId',
              label: t('group.section'),
              kind: 'select',
              required: true,
              options: names.sections.map((s) => ({
                value: s.id,
                label: `${names.name(s)}, ${names.year(s.yearId)}`,
              })),
            },
            {
              key: 'rollNo',
              label: t('person.roll_no'),
              kind: 'text',
              width: '8rem',
            },
          ]}
        />
      </section>

      <section className="space-y-2">
        <h3 className="font-extrabold">{t('person.guardian', { count: 2 })}</h3>
        <EditableList
          orgId={orgId}
          path="guardians"
          scope={{ studentId: student.id }}
          canEdit={canEdit && !removed}
          noun={t('person.guardian', { lower: true })}
          empty="No contacts yet."
          cols={[
            { key: 'name', label: 'Name', kind: 'text', required: true },
            { key: 'relation', label: 'Relation', kind: 'text', width: '7rem' },
            { key: 'phone', label: 'Phone', kind: 'text' },
            { key: 'email', label: 'Email', kind: 'text' },
            {
              key: 'isPrimary',
              label: 'First contact',
              kind: 'checkbox',
              show: (g) => (g.isPrimary ? 'First contact' : ''),
            },
          ]}
        />
      </section>
    </div>
  )
}

const TONE: Record<string, string> = {
  active: 'bg-emerald-50 text-emerald-700',
  left: 'bg-amber-50 text-amber-700',
  graduated: 'bg-indigo-50 text-indigo-700',
  removed: 'bg-slate-100 text-slate-500',
}

function Pill({ s }: { s: Student }) {
  const k = s.removedAt ? 'removed' : s.status
  return (
    <span className={`inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${TONE[k] ?? TONE.removed}`}>{s.removedAt ? 'Removed' : (STATUS[s.status] ?? s.status)}</span>
  )
}

const tool =
  'inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink shadow-card hover:border-brand hover:text-brand disabled:opacity-50'
const pick = 'rounded-lg border border-line bg-white px-2.5 py-2 text-sm shadow-card focus:border-brand focus:outline-none'

/** Roll numbers 1, 2, 3 in name order, the usual way a register is drawn up. */
function aToZ(list: Student[]) {
  return Object.fromEntries([...list].sort((a, b) => a.name.localeCompare(b.name)).map((s, i) => [s.id, String(i + 1)]))
}

function byRoll(a: Student, b: Student) {
  const x = a.placement?.rollNo ?? ''
  const y = b.placement?.rollNo ?? ''
  if (x && y && x !== y) return x.localeCompare(y, undefined, { numeric: true })
  if (!x !== !y) return x ? -1 : 1
  return a.name.localeCompare(b.name)
}

/**
 * Students: every one in a table with search and filters, bulk moves and
 * marks, roll numbers for a whole section at once, Excel in and out, and
 * one click to open a student.
 */
export function Students({ orgId, canEdit, find = '' }: { orgId: string; canEdit: boolean; find?: string }) {
  const t = useT()
  const qc = useQueryClient()
  const names = useSectionNames(orgId)
  const year = names.chosenYear
  const students = t('person.student', { count: 2, lower: true })
  // Arriving from the search box, the list starts narrowed to who was chosen.
  const [q, setQ] = useState(find)
  const [levelId, setLevel] = useState('')
  const [sectionId, setSection] = useState('')
  const [status, setStatus] = useState('')
  const [open, setOpen] = useState<Student | null>(null)
  const [drawer, setDrawer] = useState<'' | 'import' | 'add'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [rolls, setRolls] = useState<Record<string, string> | null>(null)

  const inYear = names.sections.filter((s) => s.yearId === year)
  const levelSections = inYear.filter((s) => s.levelId === levelId)
  const filters: Record<string, string> = {
    ...(q.trim() ? { q: q.trim() } : {}),
    ...(sectionId ? { sectionId } : levelId ? { levelId, yearId: year } : {}),
    ...(status === 'unplaced' ? { unplaced: 'true', yearId: year } : status ? { status } : {}),
  }
  const params = { limit: sectionId ? '200' : '50', ...filters }
  const pages = useInfiniteQuery({
    queryKey: ['students', orgId, params],
    queryFn: ({ pageParam, signal }) => listStudents(orgId, pageParam ? { ...params, cursor: pageParam } : params, signal),
    initialPageParam: '',
    getNextPageParam: (last) => last.nextCursor || undefined,
  })
  const everyoneQ = useQuery({
    queryKey: ['students', orgId, 'count'],
    queryFn: ({ signal }) => listStudents(orgId, { limit: '1' }, signal),
  }).data
  const unplacedQ = useQuery({
    queryKey: ['students', orgId, 'count', 'unplaced', year],
    queryFn: ({ signal }) => listStudents(orgId, { limit: '1', unplaced: 'true', yearId: year }, signal),
    enabled: !!year,
  }).data
  // A page leaves total out when nobody matches.
  const everyone = everyoneQ && (everyoneQ.total ?? 0)
  const unplaced = unplacedQ && (unplacedQ.total ?? 0)
  const loaded = pages.data?.pages.flatMap((p) => p.items) ?? []
  const list = sectionId ? [...loaded].sort(byRoll) : loaded
  const total = pages.data?.pages[0]?.total ?? 0
  const current = open ? (list.find((s) => s.id === open.id) ?? open) : null
  const filtered = Object.keys(filters).length > 0
  const showFamily = canEdit && list.some((s) => s.familyUsername)

  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const run = async (work: () => Promise<{ changed: number } | void>, done: (n: number) => string) => {
    setBusy(true)
    setMsg('')
    try {
      const out = await work()
      await qc.invalidateQueries({ queryKey: ['students', orgId] })
      setMsg(done(out ? out.changed : 0))
      return true
    } catch (e) {
      setMsg(e instanceof ApiError ? (e.fields?.[0]?.message ?? e.message) : 'Could not reach the server. Try again.')
      return false
    } finally {
      setBusy(false)
    }
  }
  const ids = [...picked]
  const bulk = (body: Omit<Parameters<typeof bulkStudents>[1], 'ids'>, done: string) =>
    void run(
      () => bulkStudents(orgId, { ...body, ids }),
      (n) => `${n} ${t('person.student', { count: n, lower: true })} ${done}.`,
    ).then((ok) => ok && setPicked(new Set()))
  const [moveTo, setMoveTo] = useState('')
  const [sure, setSure] = useState(false)
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const allPicked = list.length > 0 && list.every((s) => picked.has(s.id))

  const saveRolls = () =>
    void run(
      () =>
        putRollNumbers(orgId, {
          sectionId,
          rolls: list.map((s) => ({
            studentId: s.id,
            rollNo: (rolls?.[s.id] ?? '').trim(),
          })),
        }),
      () => `${t('person.roll_no', { count: 2 })} saved.`,
    ).then((ok) => ok && setRolls(null))

  // New filters start a fresh choice.
  const narrow = (f: () => void) => {
    f()
    setPicked(new Set())
    setRolls(null)
    setMsg('')
  }

  const [draft, setDraft] = useState<Draft>({
    admissionNo: '',
    name: '',
    preferredName: '',
    dob: '',
    status: 'active',
  })
  const add = useSave()
  const fields = useStudentFields(orgId)?.fields ?? []
  const [details, setDetails] = useState<Record<string, string>>({})
  const labels = {
    admissionNo: t('person.admission_no'),
    name: 'Name',
    preferredName: 'Preferred name',
    dob: 'Date of birth',
    status: 'Status',
  }
  const submitNew = async () => {
    const conv = toBody(studentFields, draft)
    if (!conv.ok) return add.setErrors(conv.errors)
    const made = await add.run(() => createStructure(orgId, 'students', { ...conv.body, details }))
    if (made) {
      setDetails({})
      setDraft({
        admissionNo: '',
        name: '',
        preferredName: '',
        dob: '',
        status: 'active',
      })
      setDrawer('')
      setOpen(made as Student)
    }
  }
  const closeDrawer = useCallback(() => setDrawer(''), [])
  const closeStudent = useCallback(() => setOpen(null), [])
  const fresh = everyone === 0

  return (
    <div className="space-y-4 pb-24">
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <button
          type="button"
          onClick={() => narrow(() => setStatus(''))}
          className={`rounded-xl border bg-white p-4 text-left shadow-card transition hover:border-brand ${status === '' ? 'border-brand' : 'border-line'}`}
        >
          <span className="flex items-center gap-2 text-xs font-semibold text-muted">
            <Icon name="people" size={16} className="text-brand" /> All {students}
          </span>
          <span className="mt-1 block text-2xl font-extrabold tabular-nums">{everyone ?? '·'}</span>
        </button>
        {year && (
          <button
            type="button"
            onClick={() => narrow(() => setStatus('unplaced'))}
            className={`rounded-xl border bg-white p-4 text-left shadow-card transition hover:border-brand ${status === 'unplaced' ? 'border-brand' : 'border-line'}`}
          >
            <span className="text-xs font-semibold text-muted">Not placed in {names.year(year) || t('period.year', { lower: true })}</span>
            <span className={`mt-1 block text-2xl font-extrabold tabular-nums ${unplaced ? 'text-amber-600' : ''}`}>{unplaced ?? '·'}</span>
          </button>
        )}
        <div className="col-span-2 flex flex-wrap items-center justify-end gap-2 sm:col-span-1">
          {canEdit && (
            <>
              <button type="button" className={tool} onClick={() => setDrawer('import')}>
                <Icon name="upload" size={16} /> Import
              </button>
              <ShareToDirectory orgId={orgId} kind="student" onBringIn={() => setDrawer('import')} />
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-3 py-2 text-sm font-semibold text-white shadow-card hover:bg-brand-600"
                onClick={() => setDrawer('add')}
              >
                <Icon name="plus" size={16} /> Add
              </button>
            </>
          )}
          <button
            type="button"
            className={tool}
            disabled={busy || fresh}
            onClick={() =>
              void run(
                () => download(orgId, `/v1/students.xlsx?${new URLSearchParams(filters)}`, `${students}.xlsx`),
                () => 'Downloaded.',
              )
            }
          >
            <Icon name="download" size={16} /> Excel
          </button>
        </div>
      </div>

      {fresh && !pages.isPending ? (
        <section className="rounded-2xl border border-line bg-white p-6 shadow-card">
          <h2 className="text-lg font-extrabold">Bring in your {students} in three steps</h2>
          <p className="mt-1 text-sm text-muted">Most people start from the list they already keep in Excel.</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            {[
              ['Download the template', `It has a column for every field you keep, ${t('group.section', { lower: true })} and ${t('person.roll_no', { lower: true })} included.`],
              ['Fill it in or paste', `One row per ${t('person.student', { lower: true })}. Only ${t('person.admission_no', { lower: true })} and name are needed.`],
              ['Upload and check', 'You see what will be added and any row with a problem before anything changes.'],
            ].map(([h, d], i) => (
              <li key={h} className="rounded-xl bg-canvas p-4">
                <span className="grid h-7 w-7 place-items-center rounded-full bg-brand text-sm font-bold text-white">{i + 1}</span>
                <p className="mt-2 font-bold">{h}</p>
                <p className="mt-1 text-sm text-muted">{d}</p>
              </li>
            ))}
          </ol>
          {canEdit && (
            <div className="mt-5 flex flex-wrap gap-2">
              <button
                type="button"
                className="inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600"
                onClick={() => setDrawer('import')}
              >
                <Icon name="upload" size={16} /> Start importing
              </button>
              <button type="button" className={tool} onClick={() => setDrawer('add')}>
                Add one by one
              </button>
            </div>
          )}
        </section>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="relative min-w-56 flex-1">
              <span className="sr-only">Search</span>
              <Icon name="search" size={16} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
              <input
                className={`${pick} w-full pl-9`}
                value={q}
                onChange={(e) => narrow(() => setQ(e.target.value))}
                placeholder={`Search name or ${t('person.admission_no', { lower: true })}`}
              />
            </label>
            <select aria-label={t('group.level')} className={pick} value={levelId} onChange={(e) => narrow(() => (setLevel(e.target.value), setSection('')))}>
              <option value="">Every {t('group.level', { lower: true })}</option>
              {names.levels.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </select>
            <select aria-label={t('group.section')} className={pick} value={sectionId} disabled={!levelId} onChange={(e) => narrow(() => setSection(e.target.value))}>
              <option value="">{levelId ? `Every ${t('group.section', { lower: true })}` : `${t('group.section')}`}</option>
              {levelSections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
            <select aria-label="Status" className={pick} value={status} onChange={(e) => narrow(() => setStatus(e.target.value))}>
              <option value="">Any status</option>
              <option value="active">Active</option>
              <option value="left">Left</option>
              <option value="graduated">Completed</option>
              {year && <option value="unplaced">Not placed in {names.year(year)}</option>}
              <option value="removed">Removed</option>
            </select>
            {filtered && (
              <button
                type="button"
                className="rounded-lg px-2 py-2 text-sm font-semibold text-muted hover:text-brand"
                onClick={() => narrow(() => (setQ(''), setLevel(''), setSection(''), setStatus('')))}
              >
                Clear
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
            <p className="text-muted" aria-live="polite">
              {pages.isPending ? 'Loading' : `${total} ${t('person.student', { count: total, lower: true })}${filtered ? ' match' : ''}`}
            </p>
            {canEdit && sectionId && list.length > 0 && (
              <div className="flex flex-wrap items-center gap-2">
                {rolls ? (
                  <>
                    <button type="button" className={tool} onClick={() => setRolls(aToZ(list))}>
                      Number A to Z
                    </button>
                    <button type="button" className={tool} onClick={() => setRolls(Object.fromEntries(list.map((s) => [s.id, ''])))}>
                      Clear all
                    </button>
                    <button type="button" className="rounded-lg px-3 py-2 font-semibold text-muted hover:text-ink" onClick={() => setRolls(null)}>
                      Cancel
                    </button>
                    <button type="button" disabled={busy} className="rounded-lg bg-brand px-3 py-2 font-semibold text-white hover:bg-brand-600" onClick={saveRolls}>
                      Save {t('person.roll_no', { count: 2, lower: true })}
                    </button>
                  </>
                ) : (
                  <button
                    type="button"
                    className={tool}
                    onClick={() => setRolls(Object.fromEntries(list.map((s) => [s.id, s.placement?.sectionId === sectionId ? (s.placement.rollNo ?? '') : ''])))}
                  >
                    Edit {t('person.roll_no', { count: 2, lower: true })}
                  </button>
                )}
              </div>
            )}
          </div>
          {msg && (
            <p role="status" className="rounded-lg bg-mist px-3 py-2 text-sm font-semibold text-brand">
              {msg}
            </p>
          )}

          <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-card">
            <table className="w-full min-w-[44rem] text-sm">
              <caption className="sr-only">{t('person.student', { count: 2 })}</caption>
              <thead className="border-b border-line bg-slate-50 text-left text-xs uppercase tracking-wide text-subtle">
                <tr>
                  {canEdit && (
                    <th scope="col" className="w-10 px-3 py-2.5">
                      <input
                        type="checkbox"
                        aria-label="Choose all shown"
                        className="accent-brand"
                        checked={allPicked}
                        onChange={() => setPicked(allPicked ? new Set() : new Set(list.map((s) => s.id)))}
                      />
                    </th>
                  )}
                  <th scope="col" className="w-20 px-3 py-2.5 font-bold">
                    {t('person.roll_no')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    {t('group.section')}
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    {t('person.guardian')}
                  </th>
                  {showFamily && (
                    <th scope="col" className="px-3 py-2.5 font-bold">
                      Family sign-in
                    </th>
                  )}
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    Status
                  </th>
                </tr>
              </thead>
              <tbody>
                {!pages.isPending && list.length === 0 && (
                  <tr>
                    <td colSpan={7} className="px-3 py-8 text-center text-muted">
                      Nobody matches.
                    </td>
                  </tr>
                )}
                {list.map((s) => {
                  const sec = s.placement ? names.byId(s.placement.sectionId) : undefined
                  const on = picked.has(s.id)
                  return (
                    <tr key={s.id} className={`border-b border-line last:border-b-0 hover:bg-slate-50 ${on ? 'bg-mist/60' : ''} ${s.removedAt ? 'text-subtle' : ''}`}>
                      {canEdit && (
                        <td className="px-3 py-2">
                          <input type="checkbox" aria-label={`Choose ${s.name}`} className="accent-brand" checked={on} onChange={() => toggle(s.id)} />
                        </td>
                      )}
                      <td className="px-3 py-2 tabular-nums">
                        {rolls ? (
                          <input
                            aria-label={`${t('person.roll_no')} for ${s.name}`}
                            className="w-16 rounded-md border border-line px-2 py-1 text-sm focus:border-brand focus:outline-none"
                            value={rolls[s.id] ?? ''}
                            onChange={(e) => setRolls({ ...rolls, [s.id]: e.target.value })}
                          />
                        ) : (
                          (s.placement?.rollNo ?? '')
                        )}
                      </td>
                      <td className="px-3 py-2">
                        <button type="button" className="text-left" onClick={() => setOpen(s)}>
                          <span className={`block font-semibold text-ink hover:text-brand ${s.removedAt ? 'line-through' : ''}`}>{s.name}</span>
                          <span className="block text-xs text-muted">{s.admissionNo}</span>
                        </button>
                      </td>
                      <td className="px-3 py-2">{sec ? names.name(sec) : <span className="text-subtle">Not placed</span>}</td>
                      <td className="px-3 py-2">
                        <span className="block">{s.guardianName}</span>
                        <span className="block text-xs text-muted">{s.guardianPhone}</span>
                      </td>
                      {showFamily && <td className="px-3 py-2 font-mono text-xs">{s.familyUsername}</td>}
                      <td className="px-3 py-2">
                        <Pill s={s} />
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
            {pages.hasNextPage && (
              <div className="border-t border-line p-2 text-center">
                <button
                  type="button"
                  disabled={pages.isFetchingNextPage}
                  onClick={() => void pages.fetchNextPage()}
                  className="rounded-md px-3 py-1.5 text-sm font-semibold text-brand hover:bg-mist"
                >
                  {pages.isFetchingNextPage ? 'Loading' : 'Show more'}
                </button>
              </div>
            )}
          </div>
        </>
      )}

      {canEdit && picked.size > 0 && (
        <div className="revu-in fixed inset-x-0 bottom-4 z-30 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lift">
          <span className="font-bold">{picked.size} chosen</span>
          <span className="mx-1 h-5 w-px bg-white/20" />
          <select
            aria-label={`Move to a ${t('group.section', { lower: true })}`}
            className="rounded-lg bg-white/10 px-2 py-1.5 text-white"
            value={moveTo}
            onChange={(e) => setMoveTo(e.target.value)}
          >
            <option value="" className="text-ink">
              Move to
            </option>
            {inYear.map((s) => (
              <option key={s.id} value={s.id} className="text-ink">
                {names.name(s)}
              </option>
            ))}
          </select>
          <button
            type="button"
            disabled={!moveTo || busy}
            className="rounded-lg bg-white px-3 py-1.5 font-semibold text-ink disabled:opacity-40"
            onClick={() => bulk({ action: 'move', sectionId: moveTo }, 'moved')}
          >
            Move
          </button>
          <button
            type="button"
            disabled={busy}
            className="rounded-lg px-2.5 py-1.5 font-semibold hover:bg-white/10"
            onClick={() => bulk({ action: 'status', status: 'left' }, 'marked left')}
          >
            Mark left
          </button>
          <button
            type="button"
            disabled={busy}
            className="rounded-lg px-2.5 py-1.5 font-semibold hover:bg-white/10"
            onClick={() => bulk({ action: 'status', status: 'active' }, 'marked active')}
          >
            Mark active
          </button>
          {status === 'removed' ? (
            <button type="button" disabled={busy} className="rounded-lg px-2.5 py-1.5 font-semibold hover:bg-white/10" onClick={() => bulk({ action: 'restore' }, 'restored')}>
              Restore
            </button>
          ) : (
            <button
              type="button"
              disabled={busy}
              className={`rounded-lg px-2.5 py-1.5 font-semibold ${sure ? 'bg-red-600' : 'text-red-300 hover:bg-white/10'}`}
              onBlur={() => setSure(false)}
              onClick={() => (sure ? (setSure(false), bulk({ action: 'remove' }, 'removed')) : setSure(true))}
            >
              {sure ? `Remove ${picked.size}? Click again` : 'Remove'}
            </button>
          )}
          <button type="button" className="rounded-lg p-1.5 hover:bg-white/10" onClick={() => setPicked(new Set())}>
            <Icon name="close" size={16} label="Clear the choice" />
          </button>
        </div>
      )}

      {drawer === 'import' && (
        <Drawer title={`Import ${students}`} onClose={closeDrawer} wide>
          <Import orgId={orgId} canEdit={canEdit} onDone={closeDrawer} />
        </Drawer>
      )}
      {drawer === 'add' && (
        <Dialog
          title={`Add a ${t('person.student', { lower: true })}`}
          hint={`Only ${t('person.admission_no', { lower: true })} and name are needed. Next you can place them in a ${t('group.section', { lower: true })} and add their contacts.`}
          onClose={closeDrawer}
          footer={
            <>
              {add.message && (
                <p role="alert" className="mr-auto text-sm font-semibold text-red-700">
                  {add.message}
                </p>
              )}
              <button type="button" onClick={closeDrawer} className="rounded-lg px-4 py-2 text-sm font-semibold text-muted hover:bg-white hover:text-ink">
                Cancel
              </button>
              <button
                type="button"
                disabled={add.busy}
                onClick={() => void submitNew()}
                className="rounded-lg bg-brand px-5 py-2 text-sm font-semibold text-white shadow-card hover:bg-brand-600 disabled:opacity-50"
              >
                {add.busy ? 'Adding' : `Add ${t('person.student', { lower: true })}`}
              </button>
            </>
          }
        >
          <form
            className="space-y-6"
            onSubmit={(e) => {
              e.preventDefault()
              void submitNew()
            }}
          >
            <StudentForm fields={labels} draft={draft} setDraft={setDraft} errors={add.errors} />
            <DetailFields fields={fields} details={details} onChange={setDetails} errors={add.errors} />
            <button type="submit" hidden />
          </form>
        </Dialog>
      )}
      {current && (
        <Drawer title={current.name} onClose={closeStudent} wide>
          <StudentPanel key={current.id + (current.removedAt ?? '')} orgId={orgId} student={current} canEdit={canEdit} />
        </Drawer>
      )}
    </div>
  )
}
