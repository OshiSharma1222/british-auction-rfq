import { useState, type FormEvent } from 'react';
import { api, ApiError, type BidResult, type RfqDetails } from '../api';
import { fmtMoney, fmtTime } from '../format';
import { Field } from './Field';

const CARRIER_KEY = 'british-auction.carrier';

function addDays(ymd: string, days: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

const toAmount = (v: string) => (v.trim() === '' ? NaN : Number(v));

export function BidForm({ details, onSubmitted }: { details: RfqDetails; onSubmitted: (r: BidResult) => void }) {
  const { rfq, ranking } = details;
  const [form, setForm] = useState({
    carrierName: localStorage.getItem(CARRIER_KEY) ?? '',
    freightCharges: '',
    originCharges: '',
    destinationCharges: '',
    transitDays: '',
    quoteValidUntil: addDays(rfq.pickupDate, 7),
  });
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState<{ kind: 'good' | 'warn' | 'error'; text: string } | null>(null);
  const [sending, setSending] = useState(false);

  const set = (key: keyof typeof form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setFieldErrors(({ [key]: _, ...rest }) => rest);
  };

  const parts = [form.freightCharges, form.originCharges, form.destinationCharges].map(toAmount);
  const total = parts.every((n) => !Number.isNaN(n)) ? parts.reduce((a, b) => a + b, 0) : null;

  const mine = ranking.find((r) => r.carrierName.toLowerCase() === form.carrierName.trim().toLowerCase());
  const l1 = ranking[0];

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSending(true);
    setMessage(null);
    try {
      const result = await api.submitBid(rfq.id, {
        carrierName: form.carrierName,
        freightCharges: toAmount(form.freightCharges),
        originCharges: toAmount(form.originCharges),
        destinationCharges: toAmount(form.destinationCharges),
        transitDays: Number(form.transitDays),
        quoteValidUntil: form.quoteValidUntil,
      });
      localStorage.setItem(CARRIER_KEY, form.carrierName.trim());
      setFieldErrors({});
      setForm((f) => ({ ...f, freightCharges: '', originCharges: '', destinationCharges: '' }));
      const ext = result.extension;
      setMessage(
        ext
          ? {
              kind: 'warn',
              text: `Quote accepted, you are ${result.bid.label}. ${ext.reason}, so the close moved from ${fmtTime(ext.oldCloseAt)} to ${fmtTime(ext.newCloseAt)}${ext.capped ? ' (the forced close)' : ''}.`,
            }
          : { kind: 'good', text: `Quote accepted, you are ${result.bid.label}.` },
      );
      onSubmitted(result);
    } catch (err) {
      if (err instanceof ApiError) {
        setFieldErrors(err.fields);
        setMessage({ kind: 'error', text: err.message });
      } else {
        setMessage({ kind: 'error', text: 'Something went wrong' });
      }
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card">
      <h2>Submit a quote</h2>
      {message && <p className={`alert alert-${message.kind}`}>{message.text}</p>}
      <form onSubmit={submit} noValidate>
        <div className="fields fields-3">
          <Field
            label="Carrier name"
            error={fieldErrors.carrierName}
            hint={mine ? `Your quote: ${fmtMoney(mine.totalCharges)} (${mine.label})` : 'Used to identify you'}
          >
            <input value={form.carrierName} onChange={set('carrierName')} placeholder="Maersk" maxLength={80} />
          </Field>
          <Field label="Transit time (days)" error={fieldErrors.transitDays}>
            <input type="number" min={1} max={365} value={form.transitDays} onChange={set('transitDays')} />
          </Field>
          <Field label="Quote valid until" error={fieldErrors.quoteValidUntil}>
            <input
              type="date"
              min={rfq.pickupDate}
              value={form.quoteValidUntil}
              onChange={set('quoteValidUntil')}
            />
          </Field>
        </div>
        <div className="fields fields-3">
          <Field label="Freight charges" error={fieldErrors.freightCharges}>
            <input type="number" min={0} step="0.01" value={form.freightCharges} onChange={set('freightCharges')} />
          </Field>
          <Field label="Origin charges" error={fieldErrors.originCharges}>
            <input type="number" min={0} step="0.01" value={form.originCharges} onChange={set('originCharges')} />
          </Field>
          <Field label="Destination charges" error={fieldErrors.destinationCharges}>
            <input
              type="number"
              min={0}
              step="0.01"
              value={form.destinationCharges}
              onChange={set('destinationCharges')}
            />
          </Field>
        </div>
        <div className="bid-footer">
          <div className="small">
            Total <span className="strong">{total === null ? '–' : fmtMoney(total)}</span>
            {l1 && (
              <span className="muted">
                {' '}
                · L1 now {fmtMoney(l1.totalCharges)} ({l1.carrierName})
              </span>
            )}
          </div>
          <button className="button" disabled={sending}>
            {sending ? 'Submitting…' : mine ? 'Lower my quote' : 'Submit quote'}
          </button>
        </div>
      </form>
    </section>
  );
}
