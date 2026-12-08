import express from 'express';
import { createHash } from 'node:crypto';
import { getBeatByReference, getLicenseById, isBeatPurchasable, isLicensePurchasable } from '../services/catalog.service.js';
import { applyCatalogBundleDiscount } from '../services/pricing.service.js';
import { sendBankTransferOrderNotice } from '../services/email.service.js';

const router = express.Router();
const currency = 'EUR';
const contact = 'arikarabeats@gmail.com';
const activeRequests = new Map();
const limits = new Map();

function admitsRequest(ip, email) {
  const now = Date.now();
  for (const [key, entry] of limits) {
    if (entry.expiresAt <= now) limits.delete(key);
  }
  const keys = [[`ip:${ip}`, 30], [`email:${email.toLowerCase()}`, 12]];
  if (keys.some(([key, limit]) => (limits.get(key)?.count || 0) >= limit)) return false;
  for (const [key] of keys) {
    const entry = limits.get(key) || { count: 0, expiresAt: now + 15 * 60 * 1000 };
    entry.count += 1;
    limits.set(key, entry);
  }
  return true;
}

function bankDetails() {
  const beneficiary = process.env.BANK_TRANSFER_BENEFICIARY?.trim();
  const iban = process.env.BANK_TRANSFER_IBAN?.replace(/\s/g, '').toUpperCase();
  const bic = process.env.BANK_TRANSFER_BIC?.trim().toUpperCase();
  if (!beneficiary || !/^ES\d{22}$/.test(iban || '')) return null;
  if (BigInt(iban.slice(4) + '1428' + iban.slice(2, 4)) % 97n !== 1n) return null;
  return { beneficiary, iban: iban.match(/.{1,4}/g).join(' '), bic, contact };
}

async function sendPendingTransferNotices(order, details) {
  if (!activeRequests.has(order.id)) {
    const task = (async () => {
      const internalSent = await sendBankTransferOrderNotice(order, details, 'internal');
      if (!internalSent) return { internalSent, emailSent: false };
      return { internalSent, emailSent: await sendBankTransferOrderNotice(order, details, 'customer') };
    })().finally(() => activeRequests.delete(order.id));
    activeRequests.set(order.id, task);
  }
  return activeRequests.get(order.id);
}

router.post('/', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const details = bankDetails();
    if (!details || !process.env.RESEND_API_KEY?.trim() || !process.env.EMAIL_FROM?.trim()) {
      return res.status(503).json({ error: 'La compra por transferencia no está disponible en este momento.' });
    }
    const { items, requestId } = req.body || {};
    const name = typeof req.body?.name === 'string' ? req.body.name.trim() : '';
    const email = typeof req.body?.email === 'string' ? req.body.email.trim() : '';
    const optional = (field, limit) => typeof req.body?.[field] === 'string' ? req.body[field].trim().slice(0, limit) : '';
    const customer = { name, email, artistName: optional('artistName', 120), instagram: optional('instagram', 120), notes: optional('notes', 500) };
    if (!name || name.length > 120 || /[\r\n]/.test(name) || email.length > 254 ||
        !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(email) ||
        typeof requestId !== 'string' || !/^[a-f0-9]{32}$/.test(requestId)) {
      return res.status(400).json({ error: 'Revisa tu nombre y correo electrónico.' });
    }
    if (!Array.isArray(items) || items.length === 0 || items.length > 100) {
      return res.status(400).json({ error: 'Carrito inválido' });
    }
    if (!admitsRequest(req.ip, email)) {
      return res.status(429).json({ error: 'Demasiados intentos. Espera unos minutos antes de volver a probar.' });
    }

    const normalized = new Map();

    for (const rawItem of items) {
      const beatIdReference = String(rawItem?.beatId || '').trim();
      const slugReference = String(rawItem?.slug || '').trim();
      const reference = beatIdReference || slugReference;
      const licenseType = String(rawItem?.license || '').trim().toLowerCase();

      if (!reference || !licenseType) {
        return res.status(400).json({ error: 'Carrito inválido' });
      }

      if (licenseType === 'exclusive') {
        return res.status(400).json({ error: 'La licencia Exclusive se gestiona por contacto directo.' });
      }

      const beat =
        (beatIdReference ? await getBeatByReference(beatIdReference) : null) ||
        (slugReference ? await getBeatByReference(slugReference) : null);
      if (!beat) {
        return res.status(400).json({ error: 'Uno de los beats del carrito ya no existe.' });
      }
      if (!isBeatPurchasable(beat)) {
        return res.status(400).json({ error: `El beat ${beat.title} no está disponible para compra.` });
      }

      const license = await getLicenseById(licenseType);
      if (!isLicensePurchasable(license)) {
        return res.status(400).json({ error: `La licencia ${licenseType} no está disponible para compra.` });
      }

      const existing = normalized.get(beat.id);
      if (existing && existing.licenseType !== licenseType) {
        return res.status(400).json({ error: `Solo puedes comprar una licencia por beat: ${beat.title}.` });
      }
      if (existing) continue;

      const unitPrice = Number(beat.prices?.[licenseType]);
      if (!Number.isFinite(unitPrice) || unitPrice <= 0) {
        return res.status(400).json({ error: `Precio inválido para ${beat.title}.` });
      }

      normalized.set(beat.id, {
        beatId: beat.id,
        beatSlug: beat.slug,
        beatTitleSnapshot: beat.title,
        licenseType,
        licenseNameSnapshot: license.name,
        baseUnitPriceSnapshot: unitPrice,
        unitPriceSnapshot: unitPrice,
        discountAmountSnapshot: 0,
        quantity: 1,
        fulfillmentStatus: 'pending'
      });
    }

    const orderPricing = applyCatalogBundleDiscount(Array.from(normalized.values()));
    const orderItems = orderPricing.items;
    if (orderItems.length === 0) {
      return res.status(400).json({ error: 'Carrito vacío' });
    }
    const digest = createHash('sha256')
      .update(JSON.stringify({ requestId, customer, items: orderItems, details }))
      .digest('hex');
    const order = {
      id: `ARK-T-${digest.slice(0, 20).toUpperCase()}`,
      customer,
      currency,
      baseSubtotal: orderPricing.baseSubtotal,
      discountTotal: orderPricing.discountTotal,
      subtotal: orderPricing.subtotal,
      total: orderPricing.total,
      items: orderItems
    };
    const { internalSent, emailSent } = await sendPendingTransferNotices(order, details);
    if (!internalSent) {
      return res.status(503).json({ error: 'No se pudo registrar el pedido. Inténtalo otra vez antes de hacer la transferencia.' });
    }
    return res.json({
      orderId: order.id, total: order.total, currency, ...details, emailSent
    });
  } catch (err) {
    console.error('[checkout]', err.message);
    return res.status(500).json({ error: 'No se pudo completar el registro. Inténtalo de nuevo.' });
  }
});

export default router;
