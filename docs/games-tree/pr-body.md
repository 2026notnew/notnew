<!-- claude-projects-attribution: {"github_login":"2026notnew"} -->
_Requested by **Chris** · [project thread](https://claude.ai/code/project/chan_01ARBAy9cMyydYm2mas83sRV?thread=cmsg_01ARBAy9cMyydYm2mas83sRV6b1La3atFXcyi4WqD8U1XB)_

## What
Toys & Games > **Games** (level 2) with Board Games, Card Games, Trading Card Games, Role-Playing & Wargames, Puzzles and Video Games & Consoles beneath it (level 3). Pokémon/Magic/Yu-Gi-Oh!/Other and Nintendo/PlayStation fold into chips (Chris's explicit exception, Games children only).

- `scripts/games-tree.ts`: dry run by default, `--apply`, `--undo`. Creates 4 categories, re-parents 3 (slugs unchanged, so no redirects), sorts Board Games' items: 19 finds (+19 queue) of unrelated books to Rare Books, 13 RPG items to Role-Playing & Wargames, 2 card games, 1 puzzle. 11 board games stay.
- `scripts/fold-children.ts` (existing) is then run for `GAMES_TOYS_TRADING_CARD_GAMES` (14 items to chip `pokemon`) and `VIDEO_GAMES` (105 items: nintendo 69, playstation 36), writing CategoryRedirects from the old slugs to the chip.
- `src/lib/fold-children.ts` + `config/child-keywords.json`: child words can be keyed by category key when the child has no theme, so every NES/SNES/GameCube/PS1 title lands on its chip (33 had none before).
- Dry-run output in `docs/games-tree/` and `docs/fold-children-*`.

## Apply order (after merge and Chris confirms the dry run)
1. `pg_dump` backup. 2. `games-tree.ts --apply`. 3. `fold-children.ts --parent GAMES_TOYS_TRADING_CARD_GAMES --apply`. 4. same for `VIDEO_GAMES`. 5. curl each old slug and follow redirects.

## Undo
Reverse order: `fold-children.ts --undo` for each parent, then `games-tree.ts --undo`. FindMove batches: `games-tree-2026-12-30`, `fold-games_toys_trading_card_games-2026-12-25`, `fold-video_games-2026-12-25`. Backup file is named at apply time.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
