import assert from 'node:assert/strict'
import { test } from 'node:test'
import { readPokemon } from '../plugins/pokemon/text.ts'
import { differences, otherText, readGroovy, unfinished } from '../tools/crosscheck.ts'

const read = (text: string) => { const [l] = readPokemon({ name: 'Wavecalf (PGO)', hp: '100', text: `[C] Splash: ${text}` }); assert.notEqual(l.kind, 'manual'); return l }
const attack = (body: string, text = '') => ({ name: 'Splash', text, code: `{ onAttack { ${body} } }` })

test('cards are found in the code of others, whatever their texts and comments hold', () => {
  const { set, cards } = readGroovy(`
  WAVECALF_1 ("Wavecalf", "1", Rarity.RARE, [BASIC]),
  WAVECALF_2 ("Wavecalf", "2", Rarity.RARE, [BASIC]);
    return tcgwars.logic.card.Collection.PLATINUM;
      case WAVECALF_1:
        return basic (this) {
          move "Splash", {
            text "Flip a } coin."
            onAttack { // not the end }
              flip { damage 10 }
            }
          }
          move "Surf", {
            text "20 damage."
            onAttack { damage 20 }
          }
        };
      case WAVECALF_2:
        return copy(Platinum.WAVECALF_1, this);`)
  assert.equal(set, 'PLATINUM'); assert.deepEqual(cards.get('WAVECALF_1')!.parts.map(p => [p.name, p.text]), [['Splash', 'Flip a } coin.'], ['Surf', '20 damage.']])
  assert.match(cards.get('WAVECALF_1')!.parts[0].code, /flip \{ damage 10 \}/); assert.equal(cards.get('WAVECALF_2')!.copy, 'Platinum.WAVECALF_1')
})
test('what is read rightly makes no difference, and what is not does', () => {
  const l = read('30+ damage. Flip a coin. If heads, this attack does 30 damage plus 20 more damage. If tails, the Defending Pokemon is now Paralyzed.')
  assert.deepEqual(differences(attack('damage 30; flip 1, { damage 20 }, { applyAfterDamage PARALYZED }').code, l), [])
  assert.deepEqual(differences(attack('damage 30; flip 1, { applyAfterDamage PARALYZED }, { damage 20 }').code, l).sort(), ['only they have: more damage on tails', 'only they have: paralyzed', 'only we have: paralyzed on tails'])
  assert.deepEqual(differences(attack('damage 30; flip 1, { damage 20 }, { applyAfterDamage ASLEEP }').code, l).sort(), ['only they have: asleep on tails', 'only we have: paralyzed on tails'])
})
test('"does nothing" on tails is damage on heads', () => assert.deepEqual(differences(attack('flip { damage 20 }').code, read('20 damage. Flip a coin. If tails, this attack does nothing.')), []))
test('cards that are not finished and texts that differ are told apart', () => {
  assert.ok(unfinished(attack('damage 10', '10 damage. Flip a coin. If heads, the Defending Pokémon is now Poisoned.'))); assert.ok(!unfinished(attack('damage 10', '10 damage.')))
  assert.ok(otherText('Flip a coin. If tails, discard it.', 'Flip a coin. If heads, discard it.')); assert.ok(!otherText('Discard 1 Energy.', 'Discard an Energy. (Up to 3.)'))
})
