-- Hlídač dražeb: schéma databáze.
-- Čisté SQLite, aby šlo použít lokálně (node:sqlite) i v Cloudflare D1.
-- Jména povinných a kontakty na dražebníky se do polí neukládají.

CREATE TABLE IF NOT EXISTS source (
  id            TEXT PRIMARY KEY,           -- 'uzsvm', 'portaldrazeb', ...
  name          TEXT NOT NULL,
  sale_type     TEXT NOT NULL,              -- 'aukce', 'exekucni_drazba', ...
  buyer_fees    TEXT NOT NULL DEFAULT '{}'  -- JSON, viz src/core/valuation.ts BuyerFees
);

CREATE TABLE IF NOT EXISTS item (
  id                INTEGER PRIMARY KEY,
  source_id         TEXT NOT NULL REFERENCES source(id),
  source_item_id    TEXT NOT NULL,
  url               TEXT NOT NULL,
  case_number       TEXT,                   -- spisová značka / ID ve zdroji
  title             TEXT NOT NULL,
  description       TEXT,                   -- text ze zdroje, kontakty odstraněné
  status            TEXT NOT NULL,          -- 'vyhlasena', 'probiha', 'ukoncena', 'zrusena'
  status_text       TEXT,
  venue             TEXT,                   -- 'portal', 'jiny_portal', 'kamenna', 'eas_uzsvm'
  start_at          TEXT,
  end_at            TEXT,
  min_bid           INTEGER,                -- nejnižší podání v Kč
  estimate          INTEGER,                -- odhadní cena
  deposit           INTEGER,                -- jistota / kauce
  min_increment     INTEGER,
  district          TEXT,
  organization      TEXT,
  is_bulk           INTEGER NOT NULL DEFAULT 0,
  kind              TEXT,                   -- 'osobni', 'uzitkove', 'jine_vozidlo', 'ostatni'
  kind_reason       TEXT,
  group_key         TEXT,                   -- VIN nebo spisová značka pro spojení opakovaných dražeb
  user_state        TEXT,                   -- 'sledovat', 'prohlidka', 'drazit', 'vynechat', 'koupeno'
  user_notes        TEXT,
  first_seen_at     TEXT NOT NULL,
  last_seen_at      TEXT NOT NULL,
  detail_fetched_at TEXT,
  UNIQUE (source_id, source_item_id)
);
CREATE INDEX IF NOT EXISTS item_status ON item(status, end_at);
CREATE INDEX IF NOT EXISTS item_kind ON item(kind);
CREATE INDEX IF NOT EXISTS item_group ON item(group_key);

-- Změny ceny, termínu a stavu se nepřepisují, přidávají se.
CREATE TABLE IF NOT EXISTS item_change (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES item(id),
  observed_at TEXT NOT NULL,
  field       TEXT NOT NULL,
  old_value   TEXT,
  new_value   TEXT
);
CREATE INDEX IF NOT EXISTS item_change_item ON item_change(item_id);

-- Údaje o autě. U každé hodnoty je v evidence věta ze zdroje.
CREATE TABLE IF NOT EXISTS vehicle (
  item_id          INTEGER PRIMARY KEY REFERENCES item(id),
  vin              TEXT,
  make             TEXT,
  model            TEXT,
  generation       TEXT,
  year             INTEGER,
  first_registration TEXT,
  engine           TEXT,
  fuel             TEXT,
  transmission     TEXT,
  power_kw         INTEGER,
  displacement_cm3 INTEGER,
  mileage_km       INTEGER,
  stk_until        TEXT,
  keys             TEXT,
  documents        TEXT,
  drivable         TEXT,                     -- 'ano', 'ne', NULL = neuvedeno
  defects          TEXT,
  evidence         TEXT NOT NULL DEFAULT '{}', -- JSON {pole: {value, quote}}
  extractor        TEXT NOT NULL,              -- 'rules-v1', 'llm:...'
  extracted_at     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS vehicle_vin ON vehicle(vin);
CREATE INDEX IF NOT EXISTS vehicle_model ON vehicle(make, model, year);

CREATE TABLE IF NOT EXISTS document (
  id             INTEGER PRIMARY KEY,
  item_id        INTEGER NOT NULL REFERENCES item(id),
  type           TEXT NOT NULL,              -- 'photo', 'vyhlaska', 'posudek', 'jine'
  name           TEXT,
  url            TEXT NOT NULL,
  storage_key    TEXT,                       -- cesta v úložišti, NULL = jen odkaz
  extracted_text TEXT,
  fetched_at     TEXT,
  deleted_at     TEXT,                       -- PDF se po skončení aukce maže, odkaz zůstává
  UNIQUE (item_id, url)
);

CREATE TABLE IF NOT EXISTS result (
  item_id       INTEGER PRIMARY KEY REFERENCES item(id),
  outcome       TEXT NOT NULL,               -- 'prodano', 'neprodano', 'zruseno', 'zmareno', 'vysledek_jinde'
  final_price   INTEGER,
  participants  INTEGER,
  bids          INTEGER,
  note          TEXT,
  origin        TEXT NOT NULL,               -- 'web', 'rucne'
  recorded_at   TEXT NOT NULL
);

-- Historie příhozů. Účastník je ve zdroji jen anonymní kód.
CREATE TABLE IF NOT EXISTS bid (
  item_id     INTEGER NOT NULL REFERENCES item(id),
  bid_id      TEXT NOT NULL,
  participant TEXT,
  amount      INTEGER NOT NULL,
  at          TEXT,
  PRIMARY KEY (item_id, bid_id)
);

CREATE TABLE IF NOT EXISTS comparison (
  id          INTEGER PRIMARY KEY,
  item_id     INTEGER NOT NULL REFERENCES item(id),
  created_at  TEXT NOT NULL,
  n_listings  INTEGER NOT NULL,
  median      INTEGER,
  q1          INTEGER,
  prices      TEXT NOT NULL,                 -- JSON pole cen
  search_url  TEXT
);

CREATE TABLE IF NOT EXISTS valuation (
  id             INTEGER PRIMARY KEY,
  item_id        INTEGER NOT NULL REFERENCES item(id),
  created_at     TEXT NOT NULL,
  risk_class     TEXT NOT NULL,              -- 'A', 'B', 'C'
  costs          TEXT NOT NULL,              -- JSON po položkách
  reserve        INTEGER NOT NULL,
  margin         INTEGER NOT NULL,
  cap            INTEGER,                    -- NULL u třídy C
  params_version TEXT NOT NULL,
  breakdown      TEXT NOT NULL               -- JSON celý výpočet
);

CREATE TABLE IF NOT EXISTS inspection (
  id        INTEGER PRIMARY KEY,
  item_id   INTEGER NOT NULL REFERENCES item(id),
  date      TEXT,
  notes     TEXT,
  photos    TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS setting (
  key   TEXT PRIMARY KEY,
  value TEXT NOT NULL                        -- JSON
);

CREATE TABLE IF NOT EXISTS run (
  id            INTEGER PRIMARY KEY,
  source_id     TEXT NOT NULL,
  kind          TEXT NOT NULL,               -- 'daily', 'backfill'
  started_at    TEXT NOT NULL,
  finished_at   TEXT,
  ok            INTEGER,
  items_seen    INTEGER NOT NULL DEFAULT 0,
  items_new     INTEGER NOT NULL DEFAULT 0,
  items_changed INTEGER NOT NULL DEFAULT 0,
  web_count     INTEGER,                     -- počet položek, který uvádí web (kontrola FR1)
  errors        TEXT NOT NULL DEFAULT '[]'
);

CREATE TABLE IF NOT EXISTS backfill_state (
  source_id    TEXT NOT NULL,
  list_type    TEXT NOT NULL,
  next_page    INTEGER NOT NULL DEFAULT 1,
  total_pages  INTEGER,
  done         INTEGER NOT NULL DEFAULT 0,
  updated_at   TEXT NOT NULL,
  PRIMARY KEY (source_id, list_type)
);

INSERT OR IGNORE INTO source (id, name, sale_type, buyer_fees) VALUES
  ('uzsvm', 'ÚZSVM – Nabídka majetku', 'aukce', '{}'),
  ('portaldrazeb', 'Portál dražeb', 'exekucni_drazba', '{}');

-- Posouzení jazykovým modelem: odhad tržní ceny, rozbor stavu, doporučení.
CREATE TABLE IF NOT EXISTS assessment (
  id              INTEGER PRIMARY KEY,
  item_id         INTEGER NOT NULL REFERENCES item(id),
  created_at      TEXT NOT NULL,
  model           TEXT NOT NULL,
  input_hash      TEXT NOT NULL,              -- změna popisu nebo ceny vyvolá nové posouzení
  verdict         TEXT NOT NULL,              -- 'brat', 'zvazit', 'nebrat'
  risk_class      TEXT NOT NULL,
  market_low      INTEGER,
  market_mid      INTEGER,
  market_high     INTEGER,
  repair_estimate INTEGER,
  result          TEXT NOT NULL,              -- JSON celé posouzení
  usage           TEXT                        -- JSON spotřeba tokenů
);
CREATE INDEX IF NOT EXISTS assessment_item ON assessment(item_id, id);
