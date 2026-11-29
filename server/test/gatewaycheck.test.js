// POST /api/gateway-check is gated by the run mode: in Mock (the only mode the served app has: Real is refused with 409)
// it answers 409 mock_mode before any door is built and before any network access, even with a gateway configured.
import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import { installNetguard } from './helpers/netguard.js';
import { createApp } from '../src/app.js';

const ENV = { AGA_GW_URL: 'http://127.0.0.1:1', AGA_GW_APPS: 'some-door', AGA_GW_KEY_TEST_AGENT: 'k-test-not-a-secret' };
let server, base, health, guard; const saved = {};
before(async () => {
  for (const k of Object.keys(ENV)) { saved[k] = process.env[k]; process.env[k] = ENV[k]; }
  const r = await createApp(); health = r.health; await health.ready;
  await new Promise((ok) => { server = r.app.listen(0, '127.0.0.1', ok); }); base = `http://127.0.0.1:${server.address().port}`;
  guard = installNetguard({ allowedPorts: [server.address().port] });
});
after(() => {
  guard?.uninstall(); health.stop(); server.close();
  for (const k of Object.keys(ENV)) { if (saved[k] === undefined) delete process.env[k]; else process.env[k] = saved[k]; }
});

test('Mock + a configured gateway: /api/gateway-check answers 409 mock_mode and the real netguard records no attempt toward the gateway', async () => {
  const mode = await (await fetch(`${base}/api/mode`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ source: 'real' }) })).status;
  assert.equal(mode, 409, 'Real is unreachable in this lab');
  for (const body of [{}, { app: 'some-door', caller: 'test_agent' }]) {
    const r = await fetch(`${base}/api/gateway-check`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
    assert.equal(r.status, 409);
    const j = await r.json();
    assert.equal(j.error, 'mock_mode');
    assert.ok(!JSON.stringify(j).includes(ENV.AGA_GW_KEY_TEST_AGENT));
  }
  assert.deepEqual(guard.violations, []);
  assert.ok(!guard.attempts.some((a) => /:1$/.test(a.target) || a.kind === 'lookup'), JSON.stringify(guard.attempts));
});
