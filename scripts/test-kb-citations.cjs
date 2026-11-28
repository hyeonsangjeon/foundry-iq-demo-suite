const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { test } = require('node:test');
const ts = require('typescript');
const React = require('react');
const { renderToStaticMarkup } = require('react-dom/server');

function load(relative, dependencies = {}) {
  const filename = path.resolve(__dirname, '..', relative);
  const { outputText } = ts.transpileModule(fs.readFileSync(filename, 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true },
  });
  const exports = {};
  vm.runInNewContext(outputText, {
    exports, URL,
    require: name => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name),
  }, { filename });
  return exports;
}

const retrieval = load('types/knowledge-retrieval.ts');
const citationProps = [];
const stubs = {
  '@/types/knowledge-retrieval': retrieval,
  '@/lib/utils': { cn: (...values) => values.filter(Boolean).join(' '), cleanTextSnippet: text => text },
};
const { InlineCitationsText } = load('components/inline-citations.tsx', {
  ...stubs,
  'remark-gfm': () => {},
  'react-markdown': ({ children }) => children,
  '@/components/source-kind-icon': { SourceKindIcon: () => null },
  '@/components/citation-hover-card': {
    getDocumentName: ref => ref.title,
    CitationHoverCard: ({ reference, children }) => {
      citationProps.push({ reference, button: children.props });
      return children;
    },
  },
});
const { SourcesPanel } = load('components/sources-panel.tsx', {
  ...stubs,
  '@/components/hotel-source-rating': load('components/hotel-source-rating.tsx', { '@/lib/i18n': { getLocale: () => 'en' } }),
  '@/components/retrieval-journey': { RetrievalJourney: () => null },
  '@fluentui/react-icons': { Open20Regular: () => null },
});
const references = [
  { id: '6', type: 'searchIndex', docKey: 'lion', title: 'Luxury Lion' },
  { id: '0', type: 'web', url: 'https://example.org', title: 'Public page' },
  { id: '8', type: 'searchIndex', docKey: 'ocean', title: 'Ocean other passage' },
  { id: '2', type: 'searchIndex', docKey: 'ocean', title: 'Ocean Water' },
];

test('hotel answers cite the verified reference ID and distinguish empty results from unverified ratings', () => {
  const { formatHotelRatingAnswer } = load('lib/hotelRatingAnswer.ts');
  const hotel = { referenceId: '17', hotelName: 'Example Resort', rating: 4.9, category: 'Luxury' };
  assert.match(formatHotelRatingAnswer([hotel], 'en'), /Example Resort \(Luxury\) — 4\.9\/5 \[ref_id:17\]/);
  assert.match(formatHotelRatingAnswer([], 'ko'), /조건에 맞는 호텔을 찾지 못했습니다/);
  assert.match(formatHotelRatingAnswer(null, 'ko'), /평점을 확인하지 못했습니다/);
});

test('hover, visible label and click resolve the response ID even for sparse or reordered references', () => {
  const clicked = [];
  const markup = renderToStaticMarkup(React.createElement(InlineCitationsText, {
    text: 'Ocean [ref_id:2] missing [ref_id:1] Web [ref_id:0] Ocean [ref_id:2]',
    references, onActivate: (id, ref) => clicked.push({ id, ref }),
  }));
  assert.deepEqual(citationProps.map(p => p.reference), [references[3], references[1], references[3]]);
  assert.match(markup, /aria-label="View reference: Ocean Water"/);
  assert.match(markup, /aria-label="View reference: Public page"/);
  assert.match(markup, />\[2\]<\/span>/);
  citationProps[0].button.onClick();
  assert.deepEqual(clicked, [{ id: 2, ref: references[3] }]);
});

test('opening sources selects the cited passage even if a duplicate document precedes it', () => {
  const markup = renderToStaticMarkup(React.createElement(SourcesPanel, {
    references, isOpen: true, onClose: () => {}, activity: [], messageId: 'answer', selectedReferenceId: '2',
  }));
  assert.match(markup, /id="ref-answer-2" aria-current="true"/);
  assert.match(markup, />Ocean Water<\/h3>/);
  assert.doesNotMatch(markup, /Ocean other passage|id="ref-answer-8"/);
  assert.match(markup, />3 sources<\/h2>/);
});
