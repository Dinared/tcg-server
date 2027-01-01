import assert from 'node:assert/strict'
import { test } from 'node:test'
import { matchesQuery, parseCategories, parseLegacySections, parseModernArticles } from '../tools/compendium.ts'

test('modern rulings are read with their question, answer, categories and source', () => {
  const html = `<article id="post-42" class="ruling"><div class="entry-summary">
    <button onclick="copyToClipboard('https://example.test/ruling/42/')"></button>
    <div class="ruling-categories"><a href="/category/3-attacks/">Attacks</a> &raquo; <a href="/category/3-attacks/spark/">Spark</a></div>
    <dl class="q-and-a"><dt>Can Spark do this?</dt><dd>Yes, when the coin is heads &amp; ready.</dd></dl>
    <div id="source"><span>Source: </span>Test Rules Team (2026-01-01)</div>
  </div></article>`
  assert.deepEqual(parseModernArticles(html), [{ id: '42', url: 'https://example.test/ruling/42/', categories: ['Attacks', 'Spark'], pairs: [{ q: 'Can Spark do this?', a: 'Yes, when the coin is heads & ready.' }], source: 'Test Rules Team (2026-01-01)', text: 'Can Spark do this?\nYes, when the coin is heads & ready.', cards: [] }])
})

test('a ruling page without an article is read from its main content', () => {
  const html = `<main id="content"><div class="ruling-categories"><a href="/category/3-attacks/">Attacks</a></div><dl class="q-and-a"><dt>Question?</dt><dd>Answer.</dd></dl><div id="source">Source: Test</div><section class="card-images"><img alt="ZZ_001" src="x.png"></section></main>`
  const [ruling] = parseModernArticles(html, 'https://compendium.pokegym.net/ruling/7/')
  assert.equal(ruling.id, '7'); assert.equal(ruling.url, 'https://compendium.pokegym.net/ruling/7/'); assert.deepEqual(ruling.cards, ['ZZ_001']); assert.equal(ruling.source, 'Test')
})

test('old compendium pages are split at their headings', () => {
  const old = `<B>== SPARK (Test - Set)</B><P>First ruling here.</P><B>== BURST (Other - Set)</B><P>Second ruling here.</P>`
  assert.deepEqual(parseLegacySections(old, 'compendium.html').map(s => [s.title, s.content]), [['SPARK (Test - Set)', 'First ruling here.'], ['BURST (Other - Set)', 'Second ruling here.']])
  const newer = `<h3>Spark <span class="sets">(Test)</span><button>copy</button><span class="copiedLink"> copied!</span></h3><blockquote class="QA">Answer here.</blockquote>`
  assert.deepEqual(parseLegacySections(newer, 'compendium-bw.html').map(s => [s.title, s.content]), [['Spark (Test)', 'Answer here.']])
})

test('categories and quoted or worded searches are read', () => {
  const cats = parseCategories(`<a href='https://compendium.pokegym.net/category/3-attacks/spark/'>Spark</a><a href='https://compendium.pokegym.net/category/3-attacks/burst/'>Burst</a>`)
  assert.deepEqual([...cats], [['Spark', 'https://compendium.pokegym.net/category/3-attacks/spark/'], ['Burst', 'https://compendium.pokegym.net/category/3-attacks/burst/']])
  assert.equal(matchesQuery('A coin is flipped twice.', '"coin is" twice'), true)
  assert.equal(matchesQuery('A coin is flipped twice.', '"coin is" tails'), false)
})

import {
  assignDecisionKeys, buildCandidateManifest, crawlPages, diffManifests, normalizePassage, parseByCategory,
  parseLegacyDecisions, parseModernDetail, parseModernListing, parseSitemap, passageDigest, reconcileModernIds,
  refreshFromInputs, verifyDetailAgainstListing,
} from '../tools/compendium.ts'
import type { CandidateSection, DecisionDraft } from '../tools/compendium.ts'
import type { CompendiumManifest, ManifestSource } from '../tools/compendiumManifest.ts'

function syntheticModern() {
  const source = 'PUI Rules Team (2020-01-02)'
  const listingHtml = `<main id="content"><section class="cpdm-rulings">
    <div class="entry-summary"><button onclick="copyToClipboard('https://compendium.pokegym.net/ruling/10/')"></button><div class="ruling-10">
      <div class="ruling-categories"><a href="/category/attacks/">Attacks</a> &raquo; <a href="/category/attacks/spark/">Spark</a> | <a href="/category/meta/">Meta</a> &raquo; <a href="/category/meta/other/">Other</a></div>
      <dl class="q-and-a"><dt>First question?</dt><dd>First answer.</dd><dt>Second question?</dt><dd>Second answer.</dd></dl>
      <div id="source"><span>Source: </span>${source}</div>
      <footer class="entry-footer"><a href="https://compendium.pokegym.net/ruling/10/">View relevant cards</a></footer></div></div>
    <div class="entry-summary"><button onclick="copyToClipboard('https://compendium.pokegym.net/ruling/11/')"></button><div class="ruling-11">
      <div class="ruling-categories"><a href="/category/errata/">Errata</a> &raquo; <a href="/category/errata/note/">Note</a></div>
      <dl class="single-entry"><dd>Standalone errata note.</dd></dl>
      <div id="source"><span>Source: </span>${source}</div>
      <footer class="entry-footer"><a href="https://compendium.pokegym.net/ruling/11/">View relevant cards</a></footer></div></div>
  </section></main>`
  const byCategoryHtml = `<main id="content"><section class="cpdm-rulings">
    <h3><a href="/category/attacks/">Attacks</a></h3><h4><a href="/category/attacks/spark/">Spark</a></h4>
    <section class="ruling"><div class="entry-summary"><div class="ruling-10"></div></div></section>
    <h3><a href="/category/meta/">Meta</a></h3><h4><a href="/category/meta/other/">Other</a></h4>
    <section class="ruling"><div class="entry-summary"><div class="ruling-10"></div></div></section>
    <h3><a href="/category/errata/">Errata</a></h3><h4><a href="/category/errata/note/">Note</a></h4>
    <section class="ruling"><div class="entry-summary"><div class="ruling-11"></div></div></section>
  </section></main>`
  const detail10 = `<main id="content"><button onclick="copyToClipboard('https://compendium.pokegym.net/ruling/10/')"></button>
    <div class="ruling-categories"><a href="/category/attacks/">Attacks</a> &raquo; <a href="/category/attacks/spark/">Spark</a> | <a href="/category/meta/">Meta</a> &raquo; <a href="/category/meta/other/">Other</a></div>
    <dl class="q-and-a"><dt><div>First question?</div></dt><dd><div>First answer.</div></dd><dt><div>Second question?</div></dt><dd><div>Second answer.</div></dd></dl>
    <div id="source"><span>Source: </span>${source}</div>
    <section class="card-images"><div class="card-image"><img alt="ZZ_001" title="ZZ_001" src="x.png"></div></section></main>`
  const detail11 = `<main id="content"><button onclick="copyToClipboard('https://compendium.pokegym.net/ruling/11/')"></button>
    <div class="ruling-categories"><a href="/category/errata/">Errata</a> &raquo; <a href="/category/errata/note/">Note</a></div>
    <dl class="single-entry"><dd>Standalone errata note.</dd></dl>
    <div id="source"><span>Source: </span>${source}</div>
    <section class="card-images"><img alt="AA_002" src="x.png"></section></main>`
  const sitemap = `<urlset><url><loc>https://compendium.pokegym.net/ruling/</loc></url><url><loc>https://compendium.pokegym.net/ruling/10/</loc></url><url><loc>https://compendium.pokegym.net/ruling/11/</loc></url></urlset>`
  return { listingHtml, byCategoryHtml, details: { '10': detail10, '11': detail11 }, sitemap }
}

test('modern listings, categories, sitemaps, details and reconciliation', async () => {
  const fixture = syntheticModern()
  const listing = parseModernListing(fixture.listingHtml)
  assert.equal(listing.length, 2)
  assert.deepEqual(listing[0].pairs, [{ q: 'First question?', a: 'First answer.' }, { q: 'Second question?', a: 'Second answer.' }])
  assert.deepEqual(listing[0].categories, ['Attacks', 'Spark', 'Meta', 'Other'])
  assert.equal(listing[1].single, 'Standalone errata note.')
  assert.equal(listing[1].source, 'PUI Rules Team (2020-01-02)')
  const category = parseByCategory(fixture.byCategoryHtml)
  assert.deepEqual(category.map(c => [c.id, c.appearances, c.categories]), [['10', 2, ['Attacks', 'Spark', 'Meta', 'Other']], ['11', 1, ['Errata', 'Note']]])
  assert.deepEqual(parseSitemap(fixture.sitemap), ['10', '11'])
  reconcileModernIds(listing.map(r => r.id), category.map(c => c.id), parseSitemap(fixture.sitemap))
  const detail = parseModernDetail(fixture.details['10'], '10')
  assert.equal(detail.id, '10')
  assert.deepEqual(detail.cards, ['ZZ_001'])
  assert.deepEqual(detail.pairs, listing[0].pairs)
  verifyDetailAgainstListing(listing[0], detail)
  const single = parseModernDetail(fixture.details['11'], '11')
  assert.equal(single.single, 'Standalone errata note.')
  assert.deepEqual(single.cards, ['AA_002'])
  verifyDetailAgainstListing(listing[1], single)
  const result = await refreshFromInputs({
    snapshot: '2026-02-02',
    modern: { listingHtml: fixture.listingHtml, byCategoryHtml: fixture.byCategoryHtml, sitemaps: [fixture.sitemap], details: fixture.details },
  })
  assert.equal(result.manifest.sources[0].pages, 2)
  assert.equal(result.manifest.sources[0].posts, 2)
  assert.equal(result.manifest.sources[0].decisions, 3)
  assert.equal(result.manifest.totals.pages, 2)
  assert.equal(result.manifest.totals.decisions, 3)
  assert.deepEqual(result.manifest.decisions.map(d => d.key), ['modern/10/a', 'modern/10/b', 'modern/11/a'])
  assert.deepEqual(result.manifest.decisions[0].printings, ['ZZ_001'])
  assert.equal(result.manifest.decisions[0].date, '2020-01-02')
  assert.equal(result.manifest.decisions[0].digest, passageDigest(`${normalizePassage('First question?')}\n${normalizePassage('First answer.')}`))
  assert.equal(result.diff.added.length, 3)
})

test('modern detail article, conflicts, missing ids and pagination loops are rejected', () => {
  const article = `<article id="post-42" class="ruling"><div class="entry-summary">
    <button onclick="copyToClipboard('https://example.test/ruling/42/')"></button>
    <div class="ruling-categories"><a href="/category/attacks/">Attacks</a></div>
    <dl class="q-and-a"><dt><div>Question?</div></dt><dd><div>Answer.</div></dd></dl>
    <div id="source"><span>Source: </span>Test (2026-01-01)</div></div></article>`
  const parsed = parseModernDetail(article, '42')
  assert.equal(parsed.id, '42')
  assert.deepEqual(parsed.pairs, [{ q: 'Question?', a: 'Answer.' }])
  const listingEntry = parseModernListing(`<main id="content"><div class="entry-summary"><div class="ruling-42"><div class="ruling-categories"><a href="/c/">Attacks</a></div><dl class="q-and-a"><dt>Question?</dt><dd>Changed answer.</dd></dl><div id="source"><span>Source: </span>Test (2026-01-01)</div><footer><a href="https://compendium.pokegym.net/ruling/42/">x</a></footer></div></div></main>`)[0]
  assert.throws(() => verifyDetailAgainstListing(listingEntry, parsed), /Conflicting copies/)
  assert.throws(() => parseModernListing('<main id="content"><div class="entry-summary"><div class="ruling-"><dl class="single-entry"><dd>x</dd></dl><div id="source">Source: x</div></div></div></main>'), /Missing ruling ID/)
  assert.throws(() => parseModernDetail(article, '99'), /disagreement/)
  assert.throws(() => parseSitemap('<urlset><url><loc>https://compendium.pokegym.net/ruling/abc/</loc></url></urlset>'), /Missing ruling ID/)
  assert.throws(() => reconcileModernIds(['1', '2'], ['1'], ['1', '2']), /Conflicting modern inventories/)
  assert.throws(() => parseByCategory('<main><h3>A</h3><section class="ruling"><div class="entry-summary"></div></section></main>'), /ruling IDs/)
})

test('pagination helper follows pages and rejects loops', async () => {
  const visited = await crawlPages(async url => ({ items: [url], next: url === 'p1' ? 'p2' : null }), 'p1')
  assert.deepEqual(visited.pages, ['p1', 'p2'])
  assert.deepEqual(visited.items, ['p1', 'p2'])
  await assert.rejects(() => crawlPages(async url => ({ items: [1], next: url === 'a' ? 'b' : 'a' }), 'a'), /Pagination loop/)
  await assert.rejects(() => crawlPages(async () => ({ items: [1], next: 'b' }), 'a', { maxPages: 1 }), /did not end/)
})

const wotcSynthetic = `<TITLE>Old compendium</TITLE><BODY><P><A NAME="errata"></A><FONT SIZE="4"><B>ERRATA</B></FONT></P><P><FONT SIZE="2"><B>[ </B></FONT><A HREF="#top"><B>Top</B></A><B>]</B></P><P><FONT><B>== SPARK (Test Set)</B></FONT></P><P>Q. Can Spark flip twice?<BR>A. No. (Oct 5, 2000 WotC Chat)<BR><BR>Q. When does Spark apply?<BR>A. Immediately. (Nov 1, 2000 WotC Chat)<BR><BR>* Errata note for Spark. (Dec 2, 2000 WotC Chat)</P></BODY>`

test('wotc legacy decisions split pairs, prose and errata with audited navigation', () => {
  const result = parseLegacyDecisions(wotcSynthetic, 'wotc')
  assert.equal(result.posts, 1)
  assert.equal(result.sections[0].parent, 'SPARK (Test Set)')
  assert.equal(result.sections[0].base, 'spark-test-set')
  assert.deepEqual(result.decisions.map(d => [d.kind, d.summary]), [
    ['qa', 'Can Spark flip twice?'],
    ['qa', 'When does Spark apply?'],
    ['note', 'Errata note for Spark.'],
  ])
  assert.equal(result.decisions[0].source, 'Oct 5, 2000 WotC Chat')
  assert.equal(result.decisions[0].date, '2000-10-05')
  assert.equal(result.decisions[2].date, '2000-12-02')
  assert.match(result.decisions[0].digest, /^sha256:[0-9a-f]{64}$/)
  const reasons = new Set(result.skips.map(s => s.reason))
  assert.ok(reasons.has('front matter/introduction/navigation'))
  assert.ok(reasons.has('section heading/navigation'))
  assert.ok(reasons.has('navigation bar'))
})

const exSynthetic = `<h2>ERRATA</h2><P class="anav">[ <A href="#top">Top</A> | <A href="#errata">Errata</A> ]</P><h3>== HOLON ENERGY WP <span class="sets">(EX:Delta Species)</span></h3><P class="QA">Q. First question?<BR>A. First answer. (Jul 22, 2004 PUI Rules Team)</P><P class="QA">Q. Second question?<BR>A. Second answer. (Nov 13, 2003 PUI Rules Team)<BR><BR>Q. Third question?<BR>A. Third answer. (Nov 13, 2003 PUI Rules Team)</P><P>* Standalone errata note. (Nov 13, 2003 PUI Rules Team)</P>`

test('ex legacy extracts multiple pairs, errata and slug keys', () => {
  const result = parseLegacyDecisions(exSynthetic, 'ex')
  assert.equal(result.posts, 1)
  assert.equal(result.sections[0].parent, 'HOLON ENERGY WP (EX:Delta Species)')
  assert.equal(result.sections[0].base, 'holon-energy-wp-ex-delta-species')
  assert.equal(result.decisions.length, 4)
  assert.deepEqual(result.decisions.map(d => d.kind), ['qa', 'qa', 'qa', 'note'])
  assert.equal(result.decisions[1].date, '2003-11-13')
  assert.ok(result.skips.some(s => s.reason === 'navigation'))
  const manifest = buildCandidateManifest('2026-01-01', null, [{ era: 'ex', name: 'EX', url: 'x', pages: 1, posts: 1, decisions: 4 }], result.sections)
  assert.deepEqual(manifest.decisions.map(d => d.key), [
    'ex/holon-energy-wp-ex-delta-species/a', 'ex/holon-energy-wp-ex-delta-species/b',
    'ex/holon-energy-wp-ex-delta-species/c', 'ex/holon-energy-wp-ex-delta-species/d',
  ])
})

const lvxSynthetic = `<h1>Introduction</h1><p>About this compendium.</p><h2>Errata</h2><p><span class="cdesc">Changes</span></p><a name="372"></a><h3>Spark <span class="sets">(Test)</span></h3><blockquote class="QA">Q. First question?<br>A. First answer. (Jul 22, 2004 PUI Rules Team)<br><br>* Standalone note. (Nov 13, 2003 PUI Rules Team)<br><br>Q. Second question?<br>A. Second answer. (Nov 13, 2003 PUI Rules Team)</blockquote>`

const bwSynthetic = `<h2>Attacks</h2><p><span class="cdesc">Attacks</span></p><p><mm_hiddenregion><mm:decoration><a name="42"></a></mm:decoration></mm_hiddenregion></p><h3>Spark <span class="sets"> </span><button class="clipboardButton" onclick="copyToClipboard(42)">(copy link)</button><span class="copiedLink" id="copiedLink-42"> copied!</span></h3><blockquote class="QA">Q. When?<br>A. Always. (May 7, 2015 TPCi Rules Team)</blockquote><hr><center><table><tr class="catlinks"><td><a href="#c2">Errata</a></td></tr></table></center>`

test('lvx and bw legacy use anchors, strip chrome and audit navigation', () => {
  const lvx = parseLegacyDecisions(lvxSynthetic, 'lvx')
  assert.equal(lvx.sections[0].base, '372')
  assert.equal(lvx.sections[0].parent, 'Spark (Test)')
  assert.deepEqual(lvx.decisions.map(d => [d.kind, d.summary]), [
    ['qa', 'First question?'], ['note', 'Standalone note.'], ['qa', 'Second question?'],
  ])
  assert.ok(lvx.skips.some(s => s.reason === 'front matter/introduction'))
  assert.ok(lvx.skips.some(s => s.reason === 'section description/navigation'))
  const lvxManifest = buildCandidateManifest('2026-01-01', null, [{ era: 'lvx', name: 'LVX', url: 'x', pages: 1, posts: 1, decisions: 3 }], lvx.sections)
  assert.deepEqual(lvxManifest.decisions.map(d => d.key), ['lvx/372/a', 'lvx/372/b', 'lvx/372/c'])
  const bw = parseLegacyDecisions(bwSynthetic, 'bw')
  assert.equal(bw.sections[0].base, '42')
  assert.equal(bw.sections[0].parent, 'Spark')
  assert.equal(bw.decisions[0].summary, 'When?')
  assert.equal(bw.decisions[0].date, '2015-05-07')
  assert.ok(bw.skips.some(s => s.reason === 'category navigation table'))
  const bwManifest = buildCandidateManifest('2026-01-01', null, [{ era: 'bw', name: 'BW', url: 'x', pages: 1, posts: 1, decisions: 1 }], bw.sections)
  assert.deepEqual(bwManifest.decisions.map(d => d.key), ['bw/42/a'])
})

test('legacy heading variants, collisions and unclassified or malformed content', () => {
  const variant = `<B>== BENCH GUARD (Brock's Rhydon - Set)<BR><BR></B>Q. Can Guard block this?<BR>A. Yes. (Jan 2, 2002 WotC Chat)`
  const wotc = parseLegacyDecisions(variant, 'wotc')
  assert.equal(wotc.sections[0].parent, "BENCH GUARD (Brock's Rhydon - Set)")
  assert.equal(wotc.decisions[0].summary, 'Can Guard block this?')

  const duplicated = `<h2>ERRATA</h2><h3>== DUP <span class="sets">(Set)</span></h3><P class="QA">Q. One?<BR>A. One.</P><h3>== DUP <span class="sets">(Set)</span></h3><P class="QA">Q. Two?<BR>A. Two.</P>`
  const dupResult = parseLegacyDecisions(duplicated, 'ex')
  const dupManifest = buildCandidateManifest('2026-01-01', null, [{ era: 'ex', name: 'EX', url: 'x', pages: 1, posts: 2, decisions: 2 }], dupResult.sections)
  assert.deepEqual(dupManifest.decisions.map(d => d.key), ['ex/dup-set-2/a', 'ex/dup-set/a'])
  assert.throws(() => parseLegacyDecisions('<h2>MYSTERY</h2><h3>X</h3><P class="QA">Q. a?<BR>A. b.</P>', 'ex'), /Unclassified heading/)
  assert.throws(() => parseLegacyDecisions('<h2>ERRATA</h2><p>junk here</p><h3>== SPARK</h3><P class="QA">Q. a?<BR>A. b.</P>', 'ex'), /Unclassified content/)
  assert.throws(() => parseLegacyDecisions('<p>junk here</p><B>== SPARK</B>Q. a?<BR>A. b.', 'wotc'), /Unclassified WotC front matter/)
  assert.throws(() => parseLegacyDecisions('<B>== BROKEN', 'wotc'), /Malformed WotC heading/)
  assert.throws(() => parseLegacyDecisions('<h3>== SPARK</h3><P class="QA">Q. missing', 'ex'), /Unclassified content|Malformed/)
  assert.throws(() => parseLegacyDecisions('<h1>Mystery</h1><h2>Errata</h2>', 'lvx'), /Unclassified heading/)
})

function testDraft(summary: string, passage: string): DecisionDraft {
  return { era: 'modern', parent: '1', url: 'https://example.test/ruling/1/', source: null, date: null, categories: [], printings: [], summary, digest: passageDigest(passage), kind: 'qa' }
}
function testSection(decisions: DecisionDraft[]): CandidateSection {
  return { era: 'modern', parent: '1', base: '1', anchor: null, decisions }
}
const testSource: ManifestSource = { era: 'modern', name: 'Modern', url: 'x', pages: 1, posts: 1, decisions: 3 }

test('keys and suffixes stay stable across reordering, insertion, edits and removals', () => {
  const a = testDraft('Alpha question?', 'Alpha answer.'), b = testDraft('Beta question?', 'Beta answer.'), c = testDraft('Gamma question?', 'Gamma answer.')
  const baseline = buildCandidateManifest('2026-01-01', null, [testSource], [testSection([a, b, c])])
  baseline.decisions.find(d => d.key === 'modern/1/a')!.required = ['heads', 'tails']
  const reordered = buildCandidateManifest('2026-01-01', baseline, [testSource], [testSection([c, a, b])])
  assert.equal(diffManifests(baseline, reordered).identical, true)
  assert.deepEqual(reordered.decisions.map(d => d.key), ['modern/1/a', 'modern/1/b', 'modern/1/c'])
  assert.deepEqual(reordered.decisions[0].required, ['heads', 'tails'])

  const fresh = testDraft('Brand new question?', 'Brand new answer.')
  const inserted = buildCandidateManifest('2026-01-01', baseline, [testSource], [testSection([fresh, a, b, c])])
  assert.equal(inserted.decisions.find(d => d.summary === 'Brand new question?')!.key, 'modern/1/d')
  assert.deepEqual(inserted.decisions.filter(d => d.summary !== 'Brand new question?').map(d => d.key), ['modern/1/a', 'modern/1/b', 'modern/1/c'])

  const editedA = testDraft('Alpha question edited?', 'Alpha answer edited.')
  const edited = buildCandidateManifest('2026-01-01', baseline, [testSource], [testSection([editedA, b, c])])
  assert.equal(edited.decisions[0].key, 'modern/1/a')
  assert.deepEqual(edited.decisions[0].required, ['heads', 'tails'])
  assert.notEqual(edited.decisions[0].digest, a.digest)
  const editedDiff = diffManifests(baseline, edited)
  assert.deepEqual(editedDiff.changed.map(c => c.key), ['modern/1/a'])
  assert.ok(editedDiff.changed[0].fields.includes('digest'))
  assert.equal(editedDiff.added.length, 0)
  assert.equal(editedDiff.removed.length, 0)

  const removed = buildCandidateManifest('2026-01-01', baseline, [testSource], [testSection([a, c])])
  const removedDiff = diffManifests(baseline, removed)
  assert.deepEqual(removedDiff.removed.map(d => d.key), ['modern/1/b'])
  assert.deepEqual(removed.decisions.map(d => d.key), ['modern/1/a', 'modern/1/c'])
})

test('refresh entry with injected inputs reproduces totals, diffs and no-diff reruns', async () => {
  const first = await refreshFromInputs({ snapshot: '2026-03-03', legacy: { ex: exSynthetic } })
  assert.equal(first.manifest.version, 1)
  assert.equal(first.manifest.snapshot, '2026-03-03')
  assert.equal(first.manifest.sources.length, 1)
  assert.deepEqual(first.manifest.sources[0], { era: 'ex', name: 'EX compendium', url: 'https://compendium.pokegym.net/compendium-ex.html', pages: 1, posts: 1, decisions: 4 })
  assert.equal(first.manifest.totals.pages, 1)
  assert.equal(first.manifest.totals.decisions, 4)
  assert.deepEqual(first.manifest.decisions.map(d => d.required), [['rule'], ['rule'], ['rule'], ['rule']])
  assert.equal(first.diff.added.length, 4)
  assert.equal(first.diff.identical, false)
  const second = await refreshFromInputs({ snapshot: '2026-03-03', baseline: first.manifest, legacy: { ex: exSynthetic } })
  assert.equal(second.diff.identical, true)
  assert.equal(second.diff.added.length + second.diff.removed.length + second.diff.changed.length, 0)
})
