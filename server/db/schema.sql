-- British Auction RFQ schema (SQLite)
-- Timestamps are epoch milliseconds in UTC. Money is in minor units (paise or pence).

CREATE TABLE IF NOT EXISTS rfqs (
  id                  INTEGER PRIMARY KEY,
  reference           TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  name                TEXT    NOT NULL,
  pickup_date         TEXT    NOT NULL,                 -- YYYY-MM-DD
  bid_start_at        INTEGER NOT NULL,
  bid_close_at        INTEGER NOT NULL,                 -- as set by the buyer
  current_close_at    INTEGER NOT NULL,                 -- moves with each extension
  forced_close_at     INTEGER NOT NULL,
  trigger_window_min  INTEGER NOT NULL CHECK (trigger_window_min BETWEEN 1 AND 1440),  -- X
  extension_min       INTEGER NOT NULL CHECK (extension_min BETWEEN 1 AND 1440),       -- Y
  trigger_type        TEXT    NOT NULL CHECK (trigger_type IN ('BID_RECEIVED', 'ANY_RANK_CHANGE', 'L1_CHANGE')),
  created_at          INTEGER NOT NULL,
  CHECK (bid_close_at > bid_start_at),
  CHECK (forced_close_at > bid_close_at),
  CHECK (current_close_at >= bid_close_at AND current_close_at <= forced_close_at)
);

CREATE TABLE IF NOT EXISTS suppliers (
  id          INTEGER PRIMARY KEY,
  name        TEXT    NOT NULL UNIQUE COLLATE NOCASE,
  created_at  INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS bids (
  id                   INTEGER PRIMARY KEY,
  rfq_id               INTEGER NOT NULL REFERENCES rfqs (id),
  supplier_id          INTEGER NOT NULL REFERENCES suppliers (id),
  freight_charges      INTEGER NOT NULL CHECK (freight_charges >= 0),
  origin_charges       INTEGER NOT NULL CHECK (origin_charges >= 0),
  destination_charges  INTEGER NOT NULL CHECK (destination_charges >= 0),
  total_charges        INTEGER NOT NULL CHECK (total_charges > 0),
  transit_days         INTEGER NOT NULL CHECK (transit_days >= 1),
  quote_valid_until    TEXT    NOT NULL,                -- YYYY-MM-DD
  submitted_at         INTEGER NOT NULL,
  CHECK (total_charges = freight_charges + origin_charges + destination_charges)
);

-- Latest quote per supplier, and the ranking by price
CREATE INDEX IF NOT EXISTS bids_rfq_supplier_time ON bids (rfq_id, supplier_id, submitted_at);
CREATE INDEX IF NOT EXISTS bids_rfq_total ON bids (rfq_id, total_charges, submitted_at);

CREATE TABLE IF NOT EXISTS auction_events (
  id            INTEGER PRIMARY KEY,
  rfq_id        INTEGER NOT NULL REFERENCES rfqs (id),
  type          TEXT    NOT NULL CHECK (type IN ('RFQ_CREATED', 'BID_SUBMITTED', 'EXTENDED', 'EXTENSION_BLOCKED')),
  bid_id        INTEGER REFERENCES bids (id),
  message       TEXT    NOT NULL,
  reason        TEXT,                                   -- why it extended (or would have)
  old_close_at  INTEGER,
  new_close_at  INTEGER,
  created_at    INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS auction_events_rfq_time ON auction_events (rfq_id, created_at);
