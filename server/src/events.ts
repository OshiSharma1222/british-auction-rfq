import { EventEmitter } from 'node:events';
import type { Request, Response } from 'express';

// In-memory bus: fine for one process. More processes would need Redis pub/sub or Postgres LISTEN/NOTIFY.
export class RfqEvents {
  private readonly emitter = new EventEmitter().setMaxListeners(0);

  changed(rfqId: number) {
    this.emitter.emit('rfq', rfqId);
  }

  // GET /api/stream: one "rfq" event with the RFQ id each time an RFQ changes
  stream = (req: Request, res: Response) => {
    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      Connection: 'keep-alive',
    });
    res.write('retry: 3000\n\n');

    const send = (rfqId: number) => res.write(`event: rfq\ndata: ${JSON.stringify({ id: rfqId })}\n\n`);
    const heartbeat = setInterval(() => res.write(': ping\n\n'), 25_000);
    this.emitter.on('rfq', send);

    req.on('close', () => {
      clearInterval(heartbeat);
      this.emitter.off('rfq', send);
    });
  };
}
