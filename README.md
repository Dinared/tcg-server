# Card table

A 3D table for card games in the browser. The plan is in [PLAN.md](PLAN.md); phases 1 (look and feel), 2 (Lackey plugins, cards and pictures), 3 (multiplayer),
4 (everything Lackey can do), 5 (our Pokémon plugin), 6 (our Magic plugin), 7 (deck editor and booster packs) and
8 (hosting) are built.

    npm install      # only the first time
    npm start        # then open http://127.0.0.1:3000

**Playing with friends over the internet: [docs/hosting.md](docs/hosting.md).**

For working on the code: `npm run dev` shows changes at once, `npm test` runs the tests, `npm run check` checks the types.

Open a table on the start page, then press Invite and send the link. Up to 10 people can sit down; anyone else can watch, as a head with
their portrait that flies around freely: W, A, S, D or the arrows, E and Q for up and down, Shift for faster, and any mouse button to look around. Your seat
belongs to your browser, so closing or reloading the page is fine, and tables survive a restart of the server.

**Laptop graphics.** The table requests high-performance WebGL. The browser and operating system choose the GPU.
Add `?fps` to the address of an open table to see the frame rate, drawing buffer size and renderer name if available.
Remove it after testing because it keeps the table drawing even when idle.
On Windows 11, go to Settings → System → Display → Graphics, select your browser, choose Options → High performance,
save and restart the browser. This affects all sites in that browser and can use more battery.

In Options, turn on automatic resolution reduction to trade some sharpness for smoother motion.
Below 45 fps over 1.5 seconds of rendering, the table lowers its resolution a step, down to the Low setting's resolution.
It steps back up after about six seconds at 58 fps or more. Low already uses the minimum resolution.

Others on your home network can only reach the server when it listens to them: `HOST=0.0.0.0 npm start`. Then open it by your
computer's own network address before pressing Invite, so that the link works for them too.

Right-click a card, a pile, a player or the table for everything you can do there; the buttons at the top come from the plugin. Drag with
the middle button (or Shift) to draw an arrow. Click one of your piles to draw, shuffle or look through it.
Click one of your cards, on the table or in your hand, to open the menu around it: its conditions and counters are on the left, what moves or turns it on the right, its damage below and its note above.
The big button in the middle plays the card, uses its ability or attacks, when the rules of the game are known and allow it; Back, Escape or a click beside the menu closes it.
Shift- or Ctrl-click selects several cards, on the table or in your hand, to drag them or use the menu and keys on all of them.
Attached cards, one or several, stay when you drop them back on their host or close to where they lay, and come off when you drag them at least half a card away.
Tokens and cards of others do not go to your hand: dropped where your hand cards would hide them, they go back to where you picked them up.
The menu of a hand card can also discard the whole hand or put it back into the deck. The chat field also takes Lackey's
commands and short forms, such as `/draw 7`, `/roll d20 3`, `/p=20`, `/p2-3`, `/ccgreen+1`, `/w 2 hello`, `/tts hello` (read aloud by everybody's browser), `/spawn Name`, `/nt`, several
joined by `;`. Whatever changes the game for everybody, such as swapping hands or clearing the table, happens once all who are there agree.
Players who have lost can stay and watch: "I am out of the game" in the menu of the table, or `/out`, makes turns skip them until they come back with
`/in` or a new game begins. The host can do it for others in their menu, or with `/out 2`. When life runs out you are asked, but nothing happens by itself.
Drag the corner of the chat to resize it; your browser remembers the size, and a double click on the corner sets it back.
Sounds come from the plugin and from your installed LackeyCCG; without one there are only the plugin's.

In Pokémon games the mat has places for the Active Pokémon, the bench, the prizes and a stadium for everybody. Click a card in your hand
or on the table for the menu around it, or one of your prizes: play it, attach it, evolve, damage, conditions, switch, knock out. A double
click in your hand does the first of these, and energy, tools and evolutions can also be dropped onto a Pokémon. When the next turn begins,
each face-up Active Pokémon takes 10 damage from a Poison marker and 20 from a Burn marker, and the log says so. Cards
that change these amounts stay with you. Turns do their routine part, as described below, and only the limits on playing cards are enforced; every card can still be dragged
anywhere; dropped on one of the places, it lines up with it. A click on your deck or another pile shows its most frequent actions, listed
under `piles` in the plugin. All of this is described in
[plugins/pokemon/plugin.json](plugins/pokemon/plugin.json), which adds to Lackey's plugin without changing it; restart the server after editing it.

A new game of Pokémon begins by itself as soon as every player at the table has loaded a deck, and whenever a deck is loaded after that ("New game" in the menu starts one too). It sets itself up with questions: the coin flip and who begins, a new hand when there is no Basic Pokémon,
the Active Pokémon and the Bench, the prizes, and extra cards for the hands others had to show. Everybody answers at their own pace, the others only see whom the game
waits for, and the questions are still there after the server starts again. "Set up by hand instead", in the bottom left corner, ends them for everybody and leaves all cards where they are.

"Next phase" and "Next turn" do what needs no decision and stop where somebody has something to do. In Pokémon a turn draws its card and waits in Play; Checkup adds
the damage of Poison and Burn, flips the coins for Burned and Asleep, ends Paralyzed after a turn of its own player, and goes on to the next player. In Magic a turn untaps, draws (whoever begins a game of two does not draw first)
and waits in Main 1; Upkeep, Draw and End only wait if the text of a card on the table says that something happens then, and Discard with more than seven cards in hand.
A click on a phase itself, and `‹` for the turn before, only go there, to put something right. All of it is listed under `phases` in our plugins.

A Pokémon Trainer that you put from your hand in the place "Trainer" during your turn does what it says, if all of its text is understood: it draws, looks through the deck, heals, switches and so on,
asks you where there is something to choose, and goes to the discard pile. The others see the card, its coins and whom the game waits for, but not what you choose from. "Do the rest by hand" stops in the middle, and a card that is not understood is yours to carry out as before, which only you are told.

"Attack" on the bar, "Attack…" on your Active Pokémon or `/attack` asks which attack, and offers those that its Energy pays for. The coin for Confused, the damage with Weakness and Resistance, and what the text says follow by themselves, and then the turn goes on.
What an attack says about the next turns is remembered, and Tools and abilities that are understood count too. The log says how the damage came about, and names cards in play whose text may change it but is not understood: correct the damage by hand then.
If the text of the attack is not understood, you do that by hand and go on with the next phase yourself; the printed damage is still done if the text has nothing to do with it. Asleep and Paralyzed Pokémon do not attack, nor does whoever begins in the first turn, and `/allow` lets you do it all the same.
This works between two players; with more, attacks stay with you.

"Ability…" on a Pokémon of yours, "Ability" on the bar or `/ability` uses an ability, Poké-Power or Pokémon Power that is understood. The server looks at how often it can be used, what it needs and what it costs, and offers only those that would do something now.
What a Pokémon does when you play it from your hand or evolve it is offered at once. For one that is not understood you are told to do it by hand, and if a card in play may stop abilities, the log names it but keeps nobody from using them. `/allow` works here as well.
A Stadium that lets each player do something in their turn works in the same way, whoever played it: "Use…" on it, or choose it among your abilities.

"Retreat…" on your Active Pokémon or `/retreat` takes it back once in your turn: you are told what it costs, choose the Energy, and then who takes its place. Asleep and Paralyzed Pokémon stay where they are.
Abilities, Tools and Stadiums that always count do so by themselves if they are understood: those that change the damage or the Retreat Cost, prevent damage (also on a coin), rule out Special Conditions, or hurt whoever attacks. Others that may matter are named in the log.
HP that a card in play changes are counted as well, and shown on the card. A Pokémon whose text keeps it from being Knocked Out stays with the HP it says, and texts that give more or fewer Prize cards are followed, with coins where they ask for one. Between turns the server heals, does damage and adds to Poison and Burns by itself.
Texts that switch off abilities, or change types, Weakness or what Energy counts as, apply for as long as their card is there. An ability that is switched off neither counts nor can be used, and the log says which card is the reason.
An attack can use an attack of another Pokémon, or keep one from being used: the server asks which. What a card says about a whole turn, such as more damage from all your Pokémon, also counts for Pokémon that come into play later in that turn.
The server also remembers what happened in a turn, as some texts ask for it: which Pokémon came from the Bench, was healed, or was hit by an attack in the turn before. A text can keep your opponent from playing some cards, such as Items. Then the server refuses them and says why, and `/allow` lets one through as always.

Some cards bend these rules, and the server follows them: a Trainer card that is played as if it were a Pokémon, an attack that also works from the Bench, or an attack that may be used twice. After the first of the two, the turn stays yours: attack again, or go on with the next phase. Pokémon can also evolve straight from the deck, if a card says so.

Abilities can also react to what happens: when Energy is attached from the hand, or when an attack of the opponent knocks their Pokémon out. In the second case the turn waits until its player has done what it says. A Pokémon can keep the attacks and abilities of its earlier stage, use the attacks of others, carry more than one Tool, or be safe from the Items and Supporters of the opponent, if a card says so.

Tools and Special Energy count for as long as they are attached. What such an Energy provides is worked out for the Pokémon it is on, and it can be different a moment later. They can do something when they are attached from the hand or when their Pokémon is knocked out, lend it an attack, be used up by a hit, or go to the discard pile at the end of a turn. One that is only for certain Pokémon cannot be attached to others, and is discarded if its Pokémon is no longer one of them.

Most Items, Supporters and Stadiums of today are carried out as well. A card can do something once for each heads, be only for the first turn of whoever goes second, or ask for cards from your hand first: if you cannot pay that, nothing happens and you are told so. A Stadium can switch all Tools off, and then they neither count nor lend their attacks. If a card is not understood to the last word, you do what it says by hand, as before.

Many more older cards are carried out too. An attack can let you put the top cards of a deck in order: you are asked which comes on top, then which comes next, and only you see them. It can also keep your opponent from playing Items in their next turn, take a card from their hand without looking, or count Tools, types and Special Conditions. An attack that can be used only once in a game shares that with the abilities that say the same.

Some abilities work from the discard pile or from your hand, for example to put that Pokémon onto your Bench. They are in the list of your abilities while they can be used. Pokémon can also devolve: the top card goes away, the damage stays, and that Pokémon can't evolve again in the same turn. When Energy is moved "in any way you like", you choose the cards first, then a Pokémon for each of them. If a card asks for different types, two of the same type are refused.

About nine in ten Pokémon cards are carried out by now ([docs/card-rules.md](docs/card-rules.md) has the numbers); for the rest you are told to do it by hand. Among what cards can do: use the effect of another card, dig through the deck until they find something, let the opponent choose, move damage around, change types, Weakness, costs or Energy, and put cards in the Lost Zone. What an attack leaves behind for a later turn ends when it says so, also when that Pokémon leaves the Active Spot.
When a text lets your opponent choose from their own hand or deck, they are asked, and you do not see those cards.

When a Pokémon has no HP left, its player is asked whether it is Knocked Out, and nothing goes on until then. It goes to the discard pile with all that is attached, the opponent takes as many prizes as its text says,
and its player chooses a new Active Pokémon. After a slip, take the damage off again and the question is gone; "It has more HP than that" is for cards that raise the HP. The log says who has won.

Pokémon cry when they come into play face up, evolve or fall, there lower and lower. The recordings come from [PokéAPI](https://github.com/PokeAPI/cries), those of the old games up to number 649 and newer ones after that. The server downloads each one when it
is first heard and keeps it in `data/cries`; they belong to Nintendo and are not part of this project. Your browser gives them the rasp of a Game Boy Advance. The volume of sounds in Options counts for them too, and `cries` in the plugin switches them off.

Once turns are played, the limits of Pokémon hold: cards come from your hand only in your own turn, with one Supporter (none in the very first turn), one Stadium with another name than the one in play, and one Energy each turn,
one Tool on each Pokémon, five Pokémon on the Bench, and evolutions only on what they evolve from, not in your first turn nor on a Pokémon that came into play this turn. Whoever tries is told why, and nothing moves. Cards whose own text
allows more in their first turn are known. For everything else that a card may allow, "Play one card more than the rules allow" under "Set up", or `/allow`, lets one card through this turn, and everybody sees that in the log.
The limits are listed under `limits` in the plugin. Magic has none.

Magic works the same way: the mat has rows for creatures, other permanents and lands, and equal lands and tokens go on stacks.
A card you drop in a row goes to the free place or the stack next to it, whatever kind of card it is; outside the rows it stays where you put it.
Auras and equipment go on the creature you drop them on, auras also on one of another player.
Any other card you drop on the edge of an attached card goes to a free place beside it, or if that is a card of another player or there is no such place,
to the nearest spot of the table where it covers nothing. "Tidy up"
puts your rows in order when they get crowded, and every card that others can see in the row of its kind. While you hide your cards on the table, buttons put them on any free place and make no stacks, so that nobody can
guess what they are. The commander lies open in the command zone. Whichever way you
put it on the table from there, its tax goes up by 2, for each commander apart; everybody sees it on the card in the command zone. Click the card to correct
it, or to put it on the battlefield without tax, for example after a mistake. Below
your life you can count commander damage for each opponent (which also goes off your life), poison, energy and experience. When a creature
leaves, auras go with it and equipment stays. All of it is in [plugins/magic/plugin.json](plugins/magic/plugin.json).

The art of cards in play stands over them as a hologram that turns to whoever looks: creatures and Pokémon keep it, other cards show it for ten seconds when they are
played. Cards that lie face down or are attached to another one have none, and a stack of equal cards has one. Pointing at a card makes the holograms in front of it faint. Options can switch them off.
Which kinds keep theirs is `holograms` in each plugin.json; for Pokémon it also says where the art is on the picture of a card, by set and kind. Magic art comes from Scryfall.
Below the art, on the right, stand the attack and defense of a creature, or the HP a Pokémon has left. They follow the counters on the card: click your creature or your Pokémon and change them at the bottom of its menu. On a card with a figure they are written on a piece of paper instead, in red once it is damaged. Every card has its own piece, with other cuts and creases. It stands on the side of the card that is nearest to you, so you can read those of your opponents too. On your own Active Pokémon it stands beside the card instead, on your left, so that the figures of your Bench do not hide it.
Damage, Poison, Burn and other counters are scraps of paper as well, each with its number or symbol drawn by hand. On the cards of your opponents that have a figure, Poison and Burn stand beside the paper with the HP. On your own Active Pokémon they stand in a row beside the card, on your right.
A Pokémon in play can have a solid figure on its card, blown up from its pictures like a balloon and built of small cubes. It looks the way its player does, also when the card lies turned for a Special Condition, and does not turn to you: you see its back from behind, such as on your own side, its front from the other side, and its edge from beside it. It takes the place of the hologram art. The figure moves, unless you chose "Less movement" in the options. The server downloads animated front and back pictures from [PokéAPI sprites](https://github.com/PokeAPI/sprites) when a Pokémon first needs them, two at a time with all other downloads, and keeps them in `data/sprites/pokemon/`; they belong to Nintendo and are not part of this project. Cards whose pictures are still coming keep their hologram until both are here, and everybody can turn figures off in the options.
To use pictures of your own instead (GIF, which may be animated, PNG or WebP), put them into `data/sprites/pokemon/` with a `manifest.json`, by the number of the species:
```json
{ "10": { "name": "caterpie", "height": 0.6, "front": { "file": "10-front.png" }, "back": { "file": "10-back.png" } } }
```
`height` is above 0 and at most 1. Pictures are PNG or WebP with a transparent background; `"x"` and `"y"` beside `"file"`, from -0.5 to 0.5, move one that stands beside its place. The server says which entries it skips and why. Save the manifest again after you add a missing picture. Without an entry, downloaded pictures stand 0.6 high. `node plugins/pokemon/spriteCoverage.ts` asks PokéAPI for which species of the first deck it knows both sides.

A card with nothing left darkens under a red X and loses its hologram; in Magic, taking it off the table is up to you. Damage in Magic stays until you take it off. Which fields and counters count is `vitals` in each plugin.json.

Whoever sits all the way back in their seat gets the Action Cam: when a card is played, moved or tapped, attacks or uses an ability, the camera goes to it for four seconds, with what is printed for that action beside it.
A click, the wheel, a key of the table or looking around ends it at once, and that click plays nothing. Leaning in, spectators and "less movement" have no Action Cam. The game goes on meanwhile.
Some Pokémon cards also have an animation of their own, with sounds: a card that uses Ram or Tackle charges at the defender, and Koga's Trap throws a poisoned dart. Everybody sees them, also spectators. Several in a row wait for each other. "Less movement" shows a still glow instead.

Behind the players other tables stand, where matches that were really played are played again, move by move. Everybody sees the same there, also who comes later, and after about three hours it begins again.
Nothing there can be clicked. It moves in small steps, or in every frame with very high graphics, and only while something happens in view. Medium graphics have fewer tables and low ones none, and Options can switch them off.
The twelve matches in `shared/matches` are Pokémon games between two computer players from Kaggle's [Pokémon TCG AI Battle](https://www.kaggle.com/datasets/kaggle/pokemon-tcg-ai-battle-episodes-2026-08-15),
which Kaggle published under CC0. All moves and their order are from there. How long each one takes is made up, as the source has no times a person would need. Damage and conditions are not shown.
To add more, put episodes in a folder and run `node tools/episodes.ts <folder> shared/matches`; each match says where it is from, its license and what was guessed.

In the chat, `@` names a card and `#` a mechanic, such as `@Card Name` or `#FirstStrike`. A list offers up to ten that fit what you have written so far;
choose with the arrow keys and Tab or Enter, or with the mouse. Pointing at such a name, or at a card that the log mentions, shows the card or explains the mechanic.

Pointing at a card shows its text, and below it what its keywords mean, such as flying or ward; for Pokémon cards it explains the Special
Conditions they mention. The explanations are in `keywords.json` next to each plugin.json.

Players hold their cards with both hands. While somebody drags a card, everybody sees their right hand let go and follow it, and go back when it is dropped; for a card moved without dragging it reaches there for a moment.
An arm that has to stretch turns green, the more the farther it goes. Which card of a hand is dragged stays hidden: the others are only told a place on the table, and for cards from a hand not before the mouse has stopped somewhere away from it.

In Pokémon the music follows the turns: each player has a theme, and everybody at the table hears that of whoever has the turn. The type of their Active Pokémon gives the melody, and those on their Bench the tempo and the instruments, the most common type first. Caterpie, Venonat, Wurmple and what they evolve into, Beautifly but not Dustox, have themes of their own in place of their type, which grow when they evolve.
In a fight the melody stays, and the tempo and the instruments come from the Active Pokémon of the opponents instead of the Bench.
When only the Bench changes, the melody goes on and other instruments take over.
Until a player's Pokémon have been seen, and before the first turn, a neutral theme plays.
It is calm at first and gets faster with every Energy and evolution on the field, whoever they belong to. In the Attack phase, and for a moment after an attack, it is played in full. While the Active Pokémon of that player has a third of its HP left or less, one more instrument joins in.
One theme flows into the next: both are heard for about two bars. Music has its own volume in Options, where 0 turns it off, and gets quieter while somebody else speaks or a message is read aloud.
Players and spectators in supported Pokémon rooms follow the same musical clock. Later cycles vary the accompaniment, and a returning lead can recall its opening. Music volume, mute and speech ducking affect only your browser.
To hear the original local arrangement, add `?adaptive=0` to the table URL (or `&adaptive=0` after an existing query) and reload. Remove it to rejoin the room score. Both settings use the same saved game. Older servers without a shared score play the local arrangement automatically.
These themes were written for this project, in `client/src/themes.ts`.

Magic has music too, but the game does not play it yet. To listen to it, run `npx vite` and open `/mana-music.html` at the address it shows. There is a theme for each color of mana and one for colorless, each calm and for combat, in `client/src/manaThemes.ts`. Choose Sephiroth first to hear the choir lead, or add him anywhere else to hear the chant follow the lead harmony. The paired calls start in bars 13 and 29. Fire Lord Azula brings her coiling line wherever she appears in a mix. Choose its instrument while it plays, or pick Azula first to adjust her full ensemble from `client/src/azulaSounds.ts`.
Choose several colors to mix them: the first gives the melody, and the others bring their own instruments, drums, accompaniment and a second melody into it.

New visual effects are tried out on a page of their own first: run `npx vite` and open `/effects.html`. It shows several looks for the Burn marker, and a green aura for playable cards of each type, with sliders. Its Battle tab plays the animation of each attack, ability and card, for a hit, a miss and other outcomes; these are in `client/src/battle/`. Its Sprites tab shows figures on two cards from all around. The game does not use the ones for the Burn marker yet. Those and the auras are in `client/src/effects.ts`.

In Pokémon the cards in your hand that you can play now have a green light around them, which moves in its own way for each type. So do cards with an ability that you can use now. In the attack phase your hand has none, and only the Pokémon that can attack have it: the Active one, and one on the Bench only if its attack works from there or its ability is used instead of an attack. The same rules decide this that would refuse it, and nobody else is told. Options can switch it off. Magic has no such limits here, so there it does not show.

Faces cannot go through each other. When two touch slowly, everybody hears a kiss; when they touch fast, a bang, and both heads bounce back to their seats. The volume of the sounds in Options counts for these too.

Press Voice to talk, or Talk if you only watch. You hear everyone from where their head is, so stretching your neck over to somebody makes you louder for each other.
Your microphone stays open and V mutes it; with push to talk, which you choose at the top or in Options, you are heard only while you hold V. Noise is taken out of your microphone in your own browser, and the sound goes straight between the players, not through the server.
The volume of the voices and the noise removal are in Options. Messages read aloud, by `/tts` or by Claudio, have a volume of their own there; at 0 nothing is read.
The voice for that comes from the browser or the system. Firefox on Linux needs the packages `speech-dispatcher` and `espeak-ng`; restart it after installing them. A browser without a voice says so in the chat.
Those who watch hear everyone who talks as soon as they are there, without opening a microphone, and players see their heads and names. They can open Options too.
Right-click a head or a player to mute their voice for yourself, also when `/tts` reads their messages, until you close the page. Options can hide all heads of those who watch.

The host can send away another player, by a right click on them, or somebody who watches, by a right click on their head or under "People watching" in the menu. There the host also finds those who watch without a profile, as "Unnamed 1", "Unnamed 2" and so on. A player's seat and cards are then taken off the table.
Somebody sent away can neither watch nor sit down until the table has been empty for ten minutes or the server restarts.
They are known only by their browser: another browser, a private window or cleared site data gets around it. A password is stronger, but change it if they know it already.
A player who is not connected can also just be removed, which frees the seat; they can sit down again. The host can keep the table to players only, also in the menu: then nobody can watch, but people can still sit down.

Press L at a table, or "Cards and plugins" on the start page, to search cards and build decks. Click a card to add it to the chosen part of
the deck, right-click to take one out. The filters write themselves into the search field, where you can also type them: `type:dragon`,
`power>=4`, `rarity=M`, `"draw a card"`, and a minus in front to leave cards out. Lists from other programs can be pasted. Decks are kept
in your browser, and can be downloaded as `.dek` files for Lackey. The host can offer `.dek` files to everybody in `data/decks/<plugin>`, such as `data/decks/magic`. "Booster packs" opens packs into the deck, or at a table
into your hand or any of your piles.

The first start installs the Magic and Pokémon plugins for Lackey. In the same window you can also install other plugins by the
address of their `updatelist.txt`, or look for new cards now; the server also looks once a day. Only the computer that runs the server
can install things.

A table can have a password, when you open it or later from its menu. The menu also has saved games: a table can be kept under a name and,
if everybody agrees, be put back that way, also as a start position. Options has graphics quality and less movement. The Server page
in the L window, only at the computer that runs the server, shows disk use, tables and backups.

The newest cards do not wait for the plugins. The server also asks [Scryfall](https://scryfall.com) and
[MTGJSON](https://mtgjson.com) (Magic) and [TCGdex](https://tcgdex.dev) (Pokémon) once a day, and lays what is missing over the plugin:

- **Cards.** They have the names, set numbers and buttons the plugin would give them. Once its author adds a card, there is still only one. For Magic
  that is everything since 2024 and older cards the plugin lacks; without promo copies, digital-only, art and playtest cards.
  Lackey itself does not know these cards.
- **Mistakes.** The plugins were typed in by hand, so their cards are compared with other sources and mended; the files of the plugins stay as they are.
  A Pokémon card is compared with TCGdex and [pokemontcg.io](https://pokemontcg.io): where both say the same, that counts, unless only the plugin's line makes sense. The few cards in doubt are looked up in
  [Bulbapedia](https://bulbapedia.bulbagarden.net), which decides which of the two is right; its own wording is used only when no other one makes sense. On Trainers it is wrong as often as the others, so it only mends lines that make no sense or that no site agrees with. A site alone changes no numbers. If the plugin has the attacks of another card, they are replaced only when both sites agree on all of them and the number and HP fit. Magic cards get the current wording from Scryfall. The plugin's word alone is used only for what no source knows.
  Names, sets and rarities stay the plugin's, because decks and boosters go by them.
- **Not out yet.** Such cards show their date and are in no format and no booster. `preview:2027` finds them.
- **Formats.** For Magic each card says where it is legal, with bans, and the editor also knows Vintage, Commander and Pauper. `legal:modern`,
  `banned:standard` and `restricted:vintage` work in the search. For Pokémon the plugin's lists count; new sets join those that go up to today.
- **Boosters.** Magic boosters since 2024 hold what real ones do, with the same chances. New Pokémon sets get packs like the plugin's newest one.

The big list of all Magic cards (56 MB) is only read when there is something new, or after three days for the bans.

Pictures are downloaded when a card needs one, never more than two at a time. Whatever `~/Games/LackeyCCGWin` already has is
linked instead (one file, visible in both places), and new pictures are linked back so Lackey sees them too. Magic pictures come
as large scans from Scryfall and Pokémon pictures from TCGdex, and from the plugin's own server only when they have none. Small pictures you already
have are replaced by such scans for the cards in the decks people play with; Lackey keeps its small ones.

| Setting | Meaning | Default |
|---|---|---|
| `PORT`, `HOST` | Address | `3000`, `127.0.0.1` |
| `LACKEY_DIR` | Installed LackeyCCG, for pictures and sounds; empty for none | `~/Games/LackeyCCGWin` |
| `PUBLIC_URL` | Address friends use, for the links that Invite copies | the address you opened |
| `PROXY` | Addresses of web servers on other computers that pass visitors on, so that each visitor counts on their own | |
| `VOICE_SERVERS` | Help browsers connect for voice: `stun:host:port`, `turn:name:password@host:port`; empty for the home network only | Cloudflare's STUN |
| `RECORD` | `1` writes everything that happens at every table to `records` in the data folder; players are told | |
| `TABLE_DAYS` | Tables nobody opened for so long are deleted; 0 for never | `180` |
| `DATA_DIR` | Plugins, pictures and card database | `data` |
| `PLUGINS` | Update lists installed on the first start | Magic and Pokémon |

With `RECORD=1`, `data/records/<table>.jsonl` gets a line for everything players send (not where a hand reaches), every card and number that changes, and the whole log, with
the time. It knows hidden cards and whispers, but no passwords and no sound. It also says which rules did something by themselves, such as Poison or the commander tax, and why:
`node tools/rulebooks.ts data/records/<table>.jsonl [words]` shows that, and without a file it writes [the list of all rules](docs/rulebooks.md). `node tools/claudio.ts watch` follows a table like any other
viewer, so it sees no hidden cards; `next` waits for the end of a turn or for somebody to write its name, and `say` speaks at the table, or only writes with `--quiet`.

`blender -b --factory-startup -P tools/room.py` builds the room around the table again, `client/src/models/room.glb`, after a change to that script (made with Blender 5.3). It holds only shapes and colours: the sun, the windows and the lamps that light it and the table are in `client/src/lights.ts`. How the light changes with the time of the day is in `client/src/daytime.ts`; add `?hour=21` to the address of a table to see it at another hour. What is far away is out of focus, except in low quality; `?dof=1` halves that and `?dof=0` turns it off.

The table, the chairs and the players are models as well. Each script in `tools/models` builds one file in `client/src/models` with Blender, such as `blender -b --factory-startup -P tools/models/chair.py`;
with `-- preview chair.png` behind it, it only makes a picture. The table is put together from pieces for the number of players, so the sizes in the scripts have to stay as they are. `crowd.py` makes the simple ones for the tables in the background.

`python3 tools/orchestra.py` records the instruments for the music of Magic again, `client/public/orchestra`, after a change to that script. They come from the SoundFont FluidR3 by Frank Wen, whose MIT license is kept next to them. The [erhu](https://github.com/sfzinstruments/aliexpress-erhu), and the gong and zither from [VCSL](https://github.com/sgossner/VCSL), are CC0: give their folders with `--erhu=` and `--vcsl=`, or the files that are there stay. `--only=tuba,saw` records only some instruments of the SoundFont.

`node tools/compat.ts` loads every plugin on Lackey's public list and writes [docs/compatibility.md](docs/compatibility.md).

`node tools/magicrules.ts 702.2` shows a Magic rule and its subrules. Try `deathtouch` or `"combat damage"` instead of a number to search the glossary and rules.
Use `--refs 702.2` for entries citing that exact number and add `--json` for scripts.
The first lookup downloads the TXT linked on [Wizards’ rules page](https://magic.wizards.com/en/rules).
Later searches work offline from `~/.cache/tcg-server/MagicCompRules.txt` (or under `$XDG_CACHE_HOME`). Run `node tools/magicrules.ts --update` to refresh it.

`node tools/cardrules.ts` reads the text of all Pokémon cards and writes [docs/card-rules.md](docs/card-rules.md): how many are understood and which wordings are missing. Add deck files to check those decks,
or `--card` with a name or picture code to see what one card is read as. The wordings are in `plugins/pokemon/text.ts`.

`node tools/crosscheck.ts <folder>` compares what was read with cards that the TCG ONE project wrote by hand, for sets from Ruby & Sapphire to Call of Legends. Clone
[their repository](https://github.com/axpendix/tcgone-engine-contrib) outside of this one first. It lists lines where simple facts such as coins, damage or Special Conditions differ, and cards whose texts differ. Either side can be wrong.
