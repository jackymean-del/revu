import type { MetadataRoute } from 'next'
import { SITE_URL, appHref } from '@/lib/site'
import { PAGES } from '@/content/pages'

export const dynamic = 'force-static'

export default function sitemap(): MetadataRoute.Sitemap {
  // The app's sign-in and sign-up screens, so a search can lead straight to them.
  const auth = [appHref('/sign-in'), appHref('/sign-up')].map((url) => ({ url, changeFrequency: 'yearly' as const, priority: 0.7 }))
  return [...PAGES.map((p) => ({ url: `${SITE_URL}${p === '/' ? '' : p}`, changeFrequency: 'monthly' as const, priority: p === '/' ? 1 : 0.7 })), ...auth]
}
