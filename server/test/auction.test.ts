import { describe, expect, it } from 'vitest';
import { auctionStatus, decideExtension, rankSuppliers, type ExtensionInput } from '../src/auction.js';

const MIN = 60_000;
const at = (hhmm: string) => {
  const [h, m] = hhmm.split(':').map(Number);
  return Date.UTC(2026, 11, 15, h, m);
};

describe('auctionStatus', () => {
  const times = { bidStartAt: at('17:00'), currentCloseAt: at('18:00'), forcedCloseAt: at('18:30') };

  it('is scheduled before the start', () => {
    expect(auctionStatus(times, at('16:59'))).toBe('SCHEDULED');
  });

  it('is active from the start until the close', () => {
    expect(auctionStatus(times, at('17:00'))).toBe('ACTIVE');
    expect(auctionStatus(times, at('18:00') - 1)).toBe('ACTIVE');
  });

  it('is closed at the close time when that is before the forced close', () => {
    expect(auctionStatus(times, at('18:00'))).toBe('CLOSED');
  });

  it('is force closed once extensions reached the forced close', () => {
    const extended = { ...times, currentCloseAt: at('18:30') };
    expect(auctionStatus(extended, at('18:29'))).toBe('ACTIVE');
    expect(auctionStatus(extended, at('18:30'))).toBe('FORCE_CLOSED');
  });
});

describe('rankSuppliers', () => {
  const bid = (id: number, supplierId: number, totalCharges: number, submittedAt: number) => ({
    id,
    supplierId,
    totalCharges,
    submittedAt,
  });

  it('ranks each supplier by their latest bid, lowest first', () => {
    const ranked = rankSuppliers([
      bid(1, 10, 900, 1),
      bid(2, 20, 800, 2),
      bid(3, 10, 700, 3), // supplier 10 revises below 20
    ]);
    expect(ranked.map((r) => [r.rank, r.bid.supplierId, r.bid.totalCharges])).toEqual([
      [1, 10, 700],
      [2, 20, 800],
    ]);
  });

  it('breaks a tie in favour of the earlier bid', () => {
    const ranked = rankSuppliers([bid(1, 10, 500, 5), bid(2, 20, 500, 4)]);
    expect(ranked.map((r) => r.bid.supplierId)).toEqual([20, 10]);
  });

  it('returns nothing for no bids', () => {
    expect(rankSuppliers([])).toEqual([]);
  });
});

describe('decideExtension', () => {
  // Close 18:00, forced 18:30, X = 10, Y = 5
  const base: ExtensionInput = {
    bidAt: at('17:55'),
    currentCloseAt: at('18:00'),
    forcedCloseAt: at('18:30'),
    triggerWindowMin: 10,
    extensionMin: 5,
    triggerType: 'BID_RECEIVED',
    orderBefore: [1, 2],
    orderAfter: [1, 2],
  };

  it('extends the close time by Y for a bid inside the window', () => {
    expect(decideExtension(base)).toEqual({
      kind: 'EXTENDED',
      reason: 'Bid received in the last 10 min',
      oldCloseAt: at('18:00'),
      newCloseAt: at('18:05'),
      capped: false,
    });
  });

  it('adds Y to the close time, not to the time of the bid', () => {
    const d = decideExtension({ ...base, bidAt: at('17:51') });
    expect(d).toMatchObject({ newCloseAt: at('18:05') });
  });

  it('counts the first minute of the window and ignores bids before it', () => {
    expect(decideExtension({ ...base, bidAt: at('17:50') }).kind).toBe('EXTENDED');
    expect(decideExtension({ ...base, bidAt: at('17:50') - 1 }).kind).toBe('NONE');
  });

  it('never extends past the forced close', () => {
    const d = decideExtension({ ...base, currentCloseAt: at('18:28'), bidAt: at('18:27') });
    expect(d).toMatchObject({ kind: 'EXTENDED', newCloseAt: at('18:30'), capped: true });
  });

  it('logs a blocked extension once the close is at the forced close', () => {
    const d = decideExtension({ ...base, currentCloseAt: at('18:30'), bidAt: at('18:29') });
    expect(d.kind).toBe('BLOCKED');
  });

  describe('any rank change', () => {
    const rank = { ...base, triggerType: 'ANY_RANK_CHANGE' as const };

    it('does not extend when the order stays the same', () => {
      expect(decideExtension(rank).kind).toBe('NONE');
    });

    it('extends when one supplier overtakes another', () => {
      const d = decideExtension({ ...rank, orderBefore: [1, 2, 3], orderAfter: [1, 3, 2] });
      expect(d).toMatchObject({ kind: 'EXTENDED', reason: 'Supplier ranking changed in the last 10 min' });
    });

    it('extends when a new supplier joins the ranking', () => {
      expect(decideExtension({ ...rank, orderAfter: [1, 2, 3] }).kind).toBe('EXTENDED');
    });
  });

  describe('L1 change', () => {
    const l1 = { ...base, triggerType: 'L1_CHANGE' as const };

    it('ignores changes below L1', () => {
      expect(decideExtension({ ...l1, orderBefore: [1, 2, 3], orderAfter: [1, 3, 2] }).kind).toBe('NONE');
    });

    it('extends when a new supplier takes L1', () => {
      const d = decideExtension({ ...l1, orderAfter: [2, 1] });
      expect(d).toMatchObject({ kind: 'EXTENDED', reason: 'New lowest bidder (L1) in the last 10 min' });
    });

    it('counts the first bid of the auction as an L1 change', () => {
      expect(decideExtension({ ...l1, orderBefore: [], orderAfter: [1] }).kind).toBe('EXTENDED');
    });
  });

  it('works in minutes for X and Y', () => {
    const d = decideExtension({ ...base, triggerWindowMin: 1, extensionMin: 2, bidAt: at('18:00') - MIN });
    expect(d).toMatchObject({ kind: 'EXTENDED', newCloseAt: at('18:02') });
  });
});
