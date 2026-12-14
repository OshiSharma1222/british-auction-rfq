import { Link, useNavigate } from 'react-router';
import { api, type RfqSummary } from '../api';
import { Countdown } from '../components/Countdown';
import { StatusBadge } from '../components/StatusBadge';
import { fmtDateTime, fmtMoney } from '../format';
import { useLiveData } from '../live';

const ORDER = { ACTIVE: 0, SCHEDULED: 1, CLOSED: 2, FORCE_CLOSED: 2 };

export function AuctionList() {
  const navigate = useNavigate();
  const { data, error, connected } = useLiveData(api.listRfqs, {
    matches: () => true,
    deadlines: (d) => d.rfqs.flatMap((r) => [r.bidStartAt, r.currentCloseAt]),
  });

  const rfqs = [...(data?.rfqs ?? [])].sort((a, b) => ORDER[a.status] - ORDER[b.status]);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>British Auctions</h1>
          <p className="muted">
            {data ? `${rfqs.length} RFQ${rfqs.length === 1 ? '' : 's'}` : 'Loading…'}
            <LiveDot connected={connected} />
          </p>
        </div>
        <Link to="/rfqs/new" className="button">
          New RFQ
        </Link>
      </div>

      {error && <p className="alert alert-error">{error}</p>}

      {data && rfqs.length === 0 && (
        <div className="card empty">
          <p>No auctions yet.</p>
          <Link to="/rfqs/new">Create the first RFQ</Link> or run <code>npm run seed</code> in <code>server</code>.
        </div>
      )}

      {rfqs.length > 0 && (
        <div className="card table-wrap">
          <table className="table table-clickable">
            <thead>
              <tr>
                <th>RFQ</th>
                <th className="num">Current lowest bid</th>
                <th>Current bid close</th>
                <th>Forced close</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {rfqs.map((r) => (
                <tr key={r.id} onClick={() => navigate(`/rfqs/${r.id}`)}>
                  <td>
                    <Link to={`/rfqs/${r.id}`} className="strong" onClick={(e) => e.stopPropagation()}>
                      {r.reference}
                    </Link>
                    <div className="muted small">{r.name}</div>
                  </td>
                  <td className="num">
                    <LowestBid rfq={r} />
                  </td>
                  <td>
                    {fmtDateTime(r.currentCloseAt)}
                    <CloseNote rfq={r} />
                  </td>
                  <td>{fmtDateTime(r.forcedCloseAt)}</td>
                  <td>
                    <StatusBadge status={r.status} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

function LowestBid({ rfq }: { rfq: RfqSummary }) {
  if (!rfq.lowestBid) return <span className="muted">No bids</span>;
  return (
    <>
      <span className="strong">{fmtMoney(rfq.lowestBid.total)}</span>
      <div className="muted small">
        {rfq.lowestBid.supplierName} · {rfq.bidCount} bid{rfq.bidCount === 1 ? '' : 's'} from {rfq.supplierCount}
      </div>
    </>
  );
}

function CloseNote({ rfq }: { rfq: RfqSummary }) {
  const extended =
    rfq.extensionCount > 0 ? `extended ${rfq.extensionCount} time${rfq.extensionCount === 1 ? '' : 's'}` : null;
  if (rfq.status === 'ACTIVE') {
    return (
      <div className="small">
        <Countdown until={rfq.currentCloseAt} urgentMs={rfq.config.triggerWindowMinutes * 60_000} /> left
        {extended && <span className="muted"> · {extended}</span>}
      </div>
    );
  }
  if (rfq.status === 'SCHEDULED') {
    return (
      <div className="small muted">
        opens in <Countdown until={rfq.bidStartAt} />
      </div>
    );
  }
  return extended ? <div className="small muted">{extended}</div> : null;
}

export function LiveDot({ connected }: { connected: boolean }) {
  return (
    <span className={`live ${connected ? 'live-on' : ''}`} title={connected ? 'Live updates on' : 'Reconnecting…'}>
      {connected ? 'Live' : 'Offline'}
    </span>
  );
}
