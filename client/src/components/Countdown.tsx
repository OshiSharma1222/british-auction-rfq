import { fmtDuration } from '../format';
import { useNow } from '../live';

// Time left until `until`, red in the last `urgentMs`
export function Countdown({ until, urgentMs = 0, done = 'Ended' }: { until: string; urgentMs?: number; done?: string }) {
  const now = useNow();
  const left = Date.parse(until) - now;
  if (left <= 0) return <span className="countdown countdown-done">{done}</span>;
  return <span className={`countdown${left <= urgentMs ? ' countdown-urgent' : ''}`}>{fmtDuration(left)}</span>;
}
