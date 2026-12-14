// Types and calls for the server's REST API

export type TriggerType = 'BID_RECEIVED' | 'ANY_RANK_CHANGE' | 'L1_CHANGE';
export type AuctionStatus = 'SCHEDULED' | 'ACTIVE' | 'CLOSED' | 'FORCE_CLOSED';

export interface Rfq {
  id: number;
  reference: string;
  name: string;
  pickupDate: string;
  status: AuctionStatus;
  bidStartAt: string;
  bidCloseAt: string;
  currentCloseAt: string;
  forcedCloseAt: string;
  config: { triggerWindowMinutes: number; extensionMinutes: number; triggerType: TriggerType };
}

export interface RfqSummary extends Rfq {
  bidCount: number;
  supplierCount: number;
  extensionCount: number;
  lowestBid: { total: number; supplierName: string } | null;
}

export interface Bid {
  id: number;
  supplierId: number;
  carrierName: string;
  freightCharges: number;
  originCharges: number;
  destinationCharges: number;
  totalCharges: number;
  transitDays: number;
  quoteValidUntil: string;
  submittedAt: string;
}

export interface RankedBid extends Bid {
  rank: number;
  label: string;
  bidCount: number;
}

export interface AuctionEvent {
  id: number;
  type: 'RFQ_CREATED' | 'BID_SUBMITTED' | 'EXTENDED' | 'EXTENSION_BLOCKED';
  bidId: number | null;
  message: string;
  reason: string | null;
  oldCloseAt: string | null;
  newCloseAt: string | null;
  createdAt: string;
}

export interface RfqDetails {
  serverTime: string;
  rfq: Rfq;
  ranking: RankedBid[];
  bids: Bid[];
  events: AuctionEvent[];
}

export interface BidResult extends RfqDetails {
  bid: { id: number; rank: number; label: string };
  extension: { reason: string; oldCloseAt: string; newCloseAt: string; capped: boolean } | null;
}

export interface NewRfq {
  reference: string;
  name: string;
  pickupDate: string;
  bidStartAt: string;
  bidCloseAt: string;
  forcedCloseAt: string;
  triggerWindowMinutes: number;
  extensionMinutes: number;
  triggerType: TriggerType;
}

export interface NewBid {
  carrierName: string;
  freightCharges: number;
  originCharges: number;
  destinationCharges: number;
  transitDays: number;
  quoteValidUntil: string;
}

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly fields: Record<string, string> = {},
  ) {
    super(message);
  }
}

// How far the server's clock is ahead of this browser's, so countdowns follow the server
let clockOffset = 0;
export const serverNow = () => Date.now() + clockOffset;

async function call<T>(path: string, init?: RequestInit): Promise<T> {
  let res: Response;
  try {
    res = await fetch(path, { headers: { 'Content-Type': 'application/json' }, ...init });
  } catch {
    throw new ApiError('Cannot reach the server. Is it running?', 0);
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new ApiError(body.error ?? `Request failed (${res.status})`, res.status, body.fields);
  if (typeof body.serverTime === 'string') clockOffset = Date.parse(body.serverTime) - Date.now();
  return body as T;
}

export const api = {
  listRfqs: () => call<{ serverTime: string; rfqs: RfqSummary[] }>('/api/rfqs'),
  getRfq: (id: number) => call<RfqDetails>(`/api/rfqs/${id}`),
  createRfq: (rfq: NewRfq) => call<RfqDetails>('/api/rfqs', { method: 'POST', body: JSON.stringify(rfq) }),
  submitBid: (id: number, bid: NewBid) =>
    call<BidResult>(`/api/rfqs/${id}/bids`, { method: 'POST', body: JSON.stringify(bid) }),
};
