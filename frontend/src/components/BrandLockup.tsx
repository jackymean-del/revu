/** The revU lockup: the bhusku Fader U on its tile, then "rev" + the U in lavender. */
export function BrandLockup() {
  return (
    <span className="inline-flex items-center gap-2.5">
      <span
        aria-hidden="true"
        className="inline-flex size-8 items-center justify-center rounded-[9px] bg-[linear-gradient(135deg,#8879EC,#6F62D9)] shadow-[0_1px_2px_rgba(19,17,30,0.12),inset_0_1px_0_rgba(255,255,255,0.18)]"
      >
        <svg viewBox="20 20 60 60" style={{ overflow: 'visible' }} width="19" height="19">
          <path d="M31 21 C28.5 39 28 56 33.5 67 C39 77.5 48.5 80.5 56.5 80.5 C68.5 80.5 76.5 70.5 76.5 56.1 C76.5 43 70 33.6 61.5 33.6 C54.5 33.6 49.5 39.9 49.5 48.4 C49.5 53.6 51 57.4 53.5 61.1" stroke="#fff" strokeWidth={11.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </span>
      <span className="text-[19px] font-extrabold tracking-[-0.02em] text-ink">
        rev<span className="text-brand">U</span>
      </span>
    </span>
  )
}
