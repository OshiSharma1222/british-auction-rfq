// Fills the database with demo auctions, one in each state. Wipes what is there first.
import { submitBid } from './bids.js';
import { openDb } from './db.js';
import { createRfq } from './rfqs.js';

const MIN = 60_000;
const db = openDb(process.env.DB_FILE ?? 'auction.db');
const now = Date.now();
const iso = (ms: number) => new Date(ms).toISOString();
const day = (ms: number) => iso(ms).slice(0, 10);

db.exec('DELETE FROM auction_events; DELETE FROM bids; DELETE FROM suppliers; DELETE FROM rfqs;');

interface Quote {
  minute: number; // when, relative to now
  carrier: string;
  freight: number;
  origin?: number;
  destination?: number;
  transitDays?: number;
}

function auction(
  rfq: { reference: string; name: string; startMin: number; closeMin: number; forcedMin: number; x: number; y: number; trigger: string },
  quotes: Quote[],
) {
  const pickup = now + 10 * 24 * 60 * MIN;
  const { rfq: created } = createRfq(
    db,
    {
      reference: rfq.reference,
      name: rfq.name,
      pickupDate: day(pickup),
      bidStartAt: iso(now + rfq.startMin * MIN),
      bidCloseAt: iso(now + rfq.closeMin * MIN),
      forcedCloseAt: iso(now + rfq.forcedMin * MIN),
      triggerWindowMinutes: rfq.x,
      extensionMinutes: rfq.y,
      triggerType: rfq.trigger,
    },
    now + Math.min(rfq.startMin, 0) * MIN - MIN,
  );
  for (const q of quotes) {
    submitBid(
      db,
      created.id,
      {
        carrierName: q.carrier,
        freightCharges: q.freight,
        originCharges: q.origin ?? 4500,
        destinationCharges: q.destination ?? 6200,
        transitDays: q.transitDays ?? 22,
        quoteValidUntil: day(pickup + 7 * 24 * 60 * MIN),
      },
      now + q.minute * MIN,
    );
  }
  console.log(`${rfq.reference}: ${quotes.length} bids`);
}

// Active, closing in 4 minutes, with a 3-minute window: a bid now extends it
auction(
  { reference: 'RFQ-2401', name: 'Nhava Sheva to Rotterdam, 2 x 40ft HC', startMin: -30, closeMin: 4, forcedMin: 15, x: 3, y: 2, trigger: 'BID_RECEIVED' },
  [
    { minute: -28, carrier: 'Maersk', freight: 142000, transitDays: 24 },
    { minute: -20, carrier: 'MSC', freight: 138500, transitDays: 26 },
    { minute: -12, carrier: 'Hapag-Lloyd', freight: 139900, transitDays: 23 },
    { minute: -5, carrier: 'Maersk', freight: 136000, transitDays: 24 },
  ],
);

// Active for longer, extends only when L1 changes
auction(
  { reference: 'RFQ-2402', name: 'Chennai to Hamburg, 1 x 20ft', startMin: -10, closeMin: 25, forcedMin: 45, x: 10, y: 5, trigger: 'L1_CHANGE' },
  [
    { minute: -9, carrier: 'CMA CGM', freight: 88000, transitDays: 28 },
    { minute: -6, carrier: 'ONE', freight: 91500, transitDays: 25 },
  ],
);

// Closed: no late activity, so it ended at the bid close
auction(
  { reference: 'RFQ-2398', name: 'Mundra to Jebel Ali, 3 x 40ft', startMin: -180, closeMin: -60, forcedMin: -30, x: 10, y: 5, trigger: 'ANY_RANK_CHANGE' },
  [
    { minute: -170, carrier: 'Evergreen', freight: 54000, transitDays: 6 },
    { minute: -150, carrier: 'COSCO', freight: 52500, transitDays: 7 },
    { minute: -90, carrier: 'Evergreen', freight: 51900, transitDays: 6 },
  ],
);

// Force closed: late bids kept extending it until the forced close
auction(
  { reference: 'RFQ-2399', name: 'Kolkata to Singapore, 1 x 40ft', startMin: -120, closeMin: -50, forcedMin: -40, x: 5, y: 5, trigger: 'BID_RECEIVED' },
  [
    { minute: -100, carrier: 'PIL', freight: 61000, transitDays: 9 },
    { minute: -52, carrier: 'ONE', freight: 60000, transitDays: 8 },
    { minute: -48, carrier: 'PIL', freight: 59000, transitDays: 9 },
    { minute: -42, carrier: 'ONE', freight: 58200, transitDays: 8 },
  ],
);

// Scheduled: opens in an hour
auction(
  { reference: 'RFQ-2405', name: 'Tuticorin to Colombo, 4 x 20ft', startMin: 60, closeMin: 120, forcedMin: 150, x: 10, y: 5, trigger: 'ANY_RANK_CHANGE' },
  [],
);

console.log('Seeded. Start the server with npm run dev.');
