# Brand, subject and type chips, 2027-01-02

Category pages stop at three levels, so these are filters inside existing categories, not new categories. Chips: `config/brand-chips.json`.
Row names visitors see: `config/filter-labels.json`. Merging and deploying adds no chips; they appear when the command below is run.

| Category | Chips (live finds on 2027-01-02) |
|---|---|
| Posters > Automobilia | Porsche 125, Mercedes-Benz 18, Ferrari 10, Bugatti 9; Le Mans 51, Monaco 32, Sebring 17, Nürburgring 9 |
| Woodworking > Planes | Stanley 476, Record 114, Norris 65, Mathieson 39, Spiers 38, Sargent 23; Rabbet 149, Plow 144, Infill 92, Shoulder 84, Block 63 |
| Tool Storage > Machinist Chests | Kennedy 75, Gerstner 73, Union 22, Craftsman 18 |
| Kitchenalia > Cast Iron Cookware | Griswold 88, Wagner 36, Lodge 14 |
| Toys & Games > Action Figures | Star Wars 100, Masters of the Universe 46 |
| Sports > Motorsport Memorabilia, and its subcategories | Ayrton Senna 97, Michael Schumacher 29 |
| Electronics > Hi-Fi & Audio, and its subcategories | Sony 57, Pioneer 54, Marantz 40, McIntosh 40, Sansui 33, JBL 16, Nakamichi 7, Thorens 6 |

## Apply (from ~/notnew-server/app, after the site is deployed)

    PATH=/opt/homebrew/opt/node@24/bin:$PATH
    deploy/prod/with-live-db.sh --live -- ../tools/node_modules/.bin/tsx scripts/models.ts --add config/brand-chips.json --assign

The wrapper first backs up the live database to `~/backups/notnew-pre-livecmd-<time>.dump` on the live server.

## Undo

    deploy/prod/with-live-db.sh --live -- ../tools/node_modules/.bin/tsx scripts/models.ts --remove config/brand-chips.json --assign

Then revert the PR. Tested on a copy of the database: after the undo, chips and finds matched the original.
