/** The revU wordmark: "rev", then the drawn U with its gold dot. The name is the logo. */
export function BrandLockup() {
  return (
    <span role="img" aria-label="revU" className="inline-flex items-center">
      <span className="whitespace-nowrap text-[22px] font-extrabold leading-none tracking-[-0.02em] text-ink">
        rev<UMark />
      </span>
    </span>
  )
}

/** The drawn U that ends every bhusku name, the same in every app: about 30% taller than the lowercase letters, on the line, with the gold dot. */
export function UMark({ color = '#685DBC', dot = '#D4920E' }: { color?: string; dot?: string }) {
  return (
    <svg viewBox="0 0 57.6 72" aria-hidden="true" style={{ display: 'inline-block', width: '0.576em', height: '0.72em', verticalAlign: '-0.02em', marginLeft: '0.035em', overflow: 'visible' }}>
      <path d="M7.5 7.5 V43.2 A21.3 21.3 0 0 0 50.1 43.2 V29.1" fill="none" stroke={color} strokeWidth={15} strokeLinecap="round" />
      <circle cx="50.1" cy="8.1" r="7.5" fill={dot} />
    </svg>
  )
}
