// Every 10 minutes: start one short run of the LinkedIn re-check sweep
// (leadership-reverify-background.js) until its state says done. Scheduled
// functions are capped at 30s, so this only checks state and fires the run.
// Remove this file and its netlify.toml entry once the sweep is done.
const crypto = require('crypto');

exports.handler = async () => {
  try {
    const { getStore } = await import('@netlify/blobs');
    const store = getStore({
      name: 'vault-leadership-cache',
      siteID: process.env.NETLIFY_SITE_ID || process.env.SITE_ID,
      token: process.env.NETLIFY_BLOBS_TOKEN || process.env.NETLIFY_API_TOKEN,
    });
    const state = await store.get('reverify-sweep-v2-state', { type: 'json' });
    if (state && (state.done || (state.lock_until && state.lock_until > Date.now()))) return { statusCode: 200 };
    const token = crypto.createHash('sha256').update('vault-bg:' + (process.env.ANTHROPIC_API_KEY || '')).digest('hex');
    const base = process.env.URL || 'https://vaultbot.ai';
    const r = await fetch(`${base}/.netlify/functions/leadership-reverify-background`, {
      method: 'POST', headers: { 'Content-Type': 'application/json', 'x-vault-internal': token }, body: '{}',
    });
    console.log('[leadership-reverify-schedule] triggered:', r.status);
  } catch (e) {
    console.log('[leadership-reverify-schedule] failed:', e.message);
  }
  return { statusCode: 200 };
};
