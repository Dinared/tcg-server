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
