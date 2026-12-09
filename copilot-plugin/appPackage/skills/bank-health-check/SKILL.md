---
name: bank-health-check
description: Plain-English health check of one bank - growth, profitability, capital and credit quality over five years. Use when the user asks how a bank is doing, wants a health check, or asks about a bank's performance or trends.
---

# Bank health check

## When to use
- "How is First National Bank of Tulsa doing?"
- "Give me a health check on our bank."
- "Has our profitability improved over the last five years?"

If the institution turns out to be a credit union (search result type "credit_union"), use the credit-union-snapshot skill instead.

## Steps
1. search_institutions with the name the user gave (add state if they gave one). If several banks match, show the top 3 (name, city, state, total assets) and ask which one. Keep the cert.
2. get_bank_profile with cert, start_year set to five years before the current year, and frequency "annual". This gives one year-end row per year plus the latest partial year.
3. get_asset_quality_detail with cert and quarters 8 for noncurrent loans, foreclosed real estate (OREO), reserves and net charge-offs.
4. Optional, only if the user asks about funding or deposits: get_brokered_deposits with cert.

## How to present
1. One line naming the bank, city, state and the as-of quarter.
2. Three to five takeaways, one sentence each, in this order when relevant:
   - Growth: total assets and deposits, change over the period in percent.
   - Profitability: ROA (return on assets) and NIM (net interest margin), latest vs. five years ago.
   - Capital: capital ratio, latest vs. five years ago.
   - Credit quality: noncurrent loans as a percent of loans, net charge-offs, trend.
3. One table, one row per year:

| Year | Total assets | Deposits | ROA | NIM | Capital ratio | Noncurrent loans % |
|---|---|---|---|---|---|---|

4. One sentence: "This is analysis of public call-report data, not an exam finding or investment advice."
5. Source line, then 2 or 3 next questions from suggested_next_questions (for example peer comparison, loan mix and CRE concentration, branch footprint).

## Watch-outs
- Net income in call reports is year-to-date. Compare full years with full years; flag the latest partial year as year-to-date.
- ROA and ROE from FDIC are annualized.
- Dollar figures are in thousands. Write $2.4 billion, not 2401220.
- An acquisition that is announced but not closed does not appear in FDIC data yet.
- Do not call the bank "safe" or "at risk". Describe the numbers.
