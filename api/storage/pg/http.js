/* Holds a response until the writes of its request are committed: what is acknowledged to a client
 * is stored (docs/CLOUD_STORAGE.md section 3b). If one failed, the client gets an error instead of
 * the handler's answer, and none of its headers (no session cookie for an account that was not
 * saved). `ctx` comes from queue.run(); `failed(errors)` names the answer: { status, body }. */
export function holdResponse(res, ctx, failed) {
  const real = { writeHead: res.writeHead, write: res.write, end: res.end };
  let head = null, answered = false;
  const restore = () => Object.assign(res, real);
  res.writeHead = (...args) => { if (!answered) head = args; return res; };
  // Only reads stream, so their head can go out as soon as the body starts.
  res.write = (...args) => { restore(); if (head) res.writeHead(...head); head = null; return res.write(...args); };
  res.end = (...args) => {
    if (answered) return res;
    answered = true;
    (async () => {
      let n;
      do { n = ctx.pending.length; await Promise.all(ctx.pending); } while (ctx.pending.length !== n);
      ctx.done = true;
      restore();
      if (!ctx.errors.length) {
        if (head) res.writeHead(...head);
        res.end(...args);
        return;
      }
      const { status, body } = failed(ctx.errors);
      res.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      res.end(JSON.stringify(body));
    })().catch(e => { console.error('response after write', e); res.destroy(); });
    return res;
  };
  return res;
}
