import fs from "node:fs";
import { build } from "esbuild";
const demo = fs.readFileSync("index.html", "utf8");
const url = process.env.SUPABASE_URL,
  key = process.env.SUPABASE_PUBLISHABLE_KEY;
fs.mkdirSync("public", { recursive: true });
fs.writeFileSync("public/demo.html", demo);
if (!url && !key && process.env.VERCEL_ENV !== "production") {
  fs.writeFileSync("public/index.html", demo);
  console.log("Demo only. Set Supabase variables for live mode.");
} else {
  if (
    !/^https:\/\/[a-z0-9]+\.supabase\.co$/.test(url) ||
    !/^sb_publishable_[\w-]+$/.test(key)
  )
    throw Error("Expected the Supabase URL and publishable browser key");
  const bundle = await build({
    stdin: {
      contents:
        'import {createClient} from "@supabase/supabase-js"; window.asideClient=createClient;',
      resolveDir: process.cwd(),
    },
    bundle: true,
    format: "iife",
    platform: "browser",
    minify: true,
    write: false,
  });
  const live = demo.replace(
    "const demo = true;",
    () =>
      "const demo = false; const config=" + JSON.stringify({ url, key }) + ";",
  );
  if (live === demo) throw Error("Missing live flag");
  new Function(live.split("<script>")[1].split("</script>")[0]);
  fs.writeFileSync(
    "public/index.html",
    live.replace(
      "<script>",
      () =>
        "<script>" +
        bundle.outputFiles[0].text.replace(/<\/script/gi, "<\\/script") +
        "</script><script>",
    ),
  );
}
