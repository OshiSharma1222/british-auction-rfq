import type { AuctionStatus, TriggerType } from './api';

const dateTime = new Intl.DateTimeFormat('en-GB', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
const time = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', second: '2-digit' });
const date = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const amount = new Intl.NumberFormat('en-GB', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtDateTime = (isoString: string) => dateTime.format(new Date(isoString));
export const fmtTime = (isoString: string) => time.format(new Date(isoString));
export const fmtDate = (ymd: string) => date.format(new Date(`${ymd}T00:00:00Z`));
export const fmtMoney = (n: number) => amount.format(n);

export function fmtDuration(ms: number) {
  if (ms <= 0) return '0s';
  const s = Math.floor(ms / 1000);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const rest = s % 60;
  if (h > 0) return `${h}h ${m}m`;
  if (m > 0) return `${m}m ${String(rest).padStart(2, '0')}s`;
  return `${rest}s`;
}

export const STATUS_LABEL: Record<AuctionStatus, string> = {
  SCHEDULED: 'Scheduled',
  ACTIVE: 'Active',
  CLOSED: 'Closed',
  FORCE_CLOSED: 'Force Closed',
};

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  BID_RECEIVED: 'Bid received in the last X minutes',
  ANY_RANK_CHANGE: 'Any supplier rank change in the last X minutes',
  L1_CHANGE: 'Lowest bidder (L1) change in the last X minutes',
};
