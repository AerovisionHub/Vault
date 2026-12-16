// Vault — Leadership Lookup (server-side)
// Replaces the old client-side call to api.anthropic.com, which had no auth header
// and was almost certainly failing silently in production (401/CORS on every request).
// This function:
//   1. Runs the Claude + web_search lookup server-side, where ANTHROPIC_API_KEY can
//      live safely (never exposed to the browser).
//   2. Enriches priority-role people (CEO/President/CIO-CTO/COO) with a LinkedIn
//      profile URL via Bright Data, mirroring the same logic as get_bank_leadership
//      in functions/mcp.js — this file and that one intentionally duplicate this
//      logic rather than sharing a module, matching the existing pattern in this
//      codebase (e.g. two separate fetchFDIC implementations, client vs server).
//   3. Caches results in Netlify Blobs, 30-day TTL, SHARED with functions/mcp.js
//      (same store name, same cache key pattern) — a lookup via either the website
//      or the MCP tool warms the cache for the other.

// 90 days (was 30). Bank executive teams rarely turn over, and every cache
// miss is a paid Claude + web_search + Bright Data run. Failed lookups
// (entries carrying an `error`) expire after 7 days so a transient failure
// doesn't block a retry for a whole quarter. Cost-reduction pass, 2026-10-22.
const CACHE_TTL_MS = 90 * 24 * 60 * 60 * 1000; // 90 days
const PENDING_TTL_MS = 10 * 60 * 1000; // 10 min — guards against a crashed background run leaving a stale pending marker that blocks retries forever
const BRIGHTDATA_SERP_ZONE = 'serp_api1vault_serp';
const BRIGHTDATA_LINKEDIN_DATASET_ID = 'gd_m8d03he47z8nwb5xc';
const PRIORITY_ROLES = new Set(['ceo', 'president', 'cio_cto', 'coo']);

// ── Cost controls (2026-10-22) ────────────────────────────────────────────
// Oct 14 SEO push (sitemap of ~9,400 institution pages + hub pages) let JS-
// rendering crawlers trigger paid leadership enrichment on every uncached
// bank page they rendered. Three guards, duplicated in leadership.js and
// mcp.js per this codebase's no-shared-module pattern:
//   1. Daily cap on NEW (uncached) enrichments, counted in Blobs.
//   2. Internal token on the leadership-background trigger, so the background
//      function can't be POSTed directly to bypass the cap.
//   3. (leadership.js only) crawler user-agents get cache reads, never a run.
const LEADERSHIP_DAILY_CAP = parseInt(process.env.LEADERSHIP_DAILY_CAP || '50', 10);
const ERROR_TTL_MS = 7 * 24 * 60 * 60 * 1000;

// Bright Data outage (2026-11-03 -> 2026-12-16): the API key had expired, so every
// leadership lookup saved in this window got no LinkedIn company page and no profile
// matches, then sat in the 90-day cache. Treat those entries as stale so the next
// visit re-runs enrichment (still gated by the daily cap). Entries in the window that
// DO have LinkedIn data, and everything saved outside it, are untouched. Safe to remove
// after 2027-03-16, when all of these entries would have expired anyway.
const BD_OUTAGE_START_MS = Date.parse('2026-11-03T00:00:00Z');
const BD_OUTAGE_END_MS = Date.parse('2026-12-16T01:30:00Z');
function savedDuringBrightDataOutage(raw) {
  if (!raw || !raw._cached_at) return false;
  if (raw._cached_at < BD_OUTAGE_START_MS || raw._cached_at > BD_OUTAGE_END_MS) return false;
  if (raw.company_linkedin_url) return false;
  const people = Array.isArray(raw.people) ? raw.people : [];
  return !people.some(p => p && p.linkedin_url);
}
function vaultInternalToken() {
  return require('crypto').createHash('sha256').update('vault-bg:' + (process.env.ANTHROPIC_API_KEY || '')).digest('hex');
}
async function claimEnrichmentSlot(store) {
  // Returns 'ok' | 'cap' | 'unavailable'. Approximate (no atomic increment in
  // Blobs) — fine for a spend ceiling.
  // FAILS CLOSED (v1.21.2): if Blobs is unreachable (e.g. NETLIFY_BLOBS_TOKEN
  // expired), pending markers can't be written either, so every poll would
  // start a NEW paid run. No Blobs = no paid enrichment.
  if (!store) return 'unavailable';
  try {
    const key = `enrich-budget-${new Date().toISOString().slice(0, 10)}`;
    const cur = (await store.get(key, { type: 'json' })) || { count: 0 };
    if (cur.count >= LEADERSHIP_DAILY_CAP) {
      console.log('[vault-budget] daily enrichment cap reached:', cur.count, '/', LEADERSHIP_DAILY_CAP);
      return 'cap';
    }
    await store.setJSON(key, { count: cur.count + 1 });
    return 'ok';
  } catch (e) {
    console.log('[vault-budget] Blobs unavailable — blocking paid enrichment (check NETLIFY_BLOBS_TOKEN):', e.message);
    return 'unavailable';
  }
}
const CRAWLER_UA = /bot\b|bot\/|crawl|spider|slurp|headless|lighthouse|bingpreview|facebookexternalhit|gptbot|claudebot|perplexitybot|ahrefs|semrush|mj12|bytespider|petalbot|yandex|baiduspider|duckduckbot|applebot|googleother|google-notebooklm|google-extended|chatgpt-user|claude-user|perplexity-user|oai-searchbot/i;

// Same proven pattern as functions/mcp.js — dynamic import (not require()) because
// @netlify/blobs' CJS entry internally requires @netlify/runtime-utils, which is
// ESM-only; require() crashes with "require() of ES Module ... not supported".
// This is also a legacy V1 function, so siteID/token must be supplied manually —
// Netlify only auto-injects Blobs context for V2/Edge functions.
async function getBlobStore() {
  try {
    const { getStore } = await import('@netlify/blobs');
    return getStore({
      name: 'vault-leadership-cache',
      siteID: process.env.NETLIFY_SITE_ID || process.env.SITE_ID,
      token: process.env.NETLIFY_BLOBS_TOKEN || process.env.NETLIFY_API_TOKEN,
    });
  } catch (e) {
    console.log('[vault-leadership-cache] getBlobStore unavailable:', e.message);
    return null;
  }
}

async function cacheGet(key) {
  try {
    const store = await getBlobStore();
    if (!store) return null;
    const raw = await store.get(key, { type: 'json' });
    if (!raw) return null;
    if (raw._cached_at && (Date.now() - raw._cached_at) > (raw.error ? ERROR_TTL_MS : CACHE_TTL_MS)) {
      await store.delete(key).catch(() => {});
      return null;
    }
    if (savedDuringBrightDataOutage(raw)) {
      console.log('[vault-leadership-cache] STALE (saved during Bright Data outage):', key);
      return null;
    }
    console.log('[vault-leadership-cache] HIT:', key, 'age:', Math.round((Date.now() - raw._cached_at) / 3600000) + 'h');
    return raw;
  } catch (e) {
    console.log('[vault-leadership-cache] cacheGet error:', e.message);
    return null;
  }
}

async function cacheSet(key, data) {
  try {
    const store = await getBlobStore();
    if (!store) return;
    await store.setJSON(key, { ...data, _cached_at: Date.now() });
    console.log('[vault-leadership-cache] STORED:', key);
  } catch (e) {
    console.log('[vault-leadership-cache] cacheSet error:', e.message);
  }
}

async function cacheDelete(key) {
  try {
    const store = await getBlobStore();
    if (!store) return;
    await store.delete(key);
  } catch (e) {
    console.log('[vault-leadership-cache] cacheDelete error:', e.message);
  }
}

// Find the bank's own LinkedIn company page via a SERP search — bank LinkedIn
// URLs don't follow a guessable pattern, so this has to be a search, not a
// direct lookup. Best-effort: returns null on any failure rather than
// throwing, since the core name/title data shouldn't depend on this succeeding.
// DEAD CODE as of the leadership-background.js architectural change: the
// main GET handler below no longer calls this directly (it hands off to
// leadership-background.js, which has its own copy with generous timeouts
// instead of this one's tight deadline-racing version). Left in place only
// because deleting unused code correctly, with full confidence nothing else
// references it, needs more careful checking than this session had time for
// — safer to mark clearly than to risk a silent breakage. Not called from
// anywhere in this file anymore; if you're debugging a LinkedIn company-
// search issue, you want functions/leadership-background.js, not this.
async function findCompanyLinkedInUrl(bankName, city, state, debugSink, deadline) {
  const apiKey = process.env.BRIGHTDATA_API_KEY;
  if (!apiKey) return null;
  // NOTE: deliberately NOT using a "site:" operator here. Confirmed via direct
  // testing that Google/Bright Data treats site:-qualified queries as much more
  // bot-like and applies far stricter anti-abuse measures — this exact query
  // pattern was timing out or getting CAPTCHA'd consistently across an entire
  // day of testing, while the identical search minus "site:linkedin.com" (just
  // natural language, filtering organic results client-side afterward)
  // succeeded cleanly and immediately. This was the actual root cause behind
  // a full day of "company URL search returns null" investigation.
  const q = `"${bankName}" ${city} ${state} linkedin company page`;

  // Each attempt gets its OWN fresh AbortController + timeout. A single
  // shared 8s timer covering two sequential calls + a delay between them
  // was a real bug: it aborted the retry attempt mid-flight whenever the
  // first call plus the delay already ate into most of the 8s, which is
  // easy to hit with real network latency. Found by direct comparison —
  // a manual call to Bright Data succeeded cleanly while this function
  // still returned null for the identical query.
  const doSerpCall = async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 14000);
    try {
      const resp = await fetch('https://api.brightdata.com/request', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({
          zone: BRIGHTDATA_SERP_ZONE,
          url: `https://www.google.com/search?q=${encodeURIComponent(q)}`,
          format: 'json',
          data_format: 'parsed_light',
        }),
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (!resp.ok) return { ok: false, reason: `HTTP ${resp.status}` };
      const j = await resp.json();
      // Bright Data returns a structured error even on 200 (e.g. Google served a
      // CAPTCHA) rather than throwing — check for it explicitly instead of
      // blindly attempting JSON.parse(j.body), which throws on an empty body
      // and gets silently swallowed as "no match found" otherwise. CAPTCHAs
      // are a known, expected, intermittent failure mode of any Google-SERP
      // based search, not specific to any one bank name — worth one retry.
      const errCode = j.headers?.['x-brd-error-code'];
      if (errCode || !j.body) {
        return { ok: false, reason: `Bright Data SERP error: ${errCode || 'empty body'} (status_code ${j.status_code})` };
      }
      const parsed = typeof j.body === 'string' ? JSON.parse(j.body) : j;
      const organic = parsed.organic || parsed.organic_results || [];
      const hit = organic.find(o => (o.link || '').includes('linkedin.com/company/'));
      return { ok: true, url: hit ? hit.link : null };
    } catch (e) {
      clearTimeout(timer);
      return { ok: false, reason: e.name === 'AbortError' ? 'timeout (>14s)' : e.message };
    }
  };

  let result = await doSerpCall();
  if (!result.ok) {
    if (debugSink) debugSink.attempt1 = result.reason;
    // Only retry on a genuine error (CAPTCHA, malformed response) — NOT on a
    // plain timeout. A timeout means the request was just slow; retrying
    // immediately costs more time without meaningfully improving the odds,
    // and this whole call is already racing Claude's own budget in parallel.
    if (result.reason.includes('timeout')) {
      console.log('[vault-linkedin] SERP attempt 1 timed out — not retrying (retrying a timeout rarely helps and costs more time)');
    } else {
      const budgetLeftMs = deadline ? deadline - Date.now() : Infinity;
      if (budgetLeftMs < 16000) {
        console.log('[vault-linkedin] SERP attempt 1 failed:', result.reason, '- skipping retry, only', Math.round(budgetLeftMs), 'ms left in budget');
        if (debugSink) debugSink.attempt2 = 'skipped (insufficient budget)';
      } else {
        console.log('[vault-linkedin] SERP attempt 1 failed:', result.reason, '- retrying once');
        await new Promise(r => setTimeout(r, 1500));
        result = await doSerpCall();
        if (debugSink) debugSink.attempt2 = result.ok ? 'succeeded' : result.reason;
      }
    }
  }
  if (!result.ok) {
    console.log('[vault-linkedin] SERP giving up for this lookup:', result.reason);
    return null;
  }
  if (debugSink) debugSink.success = true;
  return result.url;
}

// Match a named person against Bright Data's LinkedIn discover-new-profiles
// dataset, scoped to a company URL. Uses the proper trigger + poll + download
// pattern (POST /trigger -> GET /progress until "ready" -> GET /snapshot),
// bounded by an absolute deadline the caller passes in. Earlier code called
// the /scrape sync shortcut directly, which is documented to fall back to
// returning {snapshot_id, status} when the match takes too long internally —
// that shape was silently misread as "no match," which is why every lookup
// came back null even when the company URL was correct. This is the real fix.
// Verifies a matched LinkedIn profile actually has some connection to the
// target company, using the 'experience' field Bright Data returns (e.g.
// "Meta, +4 more"). Found via a real false-positive: matching "Tom Wayne" at
// The Bank of Oak Ridge returned Tom (Thomas WAYNE Busey) Busey, a Meta
// employee — his middle name is Wayne. The company_linkedin_url we pass in
// is evidently used as a soft ranking hint by Bright Data's matcher, NOT a
// hard filter, so it can confidently return someone with zero connection to
// the target company. This check extracts distinctive words from the
// company's LinkedIn slug (e.g. "the-bank-of-oak-ridge" -> "oak", "ridge")
// and requires at least one to appear in the experience string before a
// match is trusted. Conservative on purpose: a missed real match (false
// negative) is far less costly than confidently contacting the wrong person.
// Kept in sync with the identical function in functions/mcp.js.
function experienceMatchesCompany(experience, companyLinkedInUrl) {
  if (!companyLinkedInUrl) return true;
  const slug = companyLinkedInUrl.split('/company/')[1]?.split('/')[0] || '';
  const stopWords = new Set(['the','bank','of','na','national','association','inc','corp','corporation','company','llc','group','financial','trust','and','co','bancorp','bankshares']);
  // Two representations of the slug — LinkedIn slugs are inconsistent about
  // hyphenation ("the-bank-of-oak-ridge" vs "sonatabank" with no hyphen at
  // all). Splitting only on hyphens misses the second case: "sonatabank"
  // never matches "Sonata Bank" (with a space) in the experience field. Found
  // via a real false-negative — Wendell Bontrager's real experience said
  // "Sonata Bank, +6 more" and was wrongly rejected before this fix.
  const hyphenWords = slug.replace(/-/g, ' ').toLowerCase().split(/\s+/).filter(w => w.length > 2 && !stopWords.has(w));
  const concatenatedSlug = slug.replace(/-/g, '').toLowerCase();
  if (!hyphenWords.length && concatenatedSlug.length <= 3) return true;
  if (!experience) return false;
  const expLower = experience.toLowerCase();
  const expNoSpaces = expLower.replace(/[\s,]+/g, '');
  const hyphenMatch = hyphenWords.some(w => expLower.includes(w));
  const concatMatch = concatenatedSlug.length > 3 && expNoSpaces.includes(concatenatedSlug);
  return hyphenMatch || concatMatch;
}

// DEAD CODE as of the leadership-background.js architectural change — same
// situation as findCompanyLinkedInUrl above. Not called from anywhere in
// this file anymore.
async function lookupLinkedInProfile(companyUrl, fullName, deadlineMs) {
  const apiKey = process.env.BRIGHTDATA_API_KEY;
  if (!apiKey || !fullName) return null;
  const parts = fullName.trim().split(/\s+/);
  const first_name = parts[0];
  const last_name = parts.slice(1).join(' ') || parts[0];

  try {
    const triggerResp = await fetch(`https://api.brightdata.com/datasets/v3/trigger?dataset_id=${BRIGHTDATA_LINKEDIN_DATASET_ID}&include_errors=true`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
      body: JSON.stringify({ input: [{ url: companyUrl, first_name, last_name }] }),
    });
    if (!triggerResp.ok) return null;
    const { snapshot_id } = await triggerResp.json();
    if (!snapshot_id) return null;

    while (Date.now() < deadlineMs) {
      await new Promise(r => setTimeout(r, 1500));
      const progResp = await fetch(`https://api.brightdata.com/datasets/v3/progress/${snapshot_id}`, {
        headers: { 'Authorization': `Bearer ${apiKey}` },
      });
      if (!progResp.ok) return null;
      const prog = await progResp.json();
      if (prog.status === 'failed') return null;
      if (prog.status !== 'ready') continue;

      const dlResp = await fetch(`https://api.brightdata.com/datasets/v3/snapshot/${snapshot_id}?format=json`, {
        headers: { 'Authorization': `Bearer ${apiKey}` },
      });
      if (!dlResp.ok) return null;
      const arr = await dlResp.json();
      const candidates = Array.isArray(arr) ? arr : [];
      const match = candidates.find(c => c?.url && experienceMatchesCompany(c.experience, companyUrl));
      if (!match && candidates.length) {
        console.log('[vault-linkedin] REJECTED all', candidates.length, 'candidate(s) for', fullName, ':', candidates.map(c => `${c?.name} (${c?.experience})`).join(' | '));
        return null;
      }
      return match?.url || null;
    }
    console.log('[vault-linkedin] ran out of time budget polling for', fullName);
    return null;
  } catch (e) {
    console.log('[vault-linkedin] person lookup failed for', fullName, ':', e.message);
    return null;
  }
}

// DEAD CODE as of the leadership-background.js architectural change — same
// situation as findCompanyLinkedInUrl above. Not called from anywhere in
// this file anymore; the main GET handler hands off to
// leadership-background.js instead.
async function fetchLeadershipFromClaude(bankName, city, state, webAddr) {
  const overallStart = Date.now();
  const apiKey = process.env.ANTHROPIC_API_KEY;
  if (!apiKey) throw new Error('ANTHROPIC_API_KEY not configured on the server.');

  const domainHint = webAddr
    ? `Focus your search on the bank's own website: ${webAddr.replace(/^https?:\/\//i, '').split('/')[0]}. `
    : '';
  const prompt = `You are a financial research assistant. ${domainHint}Find the following specific decision-makers at the US bank "${bankName}" (FDIC-chartered, headquartered near ${city}, ${state}) — in priority order:

1. CEO or President (top executive — may hold either or both titles)
2. CIO or CTO — the technology/information leader (HIGH priority; this is who evaluates data infrastructure vendors). Community banks often don't use these exact titles — look for the closest functional equivalent, e.g. "SVP of Information Technology," "Chief Digital Officer," "VP of IT," "EVP of Technology," or similar. Use judgment on title wording, not an exact string match.
3. COO (lower priority — include only if clearly identified, skip if uncertain)

Important: banks often have a registered/charter address that differs from where their executive team actually operates — company-wide executive leadership is exactly what's wanted here, regardless of which specific office is on file with regulators. Do not discard a bank's real, published leadership team just because it's described as "company-wide" rather than tied to one specific address.

For each person, also try a quick web search for their personal LinkedIn profile (e.g. "{name} {bank name} linkedin"). Only include a linkedin_url if a real search result explicitly connects that exact person to this exact bank (e.g. the result text itself says something like "Experience: ${bankName}" or an announcement names them in that role at this bank) — never guess, infer from a common name, or supply a URL you're not directly citing from a search result. Omit the field entirely if you don't have that level of confidence; a missing LinkedIn URL costs nothing, a wrong one could mean contacting the wrong person.

Return ONLY a JSON array (no markdown, no explanation):
[{"name":"Full Name","title":"Their actual title as published","role_category":"ceo|president|cio_cto|coo","source":"URL or public record","linkedin_url":"https://linkedin.com/in/... (omit if not confidently verified)"}]

Max 4 people, one per role above. Only include people you are highly confident about based on search results. If you found no relevant information at all, return [].`;

  // Claude and the Bright Data company-URL search run in parallel — they're
  // independent, and stacking them sequentially would eat into the ~26s
  // function ceiling unnecessarily. Claude gets 19s (see functions/mcp.js for
  // the full history: 22s completed a real request at 26.3s internally,
  // dangerously close to Netlify's actual platform ceiling — 19s is the
  // safer settled value).
  const claudeController = new AbortController();
  const claudeTimer = setTimeout(() => claudeController.abort(), 19000);

  const claudePromise = fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-api-key': apiKey, 'anthropic-version': '2023-06-01' },
    body: JSON.stringify({
      model: 'claude-haiku-5-5',
      max_tokens: 1500,
      tools: [{ type: 'web_search_20250305', name: 'web_search', max_uses: 3 }],
      messages: [{ role: 'user', content: prompt }],
    }),
    signal: claudeController.signal,
  }).finally(() => clearTimeout(claudeTimer));

  const serpDebug = {};
  const [claudeSettled, companyLinkedInUrl] = await Promise.all([
    claudePromise.then(r => ({ ok: true, resp: r })).catch(e => ({ ok: false, error: e })),
    findCompanyLinkedInUrl(bankName, city, state, serpDebug, overallStart + 24000),
  ]);

  if (!claudeSettled.ok) {
    const e = claudeSettled.error;
    if (e.name === 'AbortError') throw new Error('Claude API timeout (>19s).');
    throw new Error(`Claude API network error: ${e.message}`);
  }
  const resp = claudeSettled.resp;
  if (!resp.ok) {
    const text = await resp.text().catch(() => '');
    throw new Error(`Claude API returned HTTP ${resp.status}. ${text.slice(0, 200)}`);
  }

  const data = await resp.json();
  const blockTypes = (data.content || []).map(b => b.type);
  // Use the LAST text block, not the first — when the model uses the web_search tool,
  // the response can contain multiple text blocks: preliminary "I'll look into this"
  // text BEFORE the tool runs, then the actual synthesized answer AFTER search results
  // come back. Grabbing the first block risks parsing pre-search preamble as if it were
  // the final JSON answer, which fails to parse and silently returns [] — indistinguishable
  // from a genuine "no confident answer" unless you know to look for this.
  const textBlocks = (data.content || []).filter(b => b.type === 'text');
  const text = textBlocks.length ? textBlocks[textBlocks.length - 1].text : '';
  const clean = text.replace(/```json|```/g, '').trim();
  const debug = { stop_reason: data.stop_reason, block_types: blockTypes, text_block_count: textBlocks.length, last_text_preview: clean.slice(0, 400), serp_debug: serpDebug };

  let people = [];
  if (clean) {
    // The model sometimes adds a preamble sentence before the JSON array despite being
    // told "no explanation" — extract just the [...] substring rather than requiring the
    // ENTIRE response to be pure JSON.
    const jsonMatch = clean.match(/\[[\s\S]*\]/);
    const jsonStr = jsonMatch ? jsonMatch[0] : clean;
    if (jsonStr !== '[]') {
      try { people = JSON.parse(jsonStr); } catch (e) { people = []; }
    }
  }
  // Claude's self-reported linkedin_url (if any) — kept separate from
  // linkedin_url itself so it's never conflated with a Bright-Data-verified
  // match. See functions/mcp.js for the full rationale (kept in sync between
  // both files); used below only as a labeled fallback.
  const claudeCandidateUrls = people.map(p => p.linkedin_url || null);

  // Enrich with a LinkedIn profile URL — ONLY for priority-role people, so
  // Bright Data credits and time budget aren't spent on anyone outside the
  // actual buying committee. Whatever wall-clock time is left (floor 1.5s)
  // gets raced against the lookups as a group; if it doesn't finish in time,
  // everyone gets linkedin_url: null rather than extending total time further.
  const elapsedMs = Date.now() - overallStart;
  const remainingBudgetMs = Math.max(1500, 23000 - elapsedMs);
  const linkedinDeadline = Date.now() + remainingBudgetMs;

  if (companyLinkedInUrl && people.length) {
    const priorityIdx = people
      .map((p, i) => ({ p, i }))
      .filter(({ p }) => PRIORITY_ROLES.has(p.role_category));

    const lookupPromise = Promise.allSettled(
      priorityIdx.map(({ p }) => lookupLinkedInProfile(companyLinkedInUrl, p.name, linkedinDeadline))
    );
    const timeoutPromise = new Promise(resolve => setTimeout(() => resolve(null), remainingBudgetMs));
    const linkedinResults = await Promise.race([lookupPromise, timeoutPromise]);

    people = people.map((p, i) => ({ ...p, linkedin_url: null, linkedin_source: null }));
    if (linkedinResults !== null) {
      priorityIdx.forEach(({ i }, j) => {
        const verified = linkedinResults[j].status === 'fulfilled' ? linkedinResults[j].value : null;
        if (verified) {
          people[i].linkedin_url = verified;
          people[i].linkedin_source = 'brightdata_verified';
        } else if (claudeCandidateUrls[i]) {
          people[i].linkedin_url = claudeCandidateUrls[i];
          people[i].linkedin_source = 'ai_search_unverified';
        }
      });
    } else {
      console.log('[vault-linkedin] enrichment phase skipped — out of time budget (', remainingBudgetMs, 'ms remaining)');
      priorityIdx.forEach(({ i }) => {
        if (claudeCandidateUrls[i]) {
          people[i].linkedin_url = claudeCandidateUrls[i];
          people[i].linkedin_source = 'ai_search_unverified';
        }
      });
    }
  } else {
    people = people.map((p, i) => {
      const claudeUrl = claudeCandidateUrls[i];
      return { ...p, linkedin_url: claudeUrl || null, linkedin_source: claudeUrl ? 'ai_search_unverified' : null };
    });
  }

  if (!people.length) {
    console.log('[vault-leadership] model returned genuinely empty result');
    return { people: [], company_linkedin_url: companyLinkedInUrl, debug };
  }
  console.log('[vault-leadership] found', people.length, 'people');
  return { people, company_linkedin_url: companyLinkedInUrl, debug };
}

exports.handler = async function (event) {
  const corsHeaders = {
    'Access-Control-Allow-Origin': '*',
    'Access-Control-Allow-Methods': 'GET, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Content-Type': 'application/json',
  };

  if (event.httpMethod === 'OPTIONS') {
    return { statusCode: 204, headers: corsHeaders, body: '' };
  }

  const params = event.queryStringParameters || {};
  const action = params.action || '';

  // ── action=trigger / action=check ────────────────────────────────────────
  // Lets the BROWSER itself trigger and poll a LinkedIn match client-side,
  // with no per-call timeout risk — a live page visit isn't bound by any
  // single Netlify function's ~26s ceiling the way get_bank_leadership is,
  // because the waiting happens in the browser's own JS (index.html), not
  // inside one function invocation. This is what makes "click the name,
  // land on LinkedIn" work automatically for any website visitor, not just
  // via the MCP bulk workflow.
  if (action === 'trigger') {
    const companyUrl = (params.company_linkedin_url || '').trim();
    const fullName = (params.full_name || '').trim();
    const triggerCert = (params.cert || '').trim();
    if (!companyUrl || !fullName) {
      return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Required params "company_linkedin_url" and "full_name" missing.' }) };
    }
    try {
      const apiKey = process.env.BRIGHTDATA_API_KEY;
      if (!apiKey) throw new Error('BRIGHTDATA_API_KEY not configured on the server.');
      const parts = fullName.split(/\s+/);
      const first_name = parts[0];
      const last_name = parts.slice(1).join(' ') || parts[0];
      const resp = await fetch(`https://api.brightdata.com/datasets/v3/trigger?dataset_id=${BRIGHTDATA_LINKEDIN_DATASET_ID}&include_errors=true`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Authorization': `Bearer ${apiKey}` },
        body: JSON.stringify({ input: [{ url: companyUrl, first_name, last_name }] }),
      });
      if (!resp.ok) throw new Error(`Bright Data trigger returned HTTP ${resp.status}`);
      const { snapshot_id } = await resp.json();
      if (!snapshot_id) throw new Error('No snapshot_id returned.');
      // Always remember company_linkedin_url so the check step can verify
      // the eventual match — not just when a cert is provided.
      await cacheSet(`linkedin-pending-${snapshot_id}`, { cert: triggerCert || null, full_name: fullName, company_linkedin_url: companyUrl });
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ snapshot_id, status: 'triggered' }) };
    } catch (e) {
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'failed', error: e.message }) };
    }
  }

  if (action === 'check') {
    const snapshotId = (params.snapshot_id || '').trim();
    if (!snapshotId) {
      return { statusCode: 400, headers: corsHeaders, body: JSON.stringify({ error: 'Required param "snapshot_id" missing.' }) };
    }
    try {
      const apiKey = process.env.BRIGHTDATA_API_KEY;
      if (!apiKey) throw new Error('BRIGHTDATA_API_KEY not configured on the server.');
      const progResp = await fetch(`https://api.brightdata.com/datasets/v3/progress/${snapshotId}`, { headers: { 'Authorization': `Bearer ${apiKey}` } });
      if (!progResp.ok) throw new Error(`Progress check HTTP ${progResp.status}`);
      const prog = await progResp.json();
      if (prog.status === 'failed') return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'failed' }) };
      if (prog.status !== 'ready') return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'running' }) };

      const dlResp = await fetch(`https://api.brightdata.com/datasets/v3/snapshot/${snapshotId}?format=json`, { headers: { 'Authorization': `Bearer ${apiKey}` } });
      if (!dlResp.ok) throw new Error(`Snapshot download HTTP ${dlResp.status}`);
      const arr = await dlResp.json();
      const candidates = Array.isArray(arr) ? arr : [];
      const pending = await cacheGet(`linkedin-pending-${snapshotId}`);
      // Verify against every candidate, not just the top-ranked one — Bright
      // Data's matcher treats company_linkedin_url as a soft ranking hint,
      // not a hard filter, and can confidently rank an unrelated same-named
      // person first (confirmed: "Tom Wayne" at The Bank of Oak Ridge
      // returned a Meta employee whose middle name happens to be Wayne).
      // Checking only arr[0] meant a real match further down the candidate
      // list was silently discarded the moment the top one failed
      // verification (confirmed: the real Alicia Wade — COO, Sovereign Bank
      // — was missed this way on a common-enough name). See
      // experienceMatchesCompany in functions/mcp.js for the same check
      // (kept in sync between both files).
      const match = candidates.find(c => c?.url && experienceMatchesCompany(c.experience, pending?.company_linkedin_url)) || null;

      if (candidates.length && !match) {
        console.log('[vault-linkedin] REJECTED all', candidates.length, 'candidate(s):', candidates.map(c => `${c?.name} (${c?.experience})`).join(' | '), '| expected company:', pending?.company_linkedin_url);
        return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'not_found', rejected_reason: 'experience did not mention target company — likely false match, not a real profile' }) };
      }

      if (match?.url) {
        // Write back into the shared leadership cache — same mechanism as the
        // MCP side, so this bank's cache entry is permanently updated for
        // every future visitor/user regardless of which surface resolved it.
        try {
          if (pending?.cert) {
            const leadershipKey = `leadership-${pending.cert}`;
            const existing = await cacheGet(leadershipKey);
            if (existing?.people?.length) {
              const idx = existing.people.findIndex(p => p.name === pending.full_name);
              if (idx !== -1) {
                existing.people[idx].linkedin_url = match.url;
                await cacheSet(leadershipKey, { people: existing.people, company_linkedin_url: existing.company_linkedin_url });
              }
            }
          }
        } catch (e) { /* non-fatal */ }
        return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'ready', linkedin_url: match.url }) };
      }
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'not_found' }) };
    } catch (e) {
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ status: 'failed', error: e.message }) };
    }
  }

  const cert = (params.cert || '').trim();
  const name = (params.name || '').trim();
  const city = (params.city || '').trim();
  const state = (params.state || '').trim();
  const webAddr = (params.webAddr || '').trim() || null;
  const wantDebug = params.debug === '1';
  const bypassCache = params.nocache === '1';
  // peek=1: cache-only read, used by the search-results list to show whatever's
  // already cached instantly (~150-200ms) without ever running the 8-25s
  // Claude+Bright Data pipeline synchronously. On a miss it returns empty
  // immediately rather than falling through — the caller (index.html) is
  // expected to separately kick off a normal (non-peek) background call for
  // any misses it wants auto-enriched. Never writes to cache itself.
  const peekOnly = params.peek === '1';

  if (!cert || !name) {
    return {
      statusCode: 400,
      headers: corsHeaders,
      body: JSON.stringify({ error: 'Required params "cert" and "name" missing.' }),
    };
  }

  const cacheKey = `leadership-${cert}`;

  try {
    if (!bypassCache) {
      const cached = await cacheGet(cacheKey);
      if (cached) {
        return {
          statusCode: 200,
          headers: corsHeaders,
          body: JSON.stringify({
            people: cached.people || [],
            company_linkedin_url: cached.company_linkedin_url || null,
            _cache: { hit: true, age_hours: Math.round((Date.now() - cached._cached_at) / 3600000) },
          }),
        };
      }
    }

    // Crawlers (Googlebot/Bingbot render JS) get cache reads only — never a
    // paid enrichment run. Treated exactly like a peek.
    const ua = (event.headers && (event.headers['user-agent'] || event.headers['User-Agent'])) || '';
    if (peekOnly || CRAWLER_UA.test(ua)) {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify({ people: [], company_linkedin_url: null, _cache: { hit: false, peek: true } }),
      };
    }

    // Not cached, not a peek. Rather than running the search inline and
    // racing Netlify's real ~26s ceiling (confirmed live: "Security Bank,"
    // Tulsa OK, failed 5/5 times synchronously because its generic name
    // forces the search to wade through unrelated same-named banks
    // elsewhere), hand off to a background function with a genuinely
    // generous budget (~15 min) and return a pending status. The front end
    // polls this same endpoint again a few seconds later.
    const pendingKey = `leadership-pending-${cert}`;
    const pending = await cacheGet(pendingKey);
    if (pending && (Date.now() - pending._cached_at) < PENDING_TTL_MS) {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify({ status: 'pending', started_at: new Date(pending._cached_at).toISOString() }),
      };
    }

    const slot = await claimEnrichmentSlot(await getBlobStore());
    if (slot === 'unavailable') {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify({ people: [], status: 'unavailable', error: 'Leadership lookups are temporarily unavailable. Please try again later.' }),
      };
    }
    if (slot === 'cap') {
      return {
        statusCode: 200,
        headers: corsHeaders,
        body: JSON.stringify({ people: [], status: 'daily_limit', message: 'Daily limit for new leadership lookups reached. Already-researched banks still return instantly; try this one again tomorrow.' }),
      };
    }

    await cacheSet(pendingKey, { started: true });

    const siteUrl = process.env.URL || 'https://vaultbot.ai';
    try {
      await fetch(`${siteUrl}/.netlify/functions/leadership-background`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-vault-internal': vaultInternalToken() },
        body: JSON.stringify({ cert, name, city, state, webAddr }),
      });
    } catch (e) {
      console.log('[vault-leadership] failed to trigger background enrichment for', cert, ':', e.message);
      await cacheDelete(pendingKey);
      return { statusCode: 200, headers: corsHeaders, body: JSON.stringify({ people: [], error: `Failed to start enrichment: ${e.message}` }) };
    }

    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({ status: 'pending' }),
    };
  } catch (e) {
    console.log('[vault-leadership] error:', e.message);
    // Fail soft — client already falls back to "No leadership data found" on empty/error
    return {
      statusCode: 200,
      headers: corsHeaders,
      body: JSON.stringify({ people: [], error: e.message }),
    };
  }
};
