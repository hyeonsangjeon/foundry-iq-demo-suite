import type { Locale } from '@/lib/i18n'
import type { HotelRatingMatch } from '@/types/knowledge-retrieval'

const labels = {
  en: ['Matching hotels and their ratings in the hotel index', 'No hotels in the search results met these criteria.', 'The ratings could not be verified in the hotel index.'],
  ko: ['조건에 맞는 호텔과 원본 자료에 기록된 평점입니다.', '검색 결과에서 조건에 맞는 호텔을 찾지 못했습니다.', '호텔 원본 자료에서 평점을 확인하지 못했습니다.'],
  ja: ['条件に合うホテルと元データの評価です。', '検索結果に条件に合うホテルはありませんでした。', 'ホテルの元データで評価を確認できませんでした。'],
  zh: ['符合条件的酒店及其在原始数据中的评分', '搜索结果中没有符合条件的酒店。', '未能从酒店原始数据中核实评分。'],
  hi: ['शर्तों से मेल खाने वाले होटल और होटल इंडेक्स में उनकी रेटिंग', 'खोज परिणामों में इन शर्तों से मेल खाने वाला कोई होटल नहीं मिला।', 'होटल इंडेक्स से रेटिंग की पुष्टि नहीं हो सकी।'],
}

export function formatHotelRatingAnswer(matches: HotelRatingMatch[] | null, locale: Locale): string {
  const [heading, empty, unavailable] = labels[locale] ?? labels.en
  if (matches === null) return unavailable
  if (!matches.length) return empty

  const hotels = matches.map(hotel =>
    `${hotel.hotelName} (${hotel.category}) — ${hotel.rating}/5 [ref_id:${hotel.referenceId}]`,
  )
  return [heading, ...hotels].join('\n\n')
}
