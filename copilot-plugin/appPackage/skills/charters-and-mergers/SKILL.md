---
name: charters-and-mergers
description: List recent de novo bank charters and bank mergers, acquisitions and failures, nationally or for one state, newest first. Use for questions about new banks, de novo activity, M&A, consolidation or bank failures.
---

# New charters and mergers

## When to use
- "How many new banks were chartered this year?"
- "What mergers happened in Texas in 2026?"
- "Any bank failures recently?"

## Steps
1. For new banks: get_recent_charters with year (omit year for everything since 2023).
2. For mergers, acquisitions and failures: get_ma_activity with year and limit 50 (raise to 200 for a full year nationally).
3. If the user names a state, filter the results to that state yourself; these actions return national lists.
4. Optional: for industry context (total bank count and trend), get_industry_metrics. Tell the user it can take up to 15 seconds.

## How to present
1. One line: what was searched (charters, mergers or both), the period, national or state.
2. One sentence on the trend (for example "12 new charters so far in 2026, up from 8 in all of 2025").
3. One table per request type, newest first. Charters:

| Charter date | Bank | City, state | Total assets | Holding company |
|---|---|---|---|---|

Mergers and failures:

| Effective date | Acquirer | Acquired institution | State | Type |
|---|---|---|---|---|

4. Show up to 15 rows; offer the rest.
5. Source line ("FDIC institution and history records"), then 2 or 3 next questions (for example a health check on a new bank, county market share where a merger happened).

## Watch-outs
- FDIC records show completed transactions only. Announced deals that have not closed do not appear yet.
- These lists cover FDIC-insured banks. Credit union mergers are not included; say so if asked.
- Dollar figures are in thousands. Convert them.
