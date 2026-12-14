import request from 'supertest';
import { createApp } from '../src/app.js';
import { openDb } from '../src/db.js';

export const MIN = 60_000;

// An app on an in-memory database with a clock the test moves by hand
export function testApp(start = Date.UTC(2026, 11, 15, 17, 0)) {
  const clock = { now: start };
  const db = openDb(':memory:');
  const app = createApp({ db, now: () => clock.now });
  return {
    db,
    clock,
    api: request(app),
    at: (minutesFromStart: number) => start + minutesFromStart * MIN,
    set(minutesFromStart: number) {
      clock.now = start + minutesFromStart * MIN;
    },
  };
}

export const iso = (ms: number) => new Date(ms).toISOString();
