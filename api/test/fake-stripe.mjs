/* A stand-in for the few Stripe endpoints billing/stripe-routes.js calls. */
import http from 'node:http';

export async function fakeStripe(t) {
  const world = { calls: [], customers: new Map(), subscriptions: new Map(), deleted: [], down: false, base: '' };
  const prices = ['plus', 'pro'].flatMap(plan => ['month', 'year'].map(interval => ({
    id: `price_${plan}_${interval}`, lookup_key: `jfit_${plan}_${interval}`, unit_amount: plan === 'pro' ? 3900 : 900, currency: 'usd', metadata: { jfit_plan: plan }
  })));
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', d => raw += d);
    req.on('end', () => {
      const url = new URL(req.url, 'http://x');
      const params = Object.fromEntries(req.method === 'POST' ? new URLSearchParams(raw) : url.searchParams);
      world.calls.push({ method: req.method, path: url.pathname, params, auth: req.headers.authorization });
      const send = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
      if (world.down) return send(500, { error: { code: 'down' } });
      const [, , kind, id] = url.pathname.split('/');
      if (kind === 'prices') return send(200, { data: prices });
      if (kind === 'customers' && req.method === 'POST') {
        const customer = { id: 'cus_' + (world.customers.size + 1), email: params.email };
        world.customers.set(customer.id, customer);
        return send(200, customer);
      }
      if (kind === 'customers' && req.method === 'DELETE') { world.deleted.push(id); return send(200, { id, deleted: true }); }
      if (kind === 'checkout') return send(200, { url: 'https://checkout.example/session' });
      if (kind === 'billing_portal' && id === 'configurations') return send(200, { data: [{ id: 'bpc_jfit', metadata: { jfit: '1' } }] });
      if (kind === 'billing_portal') return send(200, { url: 'https://portal.example/session' });
      if (kind === 'subscriptions' && !id) return send(200, { data: [...world.subscriptions.values()].filter(s => s.customer === params.customer) });
      if (kind === 'subscriptions') {
        const sub = world.subscriptions.get(id);
        if (!sub) return send(404, { error: { code: 'resource_missing' } });
        if (params.trial_end === 'now') Object.assign(sub, { status: 'active', trial_end: Math.floor(Date.now() / 1000) });
        return send(200, sub);
      }
      send(404, { error: { code: 'resource_missing' } });
    });
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  world.base = `http://127.0.0.1:${server.address().port}`;

  const now = () => Math.floor(Date.now() / 1000);
  /** A subscription as Stripe returns it. */
  world.subscribe = (id, { userId, customer, plan = 'pro', status = 'trialing', trialDays = 30, ...over }) => {
    const sub = {
      id, customer, status, metadata: { userId }, trial_end: status === 'trialing' ? now() + trialDays * 86400 : null,
      items: { data: [{ price: { metadata: { jfit_plan: plan } }, current_period_start: now() - 60, current_period_end: now() + 30 * 86400 }] },
      ...over
    };
    world.subscriptions.set(id, sub);
    return sub;
  };
  return world;
}
