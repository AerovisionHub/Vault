// Shared LinkedIn matching rules for Vault's leadership enrichment.
//
// Used by functions/leadership-background.js (the live enrichment pipeline),
// functions/mcp.js (check_linkedin_match) and functions/leadership.js. Before
// this module, each file carried its own copy of these checks and they had to
// be patched three times for every fix (Sonata Bank, Tom Wayne, Bank of Hydro).
//
// Two questions, both answered conservatively. A missed match costs Lee a
// LinkedIn link; a wrong match puts the wrong person in front of a salesperson.
//   1. companyUrlMatchesBankName: is this LinkedIn company page really the bank?
//   2. experienceMatchesCompany: does this person's work history really name it?
//
// Why the rewrite (2026-12-16): both checks treated any shared word outside a
// short stopword list as proof. "1st Bank in Hominy" matched the page for
// "1st Trust Bank" because both contain "1st", and that page then vouched for
// an unrelated Kevin Lowe whose history also said "1st". Words that dozens of
// banks share (first, citizens, state, heritage...) are now never enough on
// their own. Distinctive words must match, or the whole name must match AND be
// tied to the right place.

// Words that many unrelated banks and credit unions share. A match on these
// alone proves nothing.
const GENERIC = new Set([
  'bank', 'banks', 'banking', 'banc', 'bancorp', 'bancorporation', 'bancshares', 'bankshares',
  'trust', 'company', 'co', 'corp', 'corporation', 'inc', 'llc', 'ltd', 'na', 'n', 'a', 'ssb', 'fsb',
  'national', 'association', 'assn', 'state', 'savings', 'loan', 'loans', 'federal', 'credit', 'union',
  'fcu', 'cu', 'financial', 'finance', 'group', 'holding', 'holdings', 'services', 'service',
  'first', 'second', 'third', 'fourth', 'fifth', 'citizens', 'citizen', 'farmers', 'farmer', 'merchants',
  'peoples', 'people', 'community', 'communities', 'security', 'american', 'america', 'united', 'home',
  'county', 'city', 'exchange', 'commerce', 'commercial', 'guaranty', 'guarantee', 'heritage', 'capital',
  'pioneer', 'liberty', 'valley', 'central', 'southern', 'northern', 'western', 'eastern', 'north', 'south',
  'east', 'west', 'southwest', 'southeast', 'northwest', 'northeast', 'midwest', 'mid', 'great', 'plains',
  'independent', 'mutual', 'cooperative', 'coop', 'farm', 'family', 'premier', 'summit', 'legacy', 'frontier',
  'alliance', 'enterprise', 'mainstreet', 'main', 'street', 'town', 'country', 'regional', 'region', 'county',
  'employees', 'members', 'member', 'teachers', 'schools', 'educators', 'industrial', 'investors', 'investment',
]);

// Words that carry no meaning in a name.
const FILLERS = new Set(['the', 'of', 'in', 'at', 'and', 'for', 'by', 'on', 'de', 'la', 'le', 'to']);

const STATES = {
  al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado',
  ct: 'connecticut', de: 'delaware', dc: 'columbia', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho',
  il: 'illinois', in: 'indiana', ia: 'iowa', ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine',
  md: 'maryland', ma: 'massachusetts', mi: 'michigan', mn: 'minnesota', ms: 'mississippi', mo: 'missouri',
  mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'hampshire', nj: 'jersey', nm: 'mexico', ny: 'york',
  nc: 'carolina', nd: 'dakota', oh: 'ohio', ok: 'oklahoma', or: 'oregon', pa: 'pennsylvania', ri: 'rhode',
  sc: 'carolina', sd: 'dakota', tn: 'tennessee', tx: 'texas', ut: 'utah', vt: 'vermont', va: 'virginia',
  wa: 'washington', wv: 'virginia', wi: 'wisconsin', wy: 'wyoming', pr: 'puerto',
};
const STATE_WORDS = new Set([
  ...Object.values(STATES),
  'new', 'island', 'district', 'rico', 'okla', 'tenn', 'tex', 'kan', 'kans', 'mich', 'minn', 'wis', 'ark', 'ala',
]);

const ORDINALS = { '1st': 'first', '2nd': 'second', '3rd': 'third', '4th': 'fourth', '5th': 'fifth' };

function normalizeText(text) {
  return String(text || '')
    .toLowerCase()
    .normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/&/g, ' and ')
    .replace(/\b(\d+)(st|nd|rd|th)\b/g, m => ORDINALS[m] || m)
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function tokens(text) {
  const t = normalizeText(text);
  return t ? t.split(' ') : [];
}

function isGeneric(w) {
  return GENERIC.has(w) || STATE_WORDS.has(w) || FILLERS.has(w) || /^\d+$/.test(w);
}

// Words that actually identify this institution: "hominy", "owasso", "sonata",
// "bank7", "avb". Two-letter tokens are too ambiguous to count.
function distinctiveTokens(text) {
  return [...new Set(tokens(text).filter(w => w.length >= 3 && !isGeneric(w)))];
}

// The whole name run together without fillers: "The Bank, N.A." -> "bankna".
function nameConcat(text) {
  return tokens(text).filter(w => !FILLERS.has(w)).join('');
}

function slugFromCompanyUrl(url) {
  let slug = String(url || '').split('/company/')[1]?.split(/[/?#]/)[0] || '';
  try { slug = decodeURIComponent(slug); } catch (_) { /* keep raw */ }
  // LinkedIn de-duplicates slugs with a numeric suffix ("first-state-bank-3").
  return slug.replace(/-+\d+$/, '');
}

// LinkedIn serves the same page on country subdomains (se.linkedin.com,
// uk.linkedin.com). Store one canonical form.
function canonicalCompanyUrl(url) {
  const slug = String(url || '').split('/company/')[1]?.split(/[/?#]/)[0];
  return slug ? `https://www.linkedin.com/company/${slug}` : url;
}

function stateName(state) {
  const s = String(state || '').toLowerCase().trim();
  return STATES[s] || (s.length > 2 ? s : '');
}

// Initials of the meaningful words: "First National Bank of Oklahoma" -> "fnbo".
function initials(text) {
  return tokens(text).filter(w => !FILLERS.has(w)).map(w => w[0]).join('');
}

function containsWord(haystackTokens, word) {
  return haystackTokens.includes(word);
}

// True when a run-together slug can be split into known pieces with `word`
// among them: "thebankofoakridge" -> the|bank|of|oak|ridge. Known pieces are
// generic words, fillers, state words, the bank's own identifying words and
// the place. Guards against "oaklandbank" counting as "oak".
function splitsIntoKnown(joined, word, distinct, place) {
  const known = new Set([...GENERIC, ...FILLERS, ...STATE_WORDS, ...distinct, ...[...place].filter(Boolean)]);
  const memo = new Map();
  const walk = (i, used) => {
    if (i === joined.length) return used;
    const key = `${i}:${used}`;
    if (memo.has(key)) return memo.get(key);
    let ok = false;
    for (let j = i + 1; j <= joined.length && !ok; j++) {
      const piece = joined.slice(i, j);
      if (known.has(piece) && piece.length >= 2) ok = walk(j, used || piece === word);
    }
    memo.set(key, ok);
    return ok;
  };
  return walk(0, false);
}

// 1. Does this LinkedIn company page belong to this bank?
//    snippet = the search result's title + description, used to tie a generic
//    name ("Citizens State Bank") to the right town.
function companyUrlMatchesBankName(companyUrl, bankName, city, state, snippet) {
  if (!companyUrl || !bankName) return false;
  const slug = slugFromCompanyUrl(companyUrl);
  const slugTokens = tokens(slug.replace(/-/g, ' '));
  const slugJoined = slugTokens.join('');
  if (!slugJoined) return false;

  const cityJoined = tokens(city).join('');
  const st = stateName(state);
  const stAbbr = String(state || '').toLowerCase().trim();
  const place = new Set([cityJoined, st, stAbbr].filter(Boolean));

  // Acronym slugs: "fnbok" (First National Bank + OK), "sbtulsa" (Security Bank + Tulsa).
  // Also try the initials without the town ("usb" + "everest" for The Union
  // State Bank of Everest), since the town usually follows spelled out.
  const cityWords = new Set(tokens(city));
  const iniNoCity = tokens(bankName).filter(w => !FILLERS.has(w) && !cityWords.has(w)).map(w => w[0]).join('');
  for (const ini of new Set([initials(bankName), iniNoCity])) {
    if (ini.length < 2 || !slugJoined.startsWith(ini)) continue;
    const rest = slugJoined.slice(ini.length);
    if (rest === '' && ini.length >= 3) return true;
    if (rest && place.has(rest)) return true;
  }

  const distinct = distinctiveTokens(bankName);
  if (distinct.length) {
    // Identifying words must be in the slug: as their own word, or inside a
    // run-together slug where everything around them is generic ("avbbank",
    // "thebankofoakridge", but not "oaklandbank" for Oak Ridge). Names with two
    // or more identifying words ("Oak Ridge", "Broken Arrow") need two.
    const runTogether = slugTokens.length === 1;
    const inSlug = d =>
      containsWord(slugTokens, d) ||
      (runTogether && d.length >= 3 && splitsIntoKnown(slugJoined, d, distinct, place));
    // The town in a bank's name ("...of Ashland", "...in Hominy") is often
    // dropped from its LinkedIn slug, so it doesn't count toward the two-word
    // rule, and it can't stand in for the bank's own name when the bank has one
    // ("ashland-bank" is not Stockgrowers State Bank of Ashland).
    const cityTokens = new Set(tokens(city));
    const own = distinct.filter(d => !cityTokens.has(d));
    if (!own.length) return distinct.filter(inSlug).length >= Math.min(2, distinct.length);
    if (own.filter(inSlug).length < Math.min(2, own.length)) return false;
    // The legal name includes the town but the page doesn't: several banks can
    // share the rest of the name (two "Stockgrowers State Bank"s in Kansas), so
    // the search result itself must name the town.
    const townInName = distinct.some(d => cityTokens.has(d));
    const townInSlug = [...cityTokens].some(c => c.length > 2 && (containsWord(slugTokens, c) || slugJoined.includes(c)));
    if (townInName && !townInSlug) {
      const snip = ` ${normalizeText(snippet)} `;
      return cityJoined.length > 2 && (snip.includes(` ${tokens(city).join(' ')} `) || snip.replace(/ /g, '').includes(cityJoined));
    }
    return true;
  }

  // Generic-only name ("First State Bank", "The Bank, N.A."). Many banks share
  // it, so the whole name must match AND be tied to the right place: the place
  // is in the slug, or the search result itself names the city or state.
  const full = nameConcat(bankName);
  if (full.length < 5) return false;
  let rest = null;
  if (slugJoined === full) rest = '';
  else if (slugJoined.startsWith(full)) rest = slugJoined.slice(full.length);
  else if (slugJoined.startsWith('the' + full)) rest = slugJoined.slice(full.length + 3);
  if (rest === null) return false;
  if (rest && place.has(rest)) return true;
  if (rest) return false;
  const snip = ` ${normalizeText(snippet)} `;
  return [...place].some(p => p.length > 2 && snip.includes(` ${p} `)) ||
    (cityJoined.length > 2 && snip.replace(/ /g, '').includes(cityJoined));
}

// 2. Does this person's LinkedIn work history name the bank?
//    bankName is optional but makes the check far stronger, and it is the only
//    thing to check against when no company page was found.
// opts (optional): { city, state, location } where city/state are the bank's
// and location is the person's own LinkedIn location.
function experienceMatchesCompany(experience, companyLinkedInUrl, bankName, opts) {
  const slug = companyLinkedInUrl ? slugFromCompanyUrl(companyLinkedInUrl) : '';
  const slugTokens = tokens(slug.replace(/-/g, ' '));
  if (!slugTokens.length && !bankName) return true; // nothing to verify against (legacy behavior)
  if (!experience) return false;

  const expTokens = tokens(experience);
  const expJoined = expTokens.join('');
  // Same run-together form as nameConcat (fillers dropped), so "Farmers &
  // Merchants State Bank" in a work history matches the bank's own name.
  const expJoinedCore = expTokens.filter(w => !FILLERS.has(w)).join('');

  const distinct = [...new Set([
    ...slugTokens.filter(w => w.length >= 3 && !isGeneric(w)),
    ...(bankName ? distinctiveTokens(bankName) : []),
  ])];
  if (distinct.some(d => containsWord(expTokens, d) || (d.length >= 6 && expJoined.includes(d)))) return true;

  // Whole-name match, for run-together slugs ("sonatabank" vs "Sonata Bank")
  // and generic-only names ("Union State Bank" vs union-state-bank---kansas).
  const phrases = new Set();
  const slugCore = slugTokens.filter(w => !FILLERS.has(w));
  if (slugCore.length) {
    phrases.add(slugCore.join(''));
    // Drop trailing place words LinkedIn adds to tell same-name banks apart.
    const trimmed = [...slugCore];
    while (trimmed.length > 1 && STATE_WORDS.has(trimmed[trimmed.length - 1])) trimmed.pop();
    phrases.add(trimmed.join(''));
  }
  if (bankName) phrases.add(nameConcat(bankName));
  if ([...phrases].some(p => p.length >= 6 && (expJoined.includes(p) || expJoinedCore.includes(p)))) return true;

  // Small banks named for their town ("Farmers State Bank of Underwood") often
  // appear in work histories without the town. Accept the name minus the town
  // only when the profile itself places the person in that town or state.
  if (bankName && opts && opts.city) {
    const cityWords = new Set(tokens(opts.city));
    const shortName = tokens(bankName).filter(w => !FILLERS.has(w) && !cityWords.has(w)).join('');
    if (shortName.length >= 8 && shortName !== nameConcat(bankName) &&
        (expJoined.includes(shortName) || expJoinedCore.includes(shortName))) {
      const where = ` ${normalizeText(`${opts.location || ''} ${experience}`)} `;
      const st = stateName(opts.state);
      const places = [tokens(opts.city).join(' '), st, String(opts.state || '').toLowerCase()].filter(p => p && p.length >= 2);
      if (places.some(p => where.includes(` ${p} `))) return true;
    }
  }
  return false;
}

module.exports = {
  companyUrlMatchesBankName,
  experienceMatchesCompany,
  canonicalCompanyUrl,
  distinctiveTokens,
  _internals: { normalizeText, tokens, nameConcat, slugFromCompanyUrl, initials },
};
