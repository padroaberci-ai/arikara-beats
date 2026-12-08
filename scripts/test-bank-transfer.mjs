import assert from 'node:assert/strict';
import { once } from 'node:events';
import express from 'express';
import checkout from '../server/routes/checkout.js';

for (const key of ['ORDERS_DATA_DIR', 'ORDERS_API_KEY', 'BANK_TRANSFER_ORDER_FLOOR', 'STRIPE_SECRET_KEY']) {
  delete process.env[key];
}
Object.assign(process.env, {
  RENDER: 'true',
  BANK_TRANSFER_BENEFICIARY: 'Test Beneficiary',
  BANK_TRANSFER_IBAN: 'ES0000000000000000000000',
  RESEND_API_KEY: 'test',
  EMAIL_FROM: 'test@example.test'
});
const account = '00000000000000000000';
const checksum = String(98n - BigInt(account + '142800') % 97n).padStart(2, '0');
const app = express();
app.use(express.json());
app.use('/api/checkout', checkout);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/api/checkout`;
const localFetch = globalThis.fetch;
const messages = new Map();
let failingAudience = '';
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.resend.com/emails');
  const message = JSON.parse(options.body);
  const key = options.headers['Idempotency-Key'];
  assert.match(key, /^bank-transfer\/ARK-T-[A-F0-9]{20}\/(internal|customer)$/);
  if (failingAudience && key.endsWith('/' + failingAudience)) {
    return Response.json({ message: 'Simulated outage' }, { status: 503 });
  }
  if (messages.has(key)) assert.deepEqual(messages.get(key), message);
  messages.set(key, message);
  return Response.json({ id: 'simulated' });
};

async function request(body) {
  const response = await localFetch(base, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body)
  });
  assert.equal(response.headers.get('cache-control'), 'no-store');
  return [response.status, await response.json()];
}

try {
  const purchase = {
    name: 'Artist <QA>', email: 'artist@example.test', requestId: 'a'.repeat(32),
    items: [{ beatId: 'ab-002', license: 'basic', price: 0.01 }],
    status: 'paid_pending_delivery'
  };
  assert.equal((await request(purchase))[0], 503);
  process.env.BANK_TRANSFER_IBAN = `ES${checksum}${account}`;
  assert.equal((await request({ ...purchase, email: 'invalid' }))[0], 400);
  for (const [beatId, license] of [['ab-001', 'basic'], ['ab-002', 'exclusive']]) {
    assert.equal((await request({ ...purchase, items: [{ beatId, license }] }))[0], 400);
  }

  failingAudience = 'internal';
  const [unavailable, failure] = await request(purchase);
  assert.equal(unavailable, 503);
  assert.equal(failure.iban, undefined);
  assert.equal(messages.size, 0);

  failingAudience = 'customer';
  const [pendingStatus, pending] = await request(purchase);
  assert.equal(pendingStatus, 200);
  assert.equal(pending.emailSent, false);
  assert.equal(messages.size, 1);

  failingAudience = '';
  const [first, retry] = await Promise.all([request(purchase), request(purchase)]);
  assert.deepEqual(first, retry);
  assert.equal(first[0], 200);
  const [, receipt] = first;
  assert.equal(receipt.total, 29.99);
  assert.match(receipt.orderId, /^ARK-T-[A-F0-9]{20}$/);
  assert.equal(receipt.orderId, pending.orderId);
  assert.equal(receipt.emailSent, true);
  assert.equal(receipt.beneficiary, 'Test Beneficiary');
  assert.match(receipt.iban, /^ES/);
  assert.equal(receipt.url, undefined);
  assert.equal(messages.size, 2);
  assert.ok([...messages.values()].every(({ subject }) => subject.includes('Pendiente de transferencia')));
  const customerMail = messages.get(`bank-transfer/${receipt.orderId}/customer`);
  assert.equal(customerMail.reply_to, 'arikarabeats@gmail.com');
  assert.match(customerMail.text, /transferencia inmediata/);
  assert.match(customerMail.text, new RegExp(receipt.orderId));
  const internal = messages.get(`bank-transfer/${receipt.orderId}/internal`);
  assert.equal(internal.to[0], 'arikarabeats@gmail.com');
  assert.match(internal.html, /Artist &lt;QA&gt;/);
  assert.match(internal.text, /Basic/);

  const [packStatus, pack] = await request({
    ...purchase, requestId: 'b'.repeat(32),
    items: [{ beatId: 'ab-002', license: 'premium' }, { beatId: 'ab-003', license: 'basic' }]
  });
  assert.equal(packStatus, 200);
  assert.equal(pack.total, 102.48);
  assert.notEqual(pack.orderId, receipt.orderId);
  assert.match(messages.get(`bank-transfer/${pack.orderId}/internal`).text, /Premium/);
  assert.equal(messages.size, 4);
  console.log('Transferencia en Render Free verificada con Resend simulado: importes, referencias, fallos y reintentos.');
} finally {
  globalThis.fetch = localFetch;
  await new Promise((resolve) => server.close(resolve));
}
