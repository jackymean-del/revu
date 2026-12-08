import { useState } from 'react'
import { Loading } from '../components/Loading'
import { Link } from '@tanstack/react-router'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getExamSchedule, listAssessments, listExams, listStructure, type Assessment, type LevelSubject, type Period, type Subject, type TeachingAssignment } from '../api/client'
import { Icon } from '../components/Icon'
import { useOrg } from '../lib/org-context'
import { useT } from '../lib/terminology/terms-context'
import { ExamButtons, TermFocus } from './marks/ExamControls'
import { EntryTab } from './exams/EntryTab'
import { PapersTab } from './exams/PapersTab'
import { PublishTab } from './exams/PublishTab'
import { TermsTab } from './exams/TermsTab'
import { useSectionNames } from './people/sections'

type Tab = 'terms' | 'papers' | 'entry' | 'publish' | 'all'

/**
 * Create exam (step 3): terms and the exams under each, then each exam's
 * papers with their days and total marks, how their marks are entered, and
 * its timetable, published paper by paper or all at once. Every paper, of
 * every exam, stays listed under All papers, straight to its marks.
 */
export function Exams() {
  const t = useT()
  const qc = useQueryClient()
  const { current, loading } = useOrg()
  const orgId = current?.id ?? ''
  const roles = current?.roles ?? []
  const leads = roles.some((r) => r === 'admin' || r === 'coordinator' || r === 'principal')
  const admin = roles.includes('admin')
  const canLock = admin || roles.includes('coordinator')
  const names = useSectionNames(orgId)
  const assessments = useQuery({ queryKey: ['assessments', orgId], queryFn: ({ signal }) => listAssessments(orgId, {}, signal), enabled: !!orgId })
  const subjects =
    useQuery({ queryKey: ['structure', orgId, 'subjects', {}], queryFn: ({ signal }) => listStructure<Subject>(orgId, 'subjects', {}, signal), enabled: !!orgId }).data ?? []
  const mine = useQuery({
    queryKey: ['structure', orgId, 'teaching-assignments', { staffId: current?.staffId }],
    queryFn: ({ signal }) => listStructure<TeachingAssignment>(orgId, 'teaching-assignments', { staffId: current!.staffId! }, signal),
    enabled: !!orgId && !leads && !!current?.staffId,
  }).data
  const periods =
    useQuery({ queryKey: ['structure', orgId, 'periods', {}], queryFn: ({ signal }) => listStructure<Period>(orgId, 'periods', {}, signal), enabled: !!orgId }).data ?? []
  const exams = useQuery({ queryKey: ['exams', orgId], queryFn: ({ signal }) => listExams(orgId, signal), enabled: !!orgId && leads }).data ?? []
  const links =
    useQuery({
      queryKey: ['structure', orgId, 'level-subjects', {}],
      queryFn: ({ signal }) => listStructure<LevelSubject>(orgId, 'level-subjects', {}, signal),
      enabled: !!orgId && leads,
    }).data ?? []
  const [tab, setTab] = useState<Tab>('terms')
  const [examPick, setExamPick] = useState('')
  const yearTerms = periods.filter((p) => p.yearId === names.chosenYear && !p.removedAt).sort((a, b) => a.seq - b.seq)
  const yearExams = exams.filter((e) => yearTerms.some((p) => p.id === e.periodId))
  const exam = yearExams.find((e) => e.id === examPick) ?? yearExams.find((e) => (e.drafts ?? 0) > 0) ?? yearExams[yearExams.length - 1]
  const schedule = useQuery({ queryKey: ['exam-schedule', orgId, exam?.id], queryFn: ({ signal }) => getExamSchedule(orgId, exam!.id, signal), enabled: !!exam })

  if (loading) return <Loading page />
  if (!orgId) return <p className="mx-auto max-w-6xl px-4 py-10 text-muted">Sign in and choose your {t('org.institution', { lower: true })}.</p>

  const latestYear = names.chosenYear
  const subjectName = (id: string) => subjects.find((s) => s.id === id)?.name ?? ''
  const sectionName = (id: string) => {
    const s = names.byId(id)
    return s ? names.name(s) : ''
  }
  const mineOnly = (a: Assessment) => leads || a.sectionIds.some((s) => mine?.some((m) => m.sectionId === s && (!m.subjectId || m.subjectId === a.subjectId)))
  const list = (assessments.data ?? []).filter((a) => a.yearId === latestYear).filter(mineOnly)

  const tabs: { id: Tab; label: string }[] = leads
    ? [
        { id: 'terms', label: `${t('period.term', { count: 2 })} and exams` },
        { id: 'papers', label: 'Papers' },
        { id: 'entry', label: 'How marks are entered' },
        { id: 'publish', label: 'Timetable and publish' },
        { id: 'all', label: 'All papers' },
      ]
    : []
  const shown: Tab = leads ? tab : 'all'
  const needsExam = shown === 'papers' || shown === 'entry' || shown === 'publish'
  const papers = schedule.data ?? []
  const firstSection = (id: string) => (assessments.data ?? []).find((a) => a.id === id)?.sectionIds[0]

  return (
    <div className="mx-auto w-full max-w-6xl space-y-5 px-4 py-8 sm:px-6">
      <div>
        <h1 className="text-2xl font-extrabold tracking-tight">{leads ? 'Create exam' : 'Assessments'}</h1>
        <p className="mt-1 max-w-2xl text-muted">
          {leads
            ? `${t('period.term', { count: 2 })} first, then exams under each, then each exam's papers with their days and marks. Publish a paper when it is ready, or all at once.`
            : `Each test or exam once, for every ${t('group.section', { lower: true })} that sits it.`}
        </p>
      </div>

      {!latestYear && (
        <p className="rounded-xl border border-line bg-white p-4 text-sm text-muted">
          Add the {t('period.year', { lower: true })}, its {t('period.term', { count: 2, lower: true })} and {t('group.section', { count: 2, lower: true })} in Resources first.
        </p>
      )}

      {leads && latestYear && (
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line">
          <div role="tablist" aria-label="Create exam" className="-mb-px flex flex-wrap gap-1">
            {tabs.map((x, i) => (
              <button
                key={x.id}
                type="button"
                role="tab"
                aria-selected={shown === x.id}
                onClick={() => setTab(x.id)}
                className={`border-b-2 px-3 py-2 text-sm font-semibold ${shown === x.id ? 'border-brand text-brand' : 'border-transparent text-muted hover:text-ink'}`}
              >
                {x.id !== 'all' && <span className="mr-1.5 text-xs opacity-70">{i + 1}</span>}
                {x.label}
              </button>
            ))}
          </div>
          {needsExam && yearExams.length > 0 && (
            <label className="mb-1.5 flex items-center gap-2 text-sm font-semibold">
              Exam
              <select className="rounded-md border border-line bg-white px-2 py-1.5 font-normal" value={exam?.id ?? ''} onChange={(e) => setExamPick(e.target.value)}>
                {yearTerms.map((p) => (
                  <optgroup key={p.id} label={p.name}>
                    {yearExams
                      .filter((e) => e.periodId === p.id)
                      .map((e) => (
                        <option key={e.id} value={e.id}>
                          {e.name}
                          {(e.drafts ?? 0) > 0 ? ` (${e.drafts} to publish)` : ''}
                        </option>
                      ))}
                  </optgroup>
                ))}
              </select>
            </label>
          )}
        </div>
      )}

      {leads && latestYear && shown === 'terms' && (
        <TermsTab orgId={orgId} yearId={latestYear} terms={yearTerms} exams={yearExams} canEdit={admin} onOpen={(id) => (setExamPick(id), setTab('papers'))} />
      )}

      {needsExam && latestYear && !exam && (
        <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center">
          <p className="font-bold">No exams yet</p>
          <p className="mt-1 text-sm text-muted">Create one under a {t('period.term', { lower: true })} first.</p>
          <button type="button" className="mt-4 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-600" onClick={() => setTab('terms')}>
            {t('period.term', { count: 2 })} and exams
          </button>
        </div>
      )}
      {needsExam && exam && schedule.isPending && <Loading />}
      {exam && schedule.data && shown === 'papers' && (
        <PapersTab
          key={exam.id}
          orgId={orgId}
          exam={exam}
          levels={names.levels}
          subjects={subjects}
          links={links}
          papers={papers}
          canEdit={canLock}
          onSaved={() => void qc.invalidateQueries({ queryKey: ['setup', orgId] })}
        />
      )}
      {exam && schedule.data && shown === 'entry' && <EntryTab orgId={orgId} exam={exam} levels={names.levels} subjects={subjects} papers={papers} canEdit={admin} />}
      {exam && schedule.data && shown === 'publish' && (
        <PublishTab orgId={orgId} exam={exam} levels={names.levels} subjects={subjects} papers={papers} canPublish={canLock} sectionOf={firstSection} />
      )}

      {shown === 'all' && (
        <>
          {admin && latestYear && <TermFocus orgId={orgId} yearId={latestYear} />}

          {assessments.isPending ? (
            <Loading />
          ) : list.length === 0 ? (
            latestYear && (
              <div className="rounded-2xl border border-dashed border-line bg-white p-8 text-center">
                <p className="font-bold">No papers yet</p>
                <p className="mt-1 text-sm text-muted">{leads ? 'Create an exam and set its papers first.' : 'Papers appear here once an exam is set.'}</p>
              </div>
            )
          ) : (
            <ul className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-white">
              {list.map((a) => (
                <li key={a.id} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-bold">
                      {subjectName(a.subjectId)}, {a.title}
                    </p>
                    <p className="text-sm text-muted">
                      {periods.find((p) => p.id === a.periodId)?.name ?? ''} &middot; {a.sectionIds.map(sectionName).join(', ')} &middot;{' '}
                      {a.entryMode === 'sections' ? `${a.parts.filter((p) => p.kind === 'main').length} parts` : 'one total'}
                      {a.heldOn ? ` · ${a.heldOn}` : ''}
                    </p>
                  </div>
                  {a.status === 'draft' ? (
                    <span className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-900">Draft: not published</span>
                  ) : canLock ? (
                    <ExamButtons orgId={orgId} exam={a} admin={admin} canLock={canLock} onChange={() => void qc.invalidateQueries({ queryKey: ['assessments', orgId] })} />
                  ) : (
                    a.status === 'locked' && <span className="rounded-full bg-canvas px-2 py-0.5 text-xs font-semibold text-muted">Locked</span>
                  )}
                  {a.status !== 'draft' && (
                    <Link
                      to="/marks"
                      search={{ a: `${a.id}/${a.sectionIds[0]}` }}
                      className="flex items-center gap-1.5 rounded-lg border border-line px-3 py-1.5 text-sm font-semibold text-brand hover:bg-mist"
                    >
                      {a.status === 'locked' ? 'See marks' : 'Enter marks'}
                      <Icon name="arrow" size={15} />
                    </Link>
                  )}
                  <Link to="/reexam" search={{ plan: a.id }} className="rounded-lg px-2 py-1.5 text-sm font-semibold text-brand hover:bg-mist">
                    Re-exam
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  )
}
