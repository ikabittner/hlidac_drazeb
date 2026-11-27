# Hlídač dražeb

Interní nástroj pro jednoho uživatele: každý den posbírá auta z českých aukcí,
vytěží z nich údaje, spočítá strop příhozu a uloží výsledky ukončených aukcí.
Zadání je v PRD (vault). Zjištění ze zkoušky sběru: [docs/M0-zkouska-sberu.md](docs/M0-zkouska-sberu.md).

## Stav

| Milník | Stav |
| --- | --- |
| M0 Zkouška sběru | Hotovo. Z Cloudflare se na ÚZSVM dostaneme; běh potřebuje tarif Workers Paid. |
| M1 ÚZSVM (FR1, FR3, FR8, FR9, FR10) | Kód hotový a vyzkoušený proti webu. Chybí týden běhu bez zásahu a celý archiv. |
| M2 Portál dražeb (FR2, FR4) | Ověřeno, jak číst seznam. Sběrač a vytěžení vyhlášek modelem zatím ne. FR4 má pravidlový základ. |
| M3 Rozhodování (FR5, FR6, FR7, FR11) | Webová stránka hotová: přehled sběru, seznam aut, detail se stavem, poznámkami, cenami z archivu a výpočtem stropu. Ranní přehled zatím ne. |

## Spuštění

Potřeba Node.js 22.13 nebo novější.

```bash
npm install
npx playwright install chromium
npm test
```

Denní sběr ÚZSVM (FR1, FR8) a kontrola zdraví (FR10):

```bash
npm run cli -- collect
```

Jeden díl doplnění archivu (FR9). Pouštěj jednou denně, dokud nevypíše HOTOVO:

```bash
npm run cli -- backfill
```

Další příkazy:

```bash
npm run cli -- stats
npm run cli -- prices skoda octavia --year 2015
npm run cli -- market 189000 205000 199000 215000 179000
npm run cli -- cap --q1 180000 --class B --fees caraukce --cost doprava=5000
```

Databáze a soubory jsou v `data/` (mimo git). Nastavení přes proměnné prostředí, viz `src/config.ts`
(`HD_DB`, `HD_STORAGE`, `HD_PAUSE_MIN_MS`, `HD_BACKFILL_PAGES`, `HD_ALERT_WEBHOOK` a další).

Naplánování na vlastním počítači nebo serveru (varianta B), například cron ve 3:17:

```
17 3 * * * cd /cesta/k/hlidac_drazeb && npm run cli -- collect >> data/collect.log 2>&1 && npm run cli -- backfill >> data/collect.log 2>&1
```

## Posouzení aut modelem

U běžících aut (ne hromadných) Claude odhadne tržní cenu, rozebere stav z popisu
(každá závada s doslovnou citací a cenou opravy) a doporučí brát, zvážit, nebo nebrat
s rizikovou třídou A/B/C. Jako podklad dostane i dosažené ceny podobných aut z archivu.
Citace, které ve zdroji nejsou, kód zahodí. Odhad ceny je orientační, ne náhrada srovnání s inzercí.

Zapíná se klíčem `ANTHROPIC_API_KEY` (secret ve Workeru, lokálně proměnná prostředí).
Worker posoudí nejvýš `HD_ASSESS_PER_RUN` aut za běh (výchozí 15) a znovu jen po změně popisu
nebo ceny. Ručně: tlačítko na detailu auta, nebo `npm run cli -- assess --limit 5`.

## Webová stránka

Přehled sběru, seznam aut a detail auta (FR11). Přístup jen s heslem ze secretu `UI_PASSWORD`;
změna hesla odhlásí všechna zařízení. Lokálně nad SQLite:

```bash
UI_PASSWORD=heslo npm run ui
```

## Cloudflare (varianta A)

Worker `hlidac-drazeb` běží v noci jednou za hodinu (`src/worker.ts`, `wrangler.toml`). Každé spuštění má
limit 15 minut, proto si práci dělí: denní seznamy, pak čekající detaily, pak archiv.
Databáze je D1 `hlidac-drazeb`. Potřebuje tarif Workers Paid kvůli času procesoru.

```bash
npm run cf:schema
npm run cf:deploy
```

Ruční běh a stav (klíč je v secretu `RUN_KEY`):

```bash
curl -X POST -H "x-run-key: $RUN_KEY" "https://hlidac-drazeb.<subdoména>.workers.dev/run?minutes=12"
curl -H "x-run-key: $RUN_KEY" "https://hlidac-drazeb.<subdoména>.workers.dev/health"
```

Fotky a vyhlášky se ukládají do R2, které je potřeba v účtu zapnout (viz `wrangler.toml`).
Bez R2 se ukládají jen odkazy.

## Struktura

```
src/
  core/          čistá logika bez závislosti na zdroji
    classify.ts    třídění na osobní, užitkové, jiné vozidlo, ostatní; hromadné položky (FR3)
    extract.ts     pravidlové vytěžení údajů o autě s větou ze zdroje (FR4, první vrstva)
    valuation.ts   riziková třída a strop příhozu (FR6)
    market.ts      medián a dolní kvartil inzerátů, parametry hledání (FR5)
    assess.ts      posouzení modelem: schéma, prompt, kontrola citací
    assess-claude.ts  volání Claude API
  sources/
    browser.ts     rozhraní prohlížeče a HTTP, společné pro Node i Cloudflare
    browser-node.ts  lokální Chromium přes Playwright
    uzsvm/         seznam (prohlížeč), detail (HTML), denní běh a archiv
  db/            schéma SQLite, adaptéry node:sqlite a D1, repozitář
  worker.ts      Cloudflare Worker: naplánovaný běh rozdělený podle času
  ui/            webová stránka: přihlášení, JSON rozhraní, jedna HTML stránka
  monitor.ts     záznam běhů a upozornění (FR10)
  cli.ts         příkazová řádka
test/            testy; fixtures jsou anonymizované stránky ÚZSVM
```

## Pravidla sběru

- Čte jen veřejné stránky, jen kategorii vozidel, jednou denně, s pauzami mezi stránkami.
- Interní rozhraní nevolá přímo. Seznamy otevírá prohlížeč stejně jako návštěvník
  a aplikace čte jen odpovědi, které si stránka sama stáhla.
- Kontakty úředníků a exekutorů neukládá. E-maily a telefony v popisech nahrazuje.
- PDF přílohy po skončení aukce maže, nechává si jen odkaz.
- U každé vytěžené hodnoty je uložená věta ze zdroje. Co v textu není, zůstane neuvedené.
