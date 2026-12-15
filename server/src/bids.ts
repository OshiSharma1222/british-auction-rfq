import { auctionStatus, decideExtension, rankSuppliers } from './auction.js';
import { inTransaction, type Db } from './db.js';
import { HttpError } from './errors.js';
import { getRfqDetails, iso, loadBids, loadRfq, major, type BidRow } from './rfqs.js';
import { asBody, Checker } from './validation.js';

const STATUS_WORDS = { SCHEDULED: 'has not started yet', CLOSED: 'is closed', FORCE_CLOSED: 'is force closed' };

export function submitBid(db: Db, rfqId: number, rawBody: unknown, now: number) {
  const c = new Checker(asBody(rawBody));
  const carrierName = c.text('carrierName', 'Carrier name', 80);
  const freight = c.money('freightCharges', 'Freight charges');
  const origin = c.money('originCharges', 'Origin charges');
  const destination = c.money('destinationCharges', 'Destination charges');
  const transitDays = c.wholeNumber('transitDays', 'Transit time', 1, 365);
  const quoteValidUntil = c.date('quoteValidUntil', 'Quote validity');
  const total = freight + origin + destination;
  if (c.ok('freightCharges') && c.ok('originCharges') && c.ok('destinationCharges') && total === 0) {
    c.fail('freightCharges', 'The quote must total more than zero');
  }

  const outcome = inTransaction(db, () => {
    const rfq = loadRfq(db, rfqId);
    const status = auctionStatus(rfq, now);
    if (status !== 'ACTIVE') throw new HttpError(409, `This auction ${STATUS_WORDS[status]}`);

    if (c.ok('quoteValidUntil') && quoteValidUntil < rfq.pickupDate) {
      c.fail('quoteValidUntil', `The quote must stay valid until the pickup date (${rfq.pickupDate})`);
    }
    c.throwIfAny();

    const bids = loadBids(db, rfqId);
    const supplierId = findOrCreateSupplier(db, carrierName, now);
    const previous = latestBidOf(bids, supplierId);
    if (previous && total >= previous.totalCharges) {
      throw new HttpError(400, 'Your new quote must be lower than your previous one', {
        freightCharges: `Must total less than your last quote of ${money(previous.totalCharges)}`,
      });
    }

    const orderBefore = rankSuppliers(bids).map((r) => r.bid.supplierId);

    const { lastInsertRowid } = db
      .prepare(
        `INSERT INTO bids (rfq_id, supplier_id, freight_charges, origin_charges, destination_charges,
           total_charges, transit_days, quote_valid_until, submitted_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(rfqId, supplierId, freight, origin, destination, total, transitDays, quoteValidUntil, now);
    const bidId = Number(lastInsertRowid);

    const after = rankSuppliers(loadBids(db, rfqId));
    const orderAfter = after.map((r) => r.bid.supplierId);
    const rank = after.findIndex((r) => r.bid.supplierId === supplierId) + 1;
    const supplierName = after[rank - 1]?.bid.supplierName ?? carrierName;

    const verb = previous ? 'revised their quote to' : 'quoted';
    logEvent(db, rfqId, 'BID_SUBMITTED', now, {
      bidId,
      message: `${supplierName} ${verb} ${money(total)}, now L${rank}`,
    });

    const decision = decideExtension({
      bidAt: now,
      currentCloseAt: rfq.currentCloseAt,
      forcedCloseAt: rfq.forcedCloseAt,
      triggerWindowMin: rfq.triggerWindowMin,
      extensionMin: rfq.extensionMin,
      triggerType: rfq.triggerType,
      orderBefore,
      orderAfter,
    });

    if (decision.kind === 'EXTENDED') {
      db.prepare('UPDATE rfqs SET current_close_at = ? WHERE id = ?').run(decision.newCloseAt, rfqId);
      const minutes = Math.round((decision.newCloseAt - decision.oldCloseAt) / 60_000);
      const capNote = decision.capped ? ', stopped at the forced close' : '';
      logEvent(db, rfqId, 'EXTENDED', now, {
        bidId,
        message: `Close time extended by ${minutes} min${capNote}`,
        reason: decision.reason,
        oldCloseAt: decision.oldCloseAt,
        newCloseAt: decision.newCloseAt,
      });
    } else if (decision.kind === 'BLOCKED') {
      logEvent(db, rfqId, 'EXTENSION_BLOCKED', now, {
        bidId,
        message: 'No extension, the forced close has been reached',
        reason: decision.reason,
      });
    }

    return { bidId, rank, decision };
  });

  return {
    bid: { id: outcome.bidId, rank: outcome.rank, label: `L${outcome.rank}` },
    extension:
      outcome.decision.kind === 'EXTENDED'
        ? {
            reason: outcome.decision.reason,
            oldCloseAt: iso(outcome.decision.oldCloseAt),
            newCloseAt: iso(outcome.decision.newCloseAt),
            capped: outcome.decision.capped,
          }
        : null,
    ...getRfqDetails(db, rfqId, now),
  };
}

function findOrCreateSupplier(db: Db, name: string, now: number): number {
  const found = db.prepare('SELECT id FROM suppliers WHERE name = ?').get(name) as { id: number } | undefined;
  if (found) return found.id;
  return Number(db.prepare('INSERT INTO suppliers (name, created_at) VALUES (?, ?)').run(name, now).lastInsertRowid);
}

function latestBidOf(bids: BidRow[], supplierId: number): BidRow | undefined {
  let latest: BidRow | undefined;
  for (const b of bids) {
    if (b.supplierId !== supplierId) continue;
    if (!latest || b.submittedAt > latest.submittedAt || (b.submittedAt === latest.submittedAt && b.id > latest.id)) {
      latest = b;
    }
  }
  return latest;
}

function logEvent(
  db: Db,
  rfqId: number,
  type: 'BID_SUBMITTED' | 'EXTENDED' | 'EXTENSION_BLOCKED',
  now: number,
  e: { bidId: number; message: string; reason?: string; oldCloseAt?: number; newCloseAt?: number },
) {
  db.prepare(
    `INSERT INTO auction_events (rfq_id, type, bid_id, message, reason, old_close_at, new_close_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(rfqId, type, e.bidId, e.message, e.reason ?? null, e.oldCloseAt ?? null, e.newCloseAt ?? null, now);
}

const amount = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const money = (minor: number) => amount.format(major(minor));
