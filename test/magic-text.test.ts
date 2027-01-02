import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { Print } from '../server/game.ts'
import { auditDeck, auditDecks, magicGrammar, readCard } from '../plugins/magic/text.ts'

const card = (name: string, fields: Record<string, string>, faces = [name]): Print => ({
  plugin: 'magic', name, set: 'S', faces, fields,
})

test('magicGrammar has no undefined referenced rules', () => {
  assert.deepEqual(magicGrammar.missing(), [])
})

test('reads reviewed Magic fixtures into typed costs, instructions, keywords, triggers, statics and replacements', () => {
  const shock = readCard(card('Shock', { Type: 'Instant', Cost: '{R}', Text: 'Shock deals 2 damage to any target.' }))
  assert.equal(shock.ok, true)
  if (shock.ok) {
    assert.equal(shock.category, 'instant')
    assert.deepEqual(shock.cost, ['R'])
    assert.deepEqual(shock.instructions, [{ do: 'damage', amount: 2, target: 'any' }])
    assert.deepEqual(shock.targetsNeeded, ['any'])
  }

  const bolt = readCard(card('Lightning Bolt', { Type: 'Instant', Cost: '{R}', Text: 'Lightning Bolt deals 3 damage to any target.' }))
  assert.equal(bolt.ok, true)
  if (bolt.ok) assert.deepEqual(bolt.instructions, [{ do: 'damage', amount: 3, target: 'any' }])

  const growth = readCard(card('Giant Growth', { Type: 'Instant', Cost: '{G}', Text: 'Target creature gets +3/+3 until end of turn.' }))
  assert.equal(growth.ok, true)
  if (growth.ok) {
    assert.deepEqual(growth.instructions, [{ do: 'modify', target: 'creature', power: 3, toughness: 3, until: 'end of turn' }])
    assert.deepEqual(growth.targetsNeeded, ['creature'])
  }

  const disfigure = readCard(card('Disfigure', { Type: 'Instant', Cost: '{B}', Text: 'Target creature gets -2/-2 until end of turn.' }))
  assert.equal(disfigure.ok, true)
  if (disfigure.ok) assert.deepEqual(disfigure.instructions, [{ do: 'modify', target: 'creature', power: -2, toughness: -2, until: 'end of turn' }])

  const sureStrike = readCard(card('Sure Strike', { Type: 'Instant', Cost: '{1}{R}', Text: 'Target creature gets +3/+0 and gains first strike until end of turn.' }))
  assert.equal(sureStrike.ok, true)
  if (sureStrike.ok) {
    assert.deepEqual(sureStrike.instructions, [{ do: 'modify', target: 'creature', power: 3, toughness: 0, grant: ['first strike'], until: 'end of turn' }])
  }

  const murder = readCard(card('Murder', { Type: 'Instant', Cost: '{1}{B}{B}', Text: 'Destroy target creature.' }))
  assert.equal(murder.ok, true)
  if (murder.ok) assert.deepEqual(murder.instructions, [{ do: 'destroy', target: 'creature' }])

  const unsummon = readCard(card('Unsummon', { Type: 'Instant', Cost: '{U}', Text: "Return target creature to its owner's hand." }))
  assert.equal(unsummon.ok, true)
  if (unsummon.ok) assert.deepEqual(unsummon.instructions, [{ do: 'bounce', target: 'creature' }])

  const ace = readCard(card('Fencing Ace', { Type: 'Creature - Human Soldier', Cost: '{1}{W}', Power: '1', Toughness: '1', Text: 'Double strike' }))
  assert.equal(ace.ok, true)
  if (ace.ok) {
    assert.deepEqual(ace.keywords, ['double strike'])
    assert.deepEqual(ace.subtypes, ['human', 'soldier'])
  }

  const rats = readCard(card('Typhoid Rats', { Type: 'Creature - Rat', Cost: '{B}', Power: '1', Toughness: '1', Text: 'Deathtouch (Any amount of damage this deals to a creature is enough to destroy it.)' }))
  assert.equal(rats.ok, true)
  if (rats.ok) assert.deepEqual(rats.keywords, ['deathtouch'])

  const myr = readCard(card('Darksteel Myr', { Type: 'Artifact Creature - Myr', Cost: '{3}', Power: '0', Toughness: '1', Text: 'Indestructible' }))
  assert.equal(myr.ok, true)
  if (myr.ok) assert.deepEqual(myr.keywords, ['indestructible'])

  const visionary = readCard(card('Elvish Visionary', { Type: 'Creature - Elf Shaman', Cost: '{1}{G}', Power: '1', Toughness: '1', Text: 'When this creature enters, draw a card.' }))
  assert.equal(visionary.ok, true)
  if (visionary.ok) {
    assert.equal(visionary.triggers.length, 1)
    assert.equal(visionary.triggers[0].on, 'enters')
    assert.equal(visionary.triggers[0].filter, 'self')
    assert.deepEqual(visionary.triggers[0].effects, [{ do: 'draw', amount: 1, who: 'you' }])
  }

  const warden = readCard(card('Soul Warden', { Type: 'Creature - Human Cleric', Cost: '{W}', Power: '1', Toughness: '1', Text: 'Whenever another creature enters, you gain 1 life.' }))
  assert.equal(warden.ok, true)
  if (warden.ok) {
    assert.equal(warden.triggers[0].on, 'enters')
    assert.equal(warden.triggers[0].filter, 'another creature')
  }

  const artist = readCard(card('Blood Artist', { Type: 'Creature - Vampire', Cost: '{1}{B}', Power: '0', Toughness: '1', Text: 'Whenever this creature or another creature dies, target player loses 1 life and you gain 1 life.' }))
  assert.equal(artist.ok, true)
  if (artist.ok) {
    assert.equal(artist.triggers[0].on, 'dies')
    assert.equal(artist.triggers[0].filter, 'self or another creature')
    assert.deepEqual(artist.triggers[0].effects, [
      { do: 'loseLife', amount: 1, who: 'target' },
      { do: 'gainLife', amount: 1, who: 'you' },
    ])
  }

  const anthem = readCard(card('Glorious Anthem', { Type: 'Enchantment', Cost: '{1}{W}{W}', Text: 'Creatures you control get +1/+1.' }))
  assert.equal(anthem.ok, true)
  if (anthem.ok) {
    assert.equal(anthem.category, 'enchantment')
    assert.deepEqual(anthem.statics, [{ layer: 7, sublayer: 'c', scope: 'own creatures', power: 1, toughness: 1 }])
  }

  const furnace = readCard(card('Furnace of Rath', { Type: 'Enchantment', Cost: '{1}{R}{R}{R}', Text: 'If a source would deal damage to a permanent or player, it deals double that damage to that permanent or player instead.' }))
  assert.equal(furnace.ok, true)
  if (furnace.ok) {
    assert.equal(furnace.replacements.length, 1)
    assert.equal(furnace.replacements[0].kind, 'damage')
    assert.equal(furnace.replacements[0].op, 'double')
  }

  const rip = readCard(card('Rest in Peace', { Type: 'Enchantment', Cost: '{1}{W}', Text: 'If a creature would die, exile it instead.' }))
  assert.equal(rip.ok, true)
  if (rip.ok) {
    assert.equal(rip.replacements[0].kind, 'die')
    assert.equal(rip.replacements[0].to, 'exile')
  }

  const plains = readCard(card('Plains', { Type: 'Basic Land - Plains', Text: '({T}: Add {W}.)' }))
  assert.equal(plains.ok, true)
  if (plains.ok) {
    assert.equal(plains.category, 'land')
    assert.equal(plains.basicMana, 'W')
  }

  const legend = readCard(card('Alpha', { Type: 'Legendary Creature - Cat', Cost: '{W}', Power: '2', Toughness: '2', Text: 'Partner' }))
  assert.equal(legend.ok, true)
  const blank = readCard(card('Reply', { Type: 'Instant', Cost: '{0}' }))
  assert.equal(blank.ok, true)
})

test('rejects unsupported cards and audits decks by distinct card and deck', () => {
  const flyer = card('Sky Cat', { Type: 'Creature - Cat', Cost: '{W}', Power: '2', Toughness: '1', Text: 'Flying' })
  const xSpell = card('Blaze', { Type: 'Sorcery', Cost: '{X}{R}', Text: 'Blaze deals X damage to any target.' })
  const dfc = card('Flip', { Type: 'Creature - Human', Cost: '{W}', Power: '1', Toughness: '1' }, ['front', 'back'])
  const scripted = card('Old', { Type: 'Creature - Human', Cost: '{W}', Power: '1', Toughness: '1', Script: '/ch' })
  const unknown = card('Weird', { Type: 'Instant', Cost: '{U}', Text: 'Fateseal 2.' })
  const shock = card('Shock', { Type: 'Instant', Cost: '{R}', Text: 'Shock deals 2 damage to any target.' })

  for (const bad of [flyer, xSpell, dfc, scripted, unknown]) {
    const res = readCard(bad)
    assert.equal(res.ok, false, bad.name)
    if (!res.ok) assert.ok(res.reasons.length > 0)
  }

  const single = auditDeck([{ print: shock }, { print: flyer }, { print: flyer }, { print: unknown }])
  assert.equal(single.supported, false)
  assert.deepEqual(single.distinct.map(e => e.name), ['Sky Cat', 'Weird'])

  const multi = auditDecks({
    'Deck A': [{ print: shock }, { print: flyer }, { print: flyer }],
    'Deck B': [{ print: flyer }, { print: xSpell }],
    'Deck C': [{ print: shock }],
  })
  assert.equal(multi.supported, false)
  assert.deepEqual(multi.byDeck['Deck A'].map(e => e.name), ['Sky Cat'])
  assert.deepEqual(multi.byDeck['Deck B'].map(e => e.name), ['Blaze', 'Sky Cat'])
  assert.deepEqual(multi.byDeck['Deck C'], [])
  assert.deepEqual(multi.byCard.map(c => [c.name, c.decks]), [
    ['Blaze', ['Deck B']],
    ['Sky Cat', ['Deck A', 'Deck B']],
  ])
})
