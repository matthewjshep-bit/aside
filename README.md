# Aside

A two-person chat experiment for the web and MCP Apps. Open the buddy list, press **+**, create a single-use code and share it privately. Your buddy enters it under **+** and accepts. Codes expire after 15 minutes. Anyone with a valid code can redeem it. Verify identities separately.

Click your name for status or sign-out. Open a buddy for messages, topics and personal stars. **Tag into chat** shares a reviewed copy. The other person must accept before reading and replying to individual blocks. Aside has no access to the surrounding AI history.

## Hosting

1. Create a dedicated Supabase project with Data API and Realtime. Run schema.sql in the SQL editor. Anonymous sign-ins are optional for guest trials. For reusable logins, provision users in Supabase Authentication with individual email and password credentials. Keep email confirmation enabled. Configure abuse protection and SMTP before wider rollout.
2. Import the repository root on Vercel. Set SUPABASE_URL to the HTTPS project origin without a trailing slash and SUPABASE_PUBLISHABLE_KEY to its sb_publishable_ browser key. Never use a service role or secret key. Deploy. Set the Supabase Site URL to the production web origin.
3. Use / for live web, /?temporary in a second tab for an independent disposable guest, and /demo.html for fictional offline data. For MCP Apps hosts add the HTTPS /mcp URL as a Streamable HTTP server, then ask to open Aside. Text-only clients cannot render the panel. The only model tool opens the widget with optional buddy, topic and draft hints. The widget connects to Supabase directly.

Guest identities are per browser. Temporary and embedded sessions end on reload. Use the same provisioned login in each client for a consistent identity. Guests cannot recover an account after signing out. Display names are unverified. Guest data remains in the database. Removing a buddy hides history until reconnection. This prototype shows the latest 150 messages and 10 copies per pair. No end-to-end encryption or background notifications.

The database checks auth.uid() and buddy membership. Private tables have no client grants. Realtime carries per-user refresh signals. Visible views refresh every 25 seconds and show idle users offline after about a minute.

## Development

Use Node 22.13 or newer. Run npm install, npm test and npm run build. With no variables, local builds show the offline demo. Open index.html directly for a dependency-free demo. The old Wrangler example is unused.

## ChatGPT integration

The desktop package in Aside.zip uses a Streamable HTTP declaration. For a personal plugin ZIP, archive the contents including the hidden .codex-plugin folder and .mcp.json at the archive root. Host policies determine which clients can install and run a server declared this way.

For ChatGPT web, use Add custom MCP server in Plugins when available. Choose the production /mcp URL and no server authentication. Authentication happens separately inside the widget. An owner-private Sites deployment can also supply a plugin when the workspace supports it.

Try “Open Aside”, “Open my chat with Alex”, and “Prepare this selected paragraph for Alex to review”. A missing or ambiguous buddy must leave the draft unapplied. Excerpts go to the hosted endpoint as tool inputs and are visible inside the review form. The buddy receives an invitation only after the user reviews and sends. The widget has no direct access to AI history. A matching name does not verify the person. Use the same provisioned account in every client for continuity.
