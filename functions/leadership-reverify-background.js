// One-time sweep: re-check every saved "verified" LinkedIn link in the
// leadership cache against the v2 matching rules (lib/linkedin-match.js).
//
// Why: before 2026-12-16 a person match passed if their work history shared
// any non-stopword with the bank's LinkedIn slug, so "state" or "first" was
// enough (Andover State Bank listed another bank's CFO as verified). New
// lookups use the v2 rules; this sweep fixes what was saved before.
//
// What it does, per saved bank (key leadership-<cert>):
//   - company page fails the v2 check -> entry flagged _stale, so the next
//     visit re-runs the full lookup (with the search-result text the v2 check
//     uses for generic names). Nothing is deleted.
//   - each verified person link -> real profile pulled from Bright Data (40 per
//     request), real work history checked against the bank name and page.
//     Fails -> link blanked. Profile unreadable -> link kept, counted.
//
// Started by functions/deploy-succeeded.js, continues itself in batches until
// done or the lookup cap is reached. Progress: /.netlify/functions/leadership-reverify-status
// Safe to delete this file, deploy-succeeded.js and the status function once
// the status shows done.

const crypto = require('crypto');
const { companyUrlMatchesBankName, experienceMatchesCompany } = require('../lib/linkedin-match.js');

const STATE_KEY = 'reverify-sweep-v2-state';
const PROFILE_DATASET_ID = 'gd_l1viktl72bvl7bjuj0'; // LinkedIn People Profiles, collect by URL
const LOOKUP_CAP = Number(process.env.REVERIFY_LOOKUP_CAP || 2600); // Bright Data profile lookups, whole sweep
const BATCH_SIZE = 40;
const RUN_BUDGET_MS = 11 * 60 * 1000; // background functions get 15 min
const LOCK_MS = 14 * 60 * 1000;
const VERIFIED_SOURCES = new Set(['brightdata_verified', 'ai_search_scrape_verified']);

function vaultInternalToken() {
  return crypto.createHash('sha256').update('vault-bg:' + (process.env.ANTHROPIC_API_KEY || '')).digest('hex');
}

async function getStore() {
  const { getStore } = await import('@netlify/blobs');
  return getStore({
    name: 'vault-leadership-cache',
    siteID: process.env.NETLIFY_SITE_ID || process.env.SITE_ID,
    token: process.env.NETLIFY_BLOBS_TOKEN || process.env.NETLIFY_API_TOKEN,
  });
}

function profileSlug(url) {
  const m = String(url || '').toLowerCase().match(/linkedin\.com\/in\/([^/?#]+)/);
  if (!m) return '';
  try { return decodeURIComponent(m[1]).replace(/\/+$/, ''); } catch (_) { return m[1]; }
}

async function fdicNames(certs) {
  const out = {};
  for (let i = 0; i < certs.length; i += 50) {
    const chunk = certs.slice(i, i + 50);
    const url = `https://api.fdic.gov/banks/institutions?filters=CERT:(${chunk.join(' OR ')})&fields=CERT,NAME,CITY,STALP&limit=${chunk.length}`;
    try {
      const r = await fetch(url);
      const j = await r.json();
      for (const row of (j.data || [])) {
        const d = row.data || row;
        out[String(d.CERT)] = { name: d.NAME, city: d.CITY, state: d.STALP };
      }
    } catch (e) {
      console.log('[reverify] FDIC name lookup failed:', e.message);
    }
  }
  return out;
}

// One Bright Data request for many profile URLs. Returns slug -> profile
// (only for profiles that came back with a name; errors are left out).
async function triggerProfiles(urls) {
  const apiKey = process.env.BRIGHTDATA_API_KEY;
  if (!apiKey) throw new Error('BRIGHTDATA_API_KEY missing');
  const trig = await fetch(`https://api.brightdata.com/datasets/v3/trigger?dataset_id=${PROFILE_DATASET_ID}&include_errors=true`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${apiKey}` },
    body: JSON.stringify(urls.map(url => ({ url }))),
  });
  if (!trig.ok) throw new Error(`trigger HTTP ${trig.status}`);
  const { snapshot_id } = await trig.json();
  if (!snapshot_id) throw new Error('no snapshot_id');
  return snapshot_id;
}

// Waits for a Bright Data job until deadlineMs. Returns slug -> profile, or
// null if the job is still running (the caller keeps the id and comes back).
async function collectProfiles(snapshot_id, deadlineMs) {
  const apiKey = process.env.BRIGHTDATA_API_KEY;
  while (Date.now() < deadlineMs) {
    await new Promise(r => setTimeout(r, 8000));
    const p = await fetch(`https://api.brightdata.com/datasets/v3/progress/${snapshot_id}`, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!p.ok) continue;
    const prog = await p.json();
    if (prog.status === 'failed') throw new Error('snapshot failed');
    if (prog.status !== 'ready') continue;
    const d = await fetch(`https://api.brightdata.com/datasets/v3/snapshot/${snapshot_id}?format=json`, { headers: { Authorization: `Bearer ${apiKey}` } });
    if (!d.ok) throw new Error(`download HTTP ${d.status}`);
    const arr = await d.json();
    const bySlug = {};
    for (const prof of (Array.isArray(arr) ? arr : [arr])) {
      if (!prof || !prof.name) continue;
      for (const u of [prof.input?.url, prof.input_url, prof.url, prof.linkedin_url]) {
        const s = profileSlug(u);
        if (s) bySlug[s] = prof;
      }
    }
    return bySlug;
  }
  return null;
}

function experienceText(profile) {
  const parts = [];
  if (Array.isArray(profile.experience)) {
    for (const e of profile.experience) parts.push(`${e.company || e.company_name || ''} ${e.title || e.position || ''}`);
  } else if (profile.experience) {
    parts.push(String(profile.experience));
  }
  if (profile.current_company?.name) parts.push(profile.current_company.name);
  if (profile.current_company_name) parts.push(profile.current_company_name);
  if (profile.position) parts.push(profile.position);
  return parts.join(' | ').trim();
}

async function saveState(store, state) {
  await store.setJSON(STATE_KEY, state);
}

async function continueLater() {
  const siteUrl = process.env.URL || 'https://vaultbot.ai';
  await fetch(`${siteUrl}/.netlify/functions/leadership-reverify-background`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-vault-internal': vaultInternalToken() },
    body: '{}',
  }).catch(e => console.log('[reverify] could not continue:', e.message));
}

exports.handler = async (event) => {
  const hdrs = event.headers || {};
  if ((hdrs['x-vault-internal'] || hdrs['X-Vault-Internal']) !== vaultInternalToken()) {
    return { statusCode: 403, body: '' };
  }
  const started = Date.now();
  const store = await getStore();
  let state = (await store.get(STATE_KEY, { type: 'json' })) || null;
  if (state && state.done) return { statusCode: 200, body: '' };
  if (state && state.lock_until && state.lock_until > Date.now()) {
    console.log('[reverify] another run holds the lock; exiting');
    return { statusCode: 200, body: '' };
  }

  if (!state) {
    const { blobs } = await store.list({ prefix: 'leadership-' });
    const keys = blobs.map(b => b.key).filter(k => /^leadership-\d+$/.test(k)).sort();
    state = {
      started_at: new Date().toISOString(), keys, idx: 0, lookups_used: 0, cap: LOOKUP_CAP, runs: 0,
      counts: { banks_total: keys.length, banks_checked: 0, banks_skipped_new_rules: 0, company_pages_failed: 0,
        links_checked: 0, links_kept: 0, links_blanked: 0, links_unreadable: 0, batch_errors: 0 },
      certs_links_blanked: [], certs_flagged_for_refresh: [], done: false,
    };
  }
  // Run 1 (before 1.33.1) blanked links using a check that mishandled "&"
  // and town names, and did not keep the old URL. Flag those banks for a
  // fresh lookup on their next visit instead of trusting that run's blanks.
  if (!state.repaired_run1) {
    for (const cert of state.certs_links_blanked) {
      const key = `leadership-${cert}`;
      const raw = await store.get(key, { type: 'json' }).catch(() => null);
      if (raw && !raw._stale) { raw._stale = 'reverify_run1_repair'; await store.setJSON(key, raw); }
    }
    state.repaired_run1 = state.certs_links_blanked.length;
    state.counts.links_blanked_run1_refreshed = state.counts.links_blanked;
    state.certs_links_blanked = [];
    state.counts.links_blanked = 0;
  }
  state.cap = Math.max(state.cap || 0, LOOKUP_CAP);
  state.pending_jobs = state.pending_jobs || [];
  state.pass = state.pass || 1;
  state.runs += 1;
  state.lock_until = Date.now() + LOCK_MS;
  await saveState(store, state);
  console.log('[reverify] run', state.runs, 'starting at', state.idx, '/', state.keys.length, 'lookups used', state.lookups_used);

  // Reads saved entries for these keys and lists their verified links.
  const buildWork = async (keys) => {
    const work = []; const links = [];
    for (const key of keys) {
      const raw = await store.get(key, { type: 'json' }).catch(() => null);
      if (!raw || raw.error || raw._stale) continue;
      if (raw._match_rules === 'v2' || raw._match_rules === 'v2-reverified') { state.counts.banks_skipped_new_rules++; continue; }
      const people = Array.isArray(raw.people) ? raw.people : [];
      const verified = people.map((p, i) => ({ p, i })).filter(({ p }) => p && p.linkedin_url && VERIFIED_SOURCES.has(p.linkedin_source));
      if (!verified.length && !raw.company_linkedin_url) continue;
      const wi = work.push({ key, raw, cert: key.replace('leadership-', '') }) - 1;
      for (const { p, i } of verified) links.push({ workIdx: wi, personIdx: i, url: p.linkedin_url });
    }
    if (!work.length) return { work, links };
    const names = await fdicNames([...new Set(work.map(w => w.cert))]);
    for (const w of work) w.info = names[w.cert] || (w.raw._bank_name ? { name: w.raw._bank_name, city: w.raw._city, state: w.raw._state } : null);
    return { work, links };
  };

  // Applies Bright Data results (or, with profiles === undefined, only the
  // company-page check) and saves changed entries.
  const apply = async (work, links, profiles, skipCompanyCheck) => {
    const refresh = new Set();
    if (!skipCompanyCheck) {
      for (const [wi, w] of work.entries()) {
        state.counts.banks_checked++;
        if (!w.info) continue;
        if (w.raw.company_linkedin_url && !companyUrlMatchesBankName(w.raw.company_linkedin_url, w.info.name, w.info.city, w.info.state, '')) {
          refresh.add(wi);
          w.raw._stale = 'company_page_failed_v2';
          state.counts.company_pages_failed++;
          state.certs_flagged_for_refresh.push(w.cert);
        }
      }
    }
    const changed = new Set(refresh);
    if (profiles) {
      for (const l of links) {
        const w = work[l.workIdx];
        if (refresh.has(l.workIdx) || !w.info || w.raw._stale) continue;
        const prof = profiles[profileSlug(l.url)];
        state.counts.links_checked++;
        const exp = prof ? experienceText(prof) : '';
        if (!prof || !exp) { state.counts.links_unreadable++; continue; }
        if (experienceMatchesCompany(exp, w.raw.company_linkedin_url, w.info.name, { city: w.info.city, state: w.info.state, location: prof.city || prof.location || '' })) {
          state.counts.links_kept++;
        } else {
          const person = w.raw.people[l.personIdx];
          console.log('[reverify] blanking', w.cert, person.name, person.linkedin_url, '| history:', exp.slice(0, 160));
          person.linkedin_url_before_reverify = person.linkedin_url;
          person.linkedin_source_before_reverify = person.linkedin_source;
          person.linkedin_url = null;
          person.linkedin_source = null;
          state.counts.links_blanked++;
          if (!state.certs_links_blanked.includes(w.cert)) state.certs_links_blanked.push(w.cert);
          changed.add(l.workIdx);
        }
      }
      for (const [wi, w] of work.entries()) {
        if (!w.info || refresh.has(wi) || w.raw._stale) continue;
        w.raw._match_rules = 'v2-reverified';
        changed.add(wi);
      }
    }
    for (const wi of changed) {
      const w = work[wi];
      w.raw._reverified_at = Date.now(); // _cached_at untouched: no TTL extension
      await store.setJSON(w.key, w.raw);
    }
    return refresh;
  };

  const deadlineFor = () => Math.min(started + RUN_BUDGET_MS + 2 * 60 * 1000, Date.now() + 8 * 60 * 1000);

  while (Date.now() - started < RUN_BUDGET_MS) {
    // 1. Finish a Bright Data job from an earlier batch before starting new ones.
    if (state.pending_jobs.length) {
      const job = state.pending_jobs[0];
      let profiles = null;
      try { profiles = await collectProfiles(job.snapshot_id, deadlineFor()); }
      catch (e) { console.log('[reverify] pending job failed:', e.message); profiles = false; }
      if (profiles === null && Date.now() - job.at < 60 * 60 * 1000) { await saveState(store, state); continue; }
      state.pending_jobs.shift();
      if (profiles) {
        const { work, links } = await buildWork(job.keys);
        await apply(work, links, profiles, true);
      } else {
        state.counts.batch_errors++; // left for the second pass
      }
      await saveState(store, state);
      continue;
    }

    // 2. Pass end: one second pass over anything not yet checked (batches
    // that failed before 1.34.1 were skipped; checked entries are skipped).
    if (state.idx >= state.keys.length) {
      if (state.pass === 1) { state.pass = 2; state.idx = 0; await saveState(store, state); continue; }
      break;
    }
    if (state.lookups_used >= state.cap) break;

    // 3. Next batch.
    // ~40 saved banks per batch carry roughly 25-40 verified links.
    const batchKeys = state.keys.slice(state.idx, state.idx + BATCH_SIZE);
    state.idx += batchKeys.length;
    const { work, links } = await buildWork(batchKeys);
    if (!work.length) { await saveState(store, state); continue; }
    const refresh = await apply(work, links, undefined, false);
    const toCheck = links.filter(l => !refresh.has(l.workIdx) && work[l.workIdx].info);
    if (!toCheck.length) {
      for (const [wi, w] of work.entries()) if (w.info && !refresh.has(wi)) { w.raw._match_rules = 'v2-reverified'; w.raw._reverified_at = Date.now(); await store.setJSON(w.key, w.raw); }
      await saveState(store, state);
      continue;
    }
    const urls = [...new Set(toCheck.map(l => l.url))];
    let snapshot_id;
    try { snapshot_id = await triggerProfiles(urls); }
    catch (e) { console.log('[reverify] trigger failed:', e.message); state.counts.batch_errors++; await saveState(store, state); continue; }
    state.lookups_used += urls.length;
    const jobKeys = [...new Set(toCheck.map(l => work[l.workIdx].key))];
    let profiles = null;
    try { profiles = await collectProfiles(snapshot_id, deadlineFor()); } catch (e) { profiles = false; }
    if (profiles) {
      await apply(work, links, profiles, true);
    } else if (profiles === null) {
      console.log('[reverify] job still running, will collect later:', snapshot_id);
      state.pending_jobs.push({ snapshot_id, keys: jobKeys, at: Date.now() });
    } else {
      state.counts.batch_errors++;
    }
    await saveState(store, state);
  }

  state.lock_until = 0;
  const passesDone = state.pass === 2 && state.idx >= state.keys.length;
  if (!state.pending_jobs.length && (passesDone || state.lookups_used >= state.cap)) {
    state.done = true;
    state.finished_at = new Date().toISOString();
    state.stopped_reason = passesDone ? 'all saved results checked (2 passes)' : `lookup cap (${state.cap}) reached`;
    await saveState(store, state);
    console.log('[reverify] DONE', JSON.stringify(state.counts));
    return { statusCode: 200, body: '' };
  }
  await saveState(store, state);
  await continueLater();
  return { statusCode: 200, body: '' };
};
