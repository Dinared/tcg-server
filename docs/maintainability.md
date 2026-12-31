# Code quality and maintainability implementation plan

The first milestone is a small, reviewable change to one Pokémon wording family. A contributor should be able to find its grammar, follow the resulting instruction through a match, and verify the outcome without reading the entire interpreter. Use the same approach to separate the remaining families and clarify how the shared table saves a game.

Keep this work behavior-preserving. Give changes to rulings, victory conditions, card coverage and the interface their own tests and commits. A maintainer should be able to revert any extraction without reverting a gameplay fix.

## Boundaries to keep

| Entry point | Responsibility after the split |
|---|---|
| [text.ts](../plugins/pokemon/text.ts) | Assemble the grammar in order and expose the existing readers and types to callers. |
| [play.ts](../plugins/pokemon/play.ts) | Coordinate execution, suspend for decisions and resume a saved effect. Keep the exports used by the plugin, tools and tests. |
| [attack.ts](../plugins/pokemon/attack.ts) | Own the existing Energy and damage calculations. Reuse these when moving callers. |
| [rules.ts](../plugins/pokemon/rules.ts) | Connect Pokémon to the shared [GameCode and PlayTable interfaces](../server/rules/code.ts). |
| [game.ts](../server/game.ts) | Own shared table transitions, persistence boundaries and viewer-specific information. Keep Pokémon wording and card policy in the plugin. |

New modules below are proposed paths relative to `plugins/pokemon/` unless otherwise specified. Use explicit imports with `.ts` extensions and type-only imports for types. Internal modules should import their dependencies directly. Importing the entry point that loads them can create a cycle during grammar initialization.

## Implementation order

### 1. Capture behavior before moving code

- [ ] Pick an existing family with a visible outcome, such as healing counters. Start with [the healing tests](../test/words-heal-counters.test.ts) and [the duel fixture](../test/duel.ts). Trace one sentence from `step` through `resolve`, `can` and `carry`. Record the instruction and its consumers in the change description.
- [ ] Check for tests of the parsed instruction, an eligible target, an ineligible target and an unsupported continuation. Add missing cases using invented cards. Verify that an unsupported continuation leaves the whole effect for manual play without applying the recognized step.
- [ ] Run the baseline checks below. Commit any new tests before moving the implementation. If a test exposes an incorrect ruling, handle it separately and refresh the baseline after the fix.

### 2. Separate grammar registration from reading

- [ ] Move the related instruction types, including `Step`, `Test`, `Count`, `Mon`, `Kind`, `Lasting` and `Line`, into `grammar/types.ts`. Keep recursive types together and re-export existing public types from `text.ts`. Keep runtime constants out of type-only imports.
- [ ] Extract a contiguous group of healing wordings into `grammar/healing.ts`. Export a registration function that receives the typed helpers it uses. Call it at the original position in `text.ts` with the same `say` or `step` functions. Keep one [Grammar](../server/rules/grammar.ts) instance and preserve rule order. If a family is interleaved, use separate calls at the original positions.
- [ ] Compare the full audit before proceeding. Repeat in separate commits for targets, conditions, attacks, abilities and Trainers. Keep shared normalization and reference resolution together until their callers are explicit. Cover pronouns and nested effects before narrowing the loose types in `resolve`.

**Exit check** — Existing callers compile unchanged. Every audited card produces the same instructions, manual decisions and review flags. The first extracted family has one registration site per original block and no import-time side effects.

### 3. Separate execution by responsibility

- [ ] Put the saved effect and pending instruction types in `engine/state.ts`. Preserve field names, discriminants, optional fields and queue order. Store plain JSON data. Reconstruct runtime helpers after loading.
- [ ] Move read-only calculations first. Start with a small group used by `number` or `holdsTrue` in `engine/conditions.ts`. Keep mutually dependent helpers together. Pass the values or table operations they actually use.
- [ ] Move the healing branch of `carry` to `engine/healing.ts`. Keep queue advancement and the decision to pause in one place. Compare the changed counters, remaining work and public log with the original test. Check that `can` accepts exactly the cases the handler supports.
- [ ] Extract a choice that can interrupt an effect into `engine/choices.ts`. Keep the prompt, valid answers and selection checks together. Exercise `asks`, `answer` and `run` through the room. A rejected answer must leave the pending choice intact.
- [ ] Repeat for continuous modifiers, triggers and knockout effects one family at a time. Document when each modifier expires and which event enqueues each trigger. Preserve the existing order of application, including any random draws.

**Exit check** — For a multi-step effect, compare uninterrupted execution with saving and reopening the room while a choice is pending. Verify the deciding seat, legal options, hidden information, final piles, counters, turn and log. Confirm the effect runs exactly once. Use [opponent choices](../test/words-opponent-hand-deck.test.ts) and [knockout recovery](../test/knockout.test.ts) as examples.

### 4. Make the shared table easier to change

- [ ] Expand the dense `GameData` declaration in `server/game.ts` to one property per line in a formatting-only commit. Group fields by lifetime, keeping comments next to the fields they explain.
- [ ] Name nested records for pending actions, delayed effects and turn history. Preserve the existing serialized shape. For each group, identify where it is created, read, restored and cleared. Test both an older fixture with optional fields absent and a populated round trip.
- [ ] Extract one shared operation at a time, starting with a calculation that reads state without mutating it. Keep mutations and their log entries together. Test a new game, turn change and room reload for stale state. Run [the rulebook boundary tests](../test/rulebooks.test.ts) and [Magic tests](../test/magic.test.ts) after shared changes.
- [ ] Update [the contributor guide](remaining-cards.md) with the resulting paths and one worked trace from wording to match test. Remove temporary forwarding exports only after checking callers in the client, server, plugins, tools and tests.

**Exit check** — Saved rooms resume without migration, other plugins still pass their tests, and the guide points to the actual owner of each operation.

## Verification and rollback

Use Node 24 or later with project dependencies installed. Run focused tests while editing, then the full checks on the baseline and each completed extraction.

```sh
node --test test/words-heal-counters.test.ts test/words-opponent-hand-deck.test.ts test/knockout.test.ts
npm run check
npm test
npm run build
git diff --check
```

For Pokémon grammar or execution changes, use [cardAudit.ts](../tools/cardAudit.ts) against the same installed card database before and after the move. Run the first command before editing and the second after editing. Choose fresh labels for each pair because the tool refuses to overwrite snapshots.

```sh
node tools/cardAudit.ts healing-before
node tools/cardAudit.ts healing-after healing-before
```

Keep snapshots local in `data/rules/` or the equivalent under `DATA_DIR`. They contain card text. If the database is unavailable, record that the corpus comparison is pending. The invented-card tests can run independently.

Expect empty `added`, `removed` and `changed` arrays. Inspect individual differences even when totals match. If the database changed, repeat both runs against one copy. If the code changed a reading, check registration order, helper defaults and normalization first. The audit compares parsed data and static checks. Match tests establish what actually happens during play.

Keep formatting, mechanical moves and behavior changes in separate commits. For each extraction, record the moved responsibility, focused tests, full check results and audit differences. If a regression cannot be isolated, revert the affected extraction, keep the characterization tests and retry with a smaller group.
