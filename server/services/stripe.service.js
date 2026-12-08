import Stripe from 'stripe';

let stripe;
export const hasStripeSecretKey = () => Boolean(process.env.STRIPE_SECRET_KEY);
export const hasStripeWebhookSecret = () => Boolean(process.env.STRIPE_WEBHOOK_SECRET);

export function getStripe() {
  if (!stripe) {
    const key = process.env.STRIPE_SECRET_KEY;
    if (!key) {
      throw new Error('STRIPE_SECRET_KEY no configurada');
    }
    stripe = new Stripe(key, { apiVersion: '2023-10-16' });
  }

  return stripe;
}

export async function getCheckoutSession(sessionId) {
  const client = getStripe();
  return client.checkout.sessions.retrieve(sessionId, {
    expand: ['customer']
  });
}

export async function getCheckoutSessionLineItems(sessionId) {
  const client = getStripe();
  return client.checkout.sessions.listLineItems(sessionId, {
    limit: 100,
    expand: ['data.price.product']
  });
}
