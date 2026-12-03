import { useEffect, useState, type ReactNode } from 'react'
import { EduPlanContext, OPEN, type EduPlan } from './edu-plan'

const STATUS_URL = 'https://schedu-production.up.railway.app/api/v1/edu/status'

/** Asks the bhusku server, once per signed-in person, whether the edU pack covers them. */
export function EduPlanProvider({ signedIn, userKey, getToken, children }: { signedIn: boolean; userKey: string; getToken: () => Promise<string | null>; children: ReactNode }) {
  const [plan, setPlan] = useState<EduPlan>({ loaded: false, full: true, trialAvailable: false })
  useEffect(() => {
    if (!signedIn) {
      setPlan(OPEN)
      return
    }
    let live = true
    void (async () => {
      try {
        const token = await getToken()
        const res = await fetch(STATUS_URL, { headers: token ? { Authorization: `Bearer ${token}` } : {} })
        if (!res.ok) throw new Error(String(res.status))
        const s = (await res.json()) as { active?: boolean; trialAvailable?: boolean; apps?: string[] }
        if (live) setPlan({ loaded: true, full: !!s.active && (!s.apps || s.apps.includes('revu')), trialAvailable: !!s.trialAvailable })
      } catch {
        if (live) setPlan(OPEN)
      }
    })()
    return () => {
      live = false
    }
  }, [signedIn, userKey, getToken])
  return <EduPlanContext value={plan}>{children}</EduPlanContext>
}

