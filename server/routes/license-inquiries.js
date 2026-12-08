import express from 'express';
import { getBeatByReference, getLicenseById } from '../services/catalog.service.js';
import { sendLicenseInquiry } from '../services/email.service.js';

const router = express.Router();
const limits = new Map();
const windowMs = 15 * 60 * 1000;

router.post('/', async (req, res) => {
  res.set('Cache-Control', 'no-store');
  const { beatId, licenseId, email, message = '', website = '' } = req.body || {};
  const replyTo = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof beatId !== 'string' || beatId.length > 80 ||
      !['basic', 'premium', 'exclusive'].includes(licenseId) ||
      replyTo.length > 254 || !/^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(replyTo) ||
      typeof message !== 'string' || message.length > 1000 || website !== '') {
    return res.status(400).json({ error: 'Revisa el correo y los datos de la consulta.' });
  }

  const now = Date.now();
  for (const [key, entry] of limits) {
    if (entry.expiresAt <= now) limits.delete(key);
  }
  const limit = limits.get(req.ip) || { count: 0, expiresAt: now + windowMs };
  if (limit.count >= 6) {
    return res.status(429).json({ error: 'Has hecho varias consultas. Espera unos minutos o escríbenos por email.' });
  }
  limit.count += 1;
  limits.set(req.ip, limit);

  try {
    const [beat, license] = await Promise.all([getBeatByReference(beatId), getLicenseById(licenseId)]);
    if (beat?.status !== 'available' || !license || (license.disabled && licenseId !== 'exclusive')) {
      return res.status(404).json({ error: 'Esta licencia ya no está disponible para consultar.' });
    }
    if (!await sendLicenseInquiry({ beat, license, replyTo, message: message.trim() })) {
      return res.status(503).json({ error: 'No se pudo enviar la consulta. Inténtalo otra vez o escríbenos directamente.' });
    }
    return res.json({ ok: true });
  } catch {
    return res.status(500).json({ error: 'No se pudo enviar la consulta. Puedes escribirnos directamente.' });
  }
});

export default router;
