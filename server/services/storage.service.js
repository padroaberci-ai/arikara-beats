import fs from 'fs/promises';
import path from 'path';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ordersFile = () => path.join(process.env.ORDERS_DATA_DIR || path.join(__dirname, '..', 'data'), 'orders.json');

const clone = (value) => JSON.parse(JSON.stringify(value));
const nowIso = () => new Date().toISOString();
let ordersQueue = Promise.resolve();

async function withOrdersLock(task) {
  const run = ordersQueue.then(task, task);
  ordersQueue = run.catch(() => {});
  return run;
}

async function ensureOrdersFile() {
  const file = ordersFile();
  await fs.mkdir(path.dirname(file), { recursive: true });
  try {
    await fs.access(file);
  } catch (error) {
    if (error.code !== 'ENOENT' || (process.env.RENDER === 'true' && process.env.ORDERS_DATA_DIR)) throw error;
    await fs.writeFile(file, '[]\n', { encoding: 'utf8', mode: 0o600, flag: 'wx' });
  }
}

async function readOrdersUnsafe() {
  await ensureOrdersFile();
  const raw = await fs.readFile(ordersFile(), 'utf8');
  const parsed = JSON.parse(raw);
  if (!Array.isArray(parsed)) throw new Error('El archivo de pedidos no contiene un listado válido');
  return parsed;
}

async function writeOrdersUnsafe(orders) {
  await ensureOrdersFile();
  const file = ordersFile();
  const tempFile = `${file}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tempFile, `${JSON.stringify(orders, null, 2)}\n`, { encoding: 'utf8', mode: 0o600 });
  await fs.rename(tempFile, file);
}

function extractOrderSequence(orderId) {
  const match = String(orderId || '').match(/^ARK-(\d{6,})$/);
  return match ? Number(match[1]) : 0;
}

function getHighestLocalOrderNumber(orders) {
  return orders.reduce((max, order) => Math.max(max, extractOrderSequence(order.id)), 0);
}

function nextOrderId(orders) {
  const last = Math.max(getHighestLocalOrderNumber(orders), Number(process.env.BANK_TRANSFER_ORDER_FLOOR || 0));
  return `ARK-${String(last + 1).padStart(6, '0')}`;
}

export async function readOrders() {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    return clone(orders);
  });
}

export async function createOrder(payload, { requestId } = {}) {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    const bankTransfer = payload.paymentMethod === 'bank_transfer';
    const existing = bankTransfer && requestId && orders.find((entry) => entry.bankTransferRequestId === requestId);
    if (existing) return clone(existing);
    const timestamp = nowIso();
    const order = {
      id: nextOrderId(orders),
      ...(bankTransfer ? { bankTransferRequestId: requestId } : {}),
      createdAt: timestamp,
      updatedAt: timestamp,
      status: 'pending_checkout',
      currency: 'EUR',
      baseSubtotal: 0,
      discountTotal: 0,
      subtotal: 0,
      total: 0,
      customer: {
        name: '',
        email: '',
        artistName: '',
        instagram: '',
        notes: ''
      },
      stripe: {
        checkoutSessionId: '',
        paymentIntentId: '',
        eventIds: [],
        paymentStatus: '',
        sessionStatus: '',
        confirmationMode: ''
      },
      notifications: {
        internalSentAt: '',
        customerSentAt: '',
        internalSendingAt: '',
        customerSendingAt: ''
      },
      items: [],
      ...payload
    };

    orders.push(order);
    await writeOrdersUnsafe(orders);
    return clone(order);
  });
}

export async function upsertOrder(payload) {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    const timestamp = nowIso();
    const nextOrder = {
      status: 'pending_checkout',
      currency: 'EUR',
      baseSubtotal: 0,
      discountTotal: 0,
      subtotal: 0,
      total: 0,
      customer: {
        name: '',
        email: '',
        artistName: '',
        instagram: '',
        notes: ''
      },
      stripe: {
        checkoutSessionId: '',
        paymentIntentId: '',
        eventIds: [],
        paymentStatus: '',
        sessionStatus: '',
        confirmationMode: ''
      },
      notifications: {
        internalSentAt: '',
        customerSentAt: '',
        internalSendingAt: '',
        customerSendingAt: ''
      },
      items: [],
      ...payload
    };

    const index = orders.findIndex((entry) => entry.id === nextOrder.id);
    if (index >= 0) {
      orders[index] = {
        ...orders[index],
        ...nextOrder,
        updatedAt: timestamp
      };
      await writeOrdersUnsafe(orders);
      return clone(orders[index]);
    }

    const createdOrder = {
      createdAt: timestamp,
      updatedAt: timestamp,
      ...nextOrder
    };

    orders.push(createdOrder);
    await writeOrdersUnsafe(orders);
    return clone(createdOrder);
  });
}

export async function getOrderById(orderId) {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    const order = orders.find((entry) => entry.id === orderId);
    return order ? clone(order) : null;
  });
}

export async function findOrderByCheckoutSessionId(sessionId) {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    const order = orders.find((entry) => entry.stripe?.checkoutSessionId === sessionId);
    return order ? clone(order) : null;
  });
}

export async function updateOrder(orderId, updater) {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    const index = orders.findIndex((entry) => entry.id === orderId);
    if (index === -1) return null;

    const current = clone(orders[index]);
    const next = await updater(current);
    if (!next) return clone(orders[index]);

    next.updatedAt = nowIso();
    orders[index] = next;
    await writeOrdersUnsafe(orders);
    return clone(next);
  });
}

export async function listOrders() {
  return withOrdersLock(async () => {
    const orders = await readOrdersUnsafe();
    return clone(
      orders.sort((a, b) => new Date(b.createdAt || 0) - new Date(a.createdAt || 0))
    );
  });
}

export function toPublicOrderSummary(order) {
  if (!order) return null;
  return {
    id: order.id,
    createdAt: order.createdAt,
    status: order.status,
    currency: order.currency,
    baseSubtotal: order.baseSubtotal || 0,
    discountTotal: order.discountTotal || 0,
    subtotal: order.subtotal || order.total || 0,
    total: order.total,
    customer: {
      name: order.customer?.name || '',
      email: order.customer?.email || ''
    },
    stripe: {
      paymentStatus: order.stripe?.paymentStatus || '',
      sessionStatus: order.stripe?.sessionStatus || '',
      confirmationMode: order.stripe?.confirmationMode || ''
    },
    notifications: {
      internalSentAt: order.notifications?.internalSentAt || '',
      customerSentAt: order.notifications?.customerSentAt || ''
    },
    items: (order.items || []).map((item) => ({
      beatTitleSnapshot: item.beatTitleSnapshot,
      licenseType: item.licenseType,
      baseUnitPriceSnapshot: item.baseUnitPriceSnapshot ?? item.unitPriceSnapshot,
      unitPriceSnapshot: item.unitPriceSnapshot,
      discountAmountSnapshot: item.discountAmountSnapshot || 0,
      quantity: item.quantity
    }))
  };
}
