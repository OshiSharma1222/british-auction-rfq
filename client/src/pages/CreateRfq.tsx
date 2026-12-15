import { useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router';
import { api, ApiError, serverNow, type TriggerType } from '../api';
import { Field } from '../components/Field';
import { fmtDateTime, TRIGGER_LABEL } from '../format';

const MIN = 60_000;

// <input type="datetime-local"> works in local time without a zone
function toLocalInput(ms: number) {
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function toLocalDate(ms: number) {
  return toLocalInput(ms).slice(0, 10);
}

function initialForm() {
  // Start now (to the minute), so a new RFQ opens straight away
  const start = Math.floor(serverNow() / MIN) * MIN;
  return {
    reference: '',
    name: '',
    pickupDate: toLocalDate(start + 7 * 24 * 60 * MIN),
    bidStartAt: toLocalInput(start),
    bidCloseAt: toLocalInput(start + 30 * MIN),
    forcedCloseAt: toLocalInput(start + 45 * MIN),
    triggerWindowMinutes: '10',
    extensionMinutes: '5',
    triggerType: 'BID_RECEIVED' as TriggerType,
  };
}

type Form = ReturnType<typeof initialForm>;

const parseLocal = (value: string) => (value ? new Date(value).getTime() : NaN);

// Same rules as the server, checked as you type. The server checks again.
function check(f: Form): Record<string, string> {
  const errors: Record<string, string> = {};
  const start = parseLocal(f.bidStartAt);
  const close = parseLocal(f.bidCloseAt);
  const forced = parseLocal(f.forcedCloseAt);
  if (!Number.isNaN(start) && !Number.isNaN(close) && close <= start) {
    errors.bidCloseAt = 'Bid close must be later than bid start';
  }
  if (!Number.isNaN(close) && !Number.isNaN(forced) && forced <= close) {
    errors.forcedCloseAt = 'Forced close must be later than bid close';
  }
  return errors;
}

export function CreateRfq() {
  const navigate = useNavigate();
  const [form, setForm] = useState(initialForm);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const liveErrors = check(form);
  const errors = { ...serverErrors, ...liveErrors };

  const set = (key: keyof Form) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [key]: e.target.value }));
    setServerErrors(({ [key]: _, ...rest }) => rest);
  };

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (Object.keys(liveErrors).length > 0) return;
    setSaving(true);
    setError(null);
    try {
      const toIso = (v: string) => (v ? new Date(v).toISOString() : '');
      const created = await api.createRfq({
        reference: form.reference,
        name: form.name,
        pickupDate: form.pickupDate,
        bidStartAt: toIso(form.bidStartAt),
        bidCloseAt: toIso(form.bidCloseAt),
        forcedCloseAt: toIso(form.forcedCloseAt),
        triggerWindowMinutes: Number(form.triggerWindowMinutes),
        extensionMinutes: Number(form.extensionMinutes),
        triggerType: form.triggerType,
      });
      navigate(`/rfqs/${created.rfq.id}`);
    } catch (err) {
      if (err instanceof ApiError) {
        setServerErrors(err.fields);
        setError(err.message);
      } else {
        setError('Something went wrong');
      }
      setSaving(false);
    }
  }

  const close = parseLocal(form.bidCloseAt);
  const forced = parseLocal(form.forcedCloseAt);
  const x = Number(form.triggerWindowMinutes);
  const y = Number(form.extensionMinutes);
  const summaryReady = !Number.isNaN(close) && !Number.isNaN(forced) && x > 0 && y > 0 && forced > close;

  return (
    <>
      <div className="page-head">
        <div>
          <Link to="/" className="small">
            ← All auctions
          </Link>
          <h1>New RFQ</h1>
        </div>
      </div>

      {error && <p className="alert alert-error">{error}</p>}

      <form onSubmit={submit} noValidate className="form-grid">
        <section className="card">
          <h2>RFQ</h2>
          <div className="fields fields-2">
            <Field label="RFQ ID" error={errors.reference}>
              <input value={form.reference} onChange={set('reference')} placeholder="RFQ-2410" maxLength={40} />
            </Field>
            <Field label="Pickup / service date" error={errors.pickupDate}>
              <input type="date" value={form.pickupDate} onChange={set('pickupDate')} />
            </Field>
          </div>
          <Field label="RFQ name" error={errors.name}>
            <input
              value={form.name}
              onChange={set('name')}
              placeholder="Nhava Sheva to Rotterdam, 2 x 40ft HC"
              maxLength={120}
            />
          </Field>
        </section>

        <section className="card">
          <h2>Bidding window</h2>
          <div className="fields fields-3">
            <Field label="Bid start" error={errors.bidStartAt}>
              <input type="datetime-local" value={form.bidStartAt} onChange={set('bidStartAt')} />
            </Field>
            <Field label="Bid close" error={errors.bidCloseAt}>
              <input type="datetime-local" value={form.bidCloseAt} onChange={set('bidCloseAt')} />
            </Field>
            <Field label="Forced bid close" error={errors.forcedCloseAt} hint="Hard stop, later than bid close">
              <input type="datetime-local" value={form.forcedCloseAt} onChange={set('forcedCloseAt')} />
            </Field>
          </div>
        </section>

        <section className="card">
          <h2>British Auction rules</h2>
          <div className="fields fields-2">
            <Field label="Trigger window (X minutes)" error={errors.triggerWindowMinutes}>
              <input
                type="number"
                min={1}
                max={1440}
                value={form.triggerWindowMinutes}
                onChange={set('triggerWindowMinutes')}
              />
            </Field>
            <Field label="Extension (Y minutes)" error={errors.extensionMinutes}>
              <input type="number" min={1} max={1440} value={form.extensionMinutes} onChange={set('extensionMinutes')} />
            </Field>
          </div>
          <fieldset className="choices">
            <legend className="field-label">Extend when</legend>
            {(Object.keys(TRIGGER_LABEL) as TriggerType[]).map((t) => (
              <label key={t} className="choice">
                <input
                  type="radio"
                  name="triggerType"
                  value={t}
                  checked={form.triggerType === t}
                  onChange={set('triggerType')}
                />
                {TRIGGER_LABEL[t].replace('X minutes', `${x > 0 ? x : 'X'} minutes`)}
              </label>
            ))}
            {errors.triggerType && <span className="field-msg">{errors.triggerType}</span>}
          </fieldset>

          {summaryReady && (
            <p className="summary">
              Bidding closes at <strong>{fmtDateTime(new Date(close).toISOString())}</strong>. Qualifying activity
              from {fmtDateTime(new Date(close - x * MIN).toISOString())} pushes the close back by {y} min each time,
              and bidding stops at <strong>{fmtDateTime(new Date(forced).toISOString())}</strong> whatever happens.
            </p>
          )}
        </section>

        <div className="form-actions">
          <Link to="/" className="button button-secondary">
            Cancel
          </Link>
          <button className="button" disabled={saving}>
            {saving ? 'Creating…' : 'Create RFQ'}
          </button>
        </div>
      </form>
    </>
  );
}
