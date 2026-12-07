import { useEffect, useState } from 'react'
import { Icon } from '../../components/Icon'
import { compare, DIRECTORY_PAGE, DirectoryError, forgetComparison, shareStaff, shareStudents, type Comparison, type ShareResult } from '../../lib/directory'
import { useT } from '../../lib/terminology/terms-context'

const tool =
  'inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink shadow-card hover:border-brand hover:text-brand disabled:opacity-50'

/**
 * revU and the bhusku directory side by side: a notice when the directory has records revU does
 * not, or revU has records the directory does not, with the button for each. Sharing sends revU's
 * students or staff to the directory, matched by admission or employee number.
 */
export function ShareToDirectory({ orgId, kind, onBringIn }: { orgId: string; kind: 'student' | 'staff'; onBringIn: () => void }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ShareResult | null>(null)
  const [error, setError] = useState('')
  const [diff, setDiff] = useState<Comparison | null>(null)
  const who = kind === 'student' ? t('person.student', { count: 2, lower: true }) : 'staff'

  useEffect(() => {
    let live = true
    void compare(orgId, kind).then((c) => live && setDiff(c))
    return () => {
      live = false
    }
  }, [orgId, kind])

  const share = async () => {
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setResult(kind === 'student' ? await shareStudents(orgId) : await shareStaff(orgId))
      forgetComparison(orgId, kind)
      setDiff(await compare(orgId, kind, true))
    } catch (e) {
      setError(e instanceof DirectoryError ? e.message : 'Could not share with the bhusku directory. Try again.')
    } finally {
      setBusy(false)
    }
  }

  const missingHere = diff?.readable ? diff.notInApp : 0
  const missingThere = diff?.notShared ?? 0

  return (
    <>
      <button type="button" className={tool} onClick={() => void share()} disabled={busy} title="Send these records to your bhusku directory so other bhusku apps can use them">
        <Icon name="upload" size={16} /> {busy ? 'Sharing' : 'Share with bhusku directory'}
      </button>
      {(missingHere > 0 || missingThere > 0) && !result && (
        <div role="status" className="basis-full rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <span className="font-semibold">bhusku directory: </span>
          {missingHere > 0 && (
            <span>
              {missingHere} {kind === 'student' ? t('person.student', { count: missingHere, lower: true }) : 'staff'} there {missingHere === 1 ? 'is' : 'are'} not in revU yet.{' '}
              <button type="button" className="font-semibold text-brand underline" onClick={onBringIn}>
                Bring them in
              </button>
              {missingThere > 0 ? '. ' : ''}
            </span>
          )}
          {missingThere > 0 && (
            <span>
              {missingThere} of revU&apos;s {who} {missingThere === 1 ? 'is' : 'are'} not in the directory yet.{' '}
              <button type="button" className="font-semibold text-brand underline" disabled={busy} onClick={() => void share()}>
                Share them
              </button>
            </span>
          )}
        </div>
      )}
      {(result || error) && (
        <div role="status" className={`basis-full rounded-lg border p-3 text-sm ${error ? 'border-red-200 bg-red-50 text-red-800' : 'border-line bg-mist text-ink'}`}>
          {error || (
            <>
              <b>Shared with the bhusku directory:</b> {result!.added} added, {result!.updated} updated{result!.skipped ? `, ${result!.skipped} not shared` : ''}.{' '}
              {result!.note && <span>{result!.note} </span>}
              <a className="font-semibold text-brand underline" href={DIRECTORY_PAGE} target="_blank" rel="noreferrer">
                Choose which apps can use them
              </a>
              {result!.problems.length > 0 && (
                <ul className="mt-2 list-disc pl-5 text-xs text-muted">
                  {result!.problems.map((p) => (
                    <li key={p}>{p}</li>
                  ))}
                </ul>
              )}
            </>
          )}
        </div>
      )}
    </>
  )
}
