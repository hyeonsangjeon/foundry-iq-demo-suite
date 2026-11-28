const HOTEL_SOURCE = 'hotels-knowledge-source';

type Comparison = 'gt' | 'ge' | 'lt' | 'le';
interface RatingRule { comparison: Comparison; value: number; luxury: boolean }

const operators: Record<string, Comparison> = {
  above: 'gt', over: 'gt', 'higher than': 'gt', '>': 'gt', '초과': 'gt', '보다 높은': 'gt',
  'at least': 'ge', '>=': 'ge', '이상': 'ge',
  below: 'lt', under: 'lt', 'lower than': 'lt', '<': 'lt', '미만': 'lt', '보다 낮은': 'lt',
  'at most': 'le', '<=': 'le', '이하': 'le',
};

// Recognize explicit hotel list requests. Leave comparisons, negations and compound
// questions to the existing KB workflow rather than inferring a different question.
function hotelRatingRule(question: string): RatingRule | undefined {
  const text = question.trim().toLowerCase().replace(/\s+/g, ' ').replace(/[?!.]+$/, '').trim();
  const english = /^(?:(?:find|list|show(?: me)?|which|what) )?(luxury )?hotels? (?:with (?:a )?rating(?: of)?|have (?:a )?rating|rated)\s*(above|over|higher than|at least|below|under|lower than|at most|>=|<=|>|<)\s*(\d{1,3}(?:\.\d{1,3})?)(?: stars?)?$/.exec(text);
  const korean = /^(?:(고급|럭셔리) 호텔(?: 중| 가운데) )?(?:평점|별점)(?:이|은)?\s*(\d{1,3}(?:\.\d{1,3})?)\s*점?\s*(초과|이상|미만|이하|보다 높은|보다 낮은)(?:인)?\s*(?:(고급|럭셔리)\s*)?호텔(?:들)?(?:을|은|이)?(?:\s*(?:찾아|보여|알려|추천해)\s*(?:줘|주세요))?$/.exec(text);
  if (!english && !korean) return undefined;

  const rating = english ? english[3] : korean![2];
  const comparison = operators[english ? english[2] : korean![3]];
  const luxury = english ? english[1] : korean![1] || korean![4];
  return { comparison, value: Number(rating), luxury: Boolean(luxury) };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function currentQuestion(body: Record<string, unknown>): string | undefined {
  if (Array.isArray(body.messages)) {
    const last = body.messages[body.messages.length - 1];
    if (last?.role !== 'user' || !Array.isArray(last.content)) return undefined;
    return last.content.filter(part => part?.type === 'text' && typeof part.text === 'string')
      .map(part => part.text).join(' ');
  }
  if (Array.isArray(body.intents) && body.intents.length === 1) {
    const [intent] = body.intents;
    if (intent?.type === 'semantic' && typeof intent.search === 'string') return intent.search;
  }
}


interface RatingLookup {
  rule: RatingRule;
  filter: string;
}

/** Apply the sample index's numeric Rating condition to every generated subquery. */
export function prepareHotelRatingRequest(kb: string, body: object): { body: object; lookup?: RatingLookup } {
  if (kb !== 'hotels-knowledge-base' || !isRecord(body)) return { body };
  const rule = hotelRatingRule(currentQuestion(body) ?? '');
  if (!rule) return { body };

  const sources = body.knowledgeSourceParams ?? [];
  if (!Array.isArray(sources)) return { body };
  const hotel = sources.find(source => source?.knowledgeSourceName === HOTEL_SOURCE);
  if (hotel && hotel.kind !== 'searchIndex') return { body };
  const existing = hotel?.filterAddOn;
  if (existing != null && typeof existing !== 'string') return { body };
  const threshold = `Rating ${rule.comparison} ${rule.value}`;
  const predicate = rule.luxury ? `Category eq 'Luxury' and ${threshold}` : threshold;
  const filter = existing?.trim() ? `(${existing}) and (${predicate})` : predicate;
  const filtered = { kind: 'searchIndex', knowledgeSourceName: HOTEL_SOURCE, ...hotel, filterAddOn: filter };
  const knowledgeSourceParams = hotel
    ? sources.map(source => source === hotel ? filtered : source)
    : [...sources, filtered];
  const evidenceRequested = hotel?.includeReferences === true && hotel.includeReferenceSourceData === true
    && body.includeActivity !== false && body.outputMode !== 'extractiveData';
  return { body: { ...body, knowledgeSourceParams }, lookup: evidenceRequested ? { rule, filter } : undefined };
}

function matchesRating(rating: unknown, rule: RatingRule): rating is number {
  if (typeof rating !== 'number' || !Number.isFinite(rating) || rating < 0 || rating > 5) return false;
  switch (rule.comparison) {
    case 'gt': return rating > rule.value;
    case 'ge': return rating >= rule.value;
    case 'lt': return rating < rule.value;
    case 'le': return rating <= rule.value;
  }
}

interface HotelRow { HotelId: string; HotelName: string; Category: string; Rating: number }
type ReadIndex = (request: { search: string; select: string; filter: string; top: number }) => Promise<unknown>;

/** Enrich only documents the KB actually returned. Azure's semantic reference projection omits Rating. */
export async function hydrateHotelRatings(data: object, lookup: RatingLookup, readIndex: ReadIndex): Promise<object> {
  const unavailable = { ...data, hotelRatingMatches: null };
  if (!isRecord(data) || !Array.isArray(data.activity) || !Array.isArray(data.references)) return unavailable;
  const hotelActivities = data.activity.filter(a => a?.type === 'searchIndex' && a.knowledgeSourceName === HOTEL_SOURCE);
  if (!hotelActivities.length || hotelActivities.some(a => a.error || !Number.isSafeInteger(a.id))) return unavailable;
  const hotelActivityIds = new Set(hotelActivities.map(a => a.id));
  if (data.activity.filter(a => hotelActivityIds.has(a?.id)).length !== hotelActivityIds.size) return unavailable;
  const knownSourceIds = new Set(data.activity.filter(a => a?.type === 'searchIndex').map(a => a.id));
  if (data.references.some(r => r?.type === 'searchIndex' && !knownSourceIds.has(r.activitySource))) return unavailable;
  const hotelRefs = data.references.filter(r => r?.type === 'searchIndex' && hotelActivityIds.has(r.activitySource));
  if (!hotelRefs.length) {
    return hotelActivities.every(a => a.count === 0) && data.references.length === 0
      ? { ...data, hotelRatingMatches: [] } : unavailable;
  }
  if (hotelRefs.some(r => typeof r.docKey !== 'string' || !/^\d{1,10}$/.test(r.docKey)
      || typeof r.id !== 'string' || !/^\d+$/.test(r.id)
      || !isRecord(r.sourceData) || r.sourceData.HotelId !== r.docKey)) return unavailable;
  const keys = [...new Set<string>(hotelRefs.map(r => r.docKey))];
  // The sample is a small index. Bound the second request even if service limits change.
  const refIds = new Set(hotelRefs.map(r => r.id));
  if (keys.length > 100 || data.references.filter(r => refIds.has(r?.id)).length !== refIds.size) return unavailable;

  try {
    const rows = await readIndex({
      search: '*', select: 'HotelId,HotelName,Category,Rating', top: keys.length,
      filter: `(${lookup.filter}) and search.in(HotelId, '${keys.join(',')}', ',')`,
    });
    if (!isRecord(rows) || !Array.isArray(rows.value)) return unavailable;
    const byKey = new Map<string, HotelRow>();
    for (const row of rows.value) {
      if (!isRecord(row) || typeof row.HotelId !== 'string' || !keys.includes(row.HotelId) || byKey.has(row.HotelId)
          || typeof row.HotelName !== 'string' || !row.HotelName.trim()
          || typeof row.Category !== 'string' || !row.Category.trim() || (lookup.rule.luxury && row.Category !== 'Luxury')
          || !matchesRating(row.Rating, lookup.rule)) return unavailable;
      byKey.set(row.HotelId, { HotelId: row.HotelId, HotelName: row.HotelName, Category: row.Category, Rating: row.Rating });
    }
    if (byKey.size !== keys.length) return unavailable;
    const firstRef = new Map<string, string>();
    const ratings = new Map<object, number>();
    for (const ref of hotelRefs) {
      const row = byKey.get(ref.docKey)!;
      if (row.HotelName !== ref.sourceData.HotelName || row.Category !== ref.sourceData.Category) return unavailable;
      if (!firstRef.has(row.HotelId)) firstRef.set(row.HotelId, ref.id);
      ratings.set(ref, row.Rating);
    }
    return {
      ...data,
      references: data.references.map(ref => ratings.has(ref)
        ? { ...ref, sourceData: { ...ref.sourceData, Rating: ratings.get(ref) } } : ref),
      hotelRatingMatches: keys.map(key => {
        const row = byKey.get(key)!;
        return { referenceId: firstRef.get(key)!, hotelName: row.HotelName, category: row.Category, rating: row.Rating };
      }),
    };
  } catch {
    return unavailable;
  }
}
