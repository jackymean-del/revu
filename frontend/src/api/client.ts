import type { components } from './schema.gen'
import { toApiError } from './problem'

export type Health = components['schemas']['Health']
export type Me = components['schemas']['Me']
export type MyOrg = components['schemas']['MyOrg']
export type TerminologyDoc = components['schemas']['Terminology']

/** Base URL of the API. Empty in development, where Vite proxies /api and /v1. */
const BASE = import.meta.env.VITE_API_URL ?? ''

/** Supplies the signed-in session token; set by the sign-in provider. */
let tokenGetter: (() => Promise<string | null>) | null = null
export const setTokenGetter = (get: (() => Promise<string | null>) | null) => {
  tokenGetter = get
}
/** The signed-in session token, for calls to other bhusku servers. */
export const sessionToken = () => (tokenGetter ? tokenGetter() : Promise.resolve(null))

/**
 * The role an administrator is previewing, sent with every call inside the
 * institution. The server narrows the request to that role and refuses any
 * change, so the preview shows exactly what the role would see.
 */
let previewRole: string | null = null
export const setPreviewRole = (role: string | null) => {
  previewRole = role
}

type Options = { signal?: AbortSignal; orgId?: string; method?: string; body?: unknown; form?: FormData }

/** Calls the API; a non-2xx answer throws an ApiError. */
async function call<T>(path: string, { signal, orgId, method = 'GET', body, form }: Options = {}): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' }
  const token = tokenGetter ? await tokenGetter() : null
  if (token) headers.Authorization = `Bearer ${token}`
  if (orgId) headers['X-Org-Id'] = orgId
  if (orgId && previewRole) headers['X-View-As'] = previewRole
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  const res = await fetch(BASE + path, { signal, method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) })
  if (!res.ok) throw await toApiError(res)
  if (res.status === 204) return undefined as T
  return (await res.json()) as T
}

export const getHealth = (signal?: AbortSignal) => call<Health>('/api/health', { signal })

export const getMe = (signal?: AbortSignal) => call<Me>('/v1/me', { signal })

export const getTerminology = (orgId: string, signal?: AbortSignal) => call<TerminologyDoc>('/v1/terminology', { orgId, signal })

export const putTerminology = (orgId: string, body: TerminologyDoc) =>
  call<TerminologyDoc>('/v1/terminology', { orgId, method: 'PUT', body })

export type Branch = components['schemas']['Branch']
export type Year = components['schemas']['Year']
export type Level = components['schemas']['Level']
export type Section = components['schemas']['Section']
export type Subject = components['schemas']['Subject']
export type LevelSubject = components['schemas']['LevelSubject']
export type TeachingAssignment = components['schemas']['TeachingAssignment']
export type Staff = components['schemas']['Staff']
export type Student = components['schemas']['Student']
export type StudentPage = components['schemas']['StudentPage']
export type ImportPreview = components['schemas']['ImportPreview']
export type ImportJob = components['schemas']['ImportJob']
export type PromotionPreview = components['schemas']['PromotionPreview']

/** Records with the shared operations: list, create, change, remove, restore (memberships: no restore). */
export type StructurePath =
  | 'branches'
  | 'years'
  | 'periods'
  | 'levels'
  | 'sections'
  | 'subjects'
  | 'level-subjects'
  | 'teaching-assignments'
  | 'staff'
  | 'guardians'
  | 'enrolments'
  | 'memberships'
  | 'students'
  | 'subject-groups'
  | 'subject-group-options'

export const listStructure = <T>(orgId: string, path: StructurePath, params: Record<string, string>, signal?: AbortSignal) =>
  call<T[]>(`/v1/${path}?${new URLSearchParams(params)}`, { orgId, signal })

export const createStructure = (orgId: string, path: StructurePath, body: unknown) => call<unknown>(`/v1/${path}`, { orgId, method: 'POST', body })

export const updateStructure = (orgId: string, path: StructurePath, id: string, body: unknown) =>
  call<unknown>(`/v1/${path}/${id}`, { orgId, method: 'PUT', body })

export const removeStructure = (orgId: string, path: StructurePath, id: string) => call<void>(`/v1/${path}/${id}`, { orgId, method: 'DELETE' })

export const restoreStructure = (orgId: string, path: StructurePath, id: string) =>
  call<unknown>(`/v1/${path}/${id}/restore`, { orgId, method: 'POST' })

export type FamilyAccount = components['schemas']['FamilyAccount']
export const listFamilyAccounts = (orgId: string, sectionId: string, signal?: AbortSignal) => call<FamilyAccount[]>(`/v1/family-accounts?${new URLSearchParams(sectionId ? { sectionId } : {})}`, { orgId, signal })
export const issueFamilyAccounts = (orgId: string, body: { sectionId?: string; studentIds?: string[]; reset?: boolean }) =>
  call<components['schemas']['FamilyIssued']>('/v1/family-accounts/issue', { orgId, method: 'POST', body })
export const listFamilyMessages = (orgId: string, signal?: AbortSignal) => call<components['schemas']['FamilyOutbox']>('/v1/family-messages', { orgId, signal })
export const sendFamilyMessages = (orgId: string) => call<{ sent: number; failed: number }>('/v1/family-messages/send', { orgId, method: 'POST' })
export const handFamilyMessages = (orgId: string) => call<{ handed: number }>('/v1/family-messages/handed', { orgId, method: 'POST', body: {} })
export type StudentField = components['schemas']['StudentField']
export type StudentFieldSettings = components['schemas']['StudentFieldSettings']
export const getStudentFields = (orgId: string, signal?: AbortSignal) => call<StudentFieldSettings>('/v1/student-fields', { orgId, signal })
export const putStudentFields = (orgId: string, body: StudentFieldSettings) => call<StudentFieldSettings>('/v1/student-fields', { orgId, method: 'PUT', body })
export const listStudents = (orgId: string, params: Record<string, string>, signal?: AbortSignal) =>
  call<StudentPage>(`/v1/students?${new URLSearchParams(params)}`, { orgId, signal })
export const bulkStudents = (orgId: string, body: components['schemas']['StudentBulk']) => call<{ changed: number }>('/v1/students/bulk', { orgId, method: 'POST', body })
export const bulkStaff = (orgId: string, body: components['schemas']['StaffBulk']) => call<components['schemas']['Changed']>('/v1/staff/bulk', { orgId, method: 'POST', body })
export const listStaffFacts = (orgId: string, signal?: AbortSignal) => call<components['schemas']['StaffFact'][]>('/v1/staff/facts', { orgId, signal })
export type StaffImport = components['schemas']['StaffImport']
/** Checks a staff list, or with apply writes it. */
export async function importStaff(orgId: string, file: File, apply: boolean): Promise<StaffImport> {
  const form = new FormData()
  form.append('file', file)
  if (apply) form.append('apply', 'true')
  return call<StaffImport>('/v1/staff/import', { orgId, method: 'POST', form })
}
export const putRollNumbers = (orgId: string, body: components['schemas']['RollNumbers']) => call<{ changed: number }>('/v1/students/roll-numbers', { orgId, method: 'PUT', body })

/** Checks a class list; nothing changes until the import is applied. */
export async function previewImport(orgId: string, file: File, sectionId: string): Promise<ImportPreview> {
  const form = new FormData()
  form.append('file', file)
  if (sectionId) form.append('sectionId', sectionId)
  return call<ImportPreview>('/v1/students/import', { orgId, method: 'POST', form })
}

export const applyImport = (orgId: string, id: string) => call<ImportJob>(`/v1/import-jobs/${id}/apply`, { orgId, method: 'POST' })

export const listImportJobs = (orgId: string, signal?: AbortSignal) => call<ImportJob[]>('/v1/import-jobs', { orgId, signal })

export const previewPromotion = (orgId: string, fromYearId: string, toYearId: string) =>
  call<PromotionPreview>('/v1/enrolments/promote', { orgId, method: 'POST', body: { fromYearId, toYearId } })

/** Downloads a file the API serves to signed-in people, under the given name. */
export async function download(orgId: string, path: string, filename: string) {
  const headers: Record<string, string> = { 'X-Org-Id': orgId }
  if (previewRole) headers['X-View-As'] = previewRole
  const token = tokenGetter ? await tokenGetter() : null
  if (token) headers.Authorization = `Bearer ${token}`
  const res = await fetch(BASE + path, { headers })
  if (!res.ok) throw await toApiError(res)
  saveBlob(await res.blob(), filename)
}

/** Hands a file made in the browser to the person, for example a template. */
export function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  setTimeout(() => URL.revokeObjectURL(url), 1000)
}

export type AuditPage = components['schemas']['AuditPage']
export type AuditFacets = components['schemas']['AuditFacets']

export const listAudit = (orgId: string, params: Record<string, string>, signal?: AbortSignal) =>
  call<AuditPage>(`/v1/audit?${new URLSearchParams(params)}`, { orgId, signal })

export const auditFacets = (orgId: string, signal?: AbortSignal) => call<AuditFacets>('/v1/audit/facets', { orgId, signal })

export type SetupStatus = components['schemas']['SetupStatus']
export type Invitation = components['schemas']['Invitation']
export type InvitationInput = components['schemas']['InvitationInput']

export const getSetup = (orgId: string, signal?: AbortSignal) => call<SetupStatus>('/v1/setup', { orgId, signal })

export const completeSetup = (orgId: string) => call<SetupStatus>('/v1/setup/complete', { orgId, method: 'POST' })

export const listInvitations = (orgId: string, signal?: AbortSignal) => call<Invitation[]>('/v1/invitations', { orgId, signal })

export const createInvitation = (orgId: string, body: InvitationInput) => call<Invitation>('/v1/invitations', { orgId, method: 'POST', body })

export const revokeInvitation = (orgId: string, id: string) => call<void>(`/v1/invitations/${id}`, { orgId, method: 'DELETE' })

export type Dashboard = components['schemas']['Dashboard']
export type Tile = components['schemas']['Tile']
export type DashboardList = components['schemas']['DashboardList']

export const getDashboard = (orgId: string, signal?: AbortSignal) => call<Dashboard>('/v1/dashboard', { orgId, signal })

export const getDashboardList = (orgId: string, key: string, signal?: AbortSignal) =>
  call<DashboardList>(`/v1/dashboard/${encodeURIComponent(key)}`, { orgId, signal })

export type SubjectGroup = components['schemas']['SubjectGroup']
export type SubjectChoice = components['schemas']['SubjectChoice']
export type ChoiceResult = components['schemas']['ChoiceResult']
export type ChoiceImportReport = components['schemas']['ChoiceImportReport']
export type ChoiceCompleteness = components['schemas']['ChoiceCompleteness']

export const listSubjectChoices = (orgId: string, sectionId: string, on: string, signal?: AbortSignal) =>
  call<SubjectChoice[]>(`/v1/subject-choices?${new URLSearchParams({ sectionId, ...(on ? { on } : {}) })}`, { orgId, signal })

export const getChoiceCompleteness = (orgId: string, sectionId: string, on: string, signal?: AbortSignal) =>
  call<ChoiceCompleteness>(`/v1/sections/${sectionId}/choice-completeness?${new URLSearchParams(on ? { on } : {})}`, { orgId, signal })

export const assignSubjectChoices = (orgId: string, body: components['schemas']['SubjectChoiceInput']) =>
  call<ChoiceResult>('/v1/subject-choices', { orgId, method: 'POST', body })

export const endSubjectChoice = (orgId: string, id: string, on: string) =>
  call<void>(`/v1/subject-choices/${id}?${new URLSearchParams(on ? { on } : {})}`, { orgId, method: 'DELETE' })

export type ChoiceOverview = components['schemas']['ChoiceOverview']
export const getChoiceOverview = (orgId: string, yearId: string, signal?: AbortSignal) =>
  call<ChoiceOverview>(`/v1/subject-choices/overview?${new URLSearchParams({ yearId })}`, { orgId, signal })
export const copySubjectChoices = (orgId: string, sectionId: string) => call<ChoiceResult>('/v1/subject-choices/copy', { orgId, method: 'POST', body: { sectionId } })

/** Reads choices from a file; nothing changes unless apply is true. */
export async function importSubjectChoices(orgId: string, file: File, apply: boolean): Promise<ChoiceImportReport> {
  const form = new FormData()
  form.append('file', file)
  if (apply) form.append('apply', 'true')
  return call<ChoiceImportReport>('/v1/subject-choices/import', { orgId, method: 'POST', form })
}

export type Assessment = components['schemas']['Assessment']
export type MarksGridData = components['schemas']['MarksGrid']
export type GridCellData = components['schemas']['GridCell']
export type EvidenceOp = components['schemas']['EvidenceOp']
export type OpResult = components['schemas']['OpResult']
export type BulkInput = components['schemas']['BulkInput']
export type BulkResult = components['schemas']['BulkResult']
export type BulkWrite = components['schemas']['BulkWrite']
export type UndoResult = components['schemas']['UndoResult']
export type Layout = components['schemas']['Layout']
export type LayoutInput = components['schemas']['LayoutInput']
export type TableText = components['schemas']['TableText']
export type ParticipationInput = components['schemas']['ParticipationInput']
export type Period = components['schemas']['Period']
export const orderPeriods = (orgId: string, yearId: string, ids: string[]) => call<Period[]>('/v1/periods/order', { orgId, method: 'PUT', body: { yearId, ids } })

export const listAssessments = (orgId: string, params: Record<string, string>, signal?: AbortSignal) =>
  call<Assessment[]>(`/v1/assessments?${new URLSearchParams(params)}`, { orgId, signal })

export const removeAssessment = (orgId: string, id: string) => call<void>(`/v1/assessments/${id}`, { orgId, method: 'DELETE' })
export type Exam = components['schemas']['Exam']
export type ExamInput = components['schemas']['ExamInput']
export type SchedulePaper = components['schemas']['SchedulePaper']
export type SchedulePaperInput = components['schemas']['SchedulePaperInput']
export const listExams = (orgId: string, signal?: AbortSignal) => call<Exam[]>('/v1/exams', { orgId, signal })
export const createExam = (orgId: string, body: ExamInput) => call<Exam>('/v1/exams', { orgId, method: 'POST', body })
export const updateExam = (orgId: string, id: string, body: ExamInput) => call<Exam>(`/v1/exams/${id}`, { orgId, method: 'PUT', body })
export const removeExam = (orgId: string, id: string) => call<void>(`/v1/exams/${id}`, { orgId, method: 'DELETE' })
export const getExamSchedule = (orgId: string, id: string, signal?: AbortSignal) => call<SchedulePaper[]>(`/v1/exams/${id}/schedule`, { orgId, signal })
export const putExamSchedule = (orgId: string, id: string, papers: SchedulePaperInput[]) =>
  call<SchedulePaper[]>(`/v1/exams/${id}/schedule`, { orgId, method: 'PUT', body: { papers } })
export const publishExam = (orgId: string, id: string) => call<components['schemas']['Changed']>(`/v1/exams/${id}/publish`, { orgId, method: 'POST' })
export const publishAssessment = (orgId: string, id: string) => call<components['schemas']['Changed']>(`/v1/assessments/${id}/publish`, { orgId, method: 'POST' })

export type ExamFocus = components['schemas']['ExamFocus']
export const getExamFocus = (orgId: string, signal?: AbortSignal) => call<ExamFocus>('/v1/exam-focus', { orgId, signal })
export const putExamFocus = (orgId: string, body: ExamFocus) => call<ExamFocus>('/v1/exam-focus', { orgId, method: 'PUT', body })
export const lockAssessment = (orgId: string, id: string) => call<Assessment>(`/v1/assessments/${id}/lock`, { orgId, method: 'POST' })

export const unlockAssessment = (orgId: string, id: string, reason: string) =>
  call<Assessment>(`/v1/assessments/${id}/unlock`, { orgId, method: 'POST', body: { reason } })

export const getMarksGrid = (orgId: string, id: string, sectionId: string, signal?: AbortSignal) =>
  call<MarksGridData>(`/v1/assessments/${id}/grid?${new URLSearchParams({ sectionId })}`, { orgId, signal })

export const setParticipation = (orgId: string, id: string, studentId: string, body: ParticipationInput) =>
  call<unknown>(`/v1/assessments/${id}/participation/${studentId}`, { orgId, method: 'PUT', body })

export const syncEvidence = (orgId: string, deviceId: string, ops: EvidenceOp[]) =>
  call<{ results: OpResult[] }>('/v1/sync/evidence', { orgId, method: 'POST', body: { deviceId, ops } })

export const applyBulk = (orgId: string, id: string, body: BulkInput) => call<BulkResult>(`/v1/assessments/${id}/bulk`, { orgId, method: 'POST', body })

export const listBulkWrites = (orgId: string, id: string, sectionId: string, signal?: AbortSignal) =>
  call<BulkWrite[]>(`/v1/assessments/${id}/bulk-writes?${new URLSearchParams({ sectionId })}`, { orgId, signal })

export const undoBulk = (orgId: string, id: string) => call<UndoResult>(`/v1/bulk-writes/${id}/undo`, { orgId, method: 'POST' })

export const marksTemplate = (orgId: string, id: string, sectionId: string, columns: string[], filename: string) =>
  download(orgId, `/v1/assessments/${id}/template.xlsx?${new URLSearchParams({ sectionId, columns: columns.join(',') })}`, filename)

/** Reads an uploaded spreadsheet as text for a preview; nothing is stored. */
export async function readTable(orgId: string, file: File): Promise<TableText> {
  const form = new FormData()
  form.append('file', file)
  return call<TableText>('/v1/tables/read', { orgId, method: 'POST', form })
}

export const resolveLayout = (orgId: string, scopeId: string, signal?: AbortSignal) =>
  call<Layout>(`/v1/layouts/resolve?${new URLSearchParams({ surface: 'entry_grid', scopeId })}`, { orgId, signal })

export const saveLayout = (orgId: string, body: LayoutInput) => call<Layout>('/v1/layouts/mine', { orgId, method: 'PUT', body })

export type OwnerOrg = components['schemas']['OwnerOrg']
export type OwnerOrgInput = components['schemas']['OwnerOrgInput']
export type OwnerGroup = components['schemas']['OwnerGroup']
export type MyGroup = components['schemas']['MyGroup']

export const listOwnerOrgs = (signal?: AbortSignal) => call<OwnerOrg[]>('/v1/owner/orgs', { signal })

export const createOwnerOrg = (body: OwnerOrgInput) => call<components['schemas']['OwnerOrgCreated']>('/v1/owner/orgs', { method: 'POST', body })

export const listOwnerGroups = (signal?: AbortSignal) => call<OwnerGroup[]>('/v1/owner/groups', { signal })

export const createOwnerGroup = (name: string) => call<OwnerGroup>('/v1/owner/groups', { method: 'POST', body: { name } })

export const setGroupMember = (groupId: string, orgId: string, member: boolean) =>
  call<OwnerGroup>(`/v1/owner/groups/${groupId}/members/${orgId}`, { method: member ? 'PUT' : 'DELETE' })

export const addGroupAdmin = (groupId: string, email: string) => call<OwnerGroup>(`/v1/owner/groups/${groupId}/admins`, { method: 'POST', body: { email } })

export const removeGroupAdmin = (groupId: string, email: string) =>
  call<OwnerGroup>(`/v1/owner/groups/${groupId}/admins?${new URLSearchParams({ email })}`, { method: 'DELETE' })

export type DemoStatus = components['schemas']['DemoStatus']
export const createOwnerDemo = () => call<DemoStatus>('/v1/owner/demo', { method: 'POST' })
export const getOwnerDemo = (signal?: AbortSignal) => call<DemoStatus>('/v1/owner/demo', { signal })

export const listMyGroups = (signal?: AbortSignal) => call<MyGroup[]>('/v1/groups', { signal })

export const getAccessMatrix = (signal?: AbortSignal) => call<components['schemas']['AccessMatrix']>('/v1/owner/access', { signal })

export type SchemeSummary = components['schemas']['SchemeSummary']
export type Scheme = components['schemas']['Scheme']
export type SchemeDefinition = components['schemas']['SchemeDefinition']
export type SchemePack = components['schemas']['SchemePack']
export type SchemeAssignment = components['schemas']['SchemeAssignment']
export type SchemeAssignmentInput = components['schemas']['SchemeAssignmentInput']
export type DryRun = components['schemas']['DryRun']
export type SectionResults = components['schemas']['SectionResults']
export type StudentResult = components['schemas']['StudentResult']
export type ResultExplanation = components['schemas']['ResultExplanation']
export type ResultComponent = components['schemas']['ResultComponent']

export const listSchemes = (orgId: string, signal?: AbortSignal) => call<SchemeSummary[]>('/v1/schemes', { orgId, signal })

export const getScheme = (orgId: string, id: string, signal?: AbortSignal) => call<Scheme>(`/v1/schemes/${id}`, { orgId, signal })

export const createScheme = (orgId: string, name: string, definition: SchemeDefinition) =>
  call<Scheme>('/v1/schemes', { orgId, method: 'POST', body: { name, definition } })

export const updateScheme = (orgId: string, id: string, name: string, definition: SchemeDefinition) =>
  call<Scheme>(`/v1/schemes/${id}`, { orgId, method: 'PUT', body: { name, definition } })

export const deleteScheme = (orgId: string, id: string) => call<void>(`/v1/schemes/${id}`, { orgId, method: 'DELETE' })

export const publishScheme = (orgId: string, id: string) =>
  call<components['schemas']['SchemeChange']>(`/v1/schemes/${id}/publish`, { orgId, method: 'POST' })

export const newSchemeVersion = (orgId: string, id: string) => call<Scheme>(`/v1/schemes/${id}/versions`, { orgId, method: 'POST' })

export const dryRunScheme = (orgId: string, id: string, body: components['schemas']['DryRunInput']) =>
  call<DryRun>(`/v1/schemes/${id}/dry-run`, { orgId, method: 'POST', body })

export const listSchemePacks = (orgId: string, signal?: AbortSignal) => call<SchemePack[]>('/v1/scheme-packs', { orgId, signal })

export const importSchemePack = (orgId: string, key: string) =>
  call<components['schemas']['SchemeImport']>(`/v1/scheme-packs/${encodeURIComponent(key)}/import`, { orgId, method: 'POST' })

export const listSchemeAssignments = (orgId: string, signal?: AbortSignal) => call<SchemeAssignment[]>('/v1/scheme-assignments', { orgId, signal })

export const assignScheme = (orgId: string, body: SchemeAssignmentInput) =>
  call<components['schemas']['SchemeAssignmentChange']>('/v1/scheme-assignments', { orgId, method: 'POST', body })

export const unassignScheme = (orgId: string, id: string) => call<void>(`/v1/scheme-assignments/${id}`, { orgId, method: 'DELETE' })

export const getSectionResults = (orgId: string, q: { sectionId: string; periodId: string; subjectId: string }, signal?: AbortSignal) =>
  call<SectionResults>(`/v1/results?${new URLSearchParams(q)}`, { orgId, signal })

export const explainResult = (orgId: string, q: { studentId: string; periodId: string; subjectId: string }, signal?: AbortSignal) =>
  call<ResultExplanation>(`/v1/results/explain?${new URLSearchParams(q)}`, { orgId, signal })

export const recomputeResults = (orgId: string, body: components['schemas']['RecomputeInput']) =>
  call<components['schemas']['RecomputeDone']>('/v1/results/recompute', { orgId, method: 'POST', body })

export type ReportTemplate = components['schemas']['ReportTemplate']
export type ReportConfig = components['schemas']['ReportConfig']
export type Branding = components['schemas']['Branding']
export type BrandingInput = components['schemas']['BrandingInput']
export type ReportStatus = components['schemas']['ReportStatus']

/** Headers for a call inside an institution, as call() sends them. */
async function orgHeaders(orgId: string): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'X-Org-Id': orgId }
  if (previewRole) headers['X-View-As'] = previewRole
  const token = tokenGetter ? await tokenGetter() : null
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

export const getReportTemplate = (orgId: string, signal?: AbortSignal) => call<ReportTemplate>('/v1/report-template', { orgId, signal })

export const putReportTemplate = (orgId: string, config: ReportConfig) =>
  call<ReportTemplate>('/v1/report-template', { orgId, method: 'PUT', body: { config } })

export const getBranding = (orgId: string, signal?: AbortSignal) => call<Branding>('/v1/branding', { orgId, signal })

export const putBranding = (orgId: string, body: BrandingInput) => call<Branding>('/v1/branding', { orgId, method: 'PUT', body })

export async function putLogo(orgId: string, file: File): Promise<Branding> {
  const form = new FormData()
  form.append('logo', file)
  return call<Branding>('/v1/branding/logo', { orgId, method: 'PUT', form })
}

export const deleteLogo = (orgId: string) => call<Branding>('/v1/branding/logo', { orgId, method: 'DELETE' })

/** The logo as an object URL for showing, or null when there is none. */
export async function logoURL(orgId: string): Promise<string | null> {
  const res = await fetch(BASE + '/v1/branding/logo', { headers: await orgHeaders(orgId) })
  if (res.status === 404) return null
  if (!res.ok) throw await toApiError(res)
  return URL.createObjectURL(await res.blob())
}

export const getReportStatus = (orgId: string, q: { sectionId: string; periodId: string }, signal?: AbortSignal) =>
  call<ReportStatus>(`/v1/reports/status?${new URLSearchParams(q)}`, { orgId, signal })

/** A report page as HTML: one student's, or the section's when no student is given. */
export async function getReportHtml(orgId: string, q: { sectionId: string; periodId: string; studentId?: string }, signal?: AbortSignal): Promise<string> {
  const params = new URLSearchParams({ sectionId: q.sectionId, periodId: q.periodId, ...(q.studentId ? { studentId: q.studentId } : {}) })
  const res = await fetch(`${BASE}/v1/reports/html?${params}`, { headers: await orgHeaders(orgId), signal })
  if (!res.ok) throw await toApiError(res)
  return res.text()
}

/** Makes reports as one PDF and hands it to the person. */
export async function downloadReportPdf(orgId: string, body: { sectionId: string; periodId: string; studentIds?: string[] }, filename: string) {
  const res = await fetch(BASE + '/v1/reports/pdf', {
    method: 'POST',
    headers: { ...(await orgHeaders(orgId)), 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (!res.ok) throw await toApiError(res)
  saveBlob(await res.blob(), filename)
}

export async function getReportItemHtml(orgId: string, id: string, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${BASE}/v1/report-items/${id}/html`, { headers: await orgHeaders(orgId), signal })
  if (!res.ok) throw await toApiError(res)
  return res.text()
}

// Analysis (P0.6): the analysis pack, the reteach list and their settings.
type AnalysisSummary = components['schemas']['AnalysisSummary']
type AnalysisSettings = components['schemas']['AnalysisSettings']
type AssessmentAnalysis = components['schemas']['AssessmentAnalysis']
type ReteachInput = components['schemas']['ReteachInput']

/** The query for an analysis of some sections: comma separated, the basis only when one is chosen. */
export function analysisQuery(q: { sectionIds: string[]; periodId: string; basis?: string }): string {
  const p = new URLSearchParams({ sectionIds: q.sectionIds.join(','), periodId: q.periodId })
  if (q.basis) p.set('basis', q.basis)
  return p.toString()
}
export const getAnalysisSummary = (orgId: string, q: { sectionIds: string[]; periodId: string; basis?: string }, signal?: AbortSignal) =>
  call<AnalysisSummary>(`/v1/analysis/summary?${analysisQuery(q)}`, { orgId, signal })
export const getAnalysisSettings = (orgId: string, signal?: AbortSignal) => call<AnalysisSettings>('/v1/analysis/settings', { orgId, signal })
export const putAnalysisSettings = (orgId: string, body: AnalysisSettings) => call<AnalysisSettings>('/v1/analysis/settings', { orgId, method: 'PUT', body })
export const getAssessmentAnalysis = (orgId: string, q: { assessmentId: string; sectionId: string }, signal?: AbortSignal) =>
  call<AssessmentAnalysis>(`/v1/analysis/assessment?${new URLSearchParams(q)}`, { orgId, signal })
export const putReteach = (orgId: string, body: ReteachInput) => call<ReteachInput>('/v1/analysis/reteach', { orgId, method: 'PUT', body })

// Syllabus (P0.11 H1): competencies, lessons and learning outcomes.
export type Syllabus = components['schemas']['Syllabus']
export type SyllabusPlace = components['schemas']['SyllabusPlace']
export type LearningOutcome = components['schemas']['LearningOutcome']
export type SyllabusImportReport = components['schemas']['SyllabusImportReport']
type LearningOutcomeChange = components['schemas']['LearningOutcomeChange']

export const getSyllabusSummary = (orgId: string, signal?: AbortSignal) => call<SyllabusPlace[]>('/v1/syllabus/summary', { orgId, signal })
export const getSyllabus = (orgId: string, q: { levelId: string; subjectId: string }, signal?: AbortSignal) =>
  call<Syllabus>(`/v1/syllabus?${new URLSearchParams(q)}`, { orgId, signal })
export const updateLearningOutcome = (orgId: string, id: string, body: LearningOutcomeChange) =>
  call<LearningOutcome>(`/v1/learning-outcomes/${id}`, { orgId, method: 'PUT', body })
/** Previews, or with apply saves, a file of competencies, learning outcomes or an outcomes workbook. */
export function importSyllabus(orgId: string, file: File, opts: { levelId?: string; subjectId?: string; apply: boolean; createSubjects: boolean }) {
  const form = new FormData()
  form.append('file', file)
  if (opts.levelId) form.append('levelId', opts.levelId)
  if (opts.subjectId) form.append('subjectId', opts.subjectId)
  form.append('apply', String(opts.apply))
  form.append('createSubjects', String(opts.createSubjects))
  return call<SyllabusImportReport>('/v1/syllabus/import', { orgId, method: 'POST', form })
}

// Create question paper (P0.9): blueprints, the question bank and papers in sets.
export type Blueprint = components['schemas']['Blueprint']
export type BlueprintRow = components['schemas']['BlueprintRow']
export type BlueprintInput = components['schemas']['BlueprintInput']
export type Question = components['schemas']['Question']
export type QuestionInput = components['schemas']['QuestionInput']
export type Paper = components['schemas']['Paper']
export type PaperItem = components['schemas']['PaperItem']
export type PaperSummary = components['schemas']['PaperSummary']
export type PaperAssignment = components['schemas']['PaperAssignment']

export const getBlueprint = (orgId: string, id: string, signal?: AbortSignal) => call<Blueprint>(`/v1/assessments/${id}/blueprint`, { orgId, signal })
export const putBlueprint = (orgId: string, id: string, body: BlueprintInput) => call<Blueprint>(`/v1/assessments/${id}/blueprint`, { orgId, method: 'PUT', body })
export const stepBlueprint = (orgId: string, id: string, step: 'submit' | 'approve' | 'return', comment = '') =>
  call<Blueprint>(`/v1/assessments/${id}/blueprint/${step}`, { orgId, method: 'POST', body: { comment } })
export const listQuestions = (orgId: string, q: Record<string, string>, signal?: AbortSignal) =>
  call<Question[]>(`/v1/questions?${new URLSearchParams(q)}`, { orgId, signal })
export const updateQuestion = (orgId: string, id: string, body: QuestionInput) => call<Question>(`/v1/questions/${id}`, { orgId, method: 'PUT', body })
export const listPapers = (orgId: string, id: string, signal?: AbortSignal) => call<PaperSummary[]>(`/v1/assessments/${id}/papers`, { orgId, signal })
export const createPaper = (orgId: string, id: string, fill: boolean, name = '', blank = false) =>
  call<Paper>(`/v1/assessments/${id}/papers`, { orgId, method: 'POST', body: { fill, name, blank } })
export const getPaper = (orgId: string, id: string, signal?: AbortSignal) => call<Paper>(`/v1/papers/${id}`, { orgId, signal })
export const putPaperItem = (orgId: string, id: string, item: string, body: components['schemas']['PaperItemChange']) =>
  call<Paper>(`/v1/papers/${id}/items/${item}`, { orgId, method: 'PUT', body })
export type MarksBy = components['schemas']['MarksBy']
export const getMarksBy = (orgId: string, assessmentId: string, signal?: AbortSignal) => call<MarksBy>(`/v1/assessments/${assessmentId}/marks-by`, { orgId, signal })
export const putMarksBy = (orgId: string, assessmentId: string, marksBy: components['schemas']['MarksByChange']['marksBy']) =>
  call<MarksBy>(`/v1/assessments/${assessmentId}/marks-by`, { orgId, method: 'PUT', body: { marksBy } })
export const paperStep = (orgId: string, id: string, step: 'fill' | 'duplicate' | 'finalise' | 'submit', name = '') =>
  call<Paper>(`/v1/papers/${id}/${step}`, { orgId, method: 'POST', body: step === 'duplicate' ? { name } : undefined })
export const returnPaper = (orgId: string, id: string, note: string) => call<Paper>(`/v1/papers/${id}/return`, { orgId, method: 'POST', body: { note } })
export type PaperSection = components['schemas']['PaperSection']
export type TypedQuestion = components['schemas']['TypedQuestion']
export type PaperOrder = components['schemas']['PaperOrder']
export const addPaperSection = (orgId: string, id: string, parentId?: string) => call<Paper>(`/v1/papers/${id}/sections`, { orgId, method: 'POST', body: parentId ? { parentId } : {} })
export const putPaperSection = (orgId: string, id: string, section: string, body: components['schemas']['PaperSectionChange']) =>
  call<Paper>(`/v1/papers/${id}/sections/${section}`, { orgId, method: 'PUT', body })
export const deletePaperSection = (orgId: string, id: string, section: string) => call<Paper>(`/v1/papers/${id}/sections/${section}`, { orgId, method: 'DELETE' })
export const addPaperItem = (orgId: string, id: string, body: components['schemas']['PaperItemAdd']) => call<Paper>(`/v1/papers/${id}/items`, { orgId, method: 'POST', body })
export const deletePaperItem = (orgId: string, id: string, item: string) => call<Paper>(`/v1/papers/${id}/items/${item}`, { orgId, method: 'DELETE' })
export const putPaperOrder = (orgId: string, id: string, body: PaperOrder) => call<Paper>(`/v1/papers/${id}/order`, { orgId, method: 'PUT', body })
export const putPaperAssignments = (orgId: string, id: string, assignments: PaperAssignment[]) =>
  call<Paper>(`/v1/papers/${id}/assignments`, { orgId, method: 'PUT', body: { assignments } })
/** The printable paper, or with key its answer key, as HTML; with space, lines to answer on. */
export async function getPaperHtml(orgId: string, id: string, key: boolean, space = false, signal?: AbortSignal): Promise<string> {
  const res = await fetch(`${BASE}/v1/papers/${id}/html?key=${key}&space=${space}`, { headers: await orgHeaders(orgId), signal })
  if (!res.ok) throw await toApiError(res)
  return res.text()
}
export type PaperSettings = components['schemas']['PaperSettings']
export type Waiting = components['schemas']['Waiting']
export const listWaiting = (orgId: string, signal?: AbortSignal) => call<Waiting[]>('/v1/waiting', { orgId, signal })
export const getPaperSettings = (orgId: string, signal?: AbortSignal) => call<PaperSettings>('/v1/paper-settings', { orgId, signal })
export const putPaperSettings = (orgId: string, body: PaperSettings) => call<PaperSettings>('/v1/paper-settings', { orgId, method: 'PUT', body })
export type Enrolment = components['schemas']['Enrolment']

// Holistic progress report (P0.11 H2 to H5).
/** The deeper writing check, with AI; uses the organisation chosen in the app. */
export const checkWritingDeeper = (text: string, mask: string[]) => call<{ text: string; changes: string[] }>('/v1/writing-check', { method: 'POST', body: { text, mask } })
export type HolisticReport = components['schemas']['HolisticReport']
export type HolisticClass = components['schemas']['HolisticClass']
export type HolisticSettings = components['schemas']['HolisticSettings']
export type HolisticStudentInput = components['schemas']['HolisticStudentInput']
export const getHolisticSettings = (orgId: string, signal?: AbortSignal) => call<HolisticSettings>('/v1/holistic/settings', { orgId, signal })
export const putHolisticSettings = (orgId: string, body: HolisticSettings) => call<HolisticSettings>('/v1/holistic/settings', { orgId, method: 'PUT', body })
export const getHolisticClass = (orgId: string, q: { sectionId: string; periodId: string }, signal?: AbortSignal) =>
  call<HolisticClass>(`/v1/holistic/class?${new URLSearchParams(q)}`, { orgId, signal })
export const getHolisticStudent = (orgId: string, q: { studentId: string; periodId: string }, signal?: AbortSignal) =>
  call<HolisticReport>(`/v1/holistic/student?${new URLSearchParams(q)}`, { orgId, signal })
export const putHolisticStudent = (orgId: string, body: HolisticStudentInput) => call<HolisticReport>('/v1/holistic/student', { orgId, method: 'PUT', body })
export const draftHolisticInsights = (orgId: string, body: { periodId: string; studentId?: string; sectionId?: string }) =>
  call<{ children: number; drafted: number }>('/v1/holistic/insights-draft', { orgId, method: 'POST', body })
export const draftHolisticNote = (orgId: string, body: { studentId: string; periodId: string }) => call<{ text: string }>('/v1/holistic/note-draft', { orgId, method: 'POST', body })
/** The printable holistic report of a child, or a section's meeting pack, as HTML. */
export async function getHolisticHtml(orgId: string, q: { periodId: string; studentId?: string; sectionId?: string }, signal?: AbortSignal): Promise<string> {
  const p = new URLSearchParams({ periodId: q.periodId, ...(q.studentId ? { studentId: q.studentId } : {}), ...(q.sectionId ? { sectionId: q.sectionId } : {}) })
  const res = await fetch(`${BASE}/v1/holistic/html?${p}`, { headers: await orgHeaders(orgId), signal })
  if (!res.ok) throw await toApiError(res)
  return res.text()
}
/** A child's holistic report or a meeting pack as a PDF, handed to the person. */
export async function downloadHolisticPdf(orgId: string, body: { periodId: string; studentId?: string; sectionId?: string }, filename: string) {
  const res = await fetch(BASE + '/v1/holistic/pdf', { method: 'POST', headers: { ...(await orgHeaders(orgId)), 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (!res.ok) throw await toApiError(res)
  saveBlob(await res.blob(), filename)
}

// Scholar tracker: each exam's percentage beside last year's, scholars, consistency and full marks.
export type ScholarTracker = components['schemas']['ScholarTracker']
export type ScholarRow = components['schemas']['ScholarRow']
export type ScholarSettings = components['schemas']['ScholarSettings']
export type ScholarPreviousEntry = components['schemas']['ScholarPreviousEntry']
type ScholarQuery = { yearId: string; levelId: string; sectionId?: string }
const scholarQuery = (q: ScholarQuery) => new URLSearchParams(Object.entries(q).filter(([, v]) => v) as [string, string][])
export const getScholarTracker = (orgId: string, q: ScholarQuery, signal?: AbortSignal) => call<ScholarTracker>(`/v1/scholar/tracker?${scholarQuery(q)}`, { orgId, signal })
export const downloadScholarTracker = (orgId: string, q: ScholarQuery, filename: string) => download(orgId, `/v1/scholar/tracker.xlsx?${scholarQuery(q)}`, filename)
export const putScholarSettings = (orgId: string, body: ScholarSettings) => call<ScholarSettings>('/v1/scholar/settings', { orgId, method: 'PUT', body })
export const putScholarPrevious = (orgId: string, body: { yearId: string; entries: ScholarPreviousEntry[] }) => call<void>('/v1/scholar/previous', { orgId, method: 'PUT', body })

// Re-exams (B7, first slice).
export type ReexamCriteria = components['schemas']['ReexamCriteria']
export type ReexamPreview = components['schemas']['ReexamPreview']
export type ReexamSummary = components['schemas']['ReexamSummary']
export type ReexamDetail = components['schemas']['ReexamDetail']
export type ReexamCreate = components['schemas']['ReexamCreate']
export const previewReexam = (orgId: string, body: { sourceId: string; criteria: ReexamCriteria }, signal?: AbortSignal) =>
  call<ReexamPreview>('/v1/reexams/preview', { orgId, method: 'POST', body, signal })
export const listReexams = (orgId: string, signal?: AbortSignal) => call<ReexamSummary[]>('/v1/reexams', { orgId, signal })
export const createReexam = (orgId: string, body: ReexamCreate) => call<ReexamDetail>('/v1/reexams', { orgId, method: 'POST', body })
export const getReexam = (orgId: string, id: string, signal?: AbortSignal) => call<ReexamDetail>(`/v1/reexams/${id}`, { orgId, signal })
export const putReexamRule = (orgId: string, id: string, body: components['schemas']['ReexamRule']) => call<ReexamDetail>(`/v1/reexams/${id}`, { orgId, method: 'PUT', body })
export const stepReexam = (orgId: string, id: string, step: 'approve' | 'apply') => call<ReexamDetail>(`/v1/reexams/${id}/${step}`, { orgId, method: 'POST' })
