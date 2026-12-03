import { useState } from 'react'
import { useNavigate, useSearch } from '@tanstack/react-router'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { downloadScholarTracker, getScholarTracker, listStructure, type Section, putScholarPrevious, putScholarSettings, type ScholarRow, type ScholarSettings, type ScholarTracker } from '../api/client'
import { ApiError } from '../api/problem'
import { Icon } from '../components/Icon'
import { Loading } from '../components/Loading'
import { useOrg } from '../lib/org-context'
import { filters, keep, ordered, signed, toneClass, toneOf, toneWord, type Filter, type Order, type Tone } from '../lib/scholar'
import { useT } from '../lib/terminology/terms-context'
import { useSectionNames } from './people/sections'

const select = 'rounded-lg border border-line bg-white px-2.5 py-1.5 text-sm'
const heroSelect = 'rounded-lg border-0 bg-white px-2.5 py-1.5 text-sm font-semibold text-ink shadow-card'
const heroButton = 'flex h-[34px] items-center gap-1.5 rounded-lg bg-white/15 px-3 text-sm font-semibold text-white ring-1 ring-white/25 hover:bg-white/25'
const empty = 'rounded-xl border border-line bg-white p-5 text-sm text-muted shadow-card'
const button = 'rounded-lg border border-line bg-white px-3 py-1.5 text-sm font-semibold text-brand hover:bg-mist disabled:opacity-50'
const primary = 'rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50'
const th = 'whitespace-nowrap px-2.5 py-2 text-left text-[11px] font-bold uppercase tracking-[0.06em] text-subtle'
const td = 'whitespace-nowrap px-2.5 py-2'

/** The year before, by its own name, such as 2025-26. */
const beforeOf = (d: ScholarTracker, year: string) => d.previousYear || `the ${year} before`

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1)

const pct = (n: number | undefined) => (n === undefined ? '' : `${n.toFixed(2).replace(/\.?0+$/, '')}%`)

/**
 * Star Scholars: every exam of the year beside last year's percentage,
 * who is a scholar, which of last year's scholars kept it, and who got full
 * marks. Worked out from marks; only last year's figures can be entered,
 * for students whose marks from that year are not in revU.
 */
export function Scholar() {
  const t = useT()
  const search = useSearch({ from: '/scholar' })
  const navigate = useNavigate({ from: '/scholar' })
  const { current, loading } = useOrg()
  const orgId = current?.id ?? ''
  const names = useSectionNames(orgId)
  // The same read the names use, to tell loading from having no sections.
  const structure = useQuery({ queryKey: ['structure', orgId, 'sections', {}], queryFn: ({ signal }) => listStructure<Section>(orgId, 'sections', {}, signal), enabled: !!orgId })
  const yearId = names.chosenYear
  const yearSections = names.sections.filter((s) => s.yearId === yearId)
  const levels = names.levels.filter((l) => yearSections.some((s) => s.levelId === l.id))
  const levelId = levels.some((l) => l.id === search.level) ? search.level! : (levels[0]?.id ?? '')
  const sections = yearSections.filter((s) => s.levelId === levelId).sort((a, b) => a.name.localeCompare(b.name))
  const sectionId = sections.some((s) => s.id === search.section) ? search.section! : ''
  const q = { yearId, levelId, sectionId }
  const tracker = useQuery({ queryKey: ['scholar', orgId, q], queryFn: ({ signal }) => getScholarTracker(orgId, q, signal), enabled: !!(orgId && yearId && levelId), placeholderData: keepPreviousData, retry: false })
  const [tab, setTab] = useState<'students' | 'toppers'>('students')
  const [note, setNote] = useState<{ text: string; error?: boolean } | null>(null)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [how, setHow] = useState(false)
  const go = (change: { level?: string; section?: string }) => void navigate({ search: { level: levelId, section: sectionId || undefined, ...change } })

  if (loading || (orgId && structure.isPending)) return <Loading page />
  if (!orgId) return <p className="mx-auto max-w-6xl px-4 py-10 text-muted">Sign in and choose your {t('org.institution', { lower: true })}.</p>
  const data = tracker.data
  const mark = data?.settings.threshold ?? 95

  return (
    <div className="revu-in mx-auto w-full max-w-7xl space-y-5 px-4 py-6 sm:px-6 lg:py-8">
      <header className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-brand-900 via-brand-800 to-brand-600 p-5 text-white shadow-lift sm:p-6">
        <Icon name="star" size={180} className="pointer-events-none absolute -right-8 -top-10 rotate-12 fill-white/5 text-white/10" />
        <div className="relative flex flex-wrap items-end gap-x-6 gap-y-4">
          <div className="min-w-0 flex-1">
            <p className="inline-flex items-center gap-1.5 rounded-full bg-gold/20 px-2.5 py-0.5 text-xs font-bold text-gold-100 ring-1 ring-gold/40">
              <Icon name="star" size={13} className="fill-gold text-gold" /> Star Scholars
            </p>
            <h1 className="mt-2 text-2xl font-extrabold sm:text-3xl">Who shines, who stays on top, who scores 100</h1>
            <p className="mt-1 text-sm text-white/75">
              Scholars at {mark}% or more, consistency against the {t('period.year', { lower: true })} before, and every perfect score, worked out from marks.{' '}
              <button type="button" className="font-semibold text-white underline decoration-white/40 underline-offset-2 hover:decoration-white" aria-expanded={how} onClick={() => setHow((x) => !x)}>
                {how ? 'Hide how it works' : 'How it works'}
              </button>
            </p>
          </div>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs font-semibold text-white/75">
              {t('group.level')}
              <select aria-label={t('group.level')} className={heroSelect} value={levelId} onChange={(e) => go({ level: e.target.value, section: undefined })}>
                {levels.map((l) => (
                  <option key={l.id} value={l.id}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-xs font-semibold text-white/75">
              {t('group.section')}
              <select aria-label={t('group.section')} className={heroSelect} value={sectionId} onChange={(e) => go({ section: e.target.value || undefined })}>
                <option value="">All {t('group.section', { count: 2, lower: true })}</option>
                {sections.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </label>
            {data && data.students.length > 0 && (
              <button
                type="button"
                className={heroButton}
                onClick={() => {
                  setNote(null)
                  downloadScholarTracker(orgId, q, `star-scholars-${data.level.replace(/\s+/g, '-')}.xlsx`).then(
                    () => setNote({ text: 'The workbook is downloaded.' }),
                    (e) => setNote({ text: e instanceof ApiError ? e.message : 'That did not download. Try again.', error: true }),
                  )
                }}
              >
                <Icon name="download" size={16} /> Excel
              </button>
            )}
            {data?.canEdit && (
              <button type="button" className={heroButton} aria-expanded={settingsOpen} onClick={() => setSettingsOpen((x) => !x)} title="Scholar mark and bands">
                <Icon name="sliders" size={16} label="Scholar mark and bands" />
              </button>
            )}
          </div>
        </div>
        {how && (
          <ul className="relative mt-4 grid gap-2 rounded-xl bg-white/10 p-3 text-sm text-white/90 ring-1 ring-white/15 sm:grid-cols-2">
            <li>
              <b>Scholar:</b> an average of {mark}% or more over the exams so far.
            </li>
            <li>
              <b>Consistent:</b> a scholar of the {t('period.year', { lower: true })} before whose average with every exam so far stays at {mark}%.
            </li>
            <li>
              <b>Perfect 100:</b> full marks in a {t('course.subject', { lower: true })}; every time means in the {t('period.year', { lower: true })} before and every exam since.
            </li>
            <li>
              <b>Eligible:</b> consistent, Perfect 100 every time, or both.
            </li>
          </ul>
        )}
      </header>

      {note && (
        <p role={note.error ? 'alert' : 'status'} className={`text-sm ${note.error ? 'font-semibold text-red-700' : 'text-muted'}`}>
          {note.text}
        </p>
      )}
      {settingsOpen && data && <SettingsPanel orgId={orgId} settings={data.settings} onDone={() => setSettingsOpen(false)} />}

      {!levelId ? (
        <p className={empty}>No {t('group.level', { count: 2, lower: true })} in this {t('period.year', { lower: true })} yet.</p>
      ) : tracker.error ? (
        <p role="alert" className={`${empty} font-semibold text-red-700`}>
          {tracker.error instanceof ApiError ? tracker.error.message : 'This did not load. Try again.'}
        </p>
      ) : !data ? (
        <Loading />
      ) : data.students.length === 0 ? (
        <p className={empty}>No {t('person.student', { count: 2, lower: true })} here yet.</p>
      ) : (
        <>
          <Glance data={data} />
          <div role="tablist" className="inline-flex gap-0.5 rounded-lg bg-white p-0.5 shadow-card ring-1 ring-line">
            {(
              [
                ['students', `Every ${t('person.student', { lower: true })}`, data.students.length],
                ['toppers', 'Perfect 100', data.toppers.length],
              ] as const
            ).map(([key, label, n]) => (
              <button
                key={key}
                type="button"
                role="tab"
                aria-selected={tab === key}
                className={`flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-semibold ${tab === key ? 'bg-brand text-white' : 'text-muted hover:text-ink'}`}
                onClick={() => setTab(key)}
              >
                {label}
                <span className={`rounded-full px-1.5 text-xs tabular-nums ${tab === key ? 'bg-white/20' : 'bg-canvas'}`}>{n}</span>
              </button>
            ))}
          </div>
          {tab === 'students' ? <Students orgId={orgId} data={data} all={!sectionId} /> : <Toppers data={data} all={!sectionId} />}
        </>
      )}
    </div>
  )
}

/** The counts: four figures as of the latest exam, then exam by exam. */
function Glance({ data }: { data: ScholarTracker }) {
  const t = useT()
  const before = beforeOf(data, t('period.year', { lower: true }))
  const latest = [...data.glance].reverse().find((g) => g.exam)
  const tiles = latest
    ? [
        { label: 'Scholars', value: latest.scholars, hint: `${data.settings.threshold}% or more in ${latest.label}`, chip: 'bg-gold-100 text-gold-600', icon: 'star' as const },
        { label: 'Consistent', value: latest.consistent, hint: `Scholars of ${before} still at the mark`, chip: 'bg-emerald-50 text-emerald-700', icon: 'trend' as const },
        { label: 'Perfect 100 every time', value: latest.perfect, hint: `In ${before} and every exam since`, chip: 'bg-violet-50 text-violet-700', icon: 'check' as const },
        { label: 'Eligible', value: latest.eligible, hint: 'Consistent, Perfect 100 or both', chip: 'bg-mist text-brand', icon: 'up' as const },
      ]
    : []
  return (
    <section aria-label="At a glance" className="grid gap-4 lg:grid-cols-5">
      {tiles.length > 0 && (
        <div className="grid grid-cols-2 gap-3 lg:col-span-2">
          {tiles.map((x) => (
            <div key={x.label} className="rounded-xl border border-line bg-white p-4 shadow-card">
              <div className="flex items-center justify-between gap-2">
                <p className="text-xs font-semibold text-muted">{x.label}</p>
                <span className={`grid size-7 place-items-center rounded-lg ${x.chip}`}>
                  <Icon name={x.icon} size={15} className={x.icon === 'star' ? 'fill-gold text-gold' : ''} />
                </span>
              </div>
              <p className="mt-2 text-3xl font-extrabold tracking-[-0.02em] tabular-nums">{x.value}</p>
              <p className="mt-0.5 text-xs text-subtle">{x.hint}</p>
            </div>
          ))}
        </div>
      )}
      <div className={`overflow-hidden rounded-xl border border-line bg-white shadow-card ${tiles.length ? 'lg:col-span-3' : 'lg:col-span-5'}`}>
        <p className="border-b border-line px-4 py-2.5 text-sm font-bold">Exam by exam</p>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line">
                <th className={`${th} pl-4`}>
                  <span className="sr-only">Exam</span>
                </th>
                <th className={th}>Scholars</th>
                <th className={th}>Consistent</th>
                <th className={th}>Perfect 100</th>
                <th className={th}>Both</th>
                <th className={th}>Eligible</th>
              </tr>
            </thead>
            <tbody>
              {data.glance.map((g) => (
                <tr key={g.label} className="border-b border-line/60 last:border-0 hover:bg-canvas/60">
                  <th scope="row" className={`${td} pl-4 text-left font-semibold ${g.exam ? '' : 'text-muted'}`}>
                    {g.exam ? g.label : cap(before)}
                  </th>
                  <td className={td}>
                    <Count n={g.scholars} />
                  </td>
                  <td className={td}>{g.exam ? <Count n={g.consistent} /> : ''}</td>
                  <td className={td}>
                    <Count n={g.perfect} />
                  </td>
                  <td className={td}>{g.exam ? <Count n={g.both} /> : ''}</td>
                  <td className={td}>{g.exam ? <Count n={g.eligible} strong /> : ''}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  )
}

/** A count, quiet when it is nothing. */
function Count({ n, strong }: { n: number; strong?: boolean }) {
  return <span className={`tabular-nums ${n === 0 ? 'text-slate-400' : strong ? 'font-extrabold text-brand' : 'font-semibold'}`}>{n}</span>
}

const badge: Record<string, string> = {
  Consistent: 'bg-emerald-50 text-emerald-700',
  'Not retained': 'bg-rose-50 text-rose-700',
  'No data': 'bg-slate-100 text-slate-600',
}

function Students({ orgId, data, all }: { orgId: string; data: ScholarTracker; all: boolean }) {
  const t = useT()
  const [filter, setFilter] = useState<Filter>('all')
  const [order, setOrder] = useState<Order>('roll')
  const [find, setFind] = useState('')
  const [editing, setEditing] = useState(false)
  const mark = data.settings.threshold
  const needle = find.trim().toLowerCase()
  const rows = ordered(
    data.students.filter((r) => keep(r, filter) && (!needle || r.name.toLowerCase().includes(needle) || (r.rollNo ?? '') === needle || (r.admissionNo ?? '').toLowerCase() === needle)),
    order,
  )
  const counts = Object.fromEntries(filters.map((f) => [f.key, data.students.filter((r) => keep(r, f.key)).length]))
  const missing = data.students.filter((r) => r.previous === undefined).length
  const before = beforeOf(data, t('period.year', { lower: true }))

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        {filters.map((f) => (
          <button
            key={f.key}
            type="button"
            aria-pressed={filter === f.key}
            className={`rounded-full border px-3 py-1 text-xs font-semibold ${filter === f.key ? 'border-brand bg-brand text-white' : 'border-line bg-white text-ink hover:bg-mist'}`}
            onClick={() => setFilter(f.key)}
          >
            {f.label} <span className="tabular-nums opacity-75">{counts[f.key]}</span>
          </button>
        ))}
        <span className="flex-1" />
        <input aria-label="Find by name or number" placeholder="Find by name or number" className={`${select} w-48`} value={find} onChange={(e) => setFind(e.target.value)} />
        <select aria-label="Order" className={select} value={order} onChange={(e) => setOrder(e.target.value as Order)}>
          <option value="roll">{t('person.roll_no')} order</option>
          <option value="average">Highest average first</option>
          <option value="change">Most improved first</option>
        </select>
      </div>
      <Legend mark={mark} />
      {data.canEdit && (
        <div className="flex flex-wrap items-center gap-2 text-sm">
          {missing > 0 && !editing && (
            <span className="text-muted">
              {missing} {missing === 1 ? 'has' : 'have'} no figure from {before} in revU.
            </span>
          )}
          <button type="button" className={button} onClick={() => setEditing((x) => !x)}>
            {editing ? `Close ${before}` : `Enter figures for ${before}`}
          </button>
        </div>
      )}
      {editing ? (
        <PreviousEditor orgId={orgId} data={data} rows={rows} onDone={() => setEditing(false)} />
      ) : (
        <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-card">
          <table className="w-full text-sm">
            <thead className="border-b border-line bg-slate-50">
              <tr>
                <th className={th}>{t('person.roll_no')}</th>
                <th className={`${th} sticky left-0 bg-slate-50`}>{t('person.student')}</th>
                {all && <th className={th}>{t('group.section')}</th>}
                <th className={th}>{cap(before)}</th>
                {data.exams.map((e) => (
                  <th key={e.name} className={th}>
                    {e.name}
                    {!e.held && <span className="block font-normal">not held yet</span>}
                  </th>
                ))}
                <th className={th}>Average</th>
                <th className={th}>Change</th>
                <th className={th}>Scholar</th>
                <th className={th}>Consistent</th>
                <th className={th}>Eligible</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <Line key={r.studentId} r={r} data={data} all={all} />
              ))}
              {rows.length === 0 && (
                <tr>
                  <td colSpan={9 + data.exams.length} className="px-3 py-4 text-center text-muted">
                    No one here on this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}

function Line({ r, data, all }: { r: ScholarRow; data: ScholarTracker; all: boolean }) {
  const mark = data.settings.threshold
  return (
    <tr className="border-b border-line/60 last:border-0 hover:bg-canvas/60">
      <td className={`${td} tabular-nums text-muted`}>{r.rollNo}</td>
      <td className={`${td} sticky left-0 bg-white font-semibold ${r.starred ? 'text-emerald-700' : ''}`} title={r.starred ? `${mark}% or more in some exam` : undefined}>
        {r.name}
        {r.starred && <span aria-label={`${mark}% or more in some exam`}> ★</span>}
      </td>
      {all && <td className={`${td} text-muted`}>{r.section}</td>}
      <td className={td}>
        <span className={`rounded px-1.5 py-0.5 tabular-nums ${r.previous !== undefined && r.previous >= mark ? toneClass.scholar : ''}`}>{pct(r.previous) || <span className="text-muted">none</span>}</span>
        {r.previousFrom === 'entered' && <span className="ml-1 text-xs text-muted" title="Entered by hand, not from revU's marks">entered</span>}
        <Perfect subjects={r.previousPerfect} />
      </td>
      {r.exams.map((e, i) => {
        const tone = toneOf(e.pct, r.previous, mark)
        return (
          <td key={data.exams[i].name} className={td}>
            {e.pct === undefined ? (
              <span className="text-muted">{data.exams[i].held ? 'no marks' : ''}</span>
            ) : (
              <span className={`rounded px-1.5 py-0.5 tabular-nums ${toneClass[tone]}`} title={tone === 'none' ? undefined : toneWord[tone](mark)}>
                {pct(e.pct)}
              </span>
            )}
            {e.grade && <span className="ml-1 text-xs font-bold text-brand">{e.grade}</span>}
            <Perfect subjects={e.perfect} />
          </td>
        )
      })}
      <td className={`${td} font-semibold tabular-nums`}>
        <span className={`rounded px-1.5 py-0.5 ${r.scholar ? toneClass.scholar : ''}`}>{pct(r.average)}</span>
      </td>
      <td className={`${td} tabular-nums ${r.change === undefined ? '' : r.change > 0 ? 'text-emerald-700' : r.change < 0 ? 'text-rose-700' : 'text-muted'}`} title={r.trend}>
        {r.change === undefined ? '' : `${r.change > 0 ? '▲' : r.change < 0 ? '▼' : '='} ${signed(r.change)}`}
      </td>
      <td className={td}>{r.average === undefined ? '' : r.scholar ? <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-xs font-semibold text-emerald-700">Scholar</span> : <span className="text-xs text-muted">Not yet</span>}</td>
      <td className={td}>{r.consistent && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge[r.consistent] ?? ''}`}>{r.consistent}</span>}</td>
      <td className={`${td} text-xs font-semibold`}>{r.eligible}</td>
    </tr>
  )
}

function Perfect({ subjects }: { subjects: string[] }) {
  if (subjects.length === 0) return null
  return (
    <span className="ml-1 rounded bg-violet-50 px-1 text-xs font-semibold text-violet-700" title={`Perfect 100: ${subjects.join(', ')}`}>
      100 × {subjects.length}
    </span>
  )
}

function Legend({ mark }: { mark: number }) {
  return (
    <p className="flex flex-wrap items-center gap-2 text-xs text-muted">
      {(['scholar', 'above', 'near', 'below'] as Exclude<Tone, 'none'>[]).map((k) => (
        <span key={k} className="flex items-center gap-1">
          <span className={`inline-block h-3 w-3 rounded ${toneClass[k]}`} /> {toneWord[k](mark)}
        </span>
      ))}
      <span className="flex items-center gap-1">
        <span className="rounded bg-violet-50 px-1 font-semibold text-violet-700">100 × n</span> Perfect 100 in n
      </span>
      <span>★ {mark}% or more in some exam</span>
    </p>
  )
}

/** Last year's figures for those whose marks from that year are not in revU. */
function PreviousEditor({ orgId, data, rows, onDone }: { orgId: string; data: ScholarTracker; rows: ScholarRow[]; onDone: () => void }) {
  const t = useT()
  const qc = useQueryClient()
  const before = beforeOf(data, t('period.year', { lower: true }))
  const start = (r: ScholarRow) => ({ pct: r.previous === undefined ? '' : String(r.previous), perfect: r.previousPerfect.join(', ') })
  const [draft, setDraft] = useState<Record<string, { pct: string; perfect: string }>>({})
  const value = (r: ScholarRow) => draft[r.studentId] ?? start(r)
  const changed = Object.entries(draft).filter(([id, v]) => {
    const r = data.students.find((x) => x.studentId === id)
    return r && (v.pct !== start(r).pct || v.perfect !== start(r).perfect)
  })
  const invalid = changed.some(([, v]) => v.pct.trim() !== '' && !(Number(v.pct) >= 0 && Number(v.pct) <= 100))
  const save = useMutation({
    mutationFn: () =>
      putScholarPrevious(orgId, {
        yearId: data.yearId,
        entries: changed.map(([studentId, v]) => ({
          studentId,
          pct: v.pct.trim() === '' ? null : Math.round(Number(v.pct) * 100) / 100,
          perfect: v.perfect.split(',').map((s) => s.trim()).filter(Boolean),
        })),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['scholar', orgId] })
      onDone()
    },
  })
  return (
    <div className="space-y-2">
      <p className="text-sm text-muted">
        For {t('person.student', { count: 2, lower: true })} whose marks from {before} are not in revU. What you enter here is used in place of revU's own
        figure; clear it to go back to revU's.
      </p>
      <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-card">
        <table className="w-full text-sm">
          <thead className="border-b border-line bg-slate-50">
            <tr>
              <th className={th}>{t('person.roll_no')}</th>
              <th className={th}>{t('person.student')}</th>
              <th className={th}>{cap(before)} %</th>
              <th className={th}>Perfect 100 in {before}, with commas</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const v = value(r)
              const set = (patch: Partial<typeof v>) => setDraft((d) => ({ ...d, [r.studentId]: { ...v, ...patch } }))
              return (
                <tr key={r.studentId} className="border-b border-line/60 last:border-0">
                  <td className={`${td} text-muted`}>{r.rollNo}</td>
                  <td className={`${td} font-semibold`}>
                    {r.name}
                    {r.previousFrom === 'revu' && <span className="ml-1 text-xs font-normal text-muted">from revU</span>}
                  </td>
                  <td className={td}>
                    <input aria-label={`${r.name} ${before} %`} inputMode="decimal" className={`${select} w-24`} value={v.pct} onChange={(e) => set({ pct: e.target.value })} />
                  </td>
                  <td className={td}>
                    <input aria-label={`${r.name} perfect 100 in ${before}`} className={`${select} w-72`} value={v.perfect} onChange={(e) => set({ perfect: e.target.value })} />
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {save.error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {save.error instanceof ApiError ? save.error.message : 'That did not save.'}
        </p>
      )}
      {invalid && <p className="text-sm font-semibold text-red-700">A percentage is from 0 to 100.</p>}
      <div className="flex gap-2">
        <button type="button" className={primary} disabled={save.isPending || changed.length === 0 || invalid} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving' : changed.length ? `Save ${changed.length}` : 'Save'}
        </button>
        <button type="button" className={button} onClick={onDone}>
          Cancel
        </button>
      </div>
    </div>
  )
}

/** The scholar mark and the bands; administrators only. */
function SettingsPanel({ orgId, settings, onDone }: { orgId: string; settings: ScholarSettings; onDone: () => void }) {
  const qc = useQueryClient()
  const [mark, setMark] = useState(String(settings.threshold))
  const [grades, setGrades] = useState(() => [...settings.grades].reverse().map((g) => ({ name: g.name, min: String(g.min) })))
  const save = useMutation({
    mutationFn: () =>
      putScholarSettings(orgId, {
        threshold: Number(mark),
        grades: [...grades].reverse().map((g) => ({ name: g.name.trim(), min: Number(g.min) })),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: ['scholar', orgId] })
      onDone()
    },
  })
  return (
    <section aria-label="Scholar mark and bands" className="space-y-3 rounded-xl border border-line bg-white p-4">
      <label className="flex items-center gap-2 text-sm font-semibold">
        A scholar averages at least
        <input aria-label="Scholar mark" inputMode="decimal" className={`${select} w-20`} value={mark} onChange={(e) => setMark(e.target.value)} />%
      </label>
      <div className="space-y-1.5">
        <p className="text-sm font-semibold">Bands, highest first; the lowest starts at 0%</p>
        {grades.map((g, i) => (
          <div key={i} className="flex items-center gap-2 text-sm">
            <input aria-label={`Band ${i + 1} name`} className={`${select} w-20`} value={g.name} maxLength={12} onChange={(e) => setGrades((x) => x.map((y, j) => (j === i ? { ...y, name: e.target.value } : y)))} />
            from
            <input aria-label={`Band ${i + 1} starts at`} inputMode="decimal" className={`${select} w-20`} value={g.min} onChange={(e) => setGrades((x) => x.map((y, j) => (j === i ? { ...y, min: e.target.value } : y)))} />%
            {grades.length > 2 && (
              <button type="button" className="text-xs text-muted hover:text-red-700" onClick={() => setGrades((x) => x.filter((_, j) => j !== i))}>
                Remove
              </button>
            )}
          </div>
        ))}
        {grades.length < 10 && (
          <button type="button" className="text-sm font-semibold text-brand" onClick={() => setGrades((x) => [{ name: '', min: '' }, ...x])}>
            + Add a band
          </button>
        )}
      </div>
      {save.error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {save.error instanceof ApiError ? save.error.message : 'That did not save.'}
        </p>
      )}
      <div className="flex gap-2">
        <button type="button" className={primary} disabled={save.isPending} onClick={() => save.mutate()}>
          {save.isPending ? 'Saving' : 'Save'}
        </button>
        <button type="button" className={button} onClick={onDone}>
          Cancel
        </button>
      </div>
    </section>
  )
}

/** Everyone with full marks somewhere, and where. */
function Toppers({ data, all }: { data: ScholarTracker; all: boolean }) {
  const t = useT()
  const before = beforeOf(data, t('period.year', { lower: true }))
  if (data.toppers.length === 0) return <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">No full marks yet.</p>
  return (
    <div className="overflow-x-auto rounded-xl border border-line bg-white shadow-card">
      <table className="w-full text-sm">
        <thead className="border-b border-line bg-slate-50">
          <tr>
            <th className={th}>{t('person.roll_no')}</th>
            <th className={th}>{t('person.student')}</th>
            {all && <th className={th}>{t('group.section')}</th>}
            <th className={th}>{cap(before)}</th>
            {data.exams.map((e) => (
              <th key={e.name} className={th}>
                {e.name}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {data.toppers.map((x) => (
            <tr key={x.studentId} className="border-b border-line/60 align-top last:border-0">
              <td className={`${td} text-muted`}>{x.rollNo}</td>
              <td className={`${td} font-semibold`}>{x.name}</td>
              {all && <td className={`${td} text-muted`}>{x.section}</td>}
              <td className="px-2 py-1.5 text-sm">{x.previous.join(', ')}</td>
              {x.exams.map((e, i) => (
                <td key={data.exams[i].name} className="px-2 py-1.5 text-sm">
                  {e.join(', ')}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
