import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import express from 'express';
import checkout from '../server/routes/checkout.js';
import orders from '../server/routes/orders.js';

const directory = await mkdtemp(join(tmpdir(), 'arikara-bank-test-'));
const historic = { id: 'ARK-000021', status: 'paid_pending_delivery', stripe: { checkoutSessionId: 'cs_test_historic' } };
await writeFile(join(directory, 'orders.json'), JSON.stringify([historic]));
Object.assign(process.env, {
  ORDERS_DATA_DIR: directory,
  ORDERS_API_KEY: 'test-admin-key',
  BANK_TRANSFER_BENEFICIARY: 'Test Beneficiary',
  BANK_TRANSFER_IBAN: 'ES0000000000000000000000',
  BANK_TRANSFER_ORDER_FLOOR: '24',
  RESEND_API_KEY: 'test',
  EMAIL_FROM: 'test@example.test',
  STRIPE_SECRET_KEY: 'sk_test_no_network'
});
const account = '00000000000000000000';
const checksum = String(98n - BigInt(account + '142800') % 97n).padStart(2, '0');
const app = express();
app.use(express.json());
app.use('/api/checkout', checkout);
app.use('/api/orders', orders);
const server = app.listen(0, '127.0.0.1');
await once(server, 'listening');
const base = `http://127.0.0.1:${server.address().port}/api`;
const localFetch = globalThis.fetch;
const messages = [];
let failConfirmation = false;
let failPending = false;
globalThis.fetch = async (url, options) => {
  assert.equal(url, 'https://api.resend.com/emails');
  const message = JSON.parse(options.body);
  if ((failConfirmation && message.subject.startsWith('Pago confirmado')) ||
      (failPending && message.subject.startsWith('Pedido recibido'))) {
    return Response.json({ message: 'Simulated outage' }, { status: 503 });
  }
  assert.ok(options.headers['Idempotency-Key']);
  messages.push(message);
  return Response.json({ id: 'simulated' });
};

async function request(path, body, admin = false) {
  const response = await localFetch(base + path, {
    method: body ? 'POST' : 'GET',
    headers: {
      ...(body && { 'Content-Type': 'application/json' }),
      ...(admin && { 'x-orders-key': 'test-admin-key' })
    },
    body: body && JSON.stringify(body)
  });
  return [response.status, await response.json()];
}

try {
  const purchase = {
    name: 'Artist <QA>', email: 'artist@example.test', requestId: 'a'.repeat(32),
    items: [{ beatId: 'ab-002', license: 'basic', price: 0.01 }],
    status: 'paid_pending_delivery'
  };
  assert.equal((await request('/checkout', purchase))[0], 503);
  process.env.BANK_TRANSFER_IBAN = `ES${checksum}${account}`;
  assert.equal((await request('/checkout', { ...purchase, email: 'invalid' }))[0], 400);
  for (const [beatId, license] of [['ab-001', 'basic'], ['ab-002', 'exclusive']]) {
    assert.equal((await request('/checkout', { ...purchase, items: [{ beatId, license }] }))[0], 400);
  }

  const [first, retry] = await Promise.all([request('/checkout', purchase), request('/checkout', purchase)]);
  assert.deepEqual(first, retry);
  assert.equal(first[0], 200);
  const [, receipt] = first;
  assert.equal(receipt.total, 29.99);
  assert.equal(receipt.orderId, 'ARK-000025');
  assert.equal(receipt.emailSent, true);
  assert.equal(receipt.beneficiary, 'Test Beneficiary');
  assert.match(receipt.iban, /^ES/);
  assert.equal(receipt.url, undefined);
  assert.equal(messages.length, 2);
  assert.ok(messages.every(({ subject }) => subject.includes('Pendiente de transferencia')));
  const customerMail = messages.find(({ to }) => to[0] === purchase.email);
  assert.equal(customerMail.reply_to, 'arikarabeats@gmail.com');
  assert.match(customerMail.text, /transferencia inmediata/);
  assert.match(customerMail.text, /ARK-000025/);
  assert.ok(messages.some(({ html }) => html.includes('Artist &lt;QA&gt;')));

  const orderPath = `/orders/${receipt.orderId}`;
  assert.equal((await request(orderPath + '/summary'))[0], 403);
  assert.equal((await request(orderPath + '/bank-transfer', { action: 'confirm' }))[0], 401);
  assert.equal((await request(orderPath + '/bank-transfer', { action: 'delivered' }, true))[0], 409);
  assert.equal((await request(orderPath, null, true))[1].order.status, 'pending_bank_transfer');
  failConfirmation = true;
  assert.deepEqual(await request(orderPath + '/bank-transfer', { action: 'confirm' }, true),
    [200, { status: 'paid_pending_delivery', emailSent: false }]);
  failConfirmation = false;
  const confirmations = await Promise.all(Array.from({ length: 2 }, () =>
    request(orderPath + '/bank-transfer', { action: 'confirm' }, true)));
  assert.ok(confirmations.every(([status, body]) => status === 200 && body.emailSent));
  assert.equal(messages.filter(({ subject }) => subject.startsWith('Pago confirmado')).length, 1);
  assert.equal((await request(orderPath + '/bank-transfer', { action: 'cancel' }, true))[0], 409);
  for (let index = 0; index < 2; index++) {
    assert.equal((await request(orderPath + '/bank-transfer', { action: 'delivered' }, true))[1].status, 'delivered');
  }
  assert.equal((await request(orderPath, null, true))[1].order.statusHistory.length, 2);

  failPending = true;
  const [packStatus, pack] = await request('/checkout', {
    ...purchase, requestId: 'b'.repeat(32),
    items: [{ beatId: 'ab-002', license: 'premium' }, { beatId: 'ab-003', license: 'basic' }]
  });
  assert.equal(packStatus, 200);
  assert.equal(pack.total, 102.48);
  assert.equal(pack.orderId, 'ARK-000026');
  assert.equal(pack.emailSent, false);
  failPending = false;
  const packPath = `/orders/${pack.orderId}/bank-transfer`;
  assert.equal((await request(packPath, { action: 'retry_pending' }))[0], 401);
  assert.equal((await request(packPath, { action: 'retry_pending' }, true))[1].emailSent, true);
  assert.equal(messages.filter(({ subject }) => subject.endsWith(pack.orderId)).length, 2);
  assert.equal((await request(`/orders/${pack.orderId}/bank-transfer`, { action: 'cancel' }, true))[1].status, 'cancelled');
  assert.equal((await request(`/orders/${pack.orderId}/bank-transfer`, { action: 'confirm' }, true))[0], 409);
  assert.deepEqual((await request('/orders/ARK-000021', null, true))[1].order, historic);
  assert.equal((await request('/orders/ARK-000021/summary?session_id=cs_test_historic'))[0], 200);
  assert.equal((await request('/orders/ARK-000021/bank-transfer', { action: 'confirm' }, true))[0], 409);
  console.log('Transferencia verificada: precios, descuentos, correo simulado, reintentos, administración e historial.');
} finally {
  globalThis.fetch = localFetch;
  await new Promise((resolve) => server.close(resolve));
  await rm(directory, { recursive: true, force: true });
}
