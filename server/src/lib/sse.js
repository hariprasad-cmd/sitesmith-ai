// Server-Sent Events: one long HTTP response that we keep writing small
// "event + JSON data" messages into. The browser reads them as they arrive,
// which is how the builder shows each generation step live.
export function openStream(res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no', // stop nginx-style proxies from buffering the stream
  });
  res.flushHeaders?.();

  let closed = false;
  res.on('close', () => {
    closed = true;
  });

  // Comment lines keep idle connections from being cut by proxies.
  const heartbeat = setInterval(() => {
    if (!closed) res.write(': ping\n\n');
  }, 15000);

  return {
    send(event, data) {
      if (closed) return; // the user left the page; the job keeps running anyway
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    },
    end() {
      clearInterval(heartbeat);
      if (!closed) res.end();
    },
  };
}
