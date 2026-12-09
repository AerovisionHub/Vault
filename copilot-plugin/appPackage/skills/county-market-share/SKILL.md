---
name: county-market-share
description: Show who holds bank deposits in a county, their rank and share, and who has gained or lost share over five years, with county demographics for context. Use for deposit market share, local competitors, market entry, or CRA market questions.
---

# County deposit market share

## When to use
- "Who is gaining deposit share in Tulsa County?"
- "Which banks compete with us in our county?"
- "Where is our bank strong or weak?"

## Steps
Two modes. Pick the one that fits.

County mode (the user names a county):
1. If the state is missing, ask for it. Use the county name without the word "County" (for example "Tulsa").
2. get_county_deposit_share with county, state, start_year set to five years before the latest Summary of Deposits year, and limit 10.
3. get_county_demographics with county and state for population, median family income, home value and unemployment.
4. Optional: get_branch_data for the one or two biggest movers if the user wants to know why.

Bank mode (the user names a bank and asks where it competes):
1. search_institutions to get the cert.
2. get_county_deposit_share with cert (add start_year for a five-year trend; multi-year covers the bank's top 10 counties).

## How to present
1. One line: the county (or bank), and the Summary of Deposits year. Say that this data is an annual snapshot as of June 30.
2. Two or three takeaways: who leads, who gained the most share, who lost the most share, in points of share.
3. One table, top 10 by deposits:

| Rank | Bank | Deposits | Share | Share 5 yrs ago | Change (pts) |
|---|---|---|---|---|---|

4. One sentence of market context from demographics (population, median family income).
5. Source line ("FDIC Summary of Deposits; U.S. Census ACS 5-year"), then 2 or 3 next questions (for example mortgage lending in the county, health check on the biggest gainer).

## Watch-outs
- Summary of Deposits covers FDIC-insured banks. Credit union shares are not in this data; say so if the user asks about credit unions in the market.
- Deposits are booked at the branch, so a large bank's headquarters county can look inflated.
- Dollar figures are in thousands. Convert them.
- Median FAMILY income (not household) is the basis for CRA low- and moderate-income thresholds.
