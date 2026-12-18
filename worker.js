import { readFileSync } from "node:fs";
const url = process.env.SUPABASE_URL;
const connectDomains = url ? [url, url.replace("https:", "wss:")] : [];
const uri = "ui://aside/buddies-v3.html",
  resource = {
    uri,
    name: "Aside",
    mimeType: "text/html;profile=mcp-app",
    _meta: {
      ui: {
        prefersBorder: true,
        csp: { connectDomains, resourceDomains: [] },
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
      "Open the Aside buddy list or a chat. Use the exact buddy display name. Include draft only if requested. Only pass excerpt for explicitly requested sharing with a named buddy, using approved visible text or a requested summary. Separate blocks with blank lines. Exclude secrets and unrelated history. The user reviews before sending.",
    inputSchema: schema({
      buddy: { ...str, maxLength: 30 },
      topic: { ...str, maxLength: 40 },
      draft: { ...str, maxLength: 1200 },
      excerpt: {
        ...str,
        maxLength: 12000,
        description:
          "Optional approved text for the review dialog. Requires buddy.",
      },
    }),
    annotations: { readOnlyHint: true, openWorldHint: false },
    _meta: { ui: { resourceUri: uri }, "openai/outputTemplate": uri },
  },
];
const clean = (s, n) => (typeof s === "string" ? s.trim().slice(0, n) : "");
const payload = (text, meta) => ({
  content: [{ type: "text", text }],
  _meta: meta,
});
export function handle(m, p = {}, html = "") {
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
      serverInfo: { name: "aside", version: "0.6.0" },
    };
  if (m === "ping") return {};
  if (m === "resources/list") return { resources: [resource] };
  if (m === "resources/templates/list") return { resourceTemplates: [] };
  if (m === "resources/read" && p.uri === uri)
    return { contents: [{ ...resource, text: html }] };
  if (m === "tools/list") return { tools };
  if (m === "tools/call") {
    const a = p.arguments || {};
    if (
      p.name === "open_aside" &&
      a.excerpt !== undefined &&
      (typeof a.excerpt !== "string" ||
        !clean(a.buddy, 30) ||
        a.buddy.length > 30 ||
        a.excerpt.length > 12000 ||
        !a.excerpt.trim())
    )
      return {
        ...payload(
          "Choose one buddy and an excerpt of up to 12000 characters.",
        ),
        isError: true,
      };
    if (p.name === "open_aside")
      return payload(
        "Aside requested. Review any draft inside the widget. No message sent.",
        {
          buddy: clean(a.buddy, 30),
          ...(a.excerpt ? { excerpt: a.excerpt } : {}),
          draft: clean(a.draft, 1200),
          topic: clean(a.topic, 40),
        },
      );
  }
  throw Error("Unsupported method or argument");
}
export default function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  const html = readFileSync(process.cwd() + "/public/index.html", "utf8");
  if (!html.includes("const demo = false;"))
    return res.status(503).json({ error: "Live mode unconfigured" });
  if (req.method === "GET")
    return res.status(200).json({
      name: "Aside",
      version: "0.6.0",
      tool: "open_aside",
      transport: "POST /mcp",
      widget: "ready",
    });
  if (req.method !== "POST") return res.status(405).end();
  const body = req.body;
  if (body?.jsonrpc !== "2.0" || typeof body.method !== "string")
    return res.status(400).json({
      jsonrpc: "2.0",
      id: null,
      error: { code: -32600, message: "Invalid request" },
    });
  if (body.id === undefined) return res.status(202).end();
  const base = { jsonrpc: "2.0", id: body.id };
  try {
    return res
      .status(200)
      .json({ ...base, result: handle(body.method, body.params, html) });
  } catch {
    return res.status(200).json({
      ...base,
      error: { code: -32601, message: "Unknown method or argument" },
    });
  }
}
