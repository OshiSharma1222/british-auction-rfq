import { useCallback } from 'react';
import { Link, useParams } from 'react-router';
import { api, type AuctionEvent, type Bid, type RankedBid, type Rfq } from '../api';
import { BidForm } from '../components/BidForm';
import { Countdown } from '../components/Countdown';
import { LiveDot } from '../components/LiveDot';
import { StatusBadge } from '../components/StatusBadge';
import { fmtDate, fmtDateTime, fmtMoney, fmtTime, TRIGGER_LABEL } from '../format';
import { useLiveData } from '../live';

export function AuctionDetails() {
  const id = Number(useParams().id);
  const load = useCallback(() => api.getRfq(id), [id]);
  const { data, error, connected, setData } = useLiveData(load, {
    matches: (changed) => changed === id,
    deadlines: (d) => [d.rfq.bidStartAt, d.rfq.currentCloseAt],
  });

  if (!data) {
    return (
      <>
        <BackLink />
        {error ? <p className="alert alert-error">{error}</p> : <p className="muted">Loading…</p>}
      </>
    );
  }

  const { rfq, ranking, bids, events } = data;

  return (
    <>
      <div className="page-head">
        <div>
          <BackLink />
          <h1>
            {rfq.reference} <StatusBadge status={rfq.status} />
          </h1>
          <p className="muted">
            {rfq.name} · pickup {fmtDate(rfq.pickupDate)}
            <LiveDot connected={connected} />
          </p>
        </div>
        <ClosingIn rfq={rfq} />
      </div>

      {error && <p className="alert alert-error">{error}</p>}

      <div className="details-grid">
        <div className="details-main">
          {rfq.status === 'ACTIVE' && <BidForm key={rfq.id} details={data} onSubmitted={setData} />}
          <section className="card table-wrap">
            <h2 className="card-title">Supplier ranking</h2>
            <RankingTable ranking={ranking} />
          </section>

          <section className="card table-wrap">
            <h2 className="card-title">
              All bids by price <span className="muted small">({bids.length})</span>
            </h2>
            <AllBids bids={bids} />
          </section>
        </div>

        <aside className="details-side">
          <Timing rfq={rfq} />
          <section className="card">
            <h2>Activity log</h2>
            <ActivityLog events={events} />
          </section>
        </aside>
      </div>
    </>
  );
}

function BackLink() {
  return (
    <Link to="/" className="small">
      ← All auctions
    </Link>
  );
}

function ClosingIn({ rfq }: { rfq: Rfq }) {
  if (rfq.status === 'SCHEDULED') {
    return (
      <div className="closing">
        <span className="muted small">Opens in</span>
        <Countdown until={rfq.bidStartAt} />
      </div>
    );
  }
  if (rfq.status !== 'ACTIVE') {
    return (
      <div className="closing">
        <span className="muted small">{rfq.status === 'FORCE_CLOSED' ? 'Force closed at' : 'Closed at'}</span>
        <span className="strong">{fmtTime(rfq.currentCloseAt)}</span>
      </div>
    );
  }
  return (
    <div className="closing">
      <span className="muted small">Closes in</span>
      <Countdown until={rfq.currentCloseAt} urgentMs={rfq.config.triggerWindowMinutes * 60_000} done="Closing…" />
    </div>
  );
}

function RankingTable({ ranking }: { ranking: RankedBid[] }) {
  if (ranking.length === 0) return <p className="muted pad">No bids yet.</p>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Rank</th>
          <th>Carrier</th>
          <th className="num">Freight</th>
          <th className="num">Origin</th>
          <th className="num">Destination</th>
          <th className="num">Total</th>
          <th className="num">Transit</th>
          <th>Valid until</th>
          <th>Last bid</th>
        </tr>
      </thead>
      <tbody>
        {ranking.map((r) => (
          <tr key={r.supplierId} className={r.rank === 1 ? 'row-l1' : undefined}>
            <td>
              <span className={`rank${r.rank === 1 ? ' rank-l1' : ''}`}>{r.label}</span>
            </td>
            <td className="strong nowrap">{r.carrierName}</td>
            <td className="num">{fmtMoney(r.freightCharges)}</td>
            <td className="num">{fmtMoney(r.originCharges)}</td>
            <td className="num">{fmtMoney(r.destinationCharges)}</td>
            <td className="num strong">{fmtMoney(r.totalCharges)}</td>
            <td className="num">{r.transitDays} d</td>
            <td className="nowrap">{fmtDate(r.quoteValidUntil)}</td>
            <td>
              {fmtTime(r.submittedAt)}
              {r.bidCount > 1 && <div className="muted small">{r.bidCount} bids</div>}
            </td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function AllBids({ bids }: { bids: Bid[] }) {
  if (bids.length === 0) return <p className="muted pad">No bids yet.</p>;
  return (
    <table className="table">
      <thead>
        <tr>
          <th>Carrier</th>
          <th className="num">Freight</th>
          <th className="num">Origin</th>
          <th className="num">Destination</th>
          <th className="num">Total</th>
          <th className="num">Transit</th>
          <th>Valid until</th>
          <th>Submitted</th>
        </tr>
      </thead>
      <tbody>
        {bids.map((b) => (
          <tr key={b.id}>
            <td className="nowrap">{b.carrierName}</td>
            <td className="num">{fmtMoney(b.freightCharges)}</td>
            <td className="num">{fmtMoney(b.originCharges)}</td>
            <td className="num">{fmtMoney(b.destinationCharges)}</td>
            <td className="num strong">{fmtMoney(b.totalCharges)}</td>
            <td className="num">{b.transitDays} d</td>
            <td className="nowrap">{fmtDate(b.quoteValidUntil)}</td>
            <td>{fmtTime(b.submittedAt)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function Timing({ rfq }: { rfq: Rfq }) {
  const { triggerWindowMinutes: x, extensionMinutes: y, triggerType } = rfq.config;
  const extendedBy = Math.round((Date.parse(rfq.currentCloseAt) - Date.parse(rfq.bidCloseAt)) / 60_000);
  return (
    <section className="card">
      <h2>Timing and rules</h2>
      <dl className="facts">
        <dt>Bid start</dt>
        <dd>{fmtDateTime(rfq.bidStartAt)}</dd>
        <dt>Bid close (set)</dt>
        <dd>{fmtDateTime(rfq.bidCloseAt)}</dd>
        <dt>Current close</dt>
        <dd>
          {fmtDateTime(rfq.currentCloseAt)}
          {extendedBy > 0 && <div className="muted small">+{extendedBy} min from extensions</div>}
        </dd>
        <dt>Forced close</dt>
        <dd>{fmtDateTime(rfq.forcedCloseAt)}</dd>
        <dt>Trigger window (X)</dt>
        <dd>{x} min</dd>
        <dt>Extension (Y)</dt>
        <dd>{y} min</dd>
        <dt>Extends on</dt>
        <dd>{TRIGGER_LABEL[triggerType].replace('X minutes', `${x} min`)}</dd>
      </dl>
    </section>
  );
}

function ActivityLog({ events }: { events: AuctionEvent[] }) {
  return (
    <ol className="log">
      {[...events].reverse().map((e) => (
        <li key={e.id} className={`log-item log-${e.type.toLowerCase()}`}>
          <span className="log-time">{fmtTime(e.createdAt)}</span>
          <div>
            <div>{e.message}</div>
            {e.reason && <div className="small">Reason: {e.reason}</div>}
            {e.oldCloseAt && e.newCloseAt && (
              <div className="small muted">
                Close {fmtTime(e.oldCloseAt)} → {fmtTime(e.newCloseAt)}
              </div>
            )}
          </div>
        </li>
      ))}
    </ol>
  );
}
