# Token Radar

[![make.fun token radar](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01)
[![Token Radar rank](https://make.fun/badge/token-radar-01/feruko6/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01)
[![Token Radar reward](https://make.fun/badge/token-radar-01/feruko6/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01)

A pre-token launch radar for the make.fun **Build the best token launch radar** bounty. One sealed
snapshot goes in; a ranked board, an offline dashboard, three screenshots and a dossier come out.

## What it does

`main.ts` reads `/input/snapshot.json` and writes:

- `/output/board.json`: **226 ranked rows**, each with an implied launch value and a 7-step farm plan.
- `/output/data.js`: the same board plus the live-token and rule-excluded sets for the dashboard.
- `/output/dashboard/`: `index.html`, `app.css`, `app.js`, with no network requests.
- `/output/screenshots/`: the board, a protocol detail, and a filtered early-stage view.
- `/output/dossier.json`: built by `vendor/makefun-board.ts` with a 65,536-byte text cap.

Run it locally:

```sh
mkdir -p out
node main.ts --input ../token-radar-01-kit/input/snapshot.json --output out
```

Node 22.18 or later, standard library only. No install, no build step.

## The model

Every row uses the same function:

```
implied = TVL
        × category multiple
        × growth multiplier
        × maturity multiplier
        × breadth multiplier
```

- **Category multiple** is the only hand-set input. Chains and DEXs sit high because they capture fees
  directly; curators and allocators sit lower because their TVL is other people's capital; bridges and
  liquid staking sit lower still because their TVL is a wrapped, staked or bridged product.
- **Growth** is the seven-day TVL change, clamped to -40%..+80% and damped to a 0.35 weight.
- **Maturity** rises from 0.55 to 1.00 over 1,460 days of running with no token.
- **Breadth** adds 2% per chain beyond the first, up to four chains.

The watchlist is a floor, never a ceiling. The board carries all **40 watchlist protocols** and all
**186 pre-token protocols below the $50M floor**. The **92 above-floor records** the house rule leaves
out (wrapped, staked, bridged or exchange records) are shown in a separate dashboard tab and never
ranked. The **24 live-token protocols** are set aside in their own tab as a reference.

A blank token field is not proof that no token exists. It is the snapshot saying it records none.

## The dashboard

Open `dashboard/index.html` after a build (it reads `../data.js`). Three views:

1. **Radar**: the 226 ranked pre-token rows, filterable by search, category, chain and tier.
2. **Live**: 24 protocols whose token already trades.
3. **Excluded**: 92 above-floor records with the reason each is set aside.

Click a radar row for the equation, a one-step sensitivity table and the farm plan. The page makes no
network requests; all data and code are local.

## Files

```
main.ts                  entrypoint
lib/model.ts             scoring, board builder, farm plans
dashboard/               offline page (index.html, app.css, app.js)
screenshots/             1-board.png, 2-detail.png, 3-filtered.png
vendor/makefun-board.ts  dossier library, copied from the kit
LICENSE                  MIT
```

## License

MIT. See `LICENSE`.
