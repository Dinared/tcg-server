import type { Ours } from '../../shared/ours.ts'
import { formatsOf } from './formats.ts'
import type { Gate } from './gate.ts'
import { PLAY } from './limits.ts'
import { codeOf } from './code.ts'
import { BETWEEN, INTO_PLAY, PHASE, tableBooks } from './table.ts'

/** Every place of a gate and where its ways lead. */
function map<S>(g: Gate<S>): string {
  const kinds = { ask: 'asks', pass: 'goes on by itself', end: 'the end' }
  return `### ${g.name}\n\nBegins at \`${g.entry}\`.\n\n${g.places.map(p => [`- \`${p.id}\` ${p.title} (${kinds[p.kind]})`, ...g.ways.filter(w => w.from === p.id).map(w =>
    `  - ${w.port === 'on' ? '' : `\`${w.port}\` `}to \`${w.to}\`${w.when ? ` if ${w.when.map(q => q.name).join(' and ')}` : ''}${w.then ? `; then ${w.then.map(q => q.name).join(', ')}` : ''}`)].join('\n')).join('\n')}\n`
}
/** The page that lists every rulebook and its rules in the order they run, so that whoever adds one knows what is there. */
export function catalog(ours: Map<string, Ours>): string {
  const games = [...ours].sort(([a], [b]) => a.localeCompare(b)).map(([name, o]) => [name, tableBooks({ ours: o, zones: Object.keys(o.zones).map(z => ({ key: z, label: z, shared: false })) })] as const)
  const books = [[BETWEEN, 'between'], [INTO_PLAY, 'intoPlay'], [PHASE, 'phase'], [PLAY, 'play']] as const
  return `# Rulebooks and gates

Made by \`node tools/rulebooks.ts\` from [server/rules/table.ts](../server/rules/table.ts), [server/rules/limits.ts](../server/rules/limits.ts) and our plugins. Do not edit it by hand.

The game asks a question, and rules answer it in the order below. To add a case, add a rule; the code that asks stays as it is.
A rule answers on the subject of the question and returns only \`next\` or \`stop\`. Place it with \`LOW\`, \`MEDIUM\`, \`HIGH\`, \`before(rule)\` or \`after(rule)\`.
With \`RECORD=1\` the recording of a table says which rules were tried and why: \`node tools/rulebooks.ts data/records/<table>.jsonl\`.
${books.map(([c, key]) => `
## ${c.name}

- **Asks:** ${c.asks}
- **Decides:** ${c.decides}
- **When a rule stops:** ${c.stops}
${games.map(([name, b]) => `\n**${name}**\n\n${b[key].rules.map((r, i) => `${i + 1}. ${r.name}`).join('\n') || 'No rules.'}\n`).join('')}`).join('')}
## Gates

A gate is a course of events that waits for players, from [server/rules/gate.ts](../server/rules/gate.ts). The table saves the current place for each player or for a shared decision.

${[...ours.values()].flatMap(o => {
    const setup = codeOf(o.extends)?.setup, rules = formatsOf(o.extends)
    return [...(setup ? [map(setup)] : []), ...(rules?.opening ? [map(rules.opening.gate)] : []), ...(rules?.turns ? [map(rules.turns.gate)] : [])]
  }).join('\n')}`
}
