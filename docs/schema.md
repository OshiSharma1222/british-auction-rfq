# Schema

The DDL is in [server/db/schema.sql](../server/db/schema.sql) and runs on start-up. Timestamps are epoch milliseconds in UTC. Money is stored in minor units (paise or pence) as integers, so totals never pick up floating-point error.

```mermaid
erDiagram
    rfqs ||--o{ bids : receives
    suppliers ||--o{ bids : submits
    rfqs ||--o{ auction_events : logs
    bids |o--o{ auction_events : "caused by"

    rfqs {
        int id PK
        text reference UK
        text name
        text pickup_date
        int bid_start_at
        int bid_close_at
        int current_close_at
        int forced_close_at
        int trigger_window_min "X"
        int extension_min "Y"
        text trigger_type
        int created_at
    }
    suppliers {
        int id PK
        text name UK
        int created_at
    }
    bids {
        int id PK
        int rfq_id FK
        int supplier_id FK
        int freight_charges
        int origin_charges
        int destination_charges
        int total_charges
        int transit_days
        text quote_valid_until
        int submitted_at
    }
    auction_events {
        int id PK
        int rfq_id FK
        text type
        int bid_id FK
        text message
        text reason
        int old_close_at
        int new_close_at
        int created_at
    }
```

As an image: [diagrams/er-diagram.png](diagrams/er-diagram.png).

## rfqs

One row per RFQ, with its auction configuration. The configuration is one-to-one with the RFQ and never shared, so it sits in the same row rather than in a table of its own.

| Column | Notes |
|---|---|
| `reference` | The buyer's RFQ ID, unique, case ignored |
| `bid_close_at` | The close time the buyer set. Never changes, so the log can show how far the auction ran over |
| `current_close_at` | Starts equal to `bid_close_at` and moves with each extension. A `CHECK` keeps it between `bid_close_at` and `forced_close_at` |
| `forced_close_at` | Hard stop. `CHECK (forced_close_at > bid_close_at)` |
| `trigger_window_min` | X, 1 to 1440 |
| `extension_min` | Y, 1 to 1440 |
| `trigger_type` | `BID_RECEIVED`, `ANY_RANK_CHANGE` or `L1_CHANGE` |

There is no status column. Status comes from the times on every read (see the HLD), so it can never go stale.

## suppliers

Carriers, keyed by name with case ignored. Without sign-in the carrier name on the quote form identifies the supplier.

## bids

Every quote ever submitted, kept as history. A revision is a new row, never an update, so the log and the "all bids" view stay true to what happened.

- `total_charges` is stored next to its parts (with a `CHECK` that it equals their sum) because ranking sorts on it
- `bids_rfq_supplier_time` finds each supplier's latest quote, and `bids_rfq_total` serves the list sorted by price

## auction_events

The activity log. One row per event, newest last.

| Type | Written when | Extra columns |
|---|---|---|
| `RFQ_CREATED` | the RFQ is saved | |
| `BID_SUBMITTED` | a bid is accepted | `bid_id` |
| `EXTENDED` | a trigger fires and the close time moves | `bid_id`, `reason`, `old_close_at`, `new_close_at` |
| `EXTENSION_BLOCKED` | a trigger fires but the close time is already at the forced close | `bid_id`, `reason` |
