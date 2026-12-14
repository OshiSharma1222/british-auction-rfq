import { auctionStatus, rankSuppliers, TRIGGER_TYPES, type TriggerType } from './auction.js';
import { inTransaction, type Db } from './db.js';
import { HttpError, notFound } from './errors.js';
import { asBody, Checker } from './validation.js';

export interface RfqRow {
  id: number;
  reference: string;
  name: string;
  pickupDate: string;
  bidStartAt: number;
  bidCloseAt: number;
  currentCloseAt: number;
  forcedCloseAt: number;
  triggerWindowMin: number;
  extensionMin: number;
  triggerType: TriggerType;
  createdAt: number;
}

export interface BidRow {
  id: number;
  supplierId: number;
  supplierName: string;
  freightCharges: number;
  originCharges: number;
  destinationCharges: number;
  totalCharges: number;
  transitDays: number;
  quoteValidUntil: string;
  submittedAt: number;
}

const RFQ_COLUMNS = `
  id, reference, name, pickup_date AS pickupDate,
  bid_start_at AS bidStartAt, bid_close_at AS bidCloseAt,
  current_close_at AS currentCloseAt, forced_close_at AS forcedCloseAt,
  trigger_window_min AS triggerWindowMin, extension_min AS extensionMin,
  trigger_type AS triggerType, created_at AS createdAt`;

const MAX_MINUTES = 1440;

export function createRfq(db: Db, rawBody: unknown, now: number) {
  const c = new Checker(asBody(rawBody));
  const reference = c.text('reference', 'RFQ ID', 40);
  const name = c.text('name', 'RFQ name', 120);
  const pickupDate = c.date('pickupDate', 'Pickup date');
  const bidStartAt = c.dateTime('bidStartAt', 'Bid start');
  const bidCloseAt = c.dateTime('bidCloseAt', 'Bid close');
  const forcedCloseAt = c.dateTime('forcedCloseAt', 'Forced close');
  const triggerWindowMin = c.wholeNumber('triggerWindowMinutes', 'Trigger window', 1, MAX_MINUTES);
  const extensionMin = c.wholeNumber('extensionMinutes', 'Extension', 1, MAX_MINUTES);
  const triggerType = c.oneOf('triggerType', 'Trigger', TRIGGER_TYPES);

  if (c.ok('bidStartAt') && c.ok('bidCloseAt') && bidCloseAt <= bidStartAt) {
    c.fail('bidCloseAt', 'Bid close must be later than bid start');
  }
  if (c.ok('bidCloseAt') && bidCloseAt <= now) {
    c.fail('bidCloseAt', 'Bid close must be in the future');
  }
  if (c.ok('bidCloseAt') && c.ok('forcedCloseAt') && forcedCloseAt <= bidCloseAt) {
    c.fail('forcedCloseAt', 'Forced close must be later than bid close');
  }
  if (c.ok('reference') && reference && findIdByReference(db, reference) !== undefined) {
    c.fail('reference', 'An RFQ with this ID already exists');
  }
  c.throwIfAny();

  return inTransaction(db, () => {
    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO rfqs (reference, name, pickup_date, bid_start_at, bid_close_at, current_close_at,
           forced_close_at, trigger_window_min, extension_min, trigger_type, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(reference, name, pickupDate, bidStartAt, bidCloseAt, bidCloseAt, forcedCloseAt,
        triggerWindowMin, extensionMin, triggerType, now);
    const id = Number(lastInsertRowid);
    db.prepare(`INSERT INTO auction_events (rfq_id, type, message, created_at) VALUES (?, 'RFQ_CREATED', ?, ?)`)
      .run(id, `RFQ ${reference} created`, now);
    return getRfqDetails(db, id, now);
  });
}

function findIdByReference(db: Db, reference: string) {
  return db.prepare('SELECT id FROM rfqs WHERE reference = ?').get(reference) as { id: number } | undefined;
}

export function loadRfq(db: Db, id: number): RfqRow {
  const row = db.prepare(`SELECT ${RFQ_COLUMNS} FROM rfqs WHERE id = ?`).get(id) as RfqRow | undefined;
  if (!row) throw notFound('RFQ');
  return row;
}

export function loadBids(db: Db, rfqId: number): BidRow[] {
  return db
    .prepare(
      `SELECT b.id, b.supplier_id AS supplierId, s.name AS supplierName,
         b.freight_charges AS freightCharges, b.origin_charges AS originCharges,
         b.destination_charges AS destinationCharges, b.total_charges AS totalCharges,
         b.transit_days AS transitDays, b.quote_valid_until AS quoteValidUntil, b.submitted_at AS submittedAt
       FROM bids b JOIN suppliers s ON s.id = b.supplier_id
       WHERE b.rfq_id = ?
       ORDER BY b.total_charges, b.submitted_at, b.id`,
    )
    .all(rfqId) as unknown as BidRow[];
}

// A supplier may only lower their own quote, so the lowest bid ever placed is also the current L1.
export function listRfqs(db: Db, now: number) {
  const rows = db
    .prepare(
      `SELECT ${RFQ_COLUMNS},
         (SELECT COUNT(*) FROM bids b WHERE b.rfq_id = r.id) AS bidCount,
         (SELECT COUNT(DISTINCT supplier_id) FROM bids b WHERE b.rfq_id = r.id) AS supplierCount,
         (SELECT COUNT(*) FROM auction_events e WHERE e.rfq_id = r.id AND e.type = 'EXTENDED') AS extensionCount,
         l1.total_charges AS lowestTotal, l1.supplier AS lowestSupplier
       FROM rfqs r
       LEFT JOIN (
         SELECT b.rfq_id, b.total_charges, s.name AS supplier,
           ROW_NUMBER() OVER (PARTITION BY b.rfq_id ORDER BY b.total_charges, b.submitted_at, b.id) AS n
         FROM bids b JOIN suppliers s ON s.id = b.supplier_id
       ) l1 ON l1.rfq_id = r.id AND l1.n = 1
       ORDER BY r.id DESC`,
    )
    .all() as unknown as (RfqRow & {
    bidCount: number;
    supplierCount: number;
    extensionCount: number;
    lowestTotal: number | null;
    lowestSupplier: string | null;
  })[];

  return {
    serverTime: iso(now),
    rfqs: rows.map((r) => ({
      ...rfqView(r, now),
      bidCount: r.bidCount,
      supplierCount: r.supplierCount,
      extensionCount: r.extensionCount,
      lowestBid: r.lowestTotal === null ? null : { total: major(r.lowestTotal), supplierName: r.lowestSupplier },
    })),
  };
}

export function getRfqDetails(db: Db, id: number, now: number) {
  const rfq = loadRfq(db, id);
  const bids = loadBids(db, id);
  const revisions = new Map<number, number>();
  for (const b of bids) revisions.set(b.supplierId, (revisions.get(b.supplierId) ?? 0) + 1);

  const events = db
    .prepare(
      `SELECT id, type, bid_id AS bidId, message, reason, old_close_at AS oldCloseAt,
         new_close_at AS newCloseAt, created_at AS createdAt
       FROM auction_events WHERE rfq_id = ? ORDER BY created_at, id`,
    )
    .all(id) as unknown as {
    id: number;
    type: string;
    bidId: number | null;
    message: string;
    reason: string | null;
    oldCloseAt: number | null;
    newCloseAt: number | null;
    createdAt: number;
  }[];

  return {
    serverTime: iso(now),
    rfq: rfqView(rfq, now),
    ranking: rankSuppliers(bids).map(({ rank, bid }) => ({
      rank,
      label: `L${rank}`,
      bidCount: revisions.get(bid.supplierId) ?? 1,
      ...bidView(bid),
    })),
    bids: bids.map(bidView),
    events: events.map((e) => ({
      ...e,
      oldCloseAt: e.oldCloseAt === null ? null : iso(e.oldCloseAt),
      newCloseAt: e.newCloseAt === null ? null : iso(e.newCloseAt),
      createdAt: iso(e.createdAt),
    })),
  };
}

function rfqView(r: RfqRow, now: number) {
  return {
    id: r.id,
    reference: r.reference,
    name: r.name,
    pickupDate: r.pickupDate,
    status: auctionStatus(r, now),
    bidStartAt: iso(r.bidStartAt),
    bidCloseAt: iso(r.bidCloseAt),
    currentCloseAt: iso(r.currentCloseAt),
    forcedCloseAt: iso(r.forcedCloseAt),
    config: {
      triggerWindowMinutes: r.triggerWindowMin,
      extensionMinutes: r.extensionMin,
      triggerType: r.triggerType,
    },
  };
}

function bidView(b: BidRow) {
  return {
    id: b.id,
    supplierId: b.supplierId,
    carrierName: b.supplierName,
    freightCharges: major(b.freightCharges),
    originCharges: major(b.originCharges),
    destinationCharges: major(b.destinationCharges),
    totalCharges: major(b.totalCharges),
    transitDays: b.transitDays,
    quoteValidUntil: b.quoteValidUntil,
    submittedAt: iso(b.submittedAt),
  };
}

export const major = (minor: number) => minor / 100;
export const iso = (ms: number) => new Date(ms).toISOString();

export function parseId(raw: string) {
  const id = Number(raw);
  if (!Number.isInteger(id) || id < 1) throw new HttpError(404, 'RFQ not found');
  return id;
}
