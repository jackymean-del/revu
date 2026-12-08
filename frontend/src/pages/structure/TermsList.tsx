import { useState } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { createStructure, listStructure, orderPeriods, removeStructure, updateStructure, type Period } from '../../api/client'
import { ApiError } from '../../api/problem'
import { useT } from '../../lib/terminology/terms-context'

type Props = { orgId: string; yearId: string; canEdit: boolean }

const input = 'rounded-md border border-line bg-white px-2 py-1.5 text-sm focus:border-brand focus:outline-none disabled:border-transparent disabled:bg-transparent'
const iconButton = 'grid size-7 place-items-center rounded-md text-muted hover:bg-mist hover:text-ink disabled:opacity-30 disabled:hover:bg-transparent'
const message = (e: unknown) => (e instanceof ApiError ? e.message : 'That did not save. Try again.')

/**
 * The terms of a year in order. Drag a row, or use its arrows, to move it;
 * the order follows. A name or day changes where it is typed, and the days
 * may wait until they are known.
 */
export function TermsList({ orgId, yearId, canEdit }: Props) {
  const t = useT()
  const qc = useQueryClient()
  const key = ['structure', orgId, 'periods', { yearId }]
  const terms = (useQuery({ queryKey: key, queryFn: ({ signal }) => listStructure<Period>(orgId, 'periods', { yearId }, signal) }).data ?? []).sort((a, b) => a.seq - b.seq)
  const [fresh, setFresh] = useState({ name: '', startsOn: '', endsOn: '' })
  const [error, setError] = useState('')
  const [dragging, setDragging] = useState<string | null>(null)
  const [over, setOver] = useState<string | null>(null)
  const refresh = () => qc.invalidateQueries({ queryKey: ['structure', orgId] })
  const fail = (e: unknown) => setError(message(e))

  const add = useMutation({
    mutationFn: () => createStructure(orgId, 'periods', { yearId, name: fresh.name.trim(), startsOn: fresh.startsOn, endsOn: fresh.endsOn }),
    onMutate: () => setError(''),
    onSuccess: () => setFresh({ name: '', startsOn: '', endsOn: '' }),
    onError: fail,
    onSettled: refresh,
  })
  const save = useMutation({
    mutationFn: (p: Period) => updateStructure(orgId, 'periods', p.id, { yearId, name: p.name.trim(), kind: p.kind, startsOn: p.startsOn ?? '', endsOn: p.endsOn ?? '' }),
    onMutate: () => setError(''),
    onError: fail,
    onSettled: refresh,
  })
  const remove = useMutation({ mutationFn: (id: string) => removeStructure(orgId, 'periods', id), onMutate: () => setError(''), onError: fail, onSettled: refresh })
  const order = useMutation({
    mutationFn: (ids: string[]) => orderPeriods(orgId, yearId, ids),
    // Shown in the new order at once; the server's numbering follows.
    onMutate: (ids) => {
      setError('')
      qc.setQueryData<Period[]>(key, (old) => old?.map((p) => ({ ...p, seq: ids.indexOf(p.id) + 1 || p.seq })))
    },
    onError: fail,
    onSettled: refresh,
  })

  const move = (from: number, to: number) => {
    if (to < 0 || to >= terms.length || from === to) return
    const ids = terms.map((p) => p.id)
    const [id] = ids.splice(from, 1)
    ids.splice(to, 0, id)
    order.mutate(ids)
  }
  const termWord = t('period.term', { lower: true })
  const busy = order.isPending || save.isPending || remove.isPending

  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-xl border border-line bg-white">
        {terms.length === 0 && (
          <p className="px-4 py-3 text-sm text-muted">
            No {t('period.term', { count: 2, lower: true })} in this {t('period.year', { lower: true })} yet.
          </p>
        )}
        <ol className="divide-y divide-line">
          {terms.map((p, i) => (
            <li
              key={p.id}
              draggable={canEdit}
              onDragStart={(e) => (setDragging(p.id), (e.dataTransfer.effectAllowed = 'move'))}
              onDragOver={(e) => (e.preventDefault(), setOver(p.id))}
              onDragLeave={() => setOver((o) => (o === p.id ? null : o))}
              onDrop={(e) => {
                e.preventDefault()
                if (dragging)
                  move(
                    terms.findIndex((x) => x.id === dragging),
                    i,
                  )
                setDragging(null)
                setOver(null)
              }}
              onDragEnd={() => (setDragging(null), setOver(null))}
              className={`flex flex-wrap items-center gap-2 px-3 py-2 ${dragging === p.id ? 'opacity-40' : ''} ${over === p.id && dragging !== p.id ? 'bg-mist' : ''}`}
            >
              {canEdit && (
                <span className="flex items-center">
                  <span aria-hidden className="cursor-grab px-1 text-muted select-none" title="Drag to move">
                    ⋮⋮
                  </span>
                  <button type="button" className={iconButton} aria-label={`Move ${p.name} up`} disabled={i === 0 || busy} onClick={() => move(i, i - 1)}>
                    ↑
                  </button>
                  <button type="button" className={iconButton} aria-label={`Move ${p.name} down`} disabled={i === terms.length - 1 || busy} onClick={() => move(i, i + 1)}>
                    ↓
                  </button>
                </span>
              )}
              <span className="w-5 text-center text-xs font-semibold text-muted tabular-nums">{i + 1}</span>
              <input
                aria-label={`Name of ${termWord} ${i + 1}`}
                className={`${input} min-w-40 flex-1 font-semibold`}
                defaultValue={p.name}
                key={p.name}
                disabled={!canEdit}
                onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== p.name && save.mutate({ ...p, name: e.target.value })}
                onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
              />
              <label className="flex items-center gap-1 text-xs text-muted">
                From
                <input
                  type="date"
                  aria-label={`${p.name} starts`}
                  className={input}
                  value={p.startsOn ?? ''}
                  disabled={!canEdit}
                  onChange={(e) => e.target.value !== (p.startsOn ?? '') && save.mutate({ ...p, startsOn: e.target.value })}
                />
              </label>
              <label className="flex items-center gap-1 text-xs text-muted">
                to
                <input
                  type="date"
                  aria-label={`${p.name} ends`}
                  className={input}
                  value={p.endsOn ?? ''}
                  disabled={!canEdit}
                  onChange={(e) => e.target.value !== (p.endsOn ?? '') && save.mutate({ ...p, endsOn: e.target.value })}
                />
              </label>
              {canEdit && (
                <button
                  type="button"
                  aria-label={`Remove ${p.name}`}
                  title="Remove"
                  className="grid size-7 place-items-center rounded-md text-muted hover:bg-red-50 hover:text-red-700"
                  disabled={busy}
                  onClick={() => remove.mutate(p.id)}
                >
                  ✕
                </button>
              )}
            </li>
          ))}
        </ol>
        {canEdit && (
          <form
            className="flex flex-wrap items-center gap-2 border-t border-line bg-canvas/50 px-3 py-2"
            onSubmit={(e) => {
              e.preventDefault()
              if (fresh.name.trim()) add.mutate()
            }}
          >
            <input
              aria-label={`New ${termWord}`}
              placeholder={`New ${termWord}, such as ${t('period.term')} ${terms.length + 1}`}
              className={`${input} min-w-40 flex-1`}
              value={fresh.name}
              onChange={(e) => setFresh({ ...fresh, name: e.target.value })}
            />
            <label className="flex items-center gap-1 text-xs text-muted">
              From
              <input
                type="date"
                aria-label={`New ${termWord} starts`}
                className={input}
                value={fresh.startsOn}
                onChange={(e) => setFresh({ ...fresh, startsOn: e.target.value })}
              />
            </label>
            <label className="flex items-center gap-1 text-xs text-muted">
              to
              <input type="date" aria-label={`New ${termWord} ends`} className={input} value={fresh.endsOn} onChange={(e) => setFresh({ ...fresh, endsOn: e.target.value })} />
            </label>
            <button
              type="submit"
              className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-50"
              disabled={!fresh.name.trim() || add.isPending}
            >
              Add
            </button>
          </form>
        )}
      </div>
      {error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          {error}
        </p>
      )}
      {canEdit && terms.length > 1 && <p className="text-xs text-muted">Drag a row, or use its arrows, to change the order. The days are optional.</p>}
    </div>
  )
}
