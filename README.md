# British Auction RFQ

A simplified RFQ system with British Auction bidding. Carriers quote in the open and keep lowering their price. Activity close to the end extends the auction, and nothing runs past the forced close time.

- [High-level design](docs/hld.md), with the architecture diagram
- [Schema](docs/schema.md), with the ER diagram ([schema.sql](server/db/schema.sql))
- Backend in [server](server), frontend in [client](client)

## Screenshots

| Auction list | Create RFQ |
|---|---|
| ![Auction list](docs/screenshots/auction-list.png) | ![Create RFQ](docs/screenshots/create-rfq.png) |

| A bid in the last 3 minutes extends the close | Force closed after two extensions |
|---|---|
| ![Auction details after an extension](docs/screenshots/auction-details-extended.png) | ![Force closed auction](docs/screenshots/auction-force-closed.png) |

## Run it

Needs Node 22.13 or later (the server uses the built-in `node:sqlite`, so there is nothing native to compile).

From the repo root:

```bash
npm run setup     # installs the root, server and client
npm run seed      # optional: five demo auctions, one in each state
npm run dev       # API on http://localhost:4000, app on http://127.0.0.1:5173
```

Or run each half in its own terminal with `npm install` and `npm run dev` inside `server` and `client`.

The seed's RFQ-2401 closes four minutes after seeding, with a 3-minute trigger window. Open it, submit a quote in the last three minutes and watch the close time move and the log explain why. Open the same page in a second window to see it update live.

## Tests

```bash
npm test          # 41 server tests: auction rules, the API and the SSE stream
npm run typecheck # server and client
npm run build     # client production build
```

GitHub Actions runs the same on every push. The API tests run against an in-memory database with a clock the test moves by hand, so they walk through windows, extensions and forced closes without waiting.

## What it does

**Create an RFQ** with an ID, a name, the pickup date, bid start, bid close and forced close, and the British Auction rules: the trigger window X, the extension Y and what triggers it.

**Submit a quote** as a carrier: freight, origin and destination charges, transit time and validity. A carrier can come back and lower their quote as often as they like while the auction is Active.

**Extension.** When a bid arrives in the last X minutes before the current close and the trigger is met, the close moves by Y minutes, capped at the forced close:

| Trigger | Extends when |
|---|---|
| Bid received | any accepted bid |
| Any rank change | the order of suppliers changes (an overtake, or a new supplier joins) |
| L1 change | a different supplier takes first place |

**Auction list.** RFQ ID and name, current lowest bid and who holds it, current close (with a countdown and how many times it was extended), forced close and status (Scheduled, Active, Closed, Force Closed).

**Auction details.** Ranking L1, L2, L3 with each carrier's charges, transit and validity, every bid sorted by price, the timing and X/Y configuration, and an activity log of bids, extensions and the reason for each.

## API

| Method | Path | |
|---|---|---|
| `GET` | `/api/rfqs` | All auctions with status and the lowest bid |
| `POST` | `/api/rfqs` | Create an RFQ |
| `GET` | `/api/rfqs/:id` | Config, ranking, all bids and the activity log |
| `POST` | `/api/rfqs/:id/bids` | Submit a quote, returns the new rank and any extension |
| `GET` | `/api/stream` | Server-sent events: the id of each RFQ that changes |

Validation errors come back as `400` with a message per field, for example:

```json
{ "error": "Please fix the highlighted fields", "fields": { "forcedCloseAt": "Forced close must be later than bid close" } }
```

A bid outside the bidding window gets `409`.

## Decisions and assumptions

- **Extension is added to the current close time**, not to the time of the bid (6:00 PM becomes 6:05 PM for Y = 5, as in the brief), and the window is always measured back from the current close, so it moves with each extension.
- **A revised quote must be lower than the carrier's previous one.** This is a reverse auction, so a carrier's latest quote is also their best, and it is the one that ranks.
- **Ties go to whoever reached the price first.**
- **The first bid of an auction counts as an L1 change** and as a rank change, since someone becomes L1 where there was no one.
- **A trigger at the forced close is logged as blocked** instead of being dropped silently, so the buyer can see the auction would have run longer.
- **The quote must stay valid until the pickup date.** A quote that expires before the shipment moves is no use to the buyer.
- **Scheduled** is an extra status for auctions that haven't opened yet.
- **No sign-in.** The carrier name on the form identifies the supplier, case ignored. The browser remembers it.
- **Money** is entered with up to two decimals and stored in minor units. No currency is assumed.
- **Times** are stored in UTC and shown in the browser's time zone. Countdowns follow the server's clock, not the laptop's.

## Layout

```
docs/            HLD and schema write-ups
server/
  db/schema.sql  tables, CHECKs and indexes
  src/auction.ts status, ranking and the extension decision (pure functions)
  src/rfqs.ts    create, list and details
  src/bids.ts    submitting a quote, in one transaction with its extension
  src/events.ts  SSE stream
  src/seed.ts    demo data
  test/          rules, API and stream tests
client/
  src/pages/     list, create and details pages
  src/components bid form, countdown, status badge
  src/live.ts    live reload over SSE and deadlines
```
