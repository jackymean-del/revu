// The bhusku directory: an organization's students and staff, kept once on bhusku.com (on the
// bhusku server, beside the edU pack) and read by every bhusku app. revU reads only the fields the
// organization lets revU read. Bringing records in makes a file in revU's own import format, so
// the usual check (what will be added, updated, or cannot be imported) runs before anything changes.
import { createStructure, listStructure, sessionToken, type Branch, type Level, type Section, type Year } from '../api/client'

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

async function dir<T>(path: string): Promise<T> {
  const token = await sessionToken()
  let res: Response
  try {
    res = await fetch(DIR_URL + path, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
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
