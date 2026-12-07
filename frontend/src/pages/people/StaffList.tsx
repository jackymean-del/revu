import { useCallback, useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import {
  bulkStaff,
  createStructure,
  download,
  importStaff,
  listStaffFacts,
  listStructure,
  removeStructure,
  restoreStructure,
  saveBlob,
  updateStructure,
  type Staff,
  type StaffImport,
} from '../../api/client'
import { ApiError } from '../../api/problem'
import { Icon } from '../../components/Icon'
import { Dialog, Drawer } from '../../components/Overlay'
import { useT } from '../../lib/terminology/terms-context'
import { DIRECTORY_PAGE, DirectoryError, directoryStaff, forgetComparison } from '../../lib/directory'
import { ShareToDirectory } from './ShareToDirectory'

const tool =
  'inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink shadow-card hover:border-brand hover:text-brand disabled:opacity-50'
const pick = 'rounded-lg border border-line bg-white px-2.5 py-2 text-sm shadow-card focus:border-brand focus:outline-none'
const input = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm focus:border-brand focus:outline-none'
const primary = 'inline-flex items-center gap-1.5 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-card hover:bg-brand-600 disabled:opacity-50'

type Draft = { name: string; designation: string; employeeNo: string; email: string; phone: string }
const blank: Draft = { name: '', designation: '', employeeNo: '', email: '', phone: '' }
const LABELS: [keyof Draft, string][] = [
  ['name', 'Name'],
  ['designation', 'Designation'],
  ['employeeNo', 'Employee number'],
  ['email', 'Email'],
  ['phone', 'Phone'],
]

function failure(e: unknown) {
  if (e instanceof ApiError) return { fields: Object.fromEntries((e.fields ?? []).map((f) => [f.field, f.message])), message: e.fields?.length ? '' : e.message }
  return { fields: {}, message: 'Could not reach the server. Try again.' }
}

/** Add or edit one staff member in a dialog in the middle of the screen. */
function StaffDialog({ orgId, staff, canEdit, onClose }: { orgId: string; staff: Staff | null; canEdit: boolean; onClose: () => void }) {
  const qc = useQueryClient()
  const [draft, setDraft] = useState<Draft>(
    staff ? { name: staff.name, designation: staff.designation ?? '', employeeNo: staff.employeeNo ?? '', email: staff.email ?? '', phone: staff.phone ?? '' } : blank,
  )
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const removed = !!staff?.removedAt
  const run = async (work: () => Promise<unknown>) => {
    setBusy(true)
    setErrors({})
    setMessage('')
    try {
      await work()
      await qc.invalidateQueries({ queryKey: ['staff-list', orgId] })
      onClose()
    } catch (e) {
      const f = failure(e)
      setErrors(f.fields)
      setMessage(f.message)
    } finally {
      setBusy(false)
    }
  }
  const save = () => void run(() => (staff ? updateStructure(orgId, 'staff', staff.id, draft) : createStructure(orgId, 'staff', draft)))
  return (
    <Dialog
      title={staff ? staff.name : 'Add a staff member'}
      hint={staff ? undefined : 'Only the name is needed. Add their email so they can be invited to sign in.'}
      onClose={onClose}
      footer={
        <>
          {message && (
            <p role="alert" className="mr-auto text-sm font-semibold text-red-700">
              {message}
            </p>
          )}
          {canEdit && staff && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void run(() => (removed ? restoreStructure(orgId, 'staff', staff.id) : removeStructure(orgId, 'staff', staff.id)))}
              className={`mr-auto rounded-lg px-3 py-2 text-sm font-semibold ${removed ? 'text-brand hover:bg-mist' : 'text-red-700 hover:bg-red-50'}`}
            >
              {removed ? 'Restore' : 'Remove'}
            </button>
          )}
          <button type="button" onClick={onClose} className="rounded-lg px-4 py-2 text-sm font-semibold text-muted hover:bg-white hover:text-ink">
            {canEdit ? 'Cancel' : 'Close'}
          </button>
          {canEdit && !removed && (
            <button type="button" disabled={busy} onClick={save} className={primary}>
              {busy ? 'Saving' : staff ? 'Save' : 'Add staff member'}
            </button>
          )}
        </>
      }
    >
      <form
        className="grid gap-4 sm:grid-cols-2"
        onSubmit={(e) => {
          e.preventDefault()
          save()
        }}
      >
        <fieldset disabled={!canEdit || removed} className="contents">
          {LABELS.map(([k, label]) => (
            <label key={k} className={`text-sm ${k === 'name' ? 'sm:col-span-2' : ''}`}>
              <span className="mb-1 block font-semibold">{label}</span>
              <input
                aria-label={label}
                className={input}
                type={k === 'email' ? 'email' : 'text'}
                value={draft[k]}
                onChange={(e) => setDraft({ ...draft, [k]: e.target.value })}
                aria-invalid={errors[k] ? true : undefined}
              />
              {errors[k] && <span className="mt-1 block text-xs font-semibold text-red-700">{errors[k]}</span>}
            </label>
          ))}
        </fieldset>
        <button type="submit" hidden />
      </form>
    </Dialog>
  )
}

function Count({ label, value, tone = '' }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-lg border border-line bg-white px-3 py-2">
      <p className={`text-2xl font-extrabold tabular-nums ${tone}`}>{value}</p>
      <p className="text-xs text-muted">{label}</p>
    </div>
  )
}

/** A staff list in from Excel or CSV: choose, check, import. */
function StaffImporter({ orgId, onDone }: { orgId: string; onDone: () => void }) {
  const qc = useQueryClient()
  const [file, setFile] = useState<File | null>(null)
  const [check, setCheck] = useState<StaffImport | null>(null)
  const [done, setDone] = useState<StaffImport | null>(null)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const go = async (apply: boolean, from?: 'directory') => {
    if (!file && !from) return
    setBusy(true)
    setError('')
    try {
      let f = file!
      if (from) {
        f = await directoryStaff()
        setFile(f)
      }
      const out = await importStaff(orgId, f, apply)
      if (apply) {
        setDone(out)
        forgetComparison(orgId, 'staff')
        await qc.invalidateQueries({ queryKey: ['staff-list', orgId] })
      } else setCheck(out)
    } catch (e) {
      if (e instanceof DirectoryError) {
        setError(e.message)
        return
      }
      const f = failure(e)
      setError(Object.values(f.fields)[0] ?? f.message)
    } finally {
      setBusy(false)
    }
  }
  const template = () => saveBlob(new Blob(['﻿Name,Designation,Employee number,Email,Phone\n'], { type: 'text/csv' }), 'staff-template.csv')
  const reset = () => {
    setFile(null)
    setCheck(null)
    setDone(null)
    setError('')
  }
  const step = done ? 2 : check ? 1 : 0
  return (
    <div className="space-y-5">
      <ol className="flex flex-wrap gap-2 text-sm" aria-label="Steps">
        {['Choose a file', 'Check it', 'Import'].map((s, i) => (
          <li
            key={s}
            aria-current={i === step ? 'step' : undefined}
            className={`rounded-full px-3 py-1 font-semibold ${i === step ? 'bg-brand text-white' : i < step ? 'bg-mist text-brand' : 'bg-line text-muted'}`}
          >
            {i + 1}. {s}
          </li>
        ))}
      </ol>
      {step === 0 && (
        <section className="space-y-4 rounded-xl border border-line bg-white p-5">
          <p className="text-sm text-muted">
            A .csv or .xlsx file with headings in the first row. Only Name is needed; designation, employee number, email and phone are optional. Rows are matched by employee
            number, then email, so importing again updates instead of adding twice.
          </p>
          <div className="rounded-lg border border-brand/30 bg-mist p-4">
            <p className="text-sm font-semibold">From the bhusku directory</p>
            <p className="mt-1 text-sm text-muted">
              Staff kept on bhusku.com. You check everything before it is imported.{' '}
              <a className="font-semibold text-brand underline" href={DIRECTORY_PAGE} target="_blank" rel="noreferrer">
                Open the directory
              </a>
            </p>
            <button type="button" className={`${primary} mt-3`} disabled={busy} onClick={() => void go(false, 'directory')}>
              {busy ? 'Bringing them in' : 'Bring in from the bhusku directory'}
            </button>
          </div>
          <p className="text-sm font-semibold">Or from a file</p>
          <button type="button" className="rounded-lg px-3 py-2 text-sm font-semibold text-brand hover:bg-mist" onClick={template}>
            Download a template
          </button>
          <label className="block text-sm">
            <span className="mb-1 block font-semibold">File</span>
            <input
              type="file"
              accept=".csv,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
              onChange={(e) => setFile(e.target.files?.[0] ?? null)}
              className="block w-full text-sm"
            />
          </label>
          <button type="button" className={primary} disabled={!file || busy} onClick={() => void go(false)}>
            {busy ? 'Checking' : 'Check the file'}
          </button>
        </section>
      )}
      {step === 1 && check && (
        <section className="space-y-4 rounded-xl border border-line bg-white p-5">
          <div>
            <h3 className="font-extrabold">{file?.name}</h3>
            <p className="text-sm text-muted">Nothing has changed yet. Check the numbers, then import.</p>
          </div>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Count label="Will be added" value={check.create} tone="text-brand" />
            <Count label="Will be updated" value={check.update} />
            <Count label="Unchanged" value={check.unchanged} />
            <Count label="Cannot import" value={check.rejected} tone={check.rejected ? 'text-red-700' : ''} />
          </div>
          <p className="text-sm text-muted">
            Columns read: {check.columns.join(', ')}
            {check.unknownColumns.length > 0 && `. Ignored: ${check.unknownColumns.join(', ')}`}
          </p>
          {check.problems.length > 0 && (
            <div className="max-h-64 overflow-auto rounded-lg border border-line">
              <table className="w-full text-sm">
                <thead className="sticky top-0 bg-canvas text-left text-xs uppercase tracking-wide text-subtle">
                  <tr>
                    <th scope="col" className="px-3 py-2">
                      Row
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Name
                    </th>
                    <th scope="col" className="px-3 py-2">
                      Why
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {check.problems.map((p) => (
                    <tr key={p.row} className="border-t border-line align-top">
                      <td className="px-3 py-2 tabular-nums">{p.row}</td>
                      <td className="px-3 py-2">{p.name}</td>
                      <td className="px-3 py-2 text-red-700">{p.reasons.join('; ')}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} disabled={busy || check.create + check.update === 0} onClick={() => void go(true)}>
              {busy ? 'Importing' : `Import ${check.create + check.update} staff`}
            </button>
            <button type="button" className="rounded-lg px-3 py-2 text-sm font-semibold text-brand hover:bg-mist" onClick={reset}>
              Choose another file
            </button>
          </div>
        </section>
      )}
      {step === 2 && done && (
        <section className="space-y-4 rounded-xl border border-line bg-white p-5">
          <h3 className="font-extrabold">Imported</h3>
          <div className="grid grid-cols-3 gap-3">
            <Count label="Added" value={done.create} tone="text-brand" />
            <Count label="Updated" value={done.update} />
            <Count label="Unchanged" value={done.unchanged} />
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className={primary} onClick={onDone}>
              See the staff
            </button>
            <button type="button" className="rounded-lg px-3 py-2 text-sm font-semibold text-brand hover:bg-mist" onClick={reset}>
              Import another file
            </button>
          </div>
        </section>
      )}
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
    </div>
  )
}

/** Staff: everyone in one table with search and filters, Excel in and out, and many removed or restored at once. */
export function StaffList({ orgId, canEdit }: { orgId: string; canEdit: boolean }) {
  const t = useT()
  const qc = useQueryClient()
  const all = useQuery({ queryKey: ['staff-list', orgId], queryFn: ({ signal }) => listStructure<Staff>(orgId, 'staff', { includeRemoved: 'true' }, signal) })
  const facts = useQuery({ queryKey: ['staff-list', orgId, 'facts'], queryFn: ({ signal }) => listStaffFacts(orgId, signal), enabled: canEdit }).data
  const factOf = useMemo(() => new Map((facts ?? []).map((f) => [f.staffId, f])), [facts])
  const [q, setQ] = useState('')
  const [designation, setDesignation] = useState('')
  const [status, setStatus] = useState<'' | 'signsIn' | 'notTeaching' | 'removed'>('')
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [open, setOpen] = useState<Staff | 'new' | null>(null)
  const [drawer, setDrawer] = useState(false)
  const [msg, setMsg] = useState('')
  const [busy, setBusy] = useState(false)

  const everyone = all.data ?? []
  const live = everyone.filter((s) => !s.removedAt)
  const designations = [...new Set(live.map((s) => s.designation).filter((d): d is string => !!d))].sort()
  const needle = q.trim().toLowerCase()
  const list = (status === 'removed' ? everyone.filter((s) => s.removedAt) : live).filter((s) => {
    if (designation && s.designation !== designation) return false
    if (status === 'signsIn' && !factOf.get(s.id)?.signsIn) return false
    if (status === 'notTeaching' && (factOf.get(s.id)?.teaches ?? 0) > 0) return false
    return !needle || [s.name, s.email, s.employeeNo, s.phone, s.designation].some((v) => v?.toLowerCase().includes(needle))
  })
  const signsIn = live.filter((s) => factOf.get(s.id)?.signsIn).length
  const notTeaching = live.filter((s) => (factOf.get(s.id)?.teaches ?? 0) === 0).length
  const filtered = !!(needle || designation || status)
  const allPicked = list.length > 0 && list.every((s) => picked.has(s.id))
  const narrow = (f: () => void) => {
    f()
    setPicked(new Set())
    setMsg('')
  }
  const toggle = (id: string) =>
    setPicked((p) => {
      const n = new Set(p)
      if (n.has(id)) n.delete(id)
      else n.add(id)
      return n
    })
  const bulk = async (action: 'remove' | 'restore') => {
    setBusy(true)
    setMsg('')
    try {
      const out = await bulkStaff(orgId, { ids: [...picked], action })
      await qc.invalidateQueries({ queryKey: ['staff-list', orgId] })
      const verb = action === 'remove' ? 'removed' : 'restored'
      const why = action === 'remove' ? 'they still teach; take them off what they teach first' : 'their email or employee number is now someone else’s'
      setMsg(`${out.changed} ${verb}.${out.skipped ? ` ${out.skipped} left as they were: ${why}.` : ''}`)
      setPicked(new Set())
    } catch (e) {
      setMsg(failure(e).message || 'Could not do that.')
    } finally {
      setBusy(false)
    }
  }
  const closeDrawer = useCallback(() => setDrawer(false), [])
  const closeOpen = useCallback(() => setOpen(null), [])
  const fresh = all.isSuccess && everyone.length === 0
  const card = (key: typeof status, label: string, value: number, tone = '') => (
    <button
      type="button"
      onClick={() => narrow(() => setStatus(status === key ? '' : key))}
      className={`rounded-xl border bg-white p-4 text-left shadow-card transition hover:border-brand ${status === key ? 'border-brand' : 'border-line'}`}
    >
      <span className="text-xs font-semibold text-muted">{label}</span>
      <span className={`mt-1 block text-2xl font-extrabold tabular-nums ${tone}`}>{all.isPending ? '·' : value}</span>
    </button>
  )

  return (
    <div className="space-y-4 pb-24">
      <div className="flex flex-wrap items-stretch gap-3">
        <div className={`grid flex-1 gap-3 ${canEdit ? 'grid-cols-3' : 'grid-cols-1 sm:max-w-xs'}`}>
          {card('', 'All staff', live.length)}
          {canEdit && card('signsIn', 'Sign in to revU', signsIn)}
          {canEdit && card('notTeaching', `Not teaching any ${t('group.section', { lower: true })}`, notTeaching, notTeaching ? 'text-amber-600' : '')}
        </div>
        {canEdit && (
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={tool} onClick={() => setDrawer(true)}>
              <Icon name="upload" size={16} /> Import
            </button>
            <ShareToDirectory orgId={orgId} kind="staff" onBringIn={() => setDrawer(true)} />
            <button
              type="button"
              className={tool}
              disabled={fresh}
              onClick={() => void download(orgId, '/v1/staff.xlsx', 'staff.xlsx').catch((e: unknown) => setMsg(failure(e).message))}
            >
              <Icon name="download" size={16} /> Excel
            </button>
            <button type="button" className={primary} onClick={() => setOpen('new')}>
              <Icon name="plus" size={16} /> Add
            </button>
          </div>
        )}
      </div>

      {fresh ? (
        <section className="rounded-2xl border border-line bg-white p-6 shadow-card">
          <h2 className="text-lg font-extrabold">Bring in your staff in three steps</h2>
          <p className="mt-1 text-sm text-muted">Start from the staff list you already keep in Excel.</p>
          <ol className="mt-5 grid gap-3 sm:grid-cols-3">
            {[
              ['Download the template', 'Name, designation, employee number, email and phone.'],
              ['Fill it in or paste', 'One row per person. Only the name is needed.'],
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
              <button type="button" className={primary} onClick={() => setDrawer(true)}>
                <Icon name="upload" size={16} /> Start importing
              </button>
              <button type="button" className={tool} onClick={() => setOpen('new')}>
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
              <input className={`${pick} w-full pl-9`} value={q} onChange={(e) => narrow(() => setQ(e.target.value))} placeholder="Search name, email, phone or employee number" />
            </label>
            <select aria-label="Designation" className={pick} value={designation} onChange={(e) => narrow(() => setDesignation(e.target.value))}>
              <option value="">Every designation</option>
              {designations.map((d) => (
                <option key={d}>{d}</option>
              ))}
            </select>
            {canEdit && (
              <select aria-label="Show" className={pick} value={status} onChange={(e) => narrow(() => setStatus(e.target.value as typeof status))}>
                <option value="">Everyone</option>
                <option value="signsIn">Sign in to revU</option>
                <option value="notTeaching">Not teaching yet</option>
                <option value="removed">Removed</option>
              </select>
            )}
            {filtered && (
              <button
                type="button"
                className="rounded-lg px-2 py-2 text-sm font-semibold text-muted hover:text-brand"
                onClick={() => narrow(() => (setQ(''), setDesignation(''), setStatus('')))}
              >
                Clear
              </button>
            )}
          </div>
          <p className="text-sm text-muted" aria-live="polite">
            {all.isPending ? 'Loading' : `${list.length} ${list.length === 1 ? 'person' : 'people'}${filtered ? ' match' : ''}`}
          </p>
          {msg && (
            <p role="status" className="rounded-lg bg-mist px-3 py-2 text-sm font-semibold text-brand">
              {msg}
            </p>
          )}
          <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-card">
            <table className="w-full min-w-[42rem] text-sm">
              <caption className="sr-only">Staff</caption>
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
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    Name
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    Designation
                  </th>
                  <th scope="col" className="px-3 py-2.5 font-bold">
                    Contact
                  </th>
                  {canEdit && (
                    <th scope="col" className="px-3 py-2.5 font-bold">
                      Teaches
                    </th>
                  )}
                  {canEdit && (
                    <th scope="col" className="px-3 py-2.5 font-bold">
                      revU
                    </th>
                  )}
                </tr>
              </thead>
              <tbody>
                {!all.isPending && list.length === 0 && (
                  <tr>
                    <td colSpan={6} className="px-3 py-8 text-center text-muted">
                      Nobody matches.
                    </td>
                  </tr>
                )}
                {list.map((s) => {
                  const f = factOf.get(s.id)
                  const on = picked.has(s.id)
                  return (
                    <tr key={s.id} className={`border-b border-line last:border-b-0 hover:bg-slate-50 ${on ? 'bg-mist/60' : ''} ${s.removedAt ? 'text-subtle' : ''}`}>
                      {canEdit && (
                        <td className="px-3 py-2">
                          <input type="checkbox" aria-label={`Choose ${s.name}`} className="accent-brand" checked={on} onChange={() => toggle(s.id)} />
                        </td>
                      )}
                      <td className="px-3 py-2">
                        <button type="button" className="text-left" onClick={() => setOpen(s)}>
                          <span className={`block font-semibold text-ink hover:text-brand ${s.removedAt ? 'line-through' : ''}`}>{s.name}</span>
                          {s.employeeNo && <span className="block text-xs text-muted">{s.employeeNo}</span>}
                        </button>
                      </td>
                      <td className="px-3 py-2">{s.designation}</td>
                      <td className="px-3 py-2">
                        <span className="block">{s.email}</span>
                        <span className="block text-xs text-muted">{s.phone}</span>
                      </td>
                      {canEdit && <td className="px-3 py-2 tabular-nums">{f?.teaches ? f.teaches : <span className="text-subtle">None yet</span>}</td>}
                      {canEdit && (
                        <td className="px-3 py-2">
                          {s.removedAt ? (
                            <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Removed</span>
                          ) : f?.signsIn ? (
                            <span className="inline-block rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Signs in</span>
                          ) : (
                            <span className="inline-block rounded-full bg-slate-100 px-2 py-0.5 text-xs font-semibold text-slate-500">Not yet</span>
                          )}
                        </td>
                      )}
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}

      {canEdit && picked.size > 0 && (
        <div className="revu-in fixed inset-x-0 bottom-4 z-30 mx-auto flex w-fit max-w-[calc(100%-2rem)] flex-wrap items-center gap-2 rounded-2xl bg-slate-900 px-4 py-2.5 text-sm text-white shadow-lift">
          <span className="font-bold">{picked.size} chosen</span>
          <span className="mx-1 h-5 w-px bg-white/20" />
          {status === 'removed' ? (
            <button type="button" disabled={busy} className="rounded-lg bg-white px-3 py-1.5 font-semibold text-ink" onClick={() => void bulk('restore')}>
              Restore
            </button>
          ) : (
            <button type="button" disabled={busy} className="rounded-lg px-2.5 py-1.5 font-semibold text-red-300 hover:bg-white/10" onClick={() => void bulk('remove')}>
              Remove
            </button>
          )}
          <button type="button" className="rounded-lg p-1.5 hover:bg-white/10" onClick={() => setPicked(new Set())}>
            <Icon name="close" size={16} label="Clear the choice" />
          </button>
        </div>
      )}

      {drawer && (
        <Drawer title="Import staff" onClose={closeDrawer} wide>
          <StaffImporter orgId={orgId} onDone={closeDrawer} />
        </Drawer>
      )}
      {open && <StaffDialog key={open === 'new' ? 'new' : open.id} orgId={orgId} staff={open === 'new' ? null : open} canEdit={canEdit} onClose={closeOpen} />}
    </div>
  )
}
