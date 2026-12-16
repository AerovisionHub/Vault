// Public progress for the one-time LinkedIn re-check sweep. Counts and FDIC
// cert numbers only (both public); no names or profile links.
exports.handler = async () => {
  const headers = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' };
  try {
    const { getStore } = await import('@netlify/blobs');
    const store = getStore({
      name: 'vault-leadership-cache',
      siteID: process.env.NETLIFY_SITE_ID || process.env.SITE_ID,
      token: process.env.NETLIFY_BLOBS_TOKEN || process.env.NETLIFY_API_TOKEN,
    });
    const s = await store.get('reverify-sweep-v2-state', { type: 'json' });
    if (!s) return { statusCode: 200, headers, body: JSON.stringify({ status: 'not started' }) };
    const { keys, lock_until, ...rest } = s;
    return { statusCode: 200, headers, body: JSON.stringify({
      status: s.done ? 'done' : (lock_until && lock_until > Date.now() ? 'running' : 'between runs'),
      progress: `${s.idx}/${(keys || []).length} saved banks`,
      ...rest,
    }, null, 2) };
  } catch (e) {
    return { statusCode: 500, headers, body: JSON.stringify({ error: e.message }) };
  }
};
