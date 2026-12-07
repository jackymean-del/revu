// The bhusku directory: an organization's students and staff, kept once on bhusku.com (on the
// bhusku server, beside the edU pack) and read by every bhusku app. revU reads only the fields the
// organization lets revU read. Bringing records in makes a file in revU's own import format, so
// the usual check (what will be added, updated, or cannot be imported) runs before anything changes.
import { createStructure, listStructure, listStudents, sessionToken, type Branch, type Level, type Section, type Staff, type Student, type Year } from '../api/client'

const DIR_URL = 'https://schedu-production.up.railway.app/api/v1/dir'
export const DIRECTORY_PAGE = 'https://bhusku.com/account?tab=data'

/** A problem reaching or reading the directory, worded for the person. */
export class DirectoryError extends Error {}

type DirSession = { id: string; name: string; startsOn: string; endsOn: string; current: boolean }
type DirLevel = { id: string; name: string; rank: number }
type DirSection = { id: string; sessionId: string; levelId: string; name: string }
type DirPerson = { id: string; fields: Record<string, string>; levelId: string; sectionId: string }
type Overview = {
  role: string
  org: { name: string }
  sessions?: DirSession[]
  currentSessionId?: string
  levels?: DirLevel[]
  sections?: DirSection[]
}

async function dir<T>(path: string, body?: unknown): Promise<T> {
  const token = await sessionToken()
  let res: Response
  try {
    const headers: Record<string, string> = token ? { Authorization: `Bearer ${token}` } : {}
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    res = await fetch(DIR_URL + path, { method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body) })
  } catch {
    throw new DirectoryError('Could not reach the bhusku directory. Try again.')
  }
  if (!res.ok) {
    let msg = ''
    try {
      msg = ((await res.json()) as { error?: string }).error ?? ''
    } catch {
      /* not JSON */
    }
    if (res.status === 401) throw new DirectoryError('Sign in again to reach the bhusku directory.')
    throw new DirectoryError(msg || 'The bhusku directory did not answer. Try again.')
  }
  return (await res.json()) as T
}

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9]/g, '')
const csv = (rows: string[][]) => '﻿' + rows.map((r) => r.map((v) => (/[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v)).join(',')).join('\n') + '\n'

/** What the directory holds for this person's organization. Members who manage nothing are refused. */
async function overview() {
  const o = await dir<Overview>('')
  if (o.role === 'member') throw new DirectoryError(`${o.org.name || 'Your organization'}'s directory is managed by its administrator. Ask them to make you a data manager.`)
  return o
}

/** The revU year for a directory session: the same name, or one covering its start; made if none. */
async function yearFor(orgId: string, s: DirSession): Promise<Year> {
  const years = await listStructure<Year>(orgId, 'years', {})
  const found = years.find((y) => norm(y.label) === norm(s.name)) ?? years.find((y) => y.startsOn <= s.startsOn && s.startsOn <= y.endsOn)
  if (found) return found
  return (await createStructure(orgId, 'years', { label: s.name, startsOn: s.startsOn, endsOn: s.endsOn })) as Year
}

/**
 * Students of the directory's current session as a revU class list. The classes and sections
 * they are in are made in revU first if missing, so every row can be placed.
 */
export async function directoryStudents(orgId: string): Promise<{ file: File; made: string[] }> {
  const o = await overview()
  const session = (o.sessions ?? []).find((s) => s.id === o.currentSessionId)
  const { people } = await dir<{ people: DirPerson[] }>(`/people?kind=student${session ? `&session=${session.id}` : ''}`)
  if (!people.length) throw new DirectoryError('The bhusku directory has no students yet. Add them on bhusku.com first.')

  const made: string[] = []
  const sectionName = new Map<string, string>() // directory section id -> "Level Section"
  if (session) {
    const used = new Set(people.map((p) => p.sectionId).filter(Boolean))
    const dirSections = (o.sections ?? []).filter((s) => s.sessionId === session.id && used.has(s.id))
    const dirLevels = new Map((o.levels ?? []).map((l) => [l.id, l]))
    if (dirSections.length) {
      const year = await yearFor(orgId, session)
      const [levels, allSections, branches] = await Promise.all([
        listStructure<Level>(orgId, 'levels', {}),
        listStructure<Section>(orgId, 'sections', {}),
        listStructure<Branch>(orgId, 'branches', {}),
      ])
      const sections = allSections.filter((s) => s.yearId === year.id)
      const levelId = new Map(levels.map((l) => [norm(l.name), l.id]))
      for (const ds of dirSections) {
        const dl = dirLevels.get(ds.levelId)
        if (!dl) continue
        let lid = levelId.get(norm(dl.name))
        if (!lid) {
          lid = ((await createStructure(orgId, 'levels', { name: dl.name, seq: dl.rank })) as Level).id
          levelId.set(norm(dl.name), lid)
          made.push(dl.name)
        }
        if (!sections.some((s) => s.levelId === lid && norm(s.name) === norm(ds.name))) {
          if (!branches[0]) throw new DirectoryError('Add a branch in Structure first, then bring the students in.')
          sections.push((await createStructure(orgId, 'sections', { branchId: branches[0].id, levelId: lid, yearId: year.id, name: ds.name })) as Section)
          made.push(`${dl.name} ${ds.name}`)
        }
        sectionName.set(ds.id, `${dl.name} ${ds.name}`)
      }
    }
  }

  const rows = [['Admission number', 'Name', 'Date of birth', 'Section', 'Roll number', 'Guardian name', 'Guardian relation', 'Guardian phone', 'Guardian email']]
  for (const p of people) {
    const f = p.fields
    if ((f.status || 'active') !== 'active') continue
    // revU takes one contact per row on import: the first guardian with a name.
    const g = f.guardian1_name ? '1' : f.guardian2_name ? '2' : ''
    rows.push([
      f.ref_no || '',
      f.full_name || '',
      f.dob || '',
      sectionName.get(p.sectionId) || '',
      f.roll_no || '',
      g ? f[`guardian${g}_name`] || '' : '',
      g ? f[`guardian${g}_relation`] || '' : '',
      g ? f[`guardian${g}_phone`] || '' : '',
      g ? f[`guardian${g}_email`] || '' : '',
    ])
  }
  return { file: new File([csv(rows)], 'bhusku directory.csv', { type: 'text/csv' }), made }
}

/** Staff from the directory as a revU staff list. */
export async function directoryStaff(): Promise<File> {
  await overview()
  const { people } = await dir<{ people: DirPerson[] }>('/people?kind=staff')
  const rows = [['Name', 'Designation', 'Employee number', 'Email', 'Phone']]
  for (const p of people) {
    const f = p.fields
    if ((f.status || 'active') !== 'active') continue
    rows.push([f.full_name || '', f.designation || '', f.ref_no || '', f.email || '', f.phone || ''])
  }
  if (rows.length === 1) throw new DirectoryError('The bhusku directory has no staff yet. Add them on bhusku.com first.')
  return new File([csv(rows)], 'bhusku directory staff.csv', { type: 'text/csv' })
}

// ── Sharing revU's records into the directory ────────────────────────────

export type ShareResult = { added: number; updated: number; skipped: number; problems: string[]; note: string }

type ImportAnswer = { added: number; updated: number; skipped: number; errors: { row: number; message: string }[] }

async function send(kind: 'student' | 'staff', rows: Record<string, string>[], extra: Record<string, unknown>): Promise<ShareResult> {
  const out: ShareResult = { added: 0, updated: 0, skipped: 0, problems: [], note: '' }
  for (let i = 0; i < rows.length; i += 1000) {
    const r = await dir<ImportAnswer>('/people/import', { kind, rows: rows.slice(i, i + 1000), source: 'revU', ...extra })
    out.added += r.added
    out.updated += r.updated
    out.skipped += r.skipped
    for (const e of r.errors) if (out.problems.length < 20) out.problems.push(`Row ${e.row + i}: ${e.message}`)
  }
  return out
}

const clean = (o: Record<string, string | undefined>) => Object.fromEntries(Object.entries(o).filter(([, v]) => v && v.trim() !== '')) as Record<string, string>

/** Every student in revU, a page of 200 at a time. */
async function allStudents(orgId: string): Promise<Student[]> {
  const students: Student[] = []
  let cursor = ''
  for (let page = 0; page < 200; page++) {
    const r = await listStudents(orgId, cursor ? { limit: '200', cursor } : { limit: '200' })
    students.push(...r.items)
    if (!r.nextCursor) break
    cursor = r.nextCursor
  }
  return students
}

/** Every student in revU, with their class and section in the current year, into the directory. */
export async function shareStudents(orgId: string): Promise<ShareResult> {
  const o = await overview()
  const students = await allStudents(orgId)
  if (!students.length) throw new DirectoryError('There are no students in revU to share yet.')
  const [years, levels, sections] = await Promise.all([
    listStructure<Year>(orgId, 'years', {}),
    listStructure<Level>(orgId, 'levels', {}),
    listStructure<Section>(orgId, 'sections', {}),
  ])
  const today = new Date().toISOString().slice(0, 10)
  const year = years.find((y) => y.startsOn <= today && today <= y.endsOn) ?? [...years].sort((a, b) => b.startsOn.localeCompare(a.startsOn))[0]
  // Places go into the directory session for the same year; none are sent if it has a different one.
  const sessions = o.sessions ?? []
  const match = year && (sessions.find((s) => norm(s.name) === norm(year.label)) ?? sessions.find((s) => s.startsOn <= year.startsOn && year.startsOn <= s.endsOn))
  const place = !!year && (!!match || sessions.length === 0)
  const levelName = new Map(levels.map((l) => [l.id, l.name]))
  const section = new Map(sections.map((s) => [s.id, s]))
  const rows = students
    .filter((s) => !s.removedAt)
    .map((s) => {
      const sec = place && s.placement?.yearId === year?.id ? section.get(s.placement.sectionId) : undefined
      return clean({
        ref_no: s.admissionNo,
        full_name: s.name,
        dob: s.dob,
        status: s.status,
        guardian1_name: s.guardianName,
        guardian1_phone: s.guardianName ? s.guardianPhone : undefined,
        level: sec ? levelName.get(sec.levelId) : undefined,
        section: sec?.name,
        roll_no: sec ? s.placement?.rollNo : undefined,
      })
    })
  const r = await send('student', rows, match ? { sessionId: match.id } : place && year ? { session: { name: year.label, startsOn: year.startsOn, endsOn: year.endsOn } } : {})
  if (!place && year) r.note = `Classes and sections were not shared: the directory has no session for ${year.label}. Add it on bhusku.com and share again.`
  return r
}

/** Every staff member in revU into the directory, matched by employee number, email, then name. */
export async function shareStaff(orgId: string): Promise<ShareResult> {
  await overview()
  const staff = (await listStructure<Staff>(orgId, 'staff', {})).filter((s) => !s.removedAt)
  if (!staff.length) throw new DirectoryError('There are no staff in revU to share yet.')
  const rows = staff.map((s) => clean({ ref_no: s.employeeNo, full_name: s.name, email: s.email, phone: s.phone, designation: s.designation }))
  return send('staff', rows, { matchBy: 'name' })
}

// ── What each side has ───────────────────────────────────────────────────

export type Comparison = { directory: number; app: number; notShared: number; notInApp: number; readable: boolean }

const CACHE_MS = 30 * 60 * 1000
const cacheKey = (orgId: string, kind: string) => `revu.dir.compare.${orgId}.${kind}`

/** Forget a comparison after bringing records in or sharing, so the notice is fresh. */
export const forgetComparison = (orgId: string, kind: string) => localStorage.removeItem(cacheKey(orgId, kind))

/**
 * How revU's records and the directory's differ, in counts: kept for half an hour so pages open
 * without waiting. null when there is no directory to compare with (or no right to it).
 */
export async function compare(orgId: string, kind: 'student' | 'staff', fresh = false): Promise<Comparison | null> {
  if (!fresh) {
    try {
      const c = JSON.parse(localStorage.getItem(cacheKey(orgId, kind)) || 'null') as { at: number; v: Comparison } | null
      if (c && Date.now() - c.at < CACHE_MS) return c.v
    } catch {
      /* ignore a bad cache */
    }
  }
  let body: { kind: string; refs?: string[]; names?: string[] }
  try {
    if (kind === 'student') {
      body = { kind, refs: (await allStudents(orgId)).filter((s) => !s.removedAt && s.status === 'active').map((s) => s.admissionNo) }
    } else {
      body = { kind, names: (await listStructure<Staff>(orgId, 'staff', {})).filter((s) => !s.removedAt).map((s) => s.name) }
    }
    const v = await dir<Comparison>('/compare', body)
    localStorage.setItem(cacheKey(orgId, kind), JSON.stringify({ at: Date.now(), v }))
    return v
  } catch {
    return null
  }
}
