export function LiveDot({ connected }: { connected: boolean }) {
  return (
    <span className={`live ${connected ? 'live-on' : ''}`} title={connected ? 'Live updates on' : 'Reconnecting…'}>
      {connected ? 'Live' : 'Offline'}
    </span>
  );
}
