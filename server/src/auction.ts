// Auction rules as pure functions: no database, no clock. Times are epoch ms.

export const TRIGGER_TYPES = ['BID_RECEIVED', 'ANY_RANK_CHANGE', 'L1_CHANGE'] as const;
export type TriggerType = (typeof TRIGGER_TYPES)[number];

export type AuctionStatus = 'SCHEDULED' | 'ACTIVE' | 'CLOSED' | 'FORCE_CLOSED';

export interface AuctionTimes {
  bidStartAt: number;
  currentCloseAt: number;
  forcedCloseAt: number;
}

export function auctionStatus(times: AuctionTimes, now: number): AuctionStatus {
  if (now < times.bidStartAt) return 'SCHEDULED';
  if (now < times.currentCloseAt) return 'ACTIVE';
  return times.currentCloseAt >= times.forcedCloseAt ? 'FORCE_CLOSED' : 'CLOSED';
}

export interface BidForRanking {
  id: number;
  supplierId: number;
  totalCharges: number;
  submittedAt: number;
}

export interface RankedBid<B extends BidForRanking> {
  rank: number; // 1 = L1
  bid: B;
}

// Each supplier's latest bid counts. Lowest total first, and a tie goes to whoever got there first.
export function rankSuppliers<B extends BidForRanking>(bids: readonly B[]): RankedBid<B>[] {
  const latest = new Map<number, B>();
  for (const bid of bids) {
    const seen = latest.get(bid.supplierId);
    if (!seen || isLater(bid, seen)) latest.set(bid.supplierId, bid);
  }
  return [...latest.values()]
    .sort((a, b) => a.totalCharges - b.totalCharges || a.submittedAt - b.submittedAt || a.id - b.id)
    .map((bid, i) => ({ rank: i + 1, bid }));
}

function isLater(a: BidForRanking, b: BidForRanking) {
  return a.submittedAt > b.submittedAt || (a.submittedAt === b.submittedAt && a.id > b.id);
}

export interface ExtensionInput {
  bidAt: number;
  currentCloseAt: number;
  forcedCloseAt: number;
  triggerWindowMin: number;
  extensionMin: number;
  triggerType: TriggerType;
  orderBefore: readonly number[]; // supplier ids, L1 first
  orderAfter: readonly number[];
}

export type ExtensionDecision =
  | { kind: 'NONE' }
  | { kind: 'EXTENDED'; reason: string; oldCloseAt: number; newCloseAt: number; capped: boolean }
  | { kind: 'BLOCKED'; reason: string };

const MINUTE = 60_000;

export function decideExtension(input: ExtensionInput): ExtensionDecision {
  const { bidAt, currentCloseAt, forcedCloseAt, triggerWindowMin, extensionMin } = input;

  const windowStart = currentCloseAt - triggerWindowMin * MINUTE;
  if (bidAt < windowStart || bidAt >= currentCloseAt) return { kind: 'NONE' };

  const reason = triggerReason(input);
  if (!reason) return { kind: 'NONE' };

  if (currentCloseAt >= forcedCloseAt) {
    return { kind: 'BLOCKED', reason: `${reason}, but the close time is already at the forced close` };
  }

  const wanted = currentCloseAt + extensionMin * MINUTE;
  const newCloseAt = Math.min(wanted, forcedCloseAt);
  return { kind: 'EXTENDED', reason, oldCloseAt: currentCloseAt, newCloseAt, capped: newCloseAt < wanted };
}

function triggerReason(input: ExtensionInput): string | null {
  const { triggerType, triggerWindowMin: x, orderBefore, orderAfter } = input;
  const inLast = `in the last ${x} min`;

  switch (triggerType) {
    case 'BID_RECEIVED':
      return `Bid received ${inLast}`;
    case 'ANY_RANK_CHANGE':
      return sameOrder(orderBefore, orderAfter) ? null : `Supplier ranking changed ${inLast}`;
    case 'L1_CHANGE':
      return orderBefore[0] === orderAfter[0] ? null : `New lowest bidder (L1) ${inLast}`;
  }
}

function sameOrder(a: readonly number[], b: readonly number[]) {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}
