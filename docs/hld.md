# High-level design

## Scope

A buyer creates an RFQ with British Auction rules. Suppliers (carriers) submit quotes and keep lowering them while the auction is open. Activity close to the end extends the auction by a set amount, but never past the forced close time. Anyone can follow the ranking and the activity log live.

Out of scope for this version: sign-in and roles, multiple currencies, notifications by email.

## Architecture

```mermaid
flowchart LR
    subgraph Browser["Browser (React + Vite)"]
        L[Auction list]
        C[Create RFQ]
        D[Auction details<br/>ranking, quote form, log]
    end

    subgraph Server["API server (Node + Express)"]
        R[REST routes<br/>/api/rfqs]
        S[SSE stream<br/>/api/stream]
        A[Auction service<br/>validate, rank, extend]
        B[(Event bus<br/>in memory)]
    end

    DB[(SQLite<br/>rfqs, suppliers,<br/>bids, auction_events)]

    L -- GET --> R
    C -- POST --> R
    D -- GET / POST bid --> R
    R --> A
    A -- one transaction per bid --> DB
    A -- rfq changed --> B
    B --> S
    S -. server-sent events .-> L
    S -. server-sent events .-> D
```

The same diagram as an image: [diagrams/architecture.png](diagrams/architecture.png).

- **Client.** Three pages. It refetches a page when the stream says that RFQ changed, and counts down to the close time using the server's clock (each response carries `serverTime`, so a wrong clock on the laptop doesn't move the deadline).
- **REST routes.** Thin. They parse input and hand it to the auction service.
- **Auction service.** All the rules live here: validation, ranking, the extension decision and the forced close cap. The ranking and extension logic is a set of pure functions with unit tests.
- **SQLite.** One file, opened through Node's built-in `node:sqlite`, so there is nothing to install or compile. Status is derived from the stored times on every read, so no scheduler is needed to close auctions.
- **Event bus and SSE.** After a bid is committed the service publishes the RFQ id, and every open stream forwards it.

## Submitting a bid

```mermaid
sequenceDiagram
    participant S as Supplier
    participant API as API server
    participant DB as SQLite

    S->>API: POST /api/rfqs/:id/bids
    API->>DB: BEGIN IMMEDIATE
    API->>DB: load RFQ and current bids
    API->>API: auction open? lower than own last quote?
    API->>API: ranking before
    API->>DB: insert bid, log BID_SUBMITTED
    API->>API: ranking after, decide extension
    alt trigger met inside the window
        API->>DB: move current_close_at (capped at forced close), log EXTENDED
    end
    API->>DB: COMMIT
    API-->>S: 201 with the bid and any extension
    API--)API: publish rfq changed
```

As an image: [diagrams/bid-sequence.png](diagrams/bid-sequence.png).

Holding a write lock for the whole decision means two bids landing at the same moment are applied one after the other, each against the ranking the other left behind.

## Auction rules

**Status** is worked out from the times, never stored:

| Status | When |
|---|---|
| Scheduled | before the bid start time |
| Active | from the start time until the current close time |
| Closed | after the current close time, which is earlier than the forced close |
| Force Closed | after the current close time, once extensions have pushed it to the forced close |

**Ranking.** Each supplier's latest quote counts (a supplier can only lower their own quote, so the latest is also their best). Quotes are ordered by total charges (freight + origin + destination), lowest first. A tie goes to whoever reached that price first. Positions are shown as L1, L2, L3 and so on.

**Extension.** A bid is inside the trigger window when it arrives within the last X minutes before the current close time. If it is, and the trigger chosen for the RFQ is met, the close time moves by Y minutes:

| Trigger | Met when |
|---|---|
| Bid received | any accepted bid |
| Any rank change | the ordered list of suppliers is different after the bid (someone overtook someone, or a new supplier joined) |
| L1 change | the supplier in first place is different after the bid (the first bid of an auction counts) |

Each trigger is a narrower case of the one above it. The extension is added to the current close time (6:00 PM becomes 6:05 PM for Y = 5), not to the time of the bid, and the result is capped at the forced close time. If the close time already equals the forced close, the trigger is logged as blocked and nothing moves.

**Validation.**

- Forced close must be later than bid close, and bid close later than bid start (checked in the API and again by `CHECK` constraints in the database)
- Bid close must be in the future when the RFQ is created
- X and Y are whole minutes from 1 to 1440
- A bid is accepted only while the auction is Active
- A supplier's new quote must be lower than their previous one
- Charges are zero or more with at most two decimals, and the total must be above zero
- The quote must stay valid at least until the pickup date

## Data

See [schema.md](schema.md). Money is stored in minor units (paise or pence) as integers, and every timestamp as epoch milliseconds in UTC.

## Trade-offs

- **SQLite and one process.** Enough for an assignment and simple to run. Moving to Postgres means swapping the data layer and using `SELECT ... FOR UPDATE` on the RFQ row in place of `BEGIN IMMEDIATE`. Several server processes would also need a shared bus (Redis pub/sub or Postgres `LISTEN/NOTIFY`) in place of the in-memory one.
- **SSE over WebSockets.** Updates only flow from server to browser, and bids go through plain POSTs, so SSE is enough and reconnects on its own.
- **Supplier identity by carrier name.** Without sign-in, the carrier name entered on the form identifies the supplier (case is ignored). With auth, the supplier would come from the session instead.
