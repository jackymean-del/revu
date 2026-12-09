import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { ImageResponse } from 'next/og'

// The picture shown when a page is shared or listed with an image: the
// wordmark (name ending in the drawn U with its gold dot), what the product
// is, and who makes it. Static PNG, rendered at build time.
export const alt = 'revU: marks, results and report cards, kept exactly'
export const size = { width: 1200, height: 630 }
export const contentType = 'image/png'
export const dynamic = 'force-static'

export default async function OpengraphImage() {
  const dir = join(process.cwd(), 'app', 'fonts')
  const [bold, medium] = await Promise.all([readFile(join(dir, 'og-800.ttf')), readFile(join(dir, 'og-500.ttf'))])
  const s = 64 // wordmark size
  return new ImageResponse(
    (
      <div style={{ width: '100%', height: '100%', display: 'flex', flexDirection: 'column', justifyContent: 'space-between', background: '#13111E', padding: '64px 72px', fontFamily: 'Jakarta' }}>
        <div style={{ display: 'flex', alignItems: 'flex-end', fontSize: s, fontWeight: 800, letterSpacing: -0.02 * s, color: '#FFFFFF', lineHeight: 1 }}>
          <span style={{ display: 'flex' }}>rev</span>
          <svg width={s * 0.576} height={s * 0.72} viewBox="0 0 57.6 72" style={{ marginLeft: 0.035 * s, marginBottom: 0.072 * s }}>
            <path d="M7.5 7.5 V43.2 A21.3 21.3 0 0 0 50.1 43.2 V29.1" fill="none" stroke="#B3A9FF" strokeWidth={15} strokeLinecap="round" />
            <circle cx="50.1" cy="8.1" r="7.5" fill="#D4920E" />
          </svg>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column' }}>
          <div style={{ display: 'flex', fontSize: 66, fontWeight: 800, letterSpacing: -1.6, color: '#FFFFFF', lineHeight: 1.08, maxWidth: 1000 }}>Marks, results and report cards, kept exactly</div>
          <div style={{ display: 'flex', fontSize: 27, fontWeight: 500, color: '#9A95BC', marginTop: 22, maxWidth: 980, lineHeight: 1.4 }}>Enter marks, calculate results and print progress reports families understand.</div>
        </div>
        <div style={{ display: 'flex', fontSize: 20, fontWeight: 500, color: '#6E6A92' }}>by bhusku</div>
      </div>
    ),
    { ...size, fonts: [{ name: 'Jakarta', data: bold, weight: 800 }, { name: 'Jakarta', data: medium, weight: 500 }] },
  )
}
