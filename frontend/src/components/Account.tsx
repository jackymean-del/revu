import { useEffect, useRef, useState } from 'react'
import { useAuth, useClerk, useUser } from '@clerk/react'
import { useAuthState } from '../lib/auth-context'

const signInClass = 'rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-white hover:bg-brand-600'
const item = 'flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-semibold text-ink no-underline hover:bg-mist'

/** bhusku's own sign-in, coming back to this page afterwards. */
function bhusku(page: 'sign-in' | 'sign-up') {
  const back = typeof window === 'undefined' ? '' : window.location.href
  return `https://bhusku.com/${page}?redirect_url=${encodeURIComponent(back)}`
}

/** The signed-in person's avatar and menu: bhusku's own, like every bhusku app. */
function AvatarMenu() {
  const { signOut } = useClerk()
  const { user } = useUser()
  const [open, setOpen] = useState(false)
  const ref = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!open) return
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !ref.current?.contains(e.target as Node)) setOpen(false)
    }
    document.addEventListener('mousedown', close)
    document.addEventListener('keydown', close)
    return () => {
      document.removeEventListener('mousedown', close)
      document.removeEventListener('keydown', close)
    }
  }, [open])
  const name = user?.fullName || user?.firstName || ''
  const email = user?.primaryEmailAddress?.emailAddress || ''
  const initials =
    (name || email)
      .split(/[\s@.]+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]?.toUpperCase())
      .join('') || '?'
  return (
    <div ref={ref} className="relative">
      <button
        type="button"
        aria-label="Your account"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
        className="grid h-9 w-9 place-items-center overflow-hidden rounded-full bg-[linear-gradient(135deg,#8879EC,#6F62D9)] text-[13px] font-bold text-white ring-2 ring-white transition-shadow hover:ring-brand/30"
      >
        {user?.hasImage ? <img src={user.imageUrl} alt="" className="h-full w-full object-cover" /> : initials}
      </button>
      {open && (
        <div role="menu" className="revu-in absolute right-0 top-11 z-50 w-68 rounded-2xl border border-line bg-white p-2 shadow-lift">
          <div className="px-3 pb-3 pt-2">
            <p className="truncate text-sm font-bold text-ink">{name || 'Your account'}</p>
            {email && <p className="truncate text-xs text-subtle">{email}</p>}
          </div>
          <div className="border-t border-line pt-1.5">
            <a role="menuitem" href="https://bhusku.com/account?tab=settings" className={item}>
              Account settings
            </a>
          </div>
          <div className="mt-1.5 border-t border-line pt-1.5">
            <button role="menuitem" type="button" className={`${item} text-muted`} onClick={() => void signOut({ redirectUrl: '/' })}>
              Sign out
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

/** Sign in, or the signed-in person's menu. Nothing when Clerk is off. */
export function Account() {
  const { enabled } = useAuthState()
  if (!enabled) return null
  return <ClerkAccount />
}

function ClerkAccount() {
  const { isLoaded, isSignedIn } = useAuth()
  if (!isLoaded) return <span aria-hidden="true" className="block h-9 w-9 rounded-full bg-line" />
  if (isSignedIn) return <AvatarMenu />
  return (
    <a href={bhusku('sign-in')} className={signInClass}>
      Sign in
    </a>
  )
}

/** A sign-in button for screens that need one; nothing when Clerk is off. */
export function SignInPrompt() {
  const { enabled } = useAuthState()
  if (!enabled) return null
  return (
    <div className="mt-3 flex flex-wrap items-center gap-3">
      <a href={bhusku('sign-in')} className={signInClass}>
        Sign in
      </a>
      <a href={bhusku('sign-up')} className="text-sm font-semibold text-brand hover:text-brand-700">
        Create an account
      </a>
    </div>
  )
}
