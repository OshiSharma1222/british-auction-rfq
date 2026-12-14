import { describe, expect, it } from 'vitest';
import { iso, testApp } from './helpers.js';

function rfqBody(t: ReturnType<typeof testApp>, overrides: Record<string, unknown> = {}) {
  return {
    reference: 'RFQ-1001',
    name: 'Mumbai to Rotterdam, 2 x 40ft',
    pickupDate: '2026-12-20',
    bidStartAt: iso(t.at(0)),
    bidCloseAt: iso(t.at(60)),
    forcedCloseAt: iso(t.at(90)),
    triggerWindowMinutes: 10,
    extensionMinutes: 5,
    triggerType: 'BID_RECEIVED',
    ...overrides,
  };
}

describe('POST /api/rfqs', () => {
  it('creates an active RFQ whose current close starts at the bid close', async () => {
    const t = testApp();
    const res = await t.api.post('/api/rfqs').send(rfqBody(t)).expect(201);

    expect(res.body.rfq).toMatchObject({
      reference: 'RFQ-1001',
      status: 'ACTIVE',
      bidCloseAt: iso(t.at(60)),
      currentCloseAt: iso(t.at(60)),
      forcedCloseAt: iso(t.at(90)),
      config: { triggerWindowMinutes: 10, extensionMinutes: 5, triggerType: 'BID_RECEIVED' },
    });
    expect(res.body.events).toEqual([expect.objectContaining({ type: 'RFQ_CREATED' })]);
  });

  it('rejects a forced close that is not later than the bid close', async () => {
    const t = testApp();
    const res = await t.api
      .post('/api/rfqs')
      .send(rfqBody(t, { forcedCloseAt: iso(t.at(60)) }))
      .expect(400);
    expect(res.body.fields).toEqual({ forcedCloseAt: 'Forced close must be later than bid close' });
  });

  it('rejects a bid close before the start or in the past', async () => {
    const t = testApp();
    t.set(30);
    const res = await t.api
      .post('/api/rfqs')
      .send(rfqBody(t, { bidStartAt: iso(t.at(40)), bidCloseAt: iso(t.at(20)) }))
      .expect(400);
    expect(res.body.fields.bidCloseAt).toBe('Bid close must be later than bid start');
  });

  it('reports every bad field at once', async () => {
    const t = testApp();
    const res = await t.api
      .post('/api/rfqs')
      .send({ triggerWindowMinutes: 0, triggerType: 'WHENEVER' })
      .expect(400);
    expect(Object.keys(res.body.fields).sort()).toEqual([
      'bidCloseAt',
      'bidStartAt',
      'extensionMinutes',
      'forcedCloseAt',
      'name',
      'pickupDate',
      'reference',
      'triggerType',
      'triggerWindowMinutes',
    ]);
  });

  it('refuses a duplicate RFQ ID, ignoring case', async () => {
    const t = testApp();
    await t.api.post('/api/rfqs').send(rfqBody(t)).expect(201);
    const res = await t.api
      .post('/api/rfqs')
      .send(rfqBody(t, { reference: 'rfq-1001' }))
      .expect(400);
    expect(res.body.fields.reference).toBe('An RFQ with this ID already exists');
  });

  it('answers 400 for a body that is not JSON', async () => {
    const t = testApp();
    await t.api.post('/api/rfqs').set('Content-Type', 'application/json').send('{oops').expect(400);
  });
});

describe('GET /api/rfqs', () => {
  it('lists RFQs newest first with status and no lowest bid yet', async () => {
    const t = testApp();
    await t.api.post('/api/rfqs').send(rfqBody(t)).expect(201);
    await t.api
      .post('/api/rfqs')
      .send(rfqBody(t, { reference: 'RFQ-1002', bidStartAt: iso(t.at(30)) }))
      .expect(201);

    const res = await t.api.get('/api/rfqs').expect(200);
    expect(res.body.serverTime).toBe(iso(t.at(0)));
    expect(res.body.rfqs.map((r: { reference: string; status: string }) => [r.reference, r.status])).toEqual([
      ['RFQ-1002', 'SCHEDULED'],
      ['RFQ-1001', 'ACTIVE'],
    ]);
    expect(res.body.rfqs[1]).toMatchObject({ lowestBid: null, bidCount: 0 });
  });

  it('shows an RFQ as closed once its close time passes', async () => {
    const t = testApp();
    await t.api.post('/api/rfqs').send(rfqBody(t)).expect(201);
    t.set(60);
    const res = await t.api.get('/api/rfqs').expect(200);
    expect(res.body.rfqs[0].status).toBe('CLOSED');
  });
});

describe('GET /api/rfqs/:id', () => {
  it('answers 404 for an unknown or malformed id', async () => {
    const t = testApp();
    await t.api.get('/api/rfqs/99').expect(404);
    await t.api.get('/api/rfqs/abc').expect(404);
  });
});
