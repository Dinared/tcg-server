# Teaching the remaining Pokémon cards

For an agent that continues this work. It tells you what is left, where things are and how to check a change.

## Where it stands (29 December 2026)

- 19,710 of 21,713 cards are read in full. 2,003 are not, and 1,848 of those are held back by a single line.
- The lines that are not read have about 1,725 different texts. About 1,400 of them stand on one card only, and none on more than eight.
- So no single wording brings many cards any more. Look for **parts that several texts share**, such as a condition, a way to choose or something that lasts, and teach those.
- A card can be read in full and still be refused, because `play.ts` cannot carry out one of its steps. There are none of these now, as far as the script below can tell. New wordings can bring new ones.

[card-rules.md](card-rules.md) has the current numbers. Its totals are lower because it leaves out cards without any text.

## The rules

1. **All or nothing.** A text is carried out only if every part of it is understood. When in doubt, leave it unread: players are then told to do it by hand. A wrong reading is worse than none.
2. **Teach wordings, not cards.** No rule for one card by its name.
3. **No real card names or full card texts in the repository**, also not in tests, comments, commits or pull requests. Tests use invented names. Point to a card by its picture code, as `card-rules.md` does. Short rule phrases are fine.
4. **`server/` knows no game.** Pokémon rules belong in `plugins/pokemon/`, and a test checks this. If you need something new from the table, add a small, general method to `PlayTable` in `server/rules/code.ts`.
5. **Nothing hidden may leak.** Ask only the player who decides. The log names cards from a hand, a deck or face-down Prizes only if the text says that they are revealed.
6. **What is saved is plain JSON**, as a table can be saved in the middle of an effect.
7. Never weaken, skip or delete a test to get past it.

## Where things are

| Place | What it does |
|---|---|
| `server/rules/grammar.ts` | The parser. The comment at the top explains how wordings are written |
| `plugins/pokemon/text.ts` | All wordings. The types at the top (`Step`, `Test`, `Lasting`, `Count`, `Mon`, `Kind`) are everything a text can become |
| `plugins/pokemon/play.ts` | Carries out what was read |
| `plugins/pokemon/attack.ts` | Attack costs and damage |
| `test/words-*.test.ts` | Tests by topic, good to copy from. `test/duel.ts` sets up a match |
| [PLAN.md](../PLAN.md) | Why things are the way they are, under "After phase 8: reading what cards say" |

In `text.ts`:

- `step` adds a sentence that does something, and `say` adds to any other rule. In a wording, `{n:n}` is a slot that another rule reads (here `n`, a number), and `<a|b|>` is a choice that can also be nothing.
- `resolve` replaces words such as "it" and "that Pokémon" by what they stand for.
- `yours` turns what a Stadium says about "that player" into "you".

In `play.ts`:

- `can` says which steps can be carried out, and `tests` which conditions can be checked.
- `number` counts, and `holdsTrue` checks a condition.
- `carry` does a step, and `answer` takes the answer of a player.
- `idle` says whether a step would change nothing.

## Find something to do

You need the card database, `data/cards.db`. The server makes it when it is started for the first time.

First run the report **before you change anything**, so that later runs have something to compare with:

```sh
node tools/cardrules.ts
```

It rewrites `docs/card-rules.md`, with the places where reading stopped most often. To see one card, with its text and what it is read as:

```sh
node tools/cardrules.ts --card JU_051
```

This lists every line that is not read, most frequent first. Run it in the main folder of the project. The output has real card texts, so it goes to `data/`, which git ignores:

```sh
node --input-type=module - > data/unread.txt <<'EOF'
import { CardDb, field } from './server/cardDb.ts'
import { readPokemon } from './plugins/pokemon/text.ts'
const lines = new Map()
for (const c of new CardDb('data/cards.db').all('pokemon')) {
  for (const l of readPokemon({ name: c.name, text: field(c, 'text'), hp: field(c, 'hp') })) {
    if (l.kind !== 'manual') continue
    const text = l.text.replace(/^(\[\w\])+ [^:]*: /, ''), e = lines.get(text) ?? { n: 0, code: c.faces[0], why: l.why, rest: l.rest }
    e.n++; lines.set(text, e)
  }
}
for (const [text, e] of [...lines].sort((a, b) => b[1].n - a[1].n)) console.log(`${e.n}  ${e.code}  ${e.why}\n   ${text}\n   stopped at: ${e.rest}`)
EOF
```

`why` says what is wrong:

- `unknown`: no wording fits. "Stopped at" shows from where. This is nearly all of them.
- `odd`: the words are known but do not fit together. Often the card data has a mistake, such as a missing "+" behind the damage. Leave those unread, unless the meaning is certain.
- `ambiguous`: there are two meanings. There are none now, and it should stay that way.

### Cards that are read but not carried out

```sh
node --input-type=module - > data/undone.txt <<'EOF'
import { CardDb, field } from './server/cardDb.ts'
import { readAttacks, readPokemon } from './plugins/pokemon/text.ts'
import { planned, playable, usable } from './plugins/pokemon/play.ts'
for (const c of new CardDb('data/cards.db').all('pokemon')) {
  const card = { name: c.name, text: field(c, 'text'), hp: field(c, 'hp') }, lines = readPokemon(card)
  if (lines.some(l => l.kind === 'manual')) continue
  const undone = card.hp
    ? readAttacks(card).some(a => a.line.kind === 'attack' && !planned(a).whole) || lines.some(l => l.kind === 'ability' && (l.steps && !l.when || ['bench', 'evolve'].includes(l.when)) && !usable(l))
    : lines.some(l => l.kind === 'play') && !playable(lines)
  if (undone) console.log(`${c.faces[0]}  ${card.text}`)
}
EOF
```

It does not check abilities that wait for something else, such as damage or a Knock Out. For each card, find the step with `--card`, then teach it to `can` and `carry` in `play.ts`.

## Teach a wording

1. Collect all unread texts that share the part you want to add.
2. Search `text.ts` for the same meaning in other words. Often a new wording for an existing step is enough, and `play.ts` stays as it is.
3. Put the wording next to similar ones. Every thing has one form: use the step that exists instead of a second one that does the same.
4. If you need a new step or condition, add it to the types, then to `can` or `tests`, and then to `carry` or `holdsTrue`. A step that `can` does not know leaves the whole card with the players.
5. Write a test that plays it with invented cards. Test the odd cases too: nothing to choose from, tails instead of heads, and that the right player is asked.
6. Check it as described below.

## Check it

```sh
npm run check
npm test
npm run build
node tools/cardrules.ts
node tools/lost.ts
```

Run the script for cards that are read but not carried out again too: a new wording can add cards to it. The report lists what changed since the last run. It prints only the first names of each list, and each run replaces the one it compares with.

- **"can no longer be read" must not appear.** Your wording broke another, or gave a text a second meaning.
- **"can now be read":** look at the new readings with `--card` and compare them with the text, word by word. This finds the mistakes that tests do not.
- **"read differently":** you must be able to explain each of them.
- **"May have lost something"** compares words and numbers. 80 lines were listed on 29 December 2026, and those were fine. Look at every new one: either a part was lost, or `doubts` in `text.ts` has to learn your new step.

`tools/lost.ts` checks what a reading holds. It changes or leaves out one word at a time and reads the text again. If the data stays the same, that word is not in it.

- **"New since the last run":** look at every one. It is fine if the word only repeats what the data already says, such as "the other 6" after "the top 7". Otherwise your wording forgets something.
- It says nothing about a word if the changed text cannot be read, which is so for about two changes in three. It also misses data that holds every word but means something else. So keep comparing new readings by eye.

Mistakes that were made before:

- The wrong player is asked, for example when the opponent discards from their own hand.
- "If you do" or "Then" is tied to the wrong sentence.
- "Up to", "any number" and "may" are lost.
- A lasting effect does not end when its Pokémon leaves the Active Spot.
- A card is looked at but not shown to the player who decides about it.
- A plural such as "all your …s" is taken for the name of a card.

## When to stop

The last cards need more and more work for each one. If a text needs a new mechanism that no other card uses, it is fine to leave it to the players. Say in your report what you left out and why.

Commit messages are conventional commits, such as `feat(pokemon): …`. Run all checks above on the exact commit before you open a pull request. If there is a `.claude/skills` folder, it has the full rules for both.
