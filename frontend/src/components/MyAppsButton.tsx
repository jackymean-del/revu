// "My apps": the same button in every bhusku app. It opens a panel of all
// the bhusku apps; the person picks one (it opens signed in: one bhusku
// account signs in to all of them) or closes the panel. Inline styles and
// no dependencies, so it looks and works the same in every app.

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from 'react'
import { createPortal } from 'react-dom'

const ACCOUNT_URL = 'https://bhusku.com/account'

const APPS = [
  { base: 'sched', href: 'https://app.schedu.bhusku.com/dashboard', hosts: ['app.schedu.bhusku.com', 'schedu.bhusku.com'], line: 'Timetables, substitutions and workload' },
  { base: 'form', href: 'https://formu.bhusku.com/continue', hosts: ['formu.bhusku.com'], line: 'Forms, responses and approvals' },
  { base: 'rev', href: 'https://app.revu.bhusku.com/', hosts: ['app.revu.bhusku.com'], line: 'Assessments, marks and progress reports' },
  { base: 'exec', href: 'https://app.execu.bhusku.com/', hosts: ['app.execu.bhusku.com'], line: 'Daily work planning for teams' },
  { base: 'doc', href: '', hosts: [], line: 'Documents, organised and under control' },
]

const WIDTH = 300
const INK = '#13111E'

function Grid() {
  return (
    <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden="true" focusable="false">
      <rect x="0.5" y="0.5" width="5.5" height="5.5" rx="1.5" fill="currentColor" />
      <rect x="8" y="0.5" width="5.5" height="5.5" rx="1.5" fill="currentColor" opacity="0.65" />
      <rect x="0.5" y="8" width="5.5" height="5.5" rx="1.5" fill="currentColor" opacity="0.65" />
      <rect x="8" y="8" width="5.5" height="5.5" rx="1.5" fill="#B3A9FF" />
    </svg>
  )
}

/**
 * compact: icon only. href: go straight to that page instead of opening the
 * panel (bhusku.com, where the account page is itself the apps page).
 */
export function MyAppsButton({ compact = false, href }: { compact?: boolean; href?: string }) {
  const [open, setOpen] = useState(false)
  const [pos, setPos] = useState<CSSProperties>({})
  const button = useRef<HTMLButtonElement>(null)
  const panel = useRef<HTMLDivElement>(null)
  const here = typeof window === 'undefined' ? '' : window.location.hostname

  // Below the button when there is room, otherwise above it (as at the foot
  // of a side menu); kept inside the window.
  useLayoutEffect(() => {
    if (!open || !button.current) return
    const place = () => {
      const r = button.current!.getBoundingClientRect()
      const w = Math.min(WIDTH, window.innerWidth - 16)
      const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8))
      const below = window.innerHeight - r.bottom
      setPos(below >= 380 || below >= r.top ? { top: r.bottom + 8, left, width: w } : { bottom: window.innerHeight - r.top + 8, left, width: w })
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

  const look: CSSProperties = {
    display: 'inline-flex',
    alignItems: 'center',
    gap: 6,
    height: 32,
    padding: compact ? '0 9px' : '0 12px',
    border: 'none',
    borderRadius: 999,
    background: INK,
    color: '#FFFFFF',
    fontSize: 12.5,
    fontWeight: 700,
    lineHeight: 1,
    whiteSpace: 'nowrap',
    flexShrink: 0,
    cursor: 'pointer',
    fontFamily: 'inherit',
    textDecoration: 'none',
  }
  const label = (
    <>
      <Grid />
      {!compact && <span>My apps</span>}
    </>
  )
  if (href) {
    return (
      <a href={href} title="My apps and your bhusku account" aria-label="My apps" style={look}>
        {label}
      </a>
    )
  }

  return (
    <>
      <button
        ref={button}
        type="button"
        onClick={() => setOpen(o => !o)}
        title="My apps: open another bhusku app"
        aria-label="My apps"
        aria-haspopup="dialog"
        aria-expanded={open}
        style={look}
      >
        {label}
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
              background: '#FFFFFF',
              border: '1px solid #ECE8FF',
              borderRadius: 16,
              boxShadow: '0 18px 48px -12px rgba(19,17,30,0.28)',
              padding: 8,
              fontFamily: 'inherit',
              color: INK,
              textAlign: 'left',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '6px 8px 8px 10px' }}>
              <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '0.12em', textTransform: 'uppercase', color: '#9A95BC' }}>bhusku apps</span>
              <button
                type="button"
                onClick={() => setOpen(false)}
                aria-label="Close"
                style={{ width: 28, height: 28, border: 'none', borderRadius: 8, background: 'transparent', color: '#8A86A8', fontSize: 18, lineHeight: 1, cursor: 'pointer' }}
              >
                ×
              </button>
            </div>
            {APPS.map(a => {
              const current = a.hosts.includes(here)
              const soon = !a.href
              const inner = (
                <>
                  <span
                    aria-hidden="true"
                    style={{ width: 34, height: 34, borderRadius: 10, background: soon ? '#E9E6F5' : 'linear-gradient(135deg, #8879EC, #6F62D9)', flexShrink: 0, display: 'block' }}
                  >
                    <svg viewBox="0 0 100 100" width="34" height="34" style={{ display: 'block' }}>
                      <path d="M31 21 C28.5 39 28 56 33.5 67 C39 77.5 48.5 80.5 56.5 80.5 C68.5 80.5 76.5 70.5 76.5 56.1 C76.5 43 70 33.6 61.5 33.6 C54.5 33.6 49.5 39.9 49.5 48.4 C49.5 53.6 51 57.4 53.5 61.1" fill="none" stroke={soon ? '#B7B1D6' : '#FFFFFF'} strokeWidth={11.5} strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                  <span style={{ minWidth: 0, flex: 1 }}>
                    <span style={{ display: 'block', fontSize: 14.5, fontWeight: 800, color: soon ? '#9A95BC' : INK }}>
                      {a.base}
                      <span style={{ color: soon ? '#B3A9D9' : '#685DBC' }}>U</span>
                      {current && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: '#027A48' }}>You are here</span>}
                      {soon && <span style={{ marginLeft: 8, fontSize: 11, fontWeight: 700, color: '#B7791F' }}>Coming soon</span>}
                    </span>
                    <span style={{ display: 'block', fontSize: 12.5, color: '#5B6280', marginTop: 1, lineHeight: 1.4 }}>{a.line}</span>
                  </span>
                </>
              )
              const row: CSSProperties = { display: 'flex', alignItems: 'center', gap: 12, padding: '9px 10px', borderRadius: 12, textDecoration: 'none', color: 'inherit' }
              if (soon || current) {
                return (
                  <div key={a.base} style={{ ...row, background: current ? '#F6F4FF' : 'transparent' }} aria-current={current ? 'page' : undefined}>
                    {inner}
                  </div>
                )
              }
              return (
                <a
                  key={a.base}
                  href={a.href}
                  style={row}
                  onMouseEnter={e => (e.currentTarget.style.background = '#F6F4FF')}
                  onMouseLeave={e => (e.currentTarget.style.background = 'transparent')}
                  onFocus={e => (e.currentTarget.style.background = '#F6F4FF')}
                  onBlur={e => (e.currentTarget.style.background = 'transparent')}
                >
                  {inner}
                </a>
              )
            })}
            <a
              href={ACCOUNT_URL}
              style={{ display: 'block', margin: '8px 2px 2px', padding: '11px 12px', borderRadius: 10, background: '#F6F4FF', textAlign: 'center', fontSize: 13, fontWeight: 700, color: INK, textDecoration: 'none' }}
            >
              My account and all apps
            </a>
          </div>,
          document.body,
        )}
    </>
  )
}
