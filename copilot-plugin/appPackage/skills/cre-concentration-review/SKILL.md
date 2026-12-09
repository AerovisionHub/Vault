---
name: cre-concentration-review
description: Check a bank's commercial real estate (CRE) and construction lending against the regulatory 100% and 300% concentration guidelines, with 36-month CRE growth. Use for CRE concentration, exam preparation, loan mix or concentration risk questions.
---

# CRE concentration review (exam prep)

## When to use
- "Is our CRE concentration a regulatory concern?"
- "Check our CRE against the 100% and 300% guidelines."
- "How has our loan mix shifted toward real estate?"

Banks only. Credit unions are not covered by this test in Vault.

## Steps
1. search_institutions for the bank. Confirm if several match. Keep the cert.
2. get_loan_mix with cert (default latest quarter) for the current regulatory CRE ratios.
3. Optional, for the trend or if the user asks how it changed: get_loan_mix with cert, start_year five years back, frequency "annual".

## The guidelines (explain in plain words)
Based on the 2006 interagency guidance on CRE concentrations (FDIC FIL-22-2006). A bank may be identified for further supervisory analysis when either:
- Construction and land development loans are 100% or more of tier 1 capital plus the allowance for credit losses, or
- Total CRE loans (excluding owner-occupied) are 300% or more of tier 1 capital plus the allowance, AND the CRE portfolio grew 50% or more in the prior 36 months.

Vault measures against tier 1 capital plus the allowance for credit losses, the basis examiners use since 2020. Vault also returns the older total-risk-based-capital view; mention it only if the user asks.

## Where the numbers are
In the get_loan_mix result, under latest_quarter.concentration_flags:
- construction_pct_of_tier1_plus_acl -> the 100% test
- regulatory_cre_pct_of_tier1_plus_acl -> the 300% test
- regulatory_cre_growth_36m_pct -> the 50% growth condition
- cre_construction_warning -> Vault's own one-line summary when a guideline is met

## How to present
1. One line: bank, city, state, as-of quarter.
2. A plain verdict for each test, for example: "Construction lending is 62% of capital, below the 100% guideline."
3. One table:

| Test | Bank's ratio | Guideline | Above or below |
|---|---|---|---|
| Construction and land development | | 100% | |
| Total CRE (non-owner-occupied) | | 300% | |
| 36-month CRE growth | | 50% | |

4. One or two sentences on what drives the number (the largest CRE categories from the loan mix).
5. Always add: "This is analysis of public call-report data, not an exam finding. Examiners also weigh risk management practices."
6. Source line, then 2 or 3 next questions (for example asset quality, peer comparison of loan mix, five-year loan mix trend).

## Watch-outs
- The 300% test needs BOTH conditions (300% and 50% growth). Being over 300% with slower growth is still worth noting, but say that the growth condition is not met.
- Do not confuse the regulatory ratios (percent of capital) with cre_and_construction_pct_of_loans (a share of loans).
- Never say the bank "fails" or "passes" an exam. Use "above" or "below" the guideline.
