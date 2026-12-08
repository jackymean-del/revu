import { useEffect, useState } from 'react'
import { Link, Outlet, useRouterState } from '@tanstack/react-router'
import { useQueryClient } from '@tanstack/react-query'
import { moduleOf, modules, nextStep, visiblePages, type Module } from '../lib/journey'
import { useOrg } from '../lib/org-context'
import { useSetup } from '../lib/progress'
import { chooseYear } from '../lib/year'
import { useSectionNames } from '../pages/people/sections'
import { useT } from '../lib/terminology/terms-context'
import { Account } from './Account'
import { MyAppsButton } from './MyAppsButton'
import { BrandLockup } from './BrandLockup'
import { Icon } from './Icon'
import type { IconName } from './icon-paths'
import { Search, type Place } from './Search'
import { useWaiting } from '../lib/waiting'
import { chooseOnBhusku, packFeature, useEduPlan } from '../lib/edu-plan'
import { PackLock } from './PackLock'
import { PreviewBanner, Switcher } from './Switcher'

// Pages with no menu around them: staff sign-in, and the family's own page.
const AUTH_PAGES = ['/sign-in', '/sign-up', '/sso-callback', '/family']
const COLLAPSE_KEY = 'revu-sidebar-collapsed'
/** Tailwind's page-wide container sizes (max-w-5xl, 6xl, 7xl), uncapped. Narrower ones, for reading, stay. */
const FULL_WIDTH = { '--container-5xl': '100%', '--container-6xl': '100%', '--container-7xl': '100%' } as React.CSSProperties
/** Below this the menu is an overlay with a slim top bar, as in schedU. */
const OVERLAY_BELOW = 900

interface Item {
  to: string
  label: string
  icon: IconName
  n?: number
  key?: string
  /** A step revU does not do yet: listed in its place, not a link. */
  soon?: boolean
  exact?: boolean
  /** A highlight, drawn in gold. */
  star?: boolean
}
interface Section {
  heading: string
  items: Item[]
}

/**
 * The menu, by role: Home, the steps of the exam year this person can work
 * in (numbered as on the home cards), then administration and help. A step
 * is one entry however many pages it has; its pages are tabs on the bar.
 */
function useSections(ms: Module[]): Section[] {
  const { current, platformOwner, groups } = useOrg()
  const roles = current?.roles ?? []
  const admin = roles.includes('admin')
  const out: Section[] = [{ heading: '', items: [{ to: '/', label: 'Home', icon: 'home', exact: true }] }]
  if (current) {
    // Every step in its place, as on Home: one not built yet is listed as
    // coming, so the menu and the cards always match.
    const steps = (group: Module['group']): Item[] =>
      ms
        .filter((m) => m.group === group)
        .map((m) => ({ m, pages: visiblePages(m, roles) }))
        .filter((x) => x.pages.length > 0 || !x.m.built)
        .map(({ m, pages }) => ({ to: pages[0]?.to ?? '', label: m.title, icon: m.icon, n: m.n, key: m.key, soon: !m.built }))
    const master = steps('master').filter((i) => !i.soon)
    const exams = steps('exams')
    if (master.length) out.push({ heading: 'Master', items: master })
    if (exams.length) out.push({ heading: 'Exam steps', items: exams })
    const stars = ms.flatMap((m) => visiblePages(m, roles).filter((p) => p.featured))
    if (stars.length) out.push({ heading: 'Highlights', items: stars.map((p) => ({ to: p.to, label: p.label, icon: 'star', star: true })) })
  }
  const adminItems: Item[] = []
  if (admin || roles.includes('principal')) adminItems.push({ to: '/settings/history', label: 'History', icon: 'history' })
  if (groups.length > 0) adminItems.push({ to: '/groups', label: 'Groups', icon: 'groups' })
  if (platformOwner) adminItems.push({ to: '/owner', label: 'Owner console', icon: 'owner' })
  if (adminItems.length) out.push({ heading: 'Administration', items: adminItems })
  const help: Item[] = []
  if (admin) help.push({ to: '/setup', label: 'Getting started', icon: 'guide' })
  help.push({ to: '/system', label: 'System status', icon: 'status' })
  out.push({ heading: 'Help', items: help })
  return out
}

function OrgPicker({ open }: { open: boolean }) {
  const { orgs, current, choose, loading } = useOrg()
  if (loading || !current || !open) return null
  if (orgs.length === 1) return <p className="truncate text-sm font-bold text-ink" title={current.name}>{current.name}</p>
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-[0.08em] text-subtle">Working in</span>
      <select
        value={current.id}
        onChange={(e) => choose(e.target.value)}
        className="w-full truncate rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm font-semibold"
      >
        {orgs.map((o) => (
          <option key={o.id} value={o.id}>
            {o.name}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * The academic year every page shows, chosen once here for the whole app;
 * the latest until another is chosen. Shown, greyed, even with one year,
 * so everyone knows where the year is set.
 */
function YearPicker() {
  const t = useT()
  const { current } = useOrg()
  const orgId = current?.id ?? ''
  const names = useSectionNames(orgId)
  const years = [...names.years].sort((a, b) => b.startsOn.localeCompare(a.startsOn))
  if (!current || years.length === 0) return null
  return (
    <label className="block">
      <span className="mb-1 block text-[10px] font-extrabold uppercase tracking-[0.08em] text-subtle">{t('period.year')}</span>
      <select aria-label={t('period.year')} value={names.chosenYear} disabled={years.length < 2} onChange={(e) => chooseYear(orgId, e.target.value)} className="w-full rounded-lg border border-line bg-canvas px-2 py-1.5 text-sm font-semibold disabled:text-ink disabled:opacity-80">
        {years.map((y, i) => (
          <option key={y.id} value={y.id}>
            {y.label}
            {i === 0 ? ' (current)' : ''}
          </option>
        ))}
      </select>
    </label>
  )
}

/**
 * The bar over every page of a step: which step this is, its pages as tabs,
 * and the one thing to do next, so nobody has to guess where to go.
 */
function StepBar({ ms, path }: { ms: Module[]; path: string }) {
  const { current } = useOrg()
  const t = useT()
  const roles = current?.roles ?? []
  const setup = useSetup()
  const hit = moduleOf(ms, path)
  const next = nextStep(ms, setup.data, roles, t)
  // Home shows the next step large; the bar would only repeat it.
  if (path === '/') return null
  const showNext = next && next.to !== path && !(hit && next.module === hit.module.key && hit.page.to === next.to)
  if (!hit && !showNext) return null
  const all = hit ? visiblePages(hit.module, roles) : []
  const pages = all.filter((p) => !p.featured)
  const stars = all.filter((p) => p.featured)
  return (
    <div className="sticky top-0 z-20 border-b border-line bg-white/95 backdrop-blur print:hidden">
      <div className="flex min-h-12 flex-wrap items-center gap-x-4 gap-y-1 px-4 sm:px-6">
        {hit && (
          <p className="flex items-center gap-2 py-2 text-sm">
            <span className="grid size-6 place-items-center rounded-md bg-brand text-xs font-extrabold text-white">{hit.module.n}</span>
            <span className="font-bold text-ink">{hit.module.title}</span>
          </p>
        )}
        {pages.length > 1 && (
          <nav aria-label={hit!.module.title} className="flex flex-wrap gap-0.5 rounded-lg bg-canvas p-0.5">
            {pages.map((p) => (
              <Link
                key={p.to}
                to={p.to}
                className="rounded-md px-2.5 py-1 text-sm font-semibold transition-colors"
                activeProps={{ className: 'bg-white text-brand shadow-card ring-1 ring-line', 'aria-current': 'page' }}
                inactiveProps={{ className: 'text-muted hover:text-ink' }}
              >
                {p.label}
              </Link>
            ))}
          </nav>
        )}
        {stars.map((p) => (
          <Link
            key={p.to}
            to={p.to}
            className="revu-star flex items-center gap-1.5 rounded-full border border-gold/40 px-3 py-1 text-sm font-bold text-gold-600 shadow-card hover:border-gold hover:shadow-lift"
            activeProps={{ className: 'ring-2 ring-gold/40', 'aria-current': 'page' }}
          >
            <Icon name="star" size={15} className="fill-gold text-gold" />
            {p.label}
          </Link>
        ))}
        {showNext && (
          <Link to={next.to} className="ml-auto flex items-center gap-2 rounded-full border border-brand/30 bg-mist px-3 py-1 text-sm font-semibold text-brand hover:border-brand">
            <span className="text-xs font-bold uppercase tracking-wide text-brand/70">Next</span>
            {next.text}
            <Icon name="arrow" size={15} />
          </Link>
        )}
      </div>
    </div>
  )
}

/** The frame every screen sits in: a menu on the left, as in schedU, and the page beside it. */
export function Shell() {
  const t = useT()
  const ms = modules(t)
  const sections = useSections(ms)
  const waits = useWaiting().length
  // Everything the search box can jump to: the menu, and each step's pages.
  const roles = useOrg().current?.roles ?? []
  const places: Place[] = []
  for (const x of [...sections.flatMap((s) => s.items.filter((i) => i.to && !i.soon).map((i) => ({ to: i.to, label: i.label }))), ...ms.flatMap((m) => visiblePages(m, roles).map((pg) => ({ to: pg.to, label: pg.label, hint: m.title })))])
  {
    // A page the menu names one way and its step another is found by both.
    const same = places.find((y) => y.to === x.to)
    if (!same) places.push(x)
    else if (same.label !== x.label) same.hint = [same.hint, x.label].filter(Boolean).join(' · ')
  }
  const path = useRouterState({ select: (s) => s.location.pathname })
  const [narrow, setNarrow] = useState(() => typeof window !== 'undefined' && window.innerWidth < OVERLAY_BELOW)
  const [open, setOpen] = useState(() => {
    try {
      if (typeof window !== 'undefined' && window.innerWidth < OVERLAY_BELOW) return false
      return localStorage.getItem(COLLAPSE_KEY) !== '1'
    } catch {
      return true
    }
  })
  useEffect(() => {
    const onResize = () => setNarrow(window.innerWidth < OVERLAY_BELOW)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [])
  // Following a link on a phone puts the menu away again.
  useEffect(() => {
    if (narrow) setOpen(false)
  }, [path, narrow])
  // Work done on one screen can change the next step: check again, in the
  // background, whenever the screen changes.
  const qc = useQueryClient()
  // The edU pack: whoever runs an institution (or has none yet) first picks
  // the free trial or the pack on bhusku.com; on Free some pages are locked.
  const edu = useEduPlan()
  const { ownRoles, current: org, loading: orgLoading, platformOwner } = useOrg()
  const askToChoose = edu.loaded && !edu.full && edu.trialAvailable && !orgLoading && !platformOwner && (!org || ownRoles.includes('admin')) && !AUTH_PAGES.includes(path)
  useEffect(() => {
    if (askToChoose) chooseOnBhusku()
  }, [askToChoose])
  const locked = edu.full ? null : packFeature(path)
  useEffect(() => {
    void qc.invalidateQueries({ queryKey: ['setup'] })
    void qc.invalidateQueries({ queryKey: ['waiting'] })
  }, [path, qc])

  // Sign-in and sign-up draw their own page, with no menu around them.
  if (AUTH_PAGES.includes(path)) return <Outlet />
  if (askToChoose) return <p className="p-6 text-sm text-muted">Opening bhusku to start your free trial or the edU pack</p>

  const toggle = () =>
    setOpen((o) => {
      if (!narrow) {
        try {
          localStorage.setItem(COLLAPSE_KEY, o ? '1' : '0')
        } catch {
          /* private window: the choice is not kept */
        }
      }
      return !o
    })
  const wide = open || narrow

  return (
    <div className="flex h-screen overflow-hidden bg-canvas">
      <a href="#main" className="sr-only z-[60] rounded-md bg-ink px-3 py-2 text-sm font-semibold text-white focus:not-sr-only focus:fixed focus:left-3 focus:top-3 print:hidden">
        Skip to content
      </a>

      {narrow && open && <div aria-hidden="true" onClick={() => setOpen(false)} className="fixed inset-0 z-40 bg-ink/45 print:hidden" />}

      <aside
        aria-label="Menu"
        className={`flex shrink-0 flex-col overflow-hidden border-r border-line bg-white transition-[width,transform] duration-200 print:hidden ${
          narrow ? `fixed inset-y-0 left-0 z-50 w-60 ${open ? 'translate-x-0 shadow-2xl' : '-translate-x-full'}` : open ? 'w-60' : 'w-16'
        }`}
      >
        {/* The apps grid sits at the far top left on every page of every bhusku app, before the name. */}
        <div className={`flex h-14 shrink-0 items-center border-b border-line ${wide ? 'justify-between pl-2 pr-2' : 'justify-center'}`}>
          <div className="flex min-w-0 items-center gap-1">
            <MyAppsButton />
            {wide && <BrandLockup />}
          </div>
          {wide && (
            <button
              type="button"
              onClick={narrow ? () => setOpen(false) : toggle}
              aria-label="Collapse menu"
              aria-expanded
              className="grid size-8 place-items-center rounded-lg text-muted hover:bg-mist"
            >
              <Icon name="left" size={16} />
            </button>
          )}
        </div>
        {!wide && (
          <div className="flex shrink-0 justify-center border-b border-line py-1.5">
            <button type="button" onClick={toggle} aria-label="Expand menu" aria-expanded={false} className="grid size-8 place-items-center rounded-lg text-muted hover:bg-mist">
              <Icon name="right" size={16} />
            </button>
          </div>
        )}

        {wide && (
          <div className="shrink-0 space-y-2 border-b border-line px-3.5 py-3">
            <OrgPicker open={wide} />
            <YearPicker />
            <Switcher align="left" />
          </div>
        )}
        {/* On a phone the search sits in the top bar instead, in reach without opening the menu. */}
        {!narrow && (
          <div className={`shrink-0 pt-2 ${wide ? 'px-2' : 'flex justify-center'}`}>
            <Search pages={places} compact={!wide} />
          </div>
        )}

        <nav aria-label="Main" className="flex-1 overflow-y-auto overflow-x-hidden px-2 pb-2 pt-2">
          {sections.map((s, si) => (
            <div key={s.heading || 'top'} className={si > 0 ? 'mt-2' : ''}>
              {s.heading &&
                (wide ? (
                  <p className="select-none px-2.5 pb-1 pt-2.5 text-[10px] font-extrabold uppercase tracking-[0.08em] text-subtle">{s.heading}</p>
                ) : (
                  <div className="mx-2.5 my-2 h-px bg-line" />
                ))}
              {s.items.map((item) => {
                const hit = moduleOf(ms, path)
                const here =
                  item.key !== undefined ? hit?.module.key === item.key && !hit.page.featured : item.exact ? path === item.to : path === item.to || path.startsWith(item.to + '/')
                if (item.soon)
                  return (
                    <span
                      key={item.key}
                      aria-disabled="true"
                      title={wide ? 'Coming soon' : `${item.label}, coming soon`}
                      className={`mb-0.5 flex cursor-default items-center rounded-lg text-sm font-medium text-subtle/70 ${wide ? 'gap-2.5 px-2.5 py-2' : 'justify-center py-2.5'}`}
                    >
                      <Icon name={item.icon} className="shrink-0" />
                      {wide && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                      {wide && <span className="rounded bg-canvas px-1.5 text-[10px] font-bold uppercase tracking-wide">Soon</span>}
                      {wide && (
                        <span aria-hidden="true" className="text-[11px] font-bold tabular-nums">
                          {item.n}
                        </span>
                      )}
                    </span>
                  )
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    title={wide ? undefined : item.label}
                    aria-current={here ? 'page' : undefined}
                    className={`relative mb-0.5 flex items-center rounded-lg text-sm transition-colors ${wide ? 'gap-2.5 px-2.5 py-2' : 'justify-center py-2.5'} ${
                      item.star
                        ? `${here ? 'bg-gold-100 ring-1 ring-gold/40' : 'revu-star hover:ring-1 hover:ring-gold/40'} font-bold text-gold-600`
                        : here
                          ? 'bg-mist font-semibold text-ink'
                          : 'font-medium text-muted hover:bg-canvas hover:text-ink'
                    }`}
                  >
                    {here && !item.star && wide && <span aria-hidden="true" className="absolute inset-y-1.5 left-0 w-[3px] rounded-r bg-brand" />}
                    <Icon name={item.icon} className={`shrink-0 ${item.star ? 'fill-gold text-gold' : here ? 'text-brand' : 'text-slate-400'}`} />
                    {wide && <span className="min-w-0 flex-1 truncate">{item.label}</span>}
                    {item.to === '/' && waits > 0 && (
                      <span className={`grid min-w-5 place-items-center rounded-full bg-amber-500 px-1 text-[11px] font-bold text-white ${wide ? '' : 'absolute -mt-6 ml-6'}`} aria-label={`${waits} waiting for you`}>
                        {waits}
                      </span>
                    )}
                    {wide && item.n !== undefined && (
                      <span aria-hidden="true" className="text-[11px] font-bold tabular-nums text-subtle">
                        {item.n}
                      </span>
                    )}
                  </Link>
                )
              })}
            </div>
          ))}
        </nav>

      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {narrow && (
          <div className="flex h-14 shrink-0 items-center gap-2.5 border-b border-line bg-white px-2.5 print:hidden">
            <MyAppsButton />
            <BrandLockup />
            <span className="flex-1" />
            <Search pages={places} compact />
            <button type="button" onClick={() => setOpen(true)} aria-label="Open menu" className="grid size-10 place-items-center rounded-lg border border-line text-muted">
              <Icon name="menu" size={19} />
            </button>
            <Account />
          </div>
        )}
        {/* The account sits at the top right, as in every bhusku app; the bar lines up with the menu's top. */}
        {!narrow && (
          <div className="flex h-14 shrink-0 items-center justify-end border-b border-line bg-white px-5 print:hidden">
            <Account />
          </div>
        )}
        {/* With the menu collapsed, a page takes the room it gave up: the page-wide containers lose their cap. */}
        <main id="main" tabIndex={-1} className="flex-1 overflow-y-auto outline-none" style={wide ? undefined : FULL_WIDTH}>
          <PreviewBanner />
          <StepBar ms={ms} path={path} />
          {locked ? <PackLock feature={locked} /> : <Outlet />}
        </main>
      </div>
    </div>
  )
}
