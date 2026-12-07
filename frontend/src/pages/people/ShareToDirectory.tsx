import { useEffect, useState } from 'react'
import { compare, DirectoryError, forgetComparison, shareStaff, shareStudents, type Comparison } from '../../lib/directory'

/** A chip with a blinking dot: something is waiting. */
function Chip({ label, title, onClick, busy }: { label: string; title: string; onClick: () => void; busy?: boolean }) {
  return (
    <button
      type="button"
      title={title}
      onClick={onClick}
      disabled={busy}
      className="inline-flex items-center gap-2 rounded-full border border-amber-300 bg-amber-50 px-3 py-1.5 text-sm font-semibold text-amber-900 hover:bg-amber-100 disabled:opacity-60"
    >
      <span className="relative flex h-2 w-2">
        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-amber-500 opacity-75" />
        <span className="relative inline-flex h-2 w-2 rounded-full bg-amber-500" />
      </span>
      {label}
    </button>
  )
}

/**
 * revU and the bhusku directory: a blinking chip for records the directory has that revU does
 * not (bring them in), and for revU's records the directory does not have (share them).
 */
export function ShareToDirectory({ orgId, kind, onBringIn }: { orgId: string; kind: 'student' | 'staff'; onBringIn: () => void }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const [diff, setDiff] = useState<Comparison | null>(null)

  useEffect(() => {
    let live = true
    void compare(orgId, kind).then((c) => live && setDiff(c))
    return () => {
      live = false
    }
  }, [orgId, kind])

  const share = async () => {
    setBusy(true)
    setMsg('')
    try {
      const r = kind === 'student' ? await shareStudents(orgId) : await shareStaff(orgId)
      forgetComparison(orgId, kind)
      setDiff(await compare(orgId, kind, true))
      setMsg(r.problems.length ? `Shared ${r.added + r.updated}; ${r.problems.length} need fixing` : 'Shared')
    } catch (e) {
      setMsg(e instanceof DirectoryError ? e.message : 'Could not share. Try again.')
    } finally {
      setBusy(false)
      setTimeout(() => setMsg(''), 5000)
    }
  }

  if (!diff) return null
  const inbound = diff.readable ? diff.notInApp : 0
  const outbound = diff.notShared
  return (
    <>
      {inbound > 0 && <Chip label={`${inbound} new from bhusku`} title="In your bhusku directory, not in revU yet" onClick={onBringIn} />}
      {outbound > 0 && <Chip label={busy ? 'Sharing' : `${outbound} to share`} title="In revU, not in your bhusku directory yet" onClick={() => void share()} busy={busy} />}
      {msg && <span className="text-sm font-semibold text-muted">{msg}</span>}
    </>
  )
}
