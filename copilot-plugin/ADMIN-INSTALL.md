# Install Vault in your bank's Microsoft 365 Copilot

For your Microsoft 365 administrator. About 10 minutes.

## What Vault is
A Copilot agent that answers questions about U.S. banks and credit unions from official public data (FDIC, NCUA, CFPB HMDA, U.S. Census). Free, from iDENTIFY (GOiDENTIFY, LLC, Tulsa, Oklahoma).

## What it can and cannot see

| | |
|---|---|
| Reads | Public FDIC, NCUA, HMDA and Census data, through Vault's server at vaultbot.ai |
| Does not read | Your email, files, Teams chats, SharePoint, customer data or any of your bank's internal systems |
| Writes | Nothing. Every Vault action is read-only |
| Sends to Vault | Only the lookup itself (for example an institution name, cert number or county). See https://vaultbot.ai/privacy |
| Sign-in | None for the pilot version |
| License | Works in Microsoft 365 Copilot Chat; no Microsoft 365 Copilot license is required for agents grounded in public data |

## Steps
1. Download the Vault package (ZIP) from iDENTIFY. Do not unzip it.
2. Microsoft 365 admin center > **Agents > Tools > Registry > Upload**. Select the ZIP and review the components.
3. **Agents > Settings > Agent and plugin access**: make sure the publisher category for Vault is allowed.
4. **Agents > Tools > Plugins > Vault > Users**: choose **Specific users and groups** for a pilot (recommended), or **All users**. Save.
5. Ask one pilot user to open https://m365.cloud.microsoft/chat, select **Vault** under **Agents** (or **All agents**), and ask: "Give me a health check on [your bank], [city, state]".

Uploading, installing and setting users are separate steps; the agent appears only after step 4.

## Support
lee@goidentify.com | https://vaultbot.ai/support | Terms: https://vaultbot.ai/terms
