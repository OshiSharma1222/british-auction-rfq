import { describe, expect, it } from 'vitest';
import { iso, testApp } from './helpers.js';

type T = ReturnType<typeof testApp>;

// Bid close at minute 60, forced close at minute 90, X = 10, Y = 5
async function createRfq(t: T, triggerType = 'BID_RECEIVED', overrides: Record<string, unknown> = {}) {
  const res = await t.api
    .post('/api/rfqs')
    .send({
      reference: `RFQ-${triggerType}`,
      name: 'Chennai to Hamburg, 1 x 20ft',
      pickupDate: '2026-12-20',
      bidStartAt: iso(t.at(0)),
      bidCloseAt: iso(t.at(60)),
      forcedCloseAt: iso(t.at(90)),
      triggerWindowMinutes: 10,
      extensionMinutes: 5,
      triggerType,
      ...overrides,
    })
    .expect(201);
  return res.body.rfq.id as number;
}

function bid(t: T, id: number, carrierName: string, freightCharges: number, extra: Record<string, unknown> = {}) {
  return t.api.post(`/api/rfqs/${id}/bids`).send({
    carrierName,
    freightCharges,
    originCharges: 100,
    destinationCharges: 50.5,
    transitDays: 24,
    quoteValidUntil: '2026-12-31',
    ...extra,
  });
}

describe('POST /api/rfqs/:id/bids', () => {
  it('accepts a bid, stores the total and ranks it', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(5);

    const res = await bid(t, id, 'Maersk', 1000).expect(201);
    expect(res.body.bid).toMatchObject({ rank: 1, label: 'L1' });
    expect(res.body.extension).toBeNull();
    expect(res.body.ranking).toEqual([
      expect.objectContaining({ label: 'L1', carrierName: 'Maersk', totalCharges: 1150.5, transitDays: 24 }),
    ]);
    expect(res.body.events.at(-1)).toMatchObject({
      type: 'BID_SUBMITTED',
      message: 'Maersk quoted 1,150.50, now L1',
    });
  });

  it('lets a supplier lower their quote but not raise or repeat it', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(5);
    await bid(t, id, 'Maersk', 1000).expect(201);

    const same = await bid(t, id, 'maersk', 1000).expect(400);
    expect(same.body.error).toBe('Your new quote must be lower than your previous one');
    expect(same.body.fields.freightCharges).toBe('Must total less than your last quote of 1,150.50');

    const lower = await bid(t, id, 'MAERSK', 900).expect(201);
    expect(lower.body.ranking).toHaveLength(1);
    expect(lower.body.ranking[0]).toMatchObject({ carrierName: 'Maersk', totalCharges: 1050.5, bidCount: 2 });
    expect(lower.body.bids).toHaveLength(2);
  });

  it('ranks suppliers by price, lowest first', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(1);
    await bid(t, id, 'Maersk', 1000).expect(201);
    t.set(2);
    await bid(t, id, 'MSC', 800).expect(201);
    t.set(3);
    const res = await bid(t, id, 'Hapag-Lloyd', 900).expect(201);

    expect(res.body.bid.label).toBe('L2');
    expect(res.body.ranking.map((r: { label: string; carrierName: string }) => `${r.label} ${r.carrierName}`)).toEqual([
      'L1 MSC',
      'L2 Hapag-Lloyd',
      'L3 Maersk',
    ]);

    const list = await t.api.get('/api/rfqs').expect(200);
    expect(list.body.rfqs[0].lowestBid).toEqual({ total: 950.5, supplierName: 'MSC' });
  });

  it('refuses bids before the start and after the close', async () => {
    const t = testApp();
    const id = await createRfq(t, 'BID_RECEIVED', { bidStartAt: iso(t.at(10)) });

    t.set(5);
    expect((await bid(t, id, 'Maersk', 1000).expect(409)).body.error).toBe('This auction has not started yet');
    t.set(60);
    expect((await bid(t, id, 'Maersk', 1000).expect(409)).body.error).toBe('This auction is closed');
  });

  it('checks the quote fields and that the quote lasts until pickup', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(5);

    const res = await bid(t, id, '', -1, { transitDays: 0, quoteValidUntil: '2026-12-19' }).expect(400);
    expect(res.body.fields).toEqual({
      carrierName: 'Carrier name is required',
      freightCharges: 'Freight charges must be zero or more',
      transitDays: 'Transit time must be a whole number from 1 to 365',
      quoteValidUntil: 'The quote must stay valid until the pickup date (2026-12-20)',
    });

    const decimals = await bid(t, id, 'Maersk', 10.005).expect(400);
    expect(decimals.body.fields.freightCharges).toBe('Freight charges can have at most two decimals');
  });

  it('answers 404 for an unknown RFQ', async () => {
    const t = testApp();
    await bid(t, 42, 'Maersk', 1000).expect(404);
  });
});

describe('extensions', () => {
  it('extends by Y when a bid lands in the last X minutes', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(55); // 5 minutes before the 60-minute close

    const res = await bid(t, id, 'Maersk', 1000).expect(201);
    expect(res.body.extension).toEqual({
      reason: 'Bid received in the last 10 min',
      oldCloseAt: iso(t.at(60)),
      newCloseAt: iso(t.at(65)),
      capped: false,
    });
    expect(res.body.rfq.currentCloseAt).toBe(iso(t.at(65)));
    expect(res.body.rfq.bidCloseAt).toBe(iso(t.at(60)));
    expect(res.body.events.at(-1)).toMatchObject({
      type: 'EXTENDED',
      message: 'Close time extended by 5 min',
      reason: 'Bid received in the last 10 min',
    });
  });

  it('does not extend for a bid before the window', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(49);
    const res = await bid(t, id, 'Maersk', 1000).expect(201);
    expect(res.body.extension).toBeNull();
  });

  it('measures the window from the extended close time', async () => {
    const t = testApp();
    const id = await createRfq(t);
    t.set(55);
    await bid(t, id, 'Maersk', 1000).expect(201); // close moves to 65

    t.set(62); // past the original close, inside the new window
    const res = await bid(t, id, 'MSC', 900).expect(201);
    expect(res.body.rfq.currentCloseAt).toBe(iso(t.at(70)));
    expect(res.body.rfq.status).toBe('ACTIVE');
  });

  it('stops at the forced close and then force closes', async () => {
    const t = testApp();
    const id = await createRfq(t, 'BID_RECEIVED', { forcedCloseAt: iso(t.at(68)) });

    t.set(55);
    await bid(t, id, 'Maersk', 1000).expect(201); // 60 -> 65
    t.set(64);
    const capped = await bid(t, id, 'MSC', 900).expect(201); // 65 -> 68, not 70
    expect(capped.body.extension).toMatchObject({ newCloseAt: iso(t.at(68)), capped: true });
    expect(capped.body.events.at(-1).message).toBe('Close time extended by 3 min, stopped at the forced close');

    t.set(67);
    const blocked = await bid(t, id, 'Maersk', 800).expect(201);
    expect(blocked.body.extension).toBeNull();
    expect(blocked.body.rfq.currentCloseAt).toBe(iso(t.at(68)));
    expect(blocked.body.events.at(-1)).toMatchObject({ type: 'EXTENSION_BLOCKED' });

    t.set(68);
    await bid(t, id, 'MSC', 700).expect(409);
    const list = await t.api.get('/api/rfqs').expect(200);
    expect(list.body.rfqs[0]).toMatchObject({ status: 'FORCE_CLOSED', extensionCount: 2 });
  });

  it('on any rank change, ignores a supplier lowering a quote without overtaking', async () => {
    const t = testApp();
    const id = await createRfq(t, 'ANY_RANK_CHANGE');
    t.set(10);
    await bid(t, id, 'Maersk', 800).expect(201);
    await bid(t, id, 'MSC', 1000).expect(201);

    t.set(55);
    const noChange = await bid(t, id, 'MSC', 950).expect(201); // still L2
    expect(noChange.body.extension).toBeNull();

    const overtakes = await bid(t, id, 'MSC', 700).expect(201); // MSC takes L1
    expect(overtakes.body.extension).toMatchObject({ reason: 'Supplier ranking changed in the last 10 min' });
  });

  it('on L1 change, ignores changes further down the ranking', async () => {
    const t = testApp();
    const id = await createRfq(t, 'L1_CHANGE');
    t.set(10);
    await bid(t, id, 'Maersk', 500).expect(201);
    await bid(t, id, 'MSC', 1000).expect(201);
    await bid(t, id, 'CMA CGM', 900).expect(201);

    t.set(55);
    const belowL1 = await bid(t, id, 'MSC', 800).expect(201); // MSC overtakes CMA CGM for L2
    expect(belowL1.body.extension).toBeNull();

    t.set(59);
    const newL1 = await bid(t, id, 'CMA CGM', 400).expect(201);
    expect(newL1.body.extension).toMatchObject({
      reason: 'New lowest bidder (L1) in the last 10 min',
      newCloseAt: iso(t.at(65)),
    });
  });
});
