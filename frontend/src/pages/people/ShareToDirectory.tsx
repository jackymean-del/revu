import { useState } from 'react'
import { Icon } from '../../components/Icon'
import { DIRECTORY_PAGE, DirectoryError, shareStaff, shareStudents, type ShareResult } from '../../lib/directory'
import { useT } from '../../lib/terminology/terms-context'

const tool =
  'inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-2 text-sm font-semibold text-ink shadow-card hover:border-brand hover:text-brand disabled:opacity-50'

/**
 * Sends revU's students or staff to the bhusku directory, where the organization can let its other
 * apps use them. Matched by admission or employee number, so sharing again updates.
 */
export function ShareToDirectory({ orgId, kind }: { orgId: string; kind: 'student' | 'staff' }) {
  const t = useT()
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<ShareResult | null>(null)
  const [error, setError] = useState('')
  const who = kind === 'student' ? t('person.student', { count: 2, lower: true }) : 'staff'

  const share = async () => {
    if (!window.confirm(`Share every one of revU's ${who} with your bhusku directory? Records already there are updated; nothing is deleted.`)) return
    setBusy(true)
    setError('')
    setResult(null)
    try {
      setResult(kind === 'student' ? await shareStudents(orgId) : await shareStaff(orgId))
    } catch (e) {
      setError(e instanceof DirectoryError ? e.message : 'Could not share with the bhusku directory. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button type="button" className={tool} onClick={() => void share()} disabled={busy} title="Send these records to your bhusku directory so other bhusku apps can use them">
        <Icon name="upload" size={16} /> {busy ? 'Sharing' : 'Share with bhusku directory'}
      </button>
      {(result || error) && (
        <div role="status" className={`basis-full rounded-lg border p-3 text-sm ${error ? 'border-red-200 bg-red-50 text-red-800' : 'border-line bg-mist text-ink'}`}>
          {error || (
            <>
              <b>Shared with the bhusku directory:</b> {result!.added} added, {result!.updated} updated{result!.skipped ? `, ${result!.skipped} not shared` : ''}.{' '}
              {result!.note && <span>{result!.note} </span>}
              <a className="font-semibold text-brand underline" href={`${DIRECTORY_PAGE}`} target="_blank" rel="noreferrer">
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
