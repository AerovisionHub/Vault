---
name: credit-union-snapshot
description: Snapshot of one credit union from NCUA 5300 data - assets, loans, shares, members, net worth ratio and capital category, ROA, loan-to-share and delinquency. Use when the user asks about a credit union's size, health or performance.
---

# Credit union snapshot

## When to use
- "Give me a snapshot of Navy Federal."
- "How is our credit union doing?"
- "What is our net worth ratio?"

## Steps
1. search_institutions with the name (add the state if given). Use a result with type "credit_union". If several match, show the top 3 (name, city, state, total assets) and ask which one. Keep the charter_number.
2. get_credit_union_profile with charter_number.

## How to present
1. One line: credit union name, city, state, and the as-of quarter.
2. Three to five takeaways, one sentence each:
   - Size: total assets, members, employees.
   - Lending: total loans and loan-to-share ratio (loans as a percent of member shares and deposits).
   - Capital: net worth ratio and NCUA capital category (well capitalized is 7% or more).
   - Earnings: ROA (return on assets, annualized).
   - Credit quality: delinquency rate.
3. One table:

| Measure | Value |
|---|---|
| Total assets | |
| Members | |
| Total loans | |
| Shares and deposits | |
| Loan-to-share | |
| Net worth ratio | |
| ROA | |
| Delinquency rate | |

4. One sentence: "This is analysis of public NCUA data, not an exam finding or investment advice."
5. Source line ("NCUA 5300 call report"), then 2 or 3 next questions from suggested_next_questions.

## Watch-outs
- Vault has the latest quarter only for credit unions; there is no multi-year history. If the user asks for a trend, say so plainly.
- Bank actions (get_bank_profile, get_loan_mix, and others that take a cert) do not work for credit unions.
- NCUA names arrive in capital letters; write them in normal title case.
- Dollar figures are under financials_thousands (in thousands). Convert them: 204364276 is $204.4 billion. Ratios are already percents under ratios_pct.
