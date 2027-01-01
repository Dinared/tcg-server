# Pokémon Compendium test plan

The goal is to open any ruling, find its test by ID and see the server produce the answer in the cited situation. Start with the modern archive and include all four historical pages that [the lookup tool](../tools/compendium.ts) knows about (WotC, EX, LV.X and BW). Measure coverage against a dated, reviewed inventory. A passing suite during rollout should always say how many rulings remain untested.

## 1. Establish the inventory

Add an explicit refresh command to the lookup tool. Keep downloaded pages in the ignored Compendium cache. Commit a sorted manifest under `test/fixtures/compendium/` with the snapshot date, source list and a record per independently answerable question or standalone decision. Keep source links and short original summaries in git. Tests must work offline from a clean checkout without the card database.

* For modern rulings, verify the archive pagination against the site and follow it to the end. Reconcile IDs with a second listing such as the union of paginated categories. Investigate differences before accepting the baseline. The current five-page search limit and local cache cannot establish completeness. Collapse repeated appearances of the same post by ID, retaining all categories. Inspect the detail page for every post. Split multi-pair articles and review prose-only entries.
* For each legacy page, split the original markup into individual decisions within headings. The current `parseLegacySections` flattens sections and skips some headings. Account for every source block, including errata, with a decision ID or an audited reason it is navigation or other non-ruling material. Review ambiguous boundaries by hand.
* Give each decision a durable key such as `modern/571/a` or `ex/<section>/<key>`. Assign suffixes once and preserve them across edits and reordering. Record the parent ID or heading, URL, source/date where available, era, relevant printing references, summary and digest of the normalized source passage. Keep distinct publications individually traceable even when they share a scenario.
* Extend [parser tests](../test/compendium.test.ts) with small synthetic examples for all formats, multiple questions, repeated posts, changed order and malformed pages. Fail refresh on fetch errors, pagination loops, missing IDs, conflicting copies or unclassified content. Write a candidate diff before replacing the baseline. Include page, post and decision totals per source so reviewers can spot omissions.

## 2. Prove one case end to end

Use [modern ruling 571](https://compendium.pokegym.net/ruling/571/) as a pilot. The issue is whether Remove Lost still resolves its Energy effect when damage is lethal.

1. Build a legal attack with a powered attacker, a defender one hit from Knock Out, one attached Energy and a spare Benched Pokémon on each side. Supply Prizes and any required choices so the match can continue. Identify the attached card by instance ID.
2. Attack through the room. Verify damage has reached the Knock Out threshold when the flip resolves and the defender has yet to leave play. If the step is synchronous, capture the state at the flip through a test observer. Require the flip to occur.
3. Run separate forced outcomes. On the result that sends Energy to the Lost Zone, assert that exact card ends there and is absent from the discard. On the other result it goes to the discard with the defender. Check the Knock Out and Prize award in both runs. Verify the coin mapping against the cited printing when writing the fixture.
4. Locally move Knock Out cleanup before the flip and confirm the test fails for the intended reason. Revert the deliberate change. This catches a test that only checks the final Knock Out.

## 3. Register executable scenarios

Add `test/compendium-rulings.test.ts` as a top-level Node test entry point so the existing `npm test` glob includes it. Import typed scenario lists grouped by mechanic under `test/compendium/`. Keep parser tests separate. Each scenario supplies a decision key, variant name, concise expected outcome and a function taking a Node test context. Register one named test per key and variant, including the source link in failure diagnostics. Shared implementations still run independently for each decision.

* Start with [match](../test/duel.ts) for a turn-three duel and [table](../test/course.ts) for setup or unusual turn sequences. Use fresh rooms, minimal invented cards with the relevant wording and explicit choices by the correct seat. Verify the fixture against the printing and errata. Preserve names or traits when the rule depends on them. Exercise the production text reader and resolution path.
* Control coins, deck order and prompts per test. Assert the expected number of random choices and restore any mocks at teardown. Avoid automatic answers when the ruling concerns the prompt itself.
* Derive expectations by reading the ruling independently of engine output. Check the relevant state change, timing, legal choices or information visible to each player. For a forbidden action, establish that other prerequisites hold, assert refusal and unchanged state, then exercise a legal control. Use the production validator directly for decisions such as deck legality.
* Record required variants in the reviewed inventory, including both sides of conditional answers. Reuse existing `words-*.test.ts` scenarios by extracting their setup and assertions where they match exactly. A parser result, comment or test name alone earns no coverage.

## 4. Enforce coverage while closing gaps

Have the runner compare the manifest's required key/variant pairs with registrations before running cases. Fail on duplicates, unknown keys, missing required cases outside the explicit backlog, stale backlog entries or an empty inventory. Test these checks with deliberately broken small manifests. Run all registered scenarios as ordinary failing-on-regression tests. Disallow skipped, todo and expected-failure cases from counting as matches.

During rollout, commit a separate backlog keyed by missing variant with a reason and next step. Reject unreviewed growth and require a shrinking backlog in coverage batches. Report total decisions, fully passing decisions, partials, failures and untouched decisions per era, with links for every gap. Count a decision as passing only after all required variants actually pass in a full run. Filtered runs give no overall coverage verdict.

Preserve historical answers under their applicable rules. If two eras disagree, document the supersession and exercise each with its own rules context. If the server lacks that context, a mechanic or a tournament procedure, keep the decision visible as blocked until there is a real behavior to test. Never rewrite the expected answer to fit current behavior. Reproduce mismatches first, then land the regression case with its fix in a focused commit.

## 5. Roll out and maintain

1. Land the inventory and extraction checks. Review totals and sample each source against the originals.
2. Land the runner, coverage checks and pilot. Include one legacy decision and one multi-question article to verify identity and reporting. Run `node --test --test-name-pattern='modern/571/' test/compendium-rulings.test.ts` to verify lookup by ID.
3. Work through shared mechanics first (damage, switching, effects, Knock Outs and Prizes), then card-specific interactions and remaining historical rules. Review each batch against its citations. Run `npm run check` and `npm test` offline and inspect the coverage delta.
4. At zero backlog, remove the rollout exception. Require every decision and variant to pass in the normal test command. Verify that deleting a case fails the suite.
5. Refresh explicitly when the Compendium changes. Review additions, edits, removals and possible key matches. Require renewed review of expectations for changed digests, preserve withdrawn decisions with provenance and add tests for new decisions in the same update. Confirm a second import of identical inputs produces no diff.

Engine bugs and missing capabilities surfaced during rollout (`#197–#204`, `#209–#227`, `#229–#231`) are tracked and sequenced in [the Compendium fix plan](compendium-fixes.md).
