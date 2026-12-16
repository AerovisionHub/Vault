// Netlify runs this automatically after every successful deploy.
// Its only job: start (or resume) the one-time LinkedIn re-check sweep in
// leadership-reverify-background.js. Once the sweep's state says done, it does nothing.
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
    if (state && (state.done || (state.lock_until && state.lock_until > Date.now()))) {
      return { statusCode: 200, body: 'reverify sweep: nothing to do' };
    }
    const token = crypto.createHash('sha256').update('vault-bg:' + (process.env.ANTHROPIC_API_KEY || '')).digest('hex');
    const siteUrl = process.env.URL || 'https://vaultbot.ai';
    await fetch(`${siteUrl}/.netlify/functions/leadership-reverify-background`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-vault-internal': token },
      body: '{}',
    });
    return { statusCode: 200, body: 'reverify sweep: started' };
  } catch (e) {
    console.log('[deploy-succeeded] could not start reverify sweep:', e.message);
    return { statusCode: 200, body: 'reverify sweep: start failed' };
  }
};
