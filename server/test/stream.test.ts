import type { AddressInfo } from 'node:net';
import { afterEach, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

let close = () => {};
afterEach(() => close());

it('streams the id of an RFQ when it is created', async () => {
  const server = createApp({ db: openDb(':memory:') }).listen(0);
  close = () => {
    server.closeAllConnections();
    server.close();
  };
  const base = `http://localhost:${(server.address() as AddressInfo).port}`;

  const stream = await fetch(`${base}/api/stream`);
  expect(stream.headers.get('content-type')).toBe('text/event-stream');
  const reader = stream.body!.getReader();
  await reader.read(); // retry hint

  const now = Date.now();
  await fetch(`${base}/api/rfqs`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      reference: 'RFQ-SSE',
      name: 'Stream test',
      pickupDate: '2030-01-01',
      bidStartAt: new Date(now).toISOString(),
      bidCloseAt: new Date(now + 3_600_000).toISOString(),
      forcedCloseAt: new Date(now + 7_200_000).toISOString(),
      triggerWindowMinutes: 10,
      extensionMinutes: 5,
      triggerType: 'BID_RECEIVED',
    }),
  });

  const { value } = await reader.read();
  expect(new TextDecoder().decode(value)).toBe('event: rfq\ndata: {"id":1}\n\n');
  await reader.cancel();
});
