import express, { type ErrorRequestHandler } from 'express';
import type { Db } from './db.js';
import { submitBid } from './bids.js';
import { HttpError } from './errors.js';
import { RfqEvents } from './events.js';
import { createRfq, getRfqDetails, listRfqs, parseId } from './rfqs.js';

export interface AppDeps {
  db: Db;
  now?: () => number;
  events?: RfqEvents;
}

export function createApp({ db, now = Date.now, events = new RfqEvents() }: AppDeps) {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, serverTime: new Date(now()).toISOString() });
  });

  app.get('/api/rfqs', (_req, res) => {
    res.json(listRfqs(db, now()));
  });

  app.post('/api/rfqs', (req, res) => {
    const created = createRfq(db, req.body, now());
    events.changed(created.rfq.id);
    res.status(201).json(created);
  });

  app.get('/api/rfqs/:id', (req, res) => {
    res.json(getRfqDetails(db, parseId(req.params.id), now()));
  });

  app.post('/api/rfqs/:id/bids', (req, res) => {
    const result = submitBid(db, parseId(req.params.id), req.body, now());
    events.changed(result.rfq.id);
    res.status(201).json(result);
  });

  app.get('/api/stream', events.stream);

  app.use('/api', (_req, res) => {
    res.status(404).json({ error: 'Not found' });
  });

  const onError: ErrorRequestHandler = (err, _req, res, _next) => {
    if (err instanceof HttpError) {
      res.status(err.status).json({ error: err.message, fields: err.fields });
      return;
    }
    if (err?.type === 'entity.parse.failed') {
      res.status(400).json({ error: 'The request body is not valid JSON' });
      return;
    }
    console.error(err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  };
  app.use(onError);

  return app;
}
