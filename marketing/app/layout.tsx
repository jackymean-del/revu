import type { Metadata } from 'next'
import localFont from 'next/font/local'
import './globals.css'
import { SITE_URL } from '@/lib/site'

// The font lives in app/fonts (the Latin file from Google Fonts, SIL Open
// Font License), as on schedU's site: nothing is downloaded at build time.
const jakarta = localFont({
  src: './fonts/PlusJakartaSans-latin-variable.woff2',
  weight: '300 800',
  style: 'normal',
  variable: '--font-jakarta',
  display: 'swap',
})

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  // About 60 characters fit a search result: the category first, the brand last.
  title: { default: 'revU - Report Card and Progress Report Software', template: '%s · revU' },
  description:
    'revU is report card and result software for schools, colleges and universities. Enter or upload marks exactly, keep absent and exempt apart from zero, calculate results and grades by your own rules, and print marksheets and progress reports families understand.',
  // Google ignores this tag; Bing and others still read it.
  keywords: ['report card software', 'report card generator', 'progress report software', 'marksheet software', 'result management system', 'exam result software', 'marks entry software', 'grade book', 'school report card', 'CBSE report card', 'college result software', 'revU'],
  openGraph: { siteName: 'revU', type: 'website', locale: 'en_IN' },
  twitter: { card: 'summary_large_image' },
}

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={jakarta.variable}>
      <body>{children}</body>
    </html>
  )
}
