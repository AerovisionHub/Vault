// Run: node qa/linkedin-match.test.js
// Every case here is a real Vault match decision (history in lib/linkedin-match.js).
const { companyUrlMatchesBankName: co, experienceMatchesCompany: ex } = require('../lib/linkedin-match.js');
const L = s => `https://www.linkedin.com/company/${s}`;
let fail = 0;
const t = (name, got, want) => { const ok = got === want; if (!ok) fail++; console.log(ok ? 'PASS' : 'FAIL', name, ok ? '' : `(got ${got}, want ${want})`); };

console.log('-- company page belongs to the bank --');
t('Hominy rejects 1st Trust Bank (2026-12-16 false match)', co('https://se.linkedin.com/company/1st-trust-bank', '1st Bank in Hominy', 'Hominy', 'OK', '1st Trust Bank | LinkedIn'), false);
t('Bank of Hydro rejects north-valley-bank', co(L('north-valley-bank'), 'Bank of Hydro', 'Hydro', 'OK', ''), false);
t('Security Bank Tulsa accepts sbtulsa', co(L('sbtulsa'), 'Security Bank', 'Tulsa', 'OK', ''), true);
t('First National Bank OK accepts fnbok', co(L('fnbok'), 'First National Bank', 'Tulsa', 'OK', ''), true);
t('Sonata Bank accepts sonatabank', co(L('sonatabank'), 'Sonata Bank', 'Bryn Mawr', 'PA', ''), true);
t('AVB Bank accepts avbbank', co(L('avbbank'), 'AVB Bank', 'Broken Arrow', 'OK', ''), true);
t('Triad Bank accepts triadbank', co(L('triadbank'), 'Triad Bank', 'Tulsa', 'OK', ''), true);
t('Bank7 accepts bank7', co(L('bank7'), 'Bank7', 'Oklahoma City', 'OK', ''), true);
t('Valliance accepts valliance-bank', co(L('valliance-bank'), 'Valliance Bank', 'Oklahoma City', 'OK', ''), true);
t('Bank of Oak Ridge accepts the-bank-of-oak-ridge', co(L('the-bank-of-oak-ridge'), 'The Bank of Oak Ridge', 'Oak Ridge', 'NC', ''), true);
t('Oak Ridge rejects oakland-bank (substring trap)', co(L('oakland-bank'), 'The Bank of Oak Ridge', 'Oak Ridge', 'NC', ''), false);
t('Union State Bank KS accepts union-state-bank---kansas', co(L('union-state-bank---kansas'), 'Union State Bank', 'Arkansas City', 'KS', ''), true);
t('Western State Bank accepts wsbks (acronym+state)', co(L('wsbks'), 'The Western State Bank', 'Garden City', 'KS', ''), true);
t('Citizens State Bank Moundridge rejects bare page, no place', co(L('the-citizens-state-bank'), 'The Citizens State Bank', 'Moundridge', 'KS', 'The Citizens State Bank | LinkedIn Banking'), false);
t('Citizens State Bank Moundridge accepts when result names Moundridge', co(L('the-citizens-state-bank'), 'The Citizens State Bank', 'Moundridge', 'KS', 'The Citizens State Bank | Moundridge, Kansas'), true);
t('First State Bank rejects first-state-bank-of-texas', co(L('first-state-bank-of-texas'), 'First State Bank', 'Norton', 'KS', ''), false);
t('American Heritage Bank rejects heritage-bank-of-commerce', co(L('heritage-bank-of-commerce'), 'American Heritage Bank', 'Sapulpa', 'OK', ''), false);
t('American Heritage Bank accepts own page tied to Sapulpa', co(L('american-heritage-bank'), 'American Heritage Bank', 'Sapulpa', 'OK', 'American Heritage Bank | Sapulpa, Oklahoma'), true);
t('Mabrey Bank rejects citizens-security-bank (old name, no shared word)', co(L('citizens-security-bank'), 'Mabrey Bank', 'Bixby', 'OK', ''), false);
t('First Bank of Owasso accepts firstbankowasso', co(L('firstbankowasso'), 'First Bank of Owasso', 'Owasso', 'OK', ''), true);
t('First Bank of Owasso rejects first-bank (generic)', co(L('first-bank'), 'First Bank of Owasso', 'Owasso', 'OK', ''), false);
t('First Oklahoma Bank accepts own page tied to Oklahoma', co(L('first-oklahoma-bank'), 'First Oklahoma Bank', 'Jenks', 'OK', 'First Oklahoma Bank | Jenks, OK'), true);

t('Oak Ridge rejects ridgewood-bank', co(L('ridgewood-bank'), 'The Bank of Oak Ridge', 'Oak Ridge', 'NC', ''), false);
t('Oak Ridge rejects run-together oakbank (one of two words)', co(L('oakbank'), 'The Bank of Oak Ridge', 'Oak Ridge', 'NC', ''), false);
t('Oak Ridge accepts run-together thebankofoakridge', co(L('thebankofoakridge'), 'The Bank of Oak Ridge', 'Oak Ridge', 'NC', ''), true);
t('FNB&T Broken Arrow accepts fnbtba (acronym)', co(L('fnbtba'), 'First National Bank & Trust of Broken Arrow', 'Broken Arrow', 'OK', ''), true);
t('FNB&T Broken Arrow rejects arrow-bank (one of two words)', co(L('arrow-bank'), 'First National Bank & Trust of Broken Arrow', 'Broken Arrow', 'OK', ''), false);

t('Stockgrowers Ashland rejects the Wabaunsee County Stockgrowers page (live, 2026-12-16)', co(L('stockgrowers-state-bank'), 'The Stockgrowers State Bank of Ashland, Kansas', 'Ashland', 'KS', 'Stockgrowers State Bank | LinkedIn. Stockgrowers State Bank (SSB or Stockgrowers) has served Wabaunsee county and surrounding communities for over 110 years.'), false);
t('Stockgrowers Ashland accepts same slug when result names Ashland', co(L('stockgrowers-state-bank'), 'The Stockgrowers State Bank of Ashland, Kansas', 'Ashland', 'KS', 'Stockgrowers State Bank | Ashland, Kansas'), true);
t('Bank without town in name unaffected (Goppert)', co(L('goppert-state-service-bank'), 'Goppert State Service Bank', 'Garnett', 'KS', 'Goppert State Service Bank | LinkedIn'), true);
t('Stockgrowers rejects town-only slug ashland-bank', co(L('ashland-bank'), 'The Stockgrowers State Bank of Ashland, Kansas', 'Ashland', 'KS', ''), false);
t('Union State Bank of Everest accepts usbeverest', co(L('usbeverest'), 'The Union State Bank of Everest', 'Everest', 'KS', ''), true);
t('Union State Bank of Everest rejects bare union-state-bank', co(L('union-state-bank'), 'The Union State Bank of Everest', 'Everest', 'KS', ''), false);
t('Goppert accepts goppert-state-service-bank', co(L('goppert-state-service-bank'), 'Goppert State Service Bank', 'Garnett', 'KS', ''), true);
t('Andover State Bank accepts andover-state-bank', co(L('andover-state-bank'), 'Andover State Bank', 'Andover', 'KS', ''), true);

console.log('-- person work history names the bank --');
t('Tom Wayne rejected (Meta employee)', ex('Meta, +4 more', L('the-bank-of-oak-ridge'), 'The Bank of Oak Ridge'), false);
t('Kevin Reid accepted (Oak Ridge)', ex('Bank of Oak Ridge, +2 more', L('the-bank-of-oak-ridge'), 'The Bank of Oak Ridge'), true);
t('Wendell Bontrager accepted (Sonata, run-together slug)', ex('Sonata Bank, +6 more', L('sonatabank')), true);
t('Michael Molepske rejected (UnitedHealth)', ex('UnitedHealth Group, +3 more', L('bank-first-n-a-'), 'Bank First'), false);
t('Hominy Kevin Lowe rejected even with the wrong page', ex('1st Global Advisors, +3 more', 'https://se.linkedin.com/company/1st-trust-bank', '1st Bank in Hominy'), false);
t('Generic word alone rejected: "State Farm" for Union State Bank', ex('State Farm, +2 more', L('union-state-bank---kansas'), 'Union State Bank'), false);
t('Union State Bank person accepted', ex('Union State Bank, +3 more', L('union-state-bank---kansas'), 'Union State Bank'), true);
t('Same person accepted without bank name (MCP check path)', ex('Union State Bank, +3 more', L('union-state-bank---kansas')), true);
t('AVB accepted', ex('AVB Bank | President', L('avbbank'), 'AVB Bank'), true);
t('No company page: bank name still enforced', ex('First Trust Bank, +1 more', null, '1st Bank in Hominy'), false);
t('No company page: real Hominy history accepted', ex('First National Bank in Hominy | President', null, '1st Bank in Hominy'), true);
t('Vietnamese-localized experience with no company rejected', ex(', hon 7 to chuc khac', L('sonatabank'), 'Sonata Bank'), false);
t('Empty experience rejected', ex('', L('avbbank'), 'AVB Bank'), false);

t('Andover: CFO elsewhere rejected ("state" alone no longer counts)', ex('BancFirst, +2 more; Oklahoma State University', L('andover-state-bank'), 'Andover State Bank'), false);
t('Andover: real employee accepted', ex('Andover State Bank, +1 more', L('andover-state-bank'), 'Andover State Bank'), true);

t('F&M State Bank: "&" in history matches (sweep run 1 bug)', ex('Farmers & Merchants State Bank | CFO', null, 'Farmers & Merchants State Bank'), true);
t('Liberty Trust & Savings Bank: history with "and" matches', ex('Liberty Trust and Savings Bank, +2 more', null, 'Liberty Trust & Savings Bank'), true);
t('F&M State Bank: different F&M bank name still rejected', ex('Farmers & Merchants Bank of Long Beach', null, 'Farmers & Merchants State Bank'), false);

t('Underwood: name without town + MN location accepted', ex('Farmers State Bank | CEO', null, 'Farmers State Bank of Underwood', {city:'Underwood', state:'MN', location:'Fergus Falls, Minnesota, United States'}), true);
t('Underwood: name without town, wrong state rejected', ex('Farmers State Bank | CEO', null, 'Farmers State Bank of Underwood', {city:'Underwood', state:'MN', location:'Dallas, Texas'}), false);
t('Pierz: F&M State Bank + MN accepted', ex('Farmers & Merchants State Bank, +2 more', null, 'Farmers and Merchants State Bank of Pierz', {city:'Pierz', state:'MN', location:'Pierz, MN'}), true);
t('Underwood: no opts keeps strict behavior', ex('Farmers State Bank | CEO', null, 'Farmers State Bank of Underwood'), false);

console.log(fail ? `\n${fail} FAILED` : '\nALL PASS');
process.exit(fail ? 1 : 0);
