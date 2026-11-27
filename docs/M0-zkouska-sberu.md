# M0: Zkouška sběru

Stav k 27. 11. 2026. Zkoušeno skriptem z cloudového kontejneru (adresa datového centra),
prohlížeč bez okna (Playwright, Chromium) a obyčejné HTTP požadavky.

## Výsledek

Oba zdroje jdou číst z datového centra bez blokace. Robot ani rychlostní omezení jsme nepotkali.

**Doplněno 27. 11. odpoledne: zkouška přímo z Cloudflare.** Worker s prohlížečem Browser Run
načetl seznamy ÚZSVM a uložil 333 položek do D1. ÚZSVM tedy přístup z Cloudflare neodmítá.
Na bezplatném tarifu ale Worker spadne na limitu procesoru (`exceededCpu`, 10 ms na spuštění).
Varianta A funguje, potřebuje tarif Workers Paid (5 USD měsíčně).

## ÚZSVM (nabidkamajetku.gov.cz)

| Co | Zjištění |
| --- | --- |
| robots.txt | Neexistuje (404). |
| Seznam | Stránka `/Home/Auctions` si data stahuje skriptem (`POST /api/Property/AuctionList`). Bez prohlížeče seznam nedostaneme, pokud nechceme volat interní rozhraní přímo. |
| Filtry v adrese | `ListType` (`all`, `prepared`, `active`, `closed`, `canceled`), `CategoryId=39`, `PageSize=100`, `Page`. Velikost stránky 100 funguje. |
| Objem | Aktivní aukce v kategorii 39: 43. Ukončené: 58 stránek po 100, tedy asi 5 750. Zrušené: 4 stránky. PRD uvádí 54 aktuálních nabídek; to zahrnuje i jiné formy prodeje. |
| Detail | `/Home/AuctionDetail/{id}` je vykreslený na serveru. Stačí obyčejný GET, prohlížeč netřeba. |
| Data v detailu | Termín, konečná cena, nejnižší podání, minimální příhoz, kauce, počet příhozů, historie příhozů s anonymním kódem účastníka (počet účastníků jde spočítat), důvod zrušení nebo zmaření, fotky, PDF přílohy. |
| **Oprava PRD** | VIN, nájezd, STK, výkon a další technické údaje **nejsou samostatná pole**, jsou ve volném textu popisu. Vytěžení (FR4) je potřeba i u ÚZSVM, ne jen u vyhlášek. Pravidla zvládnou většinu; model bude potřeba pro složitější texty. |
| Stavy | Vyhlášena, probíhá, ukončena, automaticky ukončena (nikdo nesložil kauci), zmařena (vítěz nezaplatil), zrušena. |
| Časy | Seznam je v UTC, detail v místním čase. Ukládáme vše v UTC. |
| Kontakty | Detail obsahuje jméno, telefon a e-mail úředníka. Blok „Kontaktní údaje“ neukládáme, telefony a e-maily v popisu nahrazujeme. |

## Portál dražeb (portaldrazeb.cz)

| Co | Zjištění |
| --- | --- |
| robots.txt | Povoluje vše. |
| Seznam | Vue aplikace, data přes `PUT /drazby/{pripravovane,probihajici,ukoncene}.json`. |
| Filtr v adrese | `?filter=<JSON>`, například `{"category":[33],"limit":100,"offset":0,...}`. Prohlížeč s touto adresou vrátí jen Auto-moto. |
| Objem dnes | Připravované Auto-moto 92, probíhající 0, ukončené 3. |
| Data v seznamu | Odhadní cena, nejnižší podání (`item_price`), jistota, termín, typ dražby (`online`, `electronic`), přílohy s typem (`auction_decree` = usnesení/vyhláška, `expert_report` = posudek), fotky, opakování dražby, spisová značka. |
| Osobní údaje | JSON obsahuje údaje exekutora a odpovědné osoby (jméno, e-mail, telefon, adresa). Při ukládání je musíme zahodit. |

## Odhad doby běhu

- Denní běh ÚZSVM: seznamy asi 1 minuta, detaily nových aut s pauzami 2,5 až 6 s.
  První běh trvá déle (stahuje fotky a vyhlášky u všech aktivních aut).
- Archiv ÚZSVM: 58 stránek seznamu a odhadem 2 500 detailů aut. Při 8 stránkách a 150 detailech
  denně je hotovo zhruba za 3 týdny.
- Cloudflare dovoluje naplánované úloze 15 minut. Sběr by se musel dělit na menší běhy, kód je na to připravený.
