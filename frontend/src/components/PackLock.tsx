import { PACK_URL } from '../lib/edu-plan'

/** What a locked page shows instead. */
export function PackLock({ feature }: { feature: string }) {
  return (
    <div className="mx-auto max-w-xl p-6">
      <div className="rounded-xl border border-line bg-white p-6 text-center">
        <p className="text-sm font-bold text-ink">{feature} is part of the edU pack</p>
        <p className="mt-1 text-sm text-muted">On the Free plan revU keeps marks entry and results. One bhusku subscription unlocks every feature of revU, schedU, formU and execU.</p>
        <a href={PACK_URL} className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:opacity-90">
          See the edU pack
        </a>
      </div>
    </div>
  )
}
