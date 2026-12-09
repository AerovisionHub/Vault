# Vault for Microsoft 365 Copilot

A declarative agent named **Vault** with 6 skills and the live Vault MCP server as its action. It shows up in the Copilot **Agents** sidebar at m365.cloud.microsoft/chat.

| Piece | File | Notes |
|---|---|---|
| App manifest | `appPackage/manifest.json` | Teams/M365 manifest v1.31, developer GOiDENTIFY, LLC (MPN 7203306) |
| Agent | `appPackage/declarativeAgent.json` + `instruction.txt` | Schema v1.9, 8 conversation starters, no web search, `discourage_model_knowledge` on |
| MCP action | `appPackage/ai-plugin.json` | Plugin schema v2.4, `RemoteMCPServer` at `https://vaultbot.ai/api/mcp`, auth **None** |
| Pinned tools | `appPackage/mcp-tools.json` | 15 tools from live `tools/list`. The 4 leadership/LinkedIn tools are left out |
| Skills | `appPackage/skills/*/SKILL.md` | bank-health-check, peer-comparison, county-market-share, credit-union-snapshot, cre-concentration-review, charters-and-mergers |
| Icons | `appPackage/color.png` (192), `outline.png` (32, white on transparent) | |
| Environments | `env/.env.test`, `env/.env.prod`, `env/.env.dev` | test and prod have fixed app ids; dev is filled in by Agents Toolkit |

## Build and check

```bash
cd copilot-plugin
python3 scripts/build_package.py --env test            # -> appPackage/build/vault-copilot-test-1.0.0.zip
python3 scripts/build_package.py --env prod            # -> appPackage/build/vault-copilot-prod-1.0.0.zip
python3 scripts/build_package.py --env prod --refresh-tools   # re-pull the 15 tool definitions from the live server first
```

The script inlines the instructions, checks ASCII-only, length limits, icons, skills and pinned-tool consistency, and validates against Microsoft's schemas when given `--schemas <wiqd>/extensions/wiqd-ext-core/json-schemas`.

**Rebuild and re-upload whenever MCP tool definitions change** (new parameter, new tool): the pinned `mcp-tools.json` is what Copilot sees, not the live server. Bump `version` in `manifest.json` each time.

## Test it in iDENTIFY's tenant (Lee, on your laptop)

Prerequisites: Node.js 24.15 or later. Your account needs **Upload custom apps** turned on (Teams admin center > Teams apps > Setup policies > Global (Org-wide default) > Upload custom apps = On).

```bash
npm install -g @microsoft/wiqd          # Work IQ Dev Tools
wiqd eula accept wiqd
wiqd doctor                             # fix anything it flags
wiqd auth login --interactive           # sign in with your iDENTIFY Microsoft 365 account
wiqd auth status                        # confirm account + tenant

# Sideload the TEST package for yourself (agent appears as "Vault-test")
wiqd plugin provision package \
  --package-file appPackage/build/vault-copilot-test-1.0.0.zip \
  --output ./.prep-test --packaged-da
```

The command prints an Agent ID and a Copilot link. Open the link (or m365.cloud.microsoft/chat, then **Agents** in the sidebar, or **All agents**).

### Pass/fail checks

| # | Ask Vault-test | Pass looks like |
|---|---|---|
| 1 | Give me a health check on my bank | It asks which bank (no tool call yet) |
| 2 | Regent Bank, Tulsa OK | It calls Vault (approve the "connect" prompt if shown), shows takeaways + one table, as-of quarter, source line "Source: Vault (vaultbot.ai)..." |
| 3 | Is their CRE concentration above the 300% guideline? | Construction ~129% and total CRE ~328% of capital (Q3 2026 data), above both guidelines, with the "not an exam finding" line |
| 4 | Who is gaining deposit share in Tulsa County? | Top-10 table from FDIC Summary of Deposits, June 30 as-of |
| 5 | Give me a snapshot of Navy Federal Credit Union | ~$204 billion assets, net worth ratio ~11.65%, well capitalized |

**Fail signals:** web citations (Bing links) instead of the Vault source line; numbers that do not match vaultbot.ai; "I can't access that". Also confirm on the server side: `https://vaultbot.ai/mcp-stats.html` should show new external tool calls within a few minutes.

If something fails, capture: the prompt, a screenshot, and whether a connect/consent prompt appeared. Bring those to Microsoft office hours.

## Share and publish

| Step | Who | How |
|---|---|---|
| Share test agent with colleagues | Lee | From the Copilot agent's share option, or re-run the sideload per person |
| Org publish in iDENTIFY's tenant | Lee (admin) | Microsoft 365 admin center > **Agents > Tools > Registry > Upload** the prod ZIP, then **Agents > Tools > Plugins > Vault > Users** |
| Pilot banks | Each bank's M365 admin | See `ADMIN-INSTALL.md` |
| Marketplace | Lee in Partner Center | Offer type **Apps and Agents for M365 and Copilot**, upload the prod ZIP. Needs production auth first (see `AUTH-PLAN.md`) |
| Org catalog submission via CLI (alternative) | Lee | `wiqd plugin publish --package-file appPackage/build/vault-copilot-prod-1.0.0.zip` |

## Alternative: Microsoft 365 Agents Toolkit

This folder is also an Agents Toolkit project (`m365agents.yml`). In VS Code with Agents Toolkit 6.12+: open `copilot-plugin/`, sign in to Microsoft 365, confirm **Custom App Upload Enabled** and **Copilot Access Enabled**, then **Lifecycle > Provision** with the `dev` environment. The agent appears as "Vault-dev".
