import { clockwise } from '../../shared/layout.ts'
import { Gate, type GateState, type Guard } from '../../server/rules/gate.ts'
import type { FormatConfiguration, OpeningRules, OpeningTable } from '../../server/rules/formats.ts'
import type { MagicConfiguration } from './formats.ts'

interface Opening extends GateState {
  chooser: number
  order: number[]
  kept: number[]
  redraw: number[]
  counts: Record<number, number>
  bottom: number[]
}
interface Subject {
  state: Opening
  rules: MagicConfiguration
  table: OpeningTable
  value?: number
  ids?: string[]
}

const next = ({ state: s }: Subject) => s.order.find(n => !s.kept.includes(n) && !s.redraw.includes(n))
const due = ({ state: s, rules }: Subject, seat: number) => Math.max(0, (s.counts[seat] ?? 0) - rules.freeMulligans)
const guard = (name: string, ok: (s: Subject) => boolean): Guard<Subject> => ({ name, why: s => ok(s) ? null : name })
const declare = (keep: boolean) => ({
  name: keep ? 'keep the remaining hand' : 'wait for all declarations',
  run({ state: s, table }: Subject) {
    const seat = s.chooser
    if (keep) s.kept.push(seat)
    else s.redraw.push(seat)
    table.say(seat, keep ? 'keeps their opening hand' : 'takes a mulligan')
  },
})

/** One shared round. Hand contents and bottom order never enter the public log. */
const gate = new Gate<Subject>('Opening hands (CR 103)', 'begin', [
  { id: 'begin', kind: 'pass', title: 'Determine starting player or team' },
  { id: 'starter', kind: 'ask', title: 'Who plays first?', text: ({ rules }) =>
    rules.teams ? 'Choose which team plays first before hands are dealt.' : 'Choose the starting player before hands are dealt.',
    choices: ({ state: s, rules, table }) => rules.teams
      ? rules.teams.map(team => {
          const names = team.map(seat => table.name(seat)).join(' and ')
          return { port: 'start', value: team[0], label: team.includes(s.chooser) ? `Our team plays first (${names})` : `${names} play first` }
        })
      : s.order.map(value => ({ port: 'start', value, label: value === s.chooser ? 'I play first' : `${table.name(value)} plays first` })) },
  { id: 'round', kind: 'pass', title: 'Collect declarations in turn order' },
  { id: 'declare', kind: 'ask', title: 'Opening hand', text: s => {
    const n = Math.max(0, (s.state.counts[s.state.chooser] ?? 0) + 1 - s.rules.freeMulligans)
    return n ? `A mulligan draws seven, then you put ${n} on the bottom.` : 'Your first mulligan is free. Draw seven again.'
  }, choices: () => [{ port: 'keep', label: 'Keep' }, { port: 'mulligan', label: 'Mulligan' }] },
  { id: 'bottom', kind: 'pass', title: 'Finish all redraws' },
  { id: 'pick', kind: 'ask', title: 'Put cards on the bottom', text: s => `Select ${due(s, s.state.chooser)} in order. The first selected goes deepest.`,
    choices: () => [{ port: 'bottom', label: 'Confirm' }] },
  { id: 'ready', kind: 'end', title: 'All hands kept' },
], [
  { from: 'begin', port: 'on', to: 'round', when: [guard('the starting player is fixed', s => s.rules.fixedStarter !== undefined)],
    then: [{ name: 'fix starter and deal (103.1, 904.6)', run({ state: s, rules, table }) {
      const starter = rules.fixedStarter!
      const i = s.order.indexOf(starter)
      if (i >= 0) s.order = [...s.order.slice(i), ...s.order.slice(0, i)]
      table.say(starter, 'takes the first turn')
      for (const seat of s.order) table.deal(seat, rules.startingHand)
    } }] },
  { from: 'begin', port: 'on', to: 'starter', when: [guard('a player chooses who plays first', s => s.rules.fixedStarter === undefined)],
    then: [{ name: 'announce starter chooser', run({ state: s, table }) {
      table.say(s.chooser, 'was picked at random to choose who plays first')
    } }] },
  { from: 'starter', port: 'start', to: 'round', then: [{ name: 'choose the starter and deal (103.1–5, 805.3)', run({ state: s, rules, table, value }) {
    if (rules.teams) {
      const ti = rules.teams.findIndex(t => t.includes(value!))
      const rotated = [...rules.teams.slice(ti), ...rules.teams.slice(0, ti)]
      s.order = rotated.flat()
      table.say(s.chooser, `chooses ${rotated[0].map(seat => table.name(seat)).join(' and ')} to play first`)
    } else {
      const i = s.order.indexOf(value!)
      s.order = [...s.order.slice(i), ...s.order.slice(0, i)]
      table.say(s.chooser, `chooses ${table.name(s.order[0])} to play first`)
    }
    for (const seat of s.order) table.deal(seat, rules.startingHand)
  } }] },
  { from: 'round', port: 'on', to: 'declare', when: [guard('another declaration is due', s => next(s) !== undefined)],
    then: [{ name: 'ask the next player', run: s => { s.state.chooser = next(s)! } }] },
  { from: 'declare', port: 'keep', to: 'round', then: [declare(true)] },
  { from: 'declare', port: 'mulligan', to: 'round', then: [declare(false)] },
  { from: 'round', port: 'on', to: 'ready', when: [guard('all players kept', s => s.state.kept.length === s.state.order.length)] },
  { from: 'round', port: 'on', to: 'bottom', when: [guard('all declarations are in and someone redraws', s => next(s) === undefined && !!s.state.redraw.length)],
    then: [{ name: 'redraw together (103.5)', run(s) {
      for (const seat of s.state.redraw) {
        s.table.deal(seat, s.rules.startingHand)
        s.state.counts[seat] = (s.state.counts[seat] ?? 0) + 1
        if (due(s, seat)) s.state.bottom.push(seat)
      }
      s.state.redraw = []
    } }] },
  { from: 'bottom', port: 'on', to: 'round', when: [guard('no choices left', s => !s.state.bottom.length)] },
  { from: 'bottom', port: 'on', to: 'pick', when: [guard('a private choice remains', s => !!s.state.bottom.length)],
    then: [{ name: 'ask for the bottom order', run: ({ state }) => { state.chooser = state.bottom[0] } }] },
  { from: 'pick', port: 'bottom', to: 'bottom', then: [{ name: 'commit the chosen order', run({ state, table, ids }) {
    const seat = state.bottom.shift()!
    table.bottom(seat, ids!)
    if (!table.hand(seat).length) state.kept.push(seat)
  } }] },
])

function subject(c: FormatConfiguration, table: OpeningTable): Subject {
  return { state: c.opening as Opening, rules: c as MagicConfiguration, table }
}

export const opening: OpeningRules = {
  gate,
  begin(c, table, chooser, step) {
    const rules = c as MagicConfiguration
    if (rules.manualOnly || c.seats.length < 2 || c.seats.some(s => table.size(s) < rules.startingHand)) return false
    const state: Opening = { ...gate.begin(), step, chooser, order: clockwise(c.seats), kept: [], counts: {}, redraw: [], bottom: [] }
    c.opening = state
    // Designated commanders start face up in the command zone, never in the library (103.2c, 903.6).
    if (rules.commanderTax) {
      const commanders = state.order.flatMap(seat => {
        const mine = table.designate(seat)
        if (mine.length) table.say(seat, `puts ${mine.map(x => x.name).join(' and ')} face up in the command zone`)
        return mine
      })
      if (commanders.length) Object.assign(c, { commanders })
    }
    if (rules.planarDecks) {
      for (const seat of state.order) table.hideCommand(seat)
    }
    if (rules.schemeOwner !== undefined) {
      table.hideCommand(rules.schemeOwner)
    }
    gate.settle(state, subject(c, table), table.trace, () => table.name(chooser))
    return true
  },
  ask(c, table, viewer) {
    const s = subject(c, table), { chooser, step } = s.state, place = gate.place(s.state)
    if (viewer !== chooser || place.kind !== 'ask') return { card: null, waiting: [table.name(chooser)], question: null }
    const count = due(s, chooser)
    return { card: null, waiting: [], question: {
      step, title: place.title, text: place.text(s), choices: place.choices(s),
      ...(place.id === 'pick' && { cards: table.hand(chooser).map(card => ({ card, ok: true })), least: count, most: count, ordered: true }),
    } }
  },
  answer(c, table, seat, answer) {
    const s = subject(c, table), { step, port, value, ids } = answer
    const q = this.ask(c, table, seat).question
    if (!q || step !== q.step || !q.choices.some(x => x.port === port && x.value === value)) return false
    if (q.cards) {
      if (!ids || ids.length !== q.least || new Set(ids).size !== ids.length || ids.some(id => !q.cards!.some(x => x.card.id === id))) return false
    } else if (ids) return false
    const about = () => table.name(seat)
    if (gate.take(s.state, port, { ...s, value, ids }, table.trace, about)) return false
    gate.settle(s.state, s, table.trace, about)
    if (gate.place(s.state).kind === 'end') {
      delete c.opening
      table.start(s.state.order[0])
    }
    return true
  },
}
