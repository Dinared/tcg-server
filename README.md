# Card table

A 3D table for card games in the browser. The plan is in [PLAN.md](PLAN.md); phases 1 (look and feel, with a pretend game) and 2 (Lackey plugins, cards and pictures) are built.

    npm install
    npm run dev      # then open http://127.0.0.1:3000
    npm test
    npm run check    # types

The first start installs the Magic and Pokémon plugins for Lackey. Press L (Library) to search cards, install other plugins by the
address of their `updatelist.txt`, or look for new cards now; the server also looks once a day. Only the computer that runs the server
can install things.

Pictures are downloaded when a card needs one, never more than two at a time. Whatever `~/Games/LackeyCCGWin` already has is
linked instead (one file, visible in both places), and new pictures are linked back so Lackey sees them too.

| Setting | Meaning | Default |
|---|---|---|
| `PORT`, `HOST` | Address | `3000`, `127.0.0.1` |
| `LACKEY_DIR` | Installed LackeyCCG; empty for none | `~/Games/LackeyCCGWin` |
| `DATA_DIR` | Plugins, pictures and card database | `data` |
| `PLUGINS` | Update lists installed on the first start | Magic and Pokémon |

`node tools/compat.ts` loads every plugin on Lackey's public list and writes [docs/compatibility.md](docs/compatibility.md).
