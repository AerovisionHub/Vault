# Production sign-in for the Copilot plugin (scope, not built)

## Why
Microsoft treats `auth: None` as development-only for MCP plugins; OAuth 2.1 or Microsoft Entra SSO is expected before Marketplace. MCP certification additionally requires an Azure Key Vault reference. Open question for Microsoft: is None acceptable for a public, read-only, public-data server?

## Constraint
Claude, ChatGPT, Copilot Studio and direct MCP clients use `https://vaultbot.ai/api/mcp` with no auth today. Do not break them.

## Recommended design: separate authenticated endpoint
| Item | Plan |
|---|---|
| Endpoint | New path `https://vaultbot.ai/api/mcp-m365` routed to the same `functions/mcp.js` handler. `/api/mcp` stays open |
| Method | Microsoft Entra SSO (bankers are already signed in to Microsoft 365; no second login) |
| Entra app | Multi-tenant app registration in iDENTIFY's tenant; expose an API scope (for example `access_as_user`); redirect `https://teams.microsoft.com/api/platform/v1.0/oAuthConsentRedirect`. Static registration (Entra has no dynamic client registration) |
| Token check | In the handler, when the request arrives on `/api/mcp-m365`: require a Bearer token, validate signature against Entra JWKS, `aud` = the app id URI, `iss` = any Entra tenant (multi-tenant), not expired. Reject with 401 + `WWW-Authenticate` otherwise |
| Data use | Log the tenant id (`tid`) hashed, for per-bank usage counts. Update privacy.html in the same commit |
| Consent | Request only sign-in and the Vault API scope, so a bank admin sees a minimal consent screen |
| Plugin change | `ai-plugin.json` runtime `auth` -> SSO reference registered in Teams Developer Portal; `spec.url` -> `/api/mcp-m365` |
| Fallback | If Microsoft accepts None for public data, skip all of this |

## Effort
About 1 session: Entra app registration (Lee, Azure portal), JWT validation in `mcp.js` (no new dependency: fetch JWKS + WebCrypto), Developer Portal SSO registration, re-test sideload.

## Certification track (separate, parallel)
Needs Key Vault secrets `ClientId`, `ClientSecret`, `TokenUrl`, `AzureActiveDirectoryResourceId`; grant service principal `8e91e74f-afe9-41cd-8c3f-17a9562a74ea` the Key Vault Secrets User role; manifest `authorization.referenceId` = Key Vault URI. Hold until Microsoft confirms whether the plugin submission already covers standalone MCP listing.
