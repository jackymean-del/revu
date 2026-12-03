// revU and the edU pack: one bhusku subscription (bought on bhusku.com) that unlocks the paid
// features of every bhusku app. The bhusku server says whether the signed-in account has it,
// through its trial, its own pack or an institution's. Free keeps marks entry and results;
// progress reports, analysis, holistic progress and re-exams need the pack. If the server cannot
// be reached, nothing is locked: a network problem must never take features away.
import { createContext, useContext } from 'react'

export const PACK_URL = 'https://bhusku.com/account'

export interface EduPlan {
  loaded: boolean
  /** Every feature is on: the pack, an institution's pack, or the free trial. */
  full: boolean
  /** Never tried and never paid: asked to choose on bhusku.com first. */
  trialAvailable: boolean
}

export const OPEN: EduPlan = { loaded: true, full: true, trialAvailable: false }
export const EduPlanContext = createContext<EduPlan>(OPEN)
export const useEduPlan = () => useContext(EduPlanContext)

/** Send someone who has not chosen yet to bhusku.com to pick the trial or the pack, then back. */
export function chooseOnBhusku() {
  window.location.href = `${PACK_URL}?choose=revU&next=${encodeURIComponent(window.location.href)}`
}

/** Pages that need the edU pack, by the start of their path. */
const PACK_PAGES: { prefix: string; feature: string }[] = [
  { prefix: '/reports', feature: 'Progress reports' },
  { prefix: '/report/', feature: 'Progress reports' },
  { prefix: '/analysis', feature: 'Analysis' },
  { prefix: '/holistic', feature: 'Holistic progress' },
  { prefix: '/settings/levels', feature: 'Holistic progress' },
  { prefix: '/reexam', feature: 'Re-exams' },
]

/** The pack feature a page belongs to, or null when Free has it. Pure. */
export function packFeature(path: string): string | null {
  return PACK_PAGES.find((p) => path === p.prefix || path.startsWith(p.prefix.endsWith('/') ? p.prefix : `${p.prefix}/`))?.feature ?? null
}

