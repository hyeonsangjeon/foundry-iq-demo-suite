import { getLocale } from '@/lib/i18n'
import type { KnowledgeBaseReference } from '@/types/knowledge-retrieval'

const ratingLabels = { en: 'Rating', ko: '평점', zh: '评分', ja: '評価', hi: 'रेटिंग' }

export function HotelSourceRating({ reference }: { reference: KnowledgeBaseReference }) {
  const hotel = reference.sourceData
  if (reference.type !== 'searchIndex' || typeof hotel?.HotelName !== 'string' ||
      typeof hotel.Rating !== 'number' || !Number.isFinite(hotel.Rating)) return null

  return (
    <p className="mb-1 text-xs font-medium text-fg-muted">
      {ratingLabels[getLocale()] ?? ratingLabels.en} {hotel.Rating}/5
      {typeof hotel.Category === 'string' && hotel.Category && <span> · {hotel.Category}</span>}
    </p>
  )
}
