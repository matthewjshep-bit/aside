# Aside

A buddy list and private conversation panel for AI chats. Open **Buddies** to see who is around. Select someone to open a dedicated message window with their name, availability and away message in the title bar.

## Try the demo

Open `index.html` in a browser. No package installation or account is required. Send a message, star it, change topics, or try **Tag into chat**. The people and replies are simulated. Refreshing clears the demo.

## Build and test

Use Node.js 22.13 or later. There are no runtime package dependencies.

```sh
npm test
npm run build
```

The tests exercise the MCP handshake, access controls, invitation flow, shared conversation replies and demo controls using in-memory SQLite and a simulated DOM. They do not verify remote host compatibility.

| Target | Output | Behavior |
| --- | --- | --- |
| Static hosting or Vercel | `public/index.html` | Standalone demo |
| Cloudflare Worker with D1 | `dist/server/index.js` | Demo at `/`, remote MCP endpoint at `/mcp` |

## Run a two-person pilot

1. Build the project. Copy `wrangler.example.jsonc` to `wrangler.jsonc`. Create a D1 database and put its ID in the configuration. Keep the binding name `DB`.
2. Deploy the Worker with Wrangler. The server initializes its tables on first authenticated use. Access to buddy data stays disabled until the secret is configured.
3. Set the Worker secret `ASIDE_KEYS` to a JSON object mapping each participant's unique, stable alias to a different random key of at least 32 characters. Generate keys with a password manager. Never commit them or paste them in chat. Restrict and rate-limit access to the endpoint before sharing.
4. Connect the HTTPS endpoint ending in `/mcp` in a client with MCP Apps support. Ask it to open Aside. Enter your individual key in the card and pick your display name. Use the same key on another compatible client to see your conversations.
5. In **Buddies**, select **+** to create an invitation. Send the single-use code privately. Your buddy enters it under **+** and accepts. Codes expire after 15 minutes.

## What gets shared

**Tag into chat** lets you paste a copy, review it and invite a buddy. Use a blank line between messages. The recipient sees the title before accepting and can then reply to each block. The original AI thread stays separate. Later turns, files and private history are never imported automatically.

Visible cards poll every 6.5 seconds. A buddy appears offline after 65 seconds without activity. Invisible hides the status message. Pins are personal. The panel shows up to 150 recent messages and ten conversation copies per pair. Removing a buddy hides past conversations until you reconnect.

## Pilot boundaries

Use fictional test data. This prototype uses shared service storage with individual access keys. It has no end-to-end encryption, OAuth or automatic deletion. The service stores messages and copies in readable form. Your host handles widget tool calls, including credentials. Use a trusted host that supports private widget results, app-only tools and interactive resources. Fullscreen and background behavior depend on the host.
