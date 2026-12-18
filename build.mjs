import fs from "node:fs";
const demo = fs.readFileSync("index.html", "utf8");
const widget = demo.replace(/const demo\s*=\s*true\s*;/, "const demo = false;");
if (demo === widget) throw new Error("Cannot locate the demo flag");
new Function(widget.split("<script>")[1].split("</script>")[0]);
const server = fs.readFileSync("worker.js", "utf8");
fs.mkdirSync("dist/server", { recursive: true });
fs.mkdirSync("public", { recursive: true });
fs.writeFileSync("public/index.html", demo);
fs.writeFileSync(
  "dist/server/index.js",
  "const demoPage = " +
    JSON.stringify(demo) +
    ";\nconst html = " +
    JSON.stringify(widget) +
    ";\n" +
    server,
);
