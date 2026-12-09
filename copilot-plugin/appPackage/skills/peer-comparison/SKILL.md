---
name: peer-comparison
description: Compare one bank with 4 to 6 similar-size peers in its state on size, profitability, capital and credit quality. Use when the user asks how a bank compares with peers, similar banks, competitors of the same size, or banks in its state.
---

# Peer comparison

## When to use
- "How do we compare with similar banks in Texas?"
- "Benchmark us against banks our size."
- "Who are our peers and where do we lag?"

For a credit union, run credit-union-snapshot for the subject and up to 3 named peers the user gives, then compare in one table. Vault has no automatic credit union peer screen.

## Steps
1. search_institutions for the subject bank. Confirm the right one if several match. Keep the cert, state and total assets.
2. get_bank_profile for the subject (cert only; the default latest-8-quarters view is enough).
3. Find candidate peers. Call get_lender_rankings with the subject's state, asset_size set to the subject's tier (community = under $1 billion; regional for larger banks), and limit 50. Pick the 4 to 6 banks closest to the subject's total assets. If the user named peers, use those instead and resolve each with search_institutions.
4. get_bank_profile for each peer. Tell the user this takes a few seconds per bank.

## How to present
1. One line: subject bank, peer group definition (state, asset range), as-of quarter.
2. One comparison table with the subject in the first row and its name in bold:

| Bank | City | Total assets | ROA | NIM | Capital ratio | Noncurrent loans % |
|---|---|---|---|---|---|---|

3. Add a final row "Peer median" for each numeric column.
4. Two short lists in plain English:
   - Where the subject leads (2 or 3 items, each with the number and the peer median).
   - Where the subject lags (2 or 3 items, same format).
5. Explain ROA and NIM in a few words the first time.
6. Source line, then 2 or 3 next questions (for example loan mix vs. peers, CRE concentration, deposit share in the home county).

## Watch-outs
- Peers are chosen by state and asset size only. Say so, and offer to swap in peers the user prefers.
- Make sure every row uses the same as-of quarter. If one peer's latest quarter differs, note it.
- Dollar figures are in thousands. Convert them.
