import { useEffect, type ReactNode } from 'react'
import { Icon } from './Icon'

/** A panel that slides in from the right over the page; Escape or the backdrop closes it. */
export function Drawer({ title, onClose, children, wide = false }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  useOverlay(onClose)
  return (
    <div className="fixed inset-0 z-40 flex justify-end">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-slate-900/30" />
      <div role="dialog" aria-modal="true" aria-label={title} className={`revu-in relative flex h-full w-full flex-col bg-canvas shadow-lift ${wide ? 'max-w-3xl' : 'max-w-xl'}`}>
        <div className="flex items-center justify-between gap-3 border-b border-line bg-white px-5 py-3">
          <h2 className="text-lg font-extrabold">{title}</h2>
          <button type="button" onClick={onClose} className="rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink">
            <Icon name="close" label="Close" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto p-5">{children}</div>
      </div>
    </div>
  )
}

/** While a panel is open: Escape closes it and the page behind stays still. */
function useOverlay(onClose: () => void) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    window.addEventListener('keydown', key)
    const was = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      window.removeEventListener('keydown', key)
      document.body.style.overflow = was
    }
  }, [onClose])
}

/** A form in the middle of the screen, clear of every edge, with its buttons always in view. */
export function Dialog({ title, hint, onClose, footer, children }: { title: string; hint?: string; onClose: () => void; footer: ReactNode; children: ReactNode }) {
  useOverlay(onClose)
  return (
    <div className="fixed inset-0 z-40 flex items-center justify-center p-4 sm:p-8">
      <button type="button" aria-label="Close" tabIndex={-1} onClick={onClose} className="absolute inset-0 bg-slate-900/40 backdrop-blur-[2px]" />
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="revu-in relative flex max-h-full w-full max-w-2xl flex-col overflow-hidden rounded-2xl bg-white shadow-lift ring-1 ring-line"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-6 py-4">
          <div>
            <h2 className="text-lg font-extrabold">{title}</h2>
            {hint && <p className="mt-0.5 text-sm text-muted">{hint}</p>}
          </div>
          <button type="button" onClick={onClose} className="-mr-2 rounded-lg p-1.5 text-muted hover:bg-canvas hover:text-ink">
            <Icon name="close" label="Close" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        <div className="flex flex-wrap items-center justify-end gap-3 border-t border-line bg-slate-50 px-6 py-3">{footer}</div>
      </div>
    </div>
  )
}
