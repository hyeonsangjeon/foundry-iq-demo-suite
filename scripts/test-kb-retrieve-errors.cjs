'use strict';

// Offline replay only: no env files, credentials or provider requests.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const filename = path.resolve(__dirname, '../app/api/knowledge-bases/[id]/retrieve/route.ts');
const source = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText;
const hotelFilters = {};
const filterPath = path.resolve(__dirname, '../lib/hotelRatingFilter.ts');
vm.runInNewContext(ts.transpileModule(fs.readFileSync(filterPath, 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
}).outputText, { exports: hotelFilters }, { filename: filterPath });

function harness(options = {}) {
  const requests = [], logs = [], exports = {};
  const env = { NODE_ENV: 'production', AZURE_SEARCH_ENDPOINT: 'https://offline.search.windows.net/',
    AZURE_SEARCH_API_KEY: 'fixture-only-admin-key', AZURE_SEARCH_API_VERSION: '2025-11-01-preview', ...options.env };
  vm.runInNewContext(source, { exports, URL, Request, Response, AbortController,
    process: { env }, console: Object.fromEntries(['log', 'info', 'warn', 'error'].map(k => [k, (...args) => logs.push(args)])),
    require: name => {
      if (name === 'next/server') return { NextResponse: Response };
      if (name === '@/lib/hotelRatingFilter') return hotelFilters;
      if (name === '@/lib/token-manager') return { tokenManager: { getSearchToken: async () => {
        if (options.authThrows) throw new Error('fixture-private-credential-error');
        return 'fixture-only-token';
      } } };
      throw new Error(`Unexpected import ${name}`);
    },
    fetch: async (url, init) => {
      requests.push({ url, init });
      if (options.fetchThrows) throw new Error('fixture-private-network-error');
      return options.response ? options.response(requests.length) : Response.json(options.payload ?? { response: [], references: [] },
        { status: options.status || 200, headers: options.headers });
    },
  }, { filename });
  const post = (body = { messages: [], includeActivity: true }, signal) => exports.POST(new Request('https://demo.example/api/knowledge-bases/public-fixture/retrieve', {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'x-ms-query-source-authorization': 'fixture-only-acl' },
    body: typeof body === 'string' ? body : JSON.stringify(body), signal,
  }), { params: Promise.resolve({ id: options.kb ?? 'public-fixture' }) });
  return { post, requests, logs };
}

test('Azure502 replay preserves stage/status/known nested code without returning or logging provider material', async () => {
  const h = harness({ status: 502, payload: { error: { code: '', message: 'fixture-private-provider-message',
    details: [{ code: 'InvalidAgentRetrievalRequest', message: 'fixture-private-source-and-endpoint' }] } } });
  const response = await h.post(); const result = await response.json();
  assert.equal(response.status, 502); assert.equal(response.headers.get('X-KB-Error-Schema'), 'kb.retrieve.error.v1');
  assert.equal(result.code, 'KB_RETRIEVAL_FAILED'); assert.equal(result.stage, 'kb');
  assert.equal(result.upstreamStatus, 502); assert.equal(result.providerCode, 'InvalidAgentRetrievalRequest');
  assert.equal(JSON.stringify(result).includes('fixture-'), false);
  assert.equal(Object.hasOwn(result, 'details'), false); assert.equal(Object.hasOwn(result, 'stack'), false);
  assert.equal(h.requests.length, 1); assert.equal(h.logs.length, 0);
});

test('Hotel starter enforces strict rating and luxury category, preserving OData precedence and caller settings', async () => {
  const question = 'Find luxury hotels with a rating above 4.5';
  const hotel = { knowledgeSourceName: 'hotels-knowledge-source', kind: 'searchIndex', includeReferences: true,
    filterAddOn: "Address/City eq 'Seattle' or Address/City eq 'Miami'" };
  const other = { knowledgeSourceName: 'another-source', kind: 'searchIndex', filterAddOn: "City eq 'London'" };
  const body = { messages: [{ role: 'user', content: [{ type: 'text', text: question }] }], knowledgeSourceParams: [other, hotel] };
  const h = harness({ kb: 'hotels-knowledge-base' }); await h.post(body);
  const sent = JSON.parse(h.requests[0].init.body);
  assert.deepEqual(sent.knowledgeSourceParams, [other, { ...hotel,
    filterAddOn: "(Address/City eq 'Seattle' or Address/City eq 'Miami') and (Category eq 'Luxury' and Rating gt 4.5)" }]);
  const unrelated = harness(); await unrelated.post(body);
  assert.deepEqual(JSON.parse(unrelated.requests[0].init.body), body);
});

test('Hotel thresholds preserve inclusive/exclusive boundaries in messages and minimal retrieval', async () => {
  for (const [question, expectedFilter] of [
    ['Find hotels rated at least 4.5', 'Rating ge 4.5'],
    ['Which hotels have a rating under 3?', 'Rating lt 3'],
    ['평점이 4.5점 초과인 고급 호텔을 찾아줘', "Category eq 'Luxury' and Rating gt 4.5"],
    ['별점 4점 이하인 호텔을 보여주세요', 'Rating le 4'],
  ]) {
    const h = harness({ kb: 'hotels-knowledge-base' });
    await h.post({ intents: [{ type: 'semantic', search: question }], outputMode: 'extractiveData' });
    assert.equal(JSON.parse(h.requests[0].init.body).knowledgeSourceParams[0].filterAddOn, expectedFilter);
  }
});

test('Unrelated hotel questions, earlier messages, negations and compound questions get no extra restrictions', async () => {
  const user = text => ({ role: 'user', content: [{ type: 'text', text }] });
  const starter = user('Find luxury hotels with a rating above 4.5');
  for (const question of ['Which hotels have rooms that sleep 4 or more people?', 'Which hotels are not rated above 4.5?',
    'Find luxury hotels rated above 4.5 or budget hotels']) {
    const h = harness({ kb: 'hotels-knowledge-base' }); const body = { messages: [starter, user(question)] };
    await h.post(body); assert.deepEqual(JSON.parse(h.requests[0].init.body), body);
  }
});

test('HTTP auth/not-found/rate/timeout errors retain status and bounded Retry-After without retrying', async () => {
  for (const [status, code] of [[403, 'KB_ACCESS_DENIED'], [404, 'KB_NOT_FOUND'], [429, 'KB_RATE_LIMITED'], [504, 'KB_TIMEOUT']]) {
    const h = harness({ status, payload: { error: { code: 'Forbidden' } }, headers: { 'Retry-After': '17' } });
    const response = await h.post(); const result = await response.json();
    assert.equal(response.status, status); assert.equal(result.code, code); assert.equal(result.retryAfterSeconds, 17);
    assert.equal(response.headers.get('Retry-After'), '17'); assert.equal(h.requests.length, 1);
  }
  const h = harness({ status: 429, headers: { 'Retry-After': '999999' } });
  const response = await h.post(); assert.equal((await response.json()).retryAfterSeconds, undefined);
});

test('Success preserves the Azure snapshot and forwards ACL only to the fixed Search endpoint', async () => {
  const payload = { response: [{ role: 'assistant', content: [{ type: 'text', text: 'Fixture answer' }] }],
    references: [{ id: '0', sourceData: { content: 'Fixture passage' } }], activity: [{ type: 'searchIndex' }] };
  const h = harness({ payload }); const response = await h.post();
  assert.deepEqual(await response.json(), payload); assert.equal(response.headers.get('Cache-Control'), 'no-store');
  assert.equal(h.requests.length, 1); assert.equal(h.requests[0].url, 'https://offline.search.windows.net/knowledgebases/public-fixture/retrieve?api-version=2025-11-01-preview');
  assert.equal(h.requests[0].init.headers['x-ms-query-source-authorization'], 'fixture-only-acl');
  assert.equal(h.requests[0].init.redirect, 'error'); assert.equal(h.logs.length, 0);
});

test('Invalid input or missing configuration never reaches the provider', async () => {
  for (const body of ['{broken', 'null', '[]']) {
    const h = harness(); const response = await h.post(body);
    assert.equal(response.status, 400); assert.equal((await response.json()).code, 'KB_INVALID_REQUEST');
    assert.equal(h.requests.length, 0);
  }
  const h = harness({ env: { AZURE_SEARCH_API_VERSION: '' } });
  assert.equal((await h.post()).status, 503); assert.equal(h.requests.length, 0);
});

test('Auth failure and pre-cancellation are separate safe outcomes before retrieval', async () => {
  const auth = harness({ env: { AZURE_SEARCH_USE_RBAC: 'true' }, authThrows: true });
  const response = await auth.post(); const result = await response.json();
  assert.equal(response.status, 503); assert.equal(result.code, 'KB_AUTH_FAILED');
  assert.equal(JSON.stringify(result).includes('credential'), false); assert.equal(auth.requests.length, 0);
  const abort = new AbortController(); abort.abort(); const h = harness();
  const cancelled = await h.post(undefined, abort.signal);
  assert.equal(cancelled.status, 499); assert.equal((await cancelled.json()).code, 'KB_CANCELLED');
  assert.equal(h.requests.length, 0);
});

test('Network errors and invalid success payloads remain KB failures without exception details', async () => {
  for (const options of [{ fetchThrows: true }, { response: () => new Response('private-not-json') }]) {
    const h = harness(options); const response = await h.post(); const body = await response.json();
    assert.equal(response.status, 502); assert.equal(body.stage, 'kb');
    assert.equal(JSON.stringify(body).includes('private'), false); assert.equal(h.requests.length, 1);
  }
});

test('Unknown provider codes and HTML errors are never reflected to the browser', async () => {
  for (const options of [{ status: 502, payload: { error: { code: 'fixture-private-code', message: 'private body' } } },
    { response: () => new Response('<html>private body</html>', { status: 502 }) }]) {
    const h = harness(options); const response = await h.post(); const body = await response.json();
    assert.equal(response.status, 502); assert.equal(body.providerCode, undefined);
    assert.equal(JSON.stringify(body).includes('private'), false);
  }
});


const hotelSource = { knowledgeSourceName: 'hotels-knowledge-source', kind: 'searchIndex', includeReferences: true,
  includeReferenceSourceData: true, filterAddOn: "Address/City eq 'Seattle'" };
const hotelRequest = { messages: [{ role: 'user', content: [{ type: 'text', text: 'Find luxury hotels with a rating above 4.5' }] }],
  outputMode: 'answerSynthesis', knowledgeSourceParams: [hotelSource], includeActivity: true };
const docs = [
  { HotelId: '11', HotelName: 'Hotel A', Category: 'Luxury', Rating: 4.8 },
  { HotelId: '28', HotelName: 'Hotel B', Category: 'Luxury', Rating: 4.9 },
];
const hotelRef = (id, key, name, activitySource = 7) => ({
  type: 'searchIndex', id, docKey: key, activitySource, sourceData: { HotelId: key, HotelName: name, Category: 'Luxury' },
});
const snapshot = { response: [{ content: [{ type: 'text', text: 'Original Azure answer' }] }],
  references: [hotelRef('9', '28', 'Hotel B'), hotelRef('2', '11', 'Hotel A'), hotelRef('17', '28', 'Hotel B'),
    hotelRef('15', '95', 'Other-source hotel', 50)],
  activity: [{ id: 7, type: 'searchIndex', knowledgeSourceName: 'hotels-knowledge-source', count: 2 },
    { id: 50, type: 'searchIndex', knowledgeSourceName: 'foreign-ks', count: 1 }] };
function evidenceHarness(upstream, second, kb = 'hotels-knowledge-base') {
  return harness({ kb, env: { AZURE_SEARCH_USE_RBAC: 'true' }, response: ix => ix === 1
    ? Response.json(upstream) : (second ? second() : Response.json({ value: docs })) });
}

test('Scoped hydration batches only referenced IDs with the actual filter, ACL, credentials and abort signal', async () => {
  const h = evidenceHarness(snapshot);
  const r = await h.post(hotelRequest);
  const data = await r.json();
  assert.deepEqual(data.response, snapshot.response);
  assert.deepEqual(data.activity, snapshot.activity);
  assert.deepEqual(data.hotelRatingMatches, [
    { referenceId: '9', hotelName: 'Hotel B', rating: 4.9, category: 'Luxury' },
    { referenceId: '2', hotelName: 'Hotel A', rating: 4.8, category: 'Luxury' },
  ]);
  assert.deepEqual(data.references.map(ref => ref.sourceData.Rating), [4.9, 4.8, 4.9, undefined]);
  assert.deepEqual(data.references[3], snapshot.references[3]);
  assert.equal(h.requests.length, 2);
  const [kb, lookup] = h.requests;
  assert.equal(lookup.url, 'https://offline.search.windows.net/indexes/hotels-sample/docs/search?api-version=2025-11-01-preview');
  assert.deepEqual(lookup.init.headers, kb.init.headers);
  assert.equal(lookup.init.headers['x-ms-query-source-authorization'], 'fixture-only-acl');
  assert.equal(lookup.init.headers.Authorization, 'Bearer fixture-only-token');
  assert.equal(lookup.init.signal, kb.init.signal);
  assert.deepEqual(JSON.parse(lookup.init.body), { search: '*', select: 'HotelId,HotelName,Category,Rating', top: 2,
    filter: "((Address/City eq 'Seattle') and (Category eq 'Luxury' and Rating gt 4.5)) and search.in(HotelId, '28,11', ',')" });
});

test('Hydration preserves KB content and never invents matches on incomplete, wrong or unavailable index evidence', async () => {
  for (const second of [
    () => Response.json({ value: [docs[0]] }),
    () => Response.json({ value: [docs[0], { ...docs[1], Rating: 4.5 }] }),
    () => Response.json({ value: [docs[0], { ...docs[1], Category: 'Budget' }] }),
    () => Response.json({ value: [docs[0], { ...docs[1], HotelName: 'Other hotel' }] }),
    () => Response.json({ value: [...docs, { ...docs[0], HotelId: '95' }] }),
    () => new Response('', { status: 403 }),
    () => { throw new Error('temporary index failure'); },
  ]) {
    const h = evidenceHarness(snapshot, second); const res = await h.post(hotelRequest);
    assert.equal(res.status, 200); assert.deepEqual(await res.json(), { ...snapshot, hotelRatingMatches: null });
    assert.equal(h.requests.length, 2);
  }
});

test('Provenance, disabled evidence, output mode and knowledge base scope are enforced before reading the index', async () => {
  for (const change of [{ includeReferences: false }, { includeReferenceSourceData: false }]) {
    const h = evidenceHarness(snapshot); const res = await h.post({ ...hotelRequest, knowledgeSourceParams: [{ ...hotelSource, ...change }] });
    assert.deepEqual(await res.json(), snapshot); assert.equal(h.requests.length, 1);
  }
  for (const override of [{ outputMode: 'extractiveData' }, { includeActivity: false }]) {
    const h = evidenceHarness(snapshot); const res = await h.post({ ...hotelRequest, ...override });
    assert.deepEqual(await res.json(), snapshot); assert.equal(h.requests.length, 1);
  }
  const unrelated = evidenceHarness(snapshot, undefined, 'foreign-knowledge-base');
  assert.deepEqual(await (await unrelated.post(hotelRequest)).json(), snapshot);
  assert.equal(unrelated.requests.length, 1);
  for (const malformed of [
    { ...snapshot, references: [snapshot.references[3]] },
    { ...snapshot, references: [snapshot.references[0], { ...snapshot.references[1], activitySource: 999 }] },
    { ...snapshot, references: [hotelRef('1', "1') or true", 'Hotel A')] },
    { ...snapshot, references: [snapshot.references[0], { ...snapshot.references[3], id: '9' }] },
    { ...snapshot, activity: [snapshot.activity[0], { ...snapshot.activity[1], id: 7 }] },
  ]) {
    const h = evidenceHarness(malformed); const res = await h.post(hotelRequest);
    assert.deepEqual(await res.json(), { ...malformed, hotelRatingMatches: null });
    assert.equal(h.requests.length, 1);
  }
});

test('Only a confirmed zero-hit search is reported as an empty result', async () => {
  for (const [activity, expected] of [
    [[{ ...snapshot.activity[0], count: 0 }], []], [[], null],
    [[{ ...snapshot.activity[0], count: 1 }], null], [[{ ...snapshot.activity[0], count: 0, error: {code:'failed'} }], null],
  ]) {
    const h = evidenceHarness({ ...snapshot, references: [], activity });
    assert.deepEqual((await (await h.post(hotelRequest)).json()).hotelRatingMatches, expected);
    assert.equal(h.requests.length, 1);
  }
  const h = harness({ kb: 'hotels-knowledge-base', status: 503 });
  assert.equal((await h.post(hotelRequest)).status, 503); assert.equal(h.requests.length, 1);
});
