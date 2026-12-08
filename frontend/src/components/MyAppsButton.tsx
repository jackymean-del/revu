// The apps grid: the same button in every bhusku app, always at the far top
// left, before the app's name (as the big suites do it). It opens the panel
// of all bhusku apps just below it; the person picks one (it opens signed
// in: one bhusku account signs in to all of them) or closes the panel.
// Inline styles and no dependencies, so it looks and works the same in
// every app.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

const ACCOUNT_URL = 'https://bhusku.com/account'

const APPS = [
  { base: 'sched', href: 'https://app.schedu.bhusku.com/dashboard', hosts: ['app.schedu.bhusku.com', 'schedu.bhusku.com'] },
  { base: 'form', href: 'https://formu.bhusku.com/continue', hosts: ['formu.bhusku.com'] },
  { base: 'rev', href: 'https://app.revu.bhusku.com/', hosts: ['app.revu.bhusku.com'] },
  { base: 'exec', href: 'https://app.execu.bhusku.com/', hosts: ['app.execu.bhusku.com'] },
  { base: 'doc', href: '', hosts: [] as string[] },
]

const WIDTH = 320
const INK = '#13111E'
const TINT = '#F6F4FF'
const CURL = 'M31 21 C28.5 39 28 56 33.5 67 C39 77.5 48.5 80.5 56.5 80.5 C68.5 80.5 76.5 70.5 76.5 56.1 C76.5 43 70 33.6 61.5 33.6 C54.5 33.6 49.5 39.9 49.5 48.4 C49.5 53.6 51 57.4 53.5 61.1'

function Waffle() {
  return (
    <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true" focusable="false">
      {[3, 10, 17].flatMap(y => [3, 10, 17].map(x => <circle key={`${x}-${y}`} cx={x} cy={y} r="2" fill="currentColor" />))}
    </svg>
  )
}

/** The props are kept so older call sites still compile; the button is the same everywhere. */
export function MyAppsButton(_props: { compact?: boolean; href?: string } = {}) {
  const [open, setOpen] = useState(false)
  const [hover, setHover] = useState(false)
  const [pos, setPos] = useState<CSSProperties>({})
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const here = typeof window === 'undefined' ? '' : window.location.hostname

  // Always just below the button, lined up with its left edge.
  useLayoutEffect(() => {
    if (!open || !button.current) return
    const place = () => {
      const r = button.current!.getBoundingClientRect()
      const w = Math.min(WIDTH, window.innerWidth - 16)
      setPos({ top: r.bottom + 8, left: Math.max(8, Math.min(r.left, window.innerWidth - w - 8)), width: w })
    }
    place()
    window.addEventListener('resize', place)
    window.addEventListener('scroll', place, true)
    return () => {
      window.removeEventListener('resize', place)
      window.removeEventListener('scroll', place, true)
    }
  }, [open])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
        button.current?.focus()
      }
    }
    const onDown = (e: MouseEvent) => {
      const t = e.target as Node
      if (!panel.current?.contains(t) && !button.current?.contains(t)) setOpen(false)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    panel.current?.querySelector<HTMLElement>('a')?.focus()
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
    }
  }, [open])

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(o => !o)}
        onMouseEnter={() => setHover(true)}
        onMouseLeave={() => setHover(false)}
        title="bhusku apps"
        aria-label="bhusku apps"
        aria-haspopup="dialog"
        aria-expanded={open}
        style={{
          display: 'grid',
          placeItems: 'center',
          width: 40,
          height: 40,
          padding: 0,
          border: 'none',
          borderRadius: 999,
          background: open ? '#F1EEFF' : hover ? TINT : 'transparent',
          color: INK,
          flexShrink: 0,
          cursor: 'pointer',
          transition: 'background-color 150ms',
        }}
      >
        <Waffle />
      </button>
      {open &&
        createPortal(
          <div
            ref={panel}
            role="dialog"
            aria-label="bhusku apps"
            style={{
              position: 'fixed',
              zIndex: 2147483000,
              ...pos,
              boxSizing: 'border-box',
              background: '#FFFFFF',
              border: '1px solid #EFEBFF',
              borderRadius: 18,
              boxShadow: '0 20px 60px -20px rgba(19,17,30,0.35)',
              padding: 16,
              fontFamily: 'inherit',
              color: INK,
              textAlign: 'center',
            }}
          >
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 4 }}>
              {APPS.map(a => {
                const current = a.hosts.includes(here)
                const soon = !a.href
                const inner = (
                  <>
                    <svg viewBox="0 0 100 100" width="36" height="36" aria-hidden="true" style={{ display: 'block' }}>
                      <defs>
                        <linearGradient id={`mab-${a.base}`} x1="0" y1="0" x2="1" y2="1">
                          <stop offset="0" stopColor="#8879EC" />
                          <stop offset="1" stopColor="#6F62D9" />
                        </linearGradient>
                      </defs>
                      <rect width="100" height="100" rx="26" fill={`url(#mab-${a.base})`} />
                      <path d={CURL} fill="none" stroke="#FFFFFF" strokeWidth={11.5} strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    <span style={{ marginTop: 6, fontSize: 13, fontWeight: 700, color: INK }}>
                      {a.base}
                      <span style={{ color: '#685DBC' }}>U</span>
                    </span>
                    {soon && <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#B7791F' }}>Soon</span>}
                    {current && <span style={{ fontSize: 9.5, fontWeight: 700, letterSpacing: '0.04em', textTransform: 'uppercase', color: '#685DBC' }}>Open</span>}
                  </>
                )
                const tile: CSSProperties = {
                  display: 'flex',
                  flexDirection: 'column',
                  alignItems: 'center',
                  padding: '12px 8px',
                  borderRadius: 12,
                  textDecoration: 'none',
                  color: 'inherit',
                  outline: 'none',
                }
                if (soon || current) {
                  return (
                    <div key={a.base} aria-current={current ? 'page' : undefined} style={{ ...tile, background: current ? TINT : 'transparent', opacity: soon ? 0.6 : 1 }}>
                      {inner}
                    </div>
                  )
                }
                return (
                  <a
                    key={a.base}
                    href={a.href}
                    style={tile}
                    onMouseEnter={e => (e.currentTarget.style.background = TINT)}
                    onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                    onFocus={e => (e.currentTarget.style.background = TINT)}
                    onBlur={e => (e.currentTarget.style.background = 'transparent')}
                  >
                    {inner}
                  </a>
                )
              })}
            </div>
            <a
              href={ACCOUNT_URL}
              style={{ display: 'block', marginTop: 12, padding: '10px 16px', borderRadius: 10, background: '#FAF9F5', fontSize: 13, fontWeight: 700, color: INK, textDecoration: 'none' }}
              onMouseEnter={e => (e.currentTarget.style.background = '#F1EEFF')}
              onMouseLeave={e => (e.currentTarget.style.background = '#FAF9F5')}
            >
              All apps and your plan
            </a>
          </div>,
          document.body,
        )}
    </>
  )
}
