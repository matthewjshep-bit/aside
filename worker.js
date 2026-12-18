const uri = "ui://aside/buddies-v1.html",
  resource = {
    uri,
    name: "Aside",
    mimeType: "text/html;profile=mcp-app",
    _meta: {
      ui: {
        prefersBorder: true,
        csp: { connectDomains: [], resourceDomains: [] },
      },
    },
  };
const str = { type: "string" },
  schema = (properties, required = []) => ({
    type: "object",
    properties,
    required,
    additionalProperties: false,
  });
const tools = [
  {
    name: "open_aside",
    description:
      "Open the Aside buddy list or a chat. Provide a buddy name, topic and draft only if requested. Nothing is sent automatically.",
    inputSchema: schema({ buddy: str, topic: str, draft: str }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: uri }, "openai/outputTemplate": uri },
  },
  {
    name: "aside_controls",
    description: "Private buddy widget operations.",
    inputSchema: schema(
      {
        op: {
          type: "string",
          enum: [
            "start",
            "sync",
            "invite",
            "accept",
            "status",
            "send",
            "pin",
            "remove",
            "share",
            "joinCopy",
            "dismiss",
            "reply",
          ],
        },
        buddy: str,
        text: str,
        topic: str,
        id: str,
        anchor: str,
        token: str,
        mode: str,
        name: str,
        invite: str,
      },
      ["op"],
    ),
    _meta: {
      ui: { visibility: ["app"] },
      "openai/visibility": "private",
      "openai/widgetAccessible": true,
    },
  },
];
const sql = [
  "CREATE TABLE IF NOT EXISTS users (id TEXT PRIMARY KEY,name TEXT,mode TEXT,note TEXT,seen INTEGER)",
  "CREATE TABLE IF NOT EXISTS invites (code TEXT PRIMARY KEY,owner TEXT,expires INTEGER)",
  "CREATE TABLE IF NOT EXISTS links (a TEXT,b TEXT,PRIMARY KEY(a,b))",
  "CREATE TABLE IF NOT EXISTS msgs (id TEXT PRIMARY KEY,src TEXT,dst TEXT,topic TEXT,body TEXT,sent INTEGER)",
  "CREATE INDEX IF NOT EXISTS pairtime ON msgs(src,dst,sent)",
  "CREATE TABLE IF NOT EXISTS copies (id TEXT PRIMARY KEY,src TEXT,dst TEXT,title TEXT,body TEXT,status TEXT,created INTEGER)",
  "CREATE TABLE IF NOT EXISTS comments (id TEXT PRIMARY KEY,copy TEXT,anchor INTEGER,src TEXT,body TEXT,sent INTEGER)",
  "CREATE TABLE IF NOT EXISTS pins (user TEXT,msg TEXT,PRIMARY KEY(user,msg))",
];
const check = (ok, msg) => {
    if (!ok) throw Error(msg);
  },
  clean = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const uuid = () => crypto.randomUUID().replaceAll("-", "");
const payload = (text, meta = {}) => ({
  content: [{ type: "text", text }],
  _meta: meta,
});
async function idFor(env, a) {
  // Standalone: explicit high-entropy, per-person passkeys supplied only in the widget.
  if (env.ASIDE_KEYS) {
    let keys;
    try {
      keys = JSON.parse(env.ASIDE_KEYS);
    } catch {
      throw Error("Check access key configuration.");
    }
    check(
      keys &&
        typeof keys === "object" &&
        !Array.isArray(keys) &&
        new Set(Object.values(keys)).size === Object.keys(keys).length,
      "Check access key configuration.",
    );
    const found = Object.entries(keys).find(
      ([id, key]) =>
        typeof key === "string" && key.length >= 32 && key === a.token,
    );
    check(found, "Enter your private access key.");
    return found[0];
  }
  throw Error("Set the ASIDE_KEYS secret before connecting.");
}
async function act(req, env, a) {
  const me = await idFor(env, a),
    db = env.DB,
    now = Date.now(),
    who = clean(a.buddy, 180);
  const stmt = (s, ...args) => db.prepare(s).bind(...args),
    one = (...args) => stmt(...args).first(),
    all = async (...args) => (await stmt(...args).all()).results,
    run = (...args) => stmt(...args).run();
  await db.batch(sql.map((s) => db.prepare(s)));
  let user = await one("SELECT * FROM users WHERE id=?", me);
  if (!user && a.op === "start") {
    const n = clean(a.name, 30);
    check(n, "Enter a display name.");
    await run(
      "INSERT OR IGNORE INTO users VALUES(?,?,'Online','',?)",
      me,
      n,
      now,
    );
  }
  user = await one("SELECT * FROM users WHERE id=?", me);
  if (!user) return { needsName: true };
  let invite;
  if (a.op === "invite") {
    invite = uuid();
    await db.batch([
      stmt("DELETE FROM invites WHERE owner=? OR expires<?", me, now),
      stmt("INSERT INTO invites VALUES(?,?,?)", invite, me, now + 900000),
    ]);
  } else if (a.op === "accept") {
    const owner = await one(
      "DELETE FROM invites WHERE code=? AND expires>? AND owner<>? RETURNING owner",
      clean(a.invite, 64),
      now,
      me,
    );
    check(owner, "That invite is invalid, expired or already used.");
    const [x, y] = [owner.owner, me].sort();
    await run("INSERT OR IGNORE INTO links VALUES(?,?)", x, y);
  } else if (a.op === "status") {
    check(
      ["Online", "Away", "Focus", "Invisible"].includes(a.mode),
      "Unknown status.",
    );
    await run(
      "UPDATE users SET mode=?,note=? WHERE id=?",
      a.mode,
      clean(a.text, 90),
      me,
    );
  } else if (
    ["send", "pin", "remove", "share", "joinCopy", "dismiss", "reply"].includes(
      a.op,
    )
  ) {
    const [x, y] = [who, me].sort();
    check(
      await one("SELECT 1 FROM links WHERE a=? AND b=?", x, y),
      "Connect with that buddy first.",
    );
    if (a.op === "remove")
      await run("DELETE FROM links WHERE a=? AND b=?", x, y);
    if (a.op === "share") {
      const title = clean(a.topic, 40);
      check(
        title && typeof a.text === "string" && a.text.length <= 100000,
        "Add a title and up to 100,000 characters.",
      );
      let blocks;
      try {
        blocks = JSON.parse(a.text);
      } catch {}
      check(
        Array.isArray(blocks) &&
          blocks.length > 0 &&
          blocks.length <= 500 &&
          blocks.every((t) => typeof t === "string" && t.trim()),
        "Choose 1–500 messages.",
      );
      await run(
        "INSERT INTO copies VALUES(?,?,?,?,?,'pending',?)",
        uuid(),
        me,
        who,
        title,
        JSON.stringify(blocks),
        now,
      );
    }
    if (a.op === "joinCopy" || a.op === "dismiss") {
      const found = await one(
        "SELECT id FROM copies WHERE id=? AND dst=? AND src=? AND status='pending'",
        a.id,
        me,
        who,
      );
      check(found, "Invitation unavailable.");
      if (a.op === "dismiss")
        await run("DELETE FROM copies WHERE id=? AND status='pending'", a.id);
      else await run("UPDATE copies SET status='joined' WHERE id=?", a.id);
    }
    if (a.op === "reply") {
      const copy = await one(
        "SELECT body FROM copies WHERE id=? AND status='joined' AND ((src=? AND dst=?) OR (dst=? AND src=?))",
        a.id,
        me,
        who,
        me,
        who,
      );
      const pos = Number(a.anchor),
        text = clean(a.text, 1200);
      check(
        copy &&
          Number.isInteger(pos) &&
          pos >= 0 &&
          pos < JSON.parse(copy.body).length &&
          text &&
          a.text.length <= 1200,
        "Choose an available message and enter a reply.",
      );
      await run(
        "INSERT INTO comments VALUES(?,?,?,?,?,?)",
        uuid(),
        a.id,
        pos,
        me,
        text,
        now,
      );
    }
    if (a.op === "send") {
      const text = clean(a.text, 1200);
      check(text && a.text.length <= 1200, "Enter 1–1200 characters.");
      await run(
        "INSERT INTO msgs VALUES(?,?,?,?,?,?)",
        uuid(),
        me,
        who,
        clean(a.topic, 40) || "General",
        text,
        now,
      );
    }
    if (a.op === "pin") {
      check(
        await one(
          "SELECT id FROM msgs WHERE id=? AND ((src=? AND dst=?) OR (src=? AND dst=?))",
          a.id,
          me,
          who,
          who,
          me,
        ),
        "Unknown message.",
      );
      if (await one("SELECT 1 FROM pins WHERE user=? AND msg=?", me, a.id))
        await run("DELETE FROM pins WHERE user=? AND msg=?", me, a.id);
      else await run("INSERT OR IGNORE INTO pins VALUES(?,?)", me, a.id);
    }
  }
  if (now - user.seen > 12000)
    await run("UPDATE users SET seen=? WHERE id=?", now, me);
  const self = await one("SELECT name,mode,note FROM users WHERE id=?", me);
  const peers = await all(
    "SELECT u.* FROM users u JOIN links l ON (l.a=? AND l.b=u.id) OR (l.b=? AND l.a=u.id) ORDER BY u.name",
    me,
    me,
  );
  const friends = peers.map((p) => {
    const offline = p.mode === "Invisible" || now - p.seen > 65000;
    return {
      id: p.id,
      name: p.name,
      mode: offline ? "Offline" : p.mode,
      note: offline ? "" : p.note,
    };
  });
  const waiting = await all(
    "SELECT DISTINCT src FROM copies WHERE dst=? AND status='pending'",
    me,
  );
  for (const f of friends) f.waiting = waiting.some((r) => r.src === f.id);
  const selected = friends.find((p) => p.id === who);
  const messages = selected
    ? (
        await all(
          "SELECT m.id,m.src,m.topic,m.body,m.sent,p.msg AS pinned FROM msgs m LEFT JOIN pins p ON p.msg=m.id AND p.user=? WHERE (src=? AND dst=?) OR (src=? AND dst=?) ORDER BY m.sent DESC LIMIT 150",
          me,
          me,
          who,
          who,
          me,
        )
      )
        .reverse()
        .map((m) => ({
          id: m.id,
          mine: m.src === me,
          text: m.body,
          topic: m.topic,
          at: m.sent,
          pin: !!m.pinned,
        }))
    : [];
  const copies = [];
  if (selected) {
    const items = await all(
      "SELECT * FROM copies WHERE (src=? AND dst=?) OR (dst=? AND src=?) ORDER BY created DESC LIMIT 10",
      me,
      who,
      me,
      who,
    );
    for (const c of items) {
      const accepted = c.status === "joined";
      const replies = accepted
        ? await all(
            "SELECT src,anchor,body FROM comments WHERE copy=? ORDER BY sent",
            c.id,
          )
        : [];
      copies.push({
        id: c.id,
        title: c.title,
        mine: c.src === me,
        accepted,
        blocks: accepted || c.src === me ? JSON.parse(c.body) : [],
        replies: replies.map((r) => ({
          mine: r.src === me,
          anchor: r.anchor,
          text: r.body,
        })),
      });
    }
  }
  return { self, friends, messages, invite, copies, selected: selected?.id };
}
async function handle(req, env, m, p) {
  if (m === "server/discover")
    return {
      supportedVersions: ["2026-07-28", "2025-11-25"],
      capabilities: { tools: {}, resources: {} },
    };
  if (m === "initialize")
    return {
      protocolVersion: [
        "2025-03-26",
        "2025-06-18",
        "2025-11-25",
        "2026-07-28",
      ].includes(p.protocolVersion)
        ? p.protocolVersion
        : "2025-11-25",
      capabilities: { tools: {}, resources: {} },
      serverInfo: { name: "aside", version: "0.4.0" },
    };
  if (m === "ping") return {};
  if (m === "resources/list") return { resources: [resource] };
  if (m === "resources/templates/list") return { resourceTemplates: [] };
  if (m === "resources/read" && p.uri === uri)
    return { contents: [{ ...resource, text: html }] };
  if (m === "tools/list") return { tools };
  if (m === "tools/call") {
    const a = p.arguments || {};
    if (p.name === "open_aside")
      return payload("Aside buddy list opened. No message sent.", {
        buddy: clean(a.buddy, 30),
        draft: clean(a.draft, 1200),
        topic: clean(a.topic, 40),
        keyRequired: !!env.ASIDE_KEYS,
      });
    if (p.name === "aside_controls") {
      try {
        return payload("Aside updated.", { state: await act(req, env, a) });
      } catch (e) {
        return {
          ...payload(
            /^(D1|SQL|Unexpected|Cannot)/.test(e.message)
              ? "Service unavailable. Check server configuration."
              : e.message,
          ),
          isError: true,
        };
      }
    }
  }
  throw Error("Unknown method");
}
export default {
  async fetch(req, env) {
    const path = new URL(req.url).pathname;
    if (path === "/")
      return new Response(demoPage, {
        headers: { "content-type": "text/html; charset=utf-8" },
      });
    if (path !== "/mcp") return new Response(null, { status: 404 });
    if (req.method !== "POST")
      return new Response(null, { status: 405, headers: { Allow: "POST" } });
    let q;
    try {
      q = await req.json();
    } catch {
      return new Response(null, { status: 400 });
    }
    if (!q || typeof q.method !== "string")
      return new Response(null, { status: 400 });
    if (q.id == null && q.method.startsWith("notifications/"))
      return new Response(null, { status: 202 });
    const base = { jsonrpc: "2.0", id: q.id ?? null };
    try {
      return Response.json(
        { ...base, result: await handle(req, env, q.method, q.params || {}) },
        { headers: { "cache-control": "no-store" } },
      );
    } catch {
      return Response.json({
        ...base,
        error: { code: -32601, message: "Unsupported method" },
      });
    }
  },
};
