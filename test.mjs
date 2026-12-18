import worker from "./dist/server/index.js";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import assert from "node:assert/strict";
const db = new DatabaseSync(":memory:");
const DB = {
  prepare(q) {
    return {
      args: [],
      bind(...args) {
        this.args = args;
        return this;
      },
      run() {
        return db.prepare(q).run(...this.args);
      },
      first() {
        return db.prepare(q).get(...this.args);
      },
      all() {
        return { results: db.prepare(q).all(...this.args) };
      },
    };
  },
  batch(rows) {
    return rows.map((s) => s.run());
  },
};
const keys = {
  m: crypto.randomUUID(),
  d: crypto.randomUUID(),
  x: crypto.randomUUID(),
};
const env = { DB, ASIDE_KEYS: JSON.stringify(keys), ASIDE_MODE: "standalone" };
async function rpc(method, params = {}, environment = env) {
  const res = await worker.fetch(
    new Request("https://example.org/mcp", {
      method: "POST",
      body: JSON.stringify({ jsonrpc: "2.0", method, params, id: 1 }),
    }),
    environment,
  );
  const r = await res.json();
  assert.ok(r.result, JSON.stringify(r));
  return r.result;
}
async function cmd(user, op, extra = {}) {
  const r = await rpc("tools/call", {
    name: "aside_controls",
    arguments: { token: keys[user] || "bad", op, ...extra },
  });
  if (r.isError) throw Error(r.content[0].text);
  return r._meta.state;
}
test("MCP handshake, fullscreen card, no private data in open response", async () => {
  assert.ok((await rpc("initialize")).capabilities.resources);
  const u = (await rpc("tools/list")).tools[0]._meta.ui.resourceUri;
  const html = (await rpc("resources/read", { uri: u })).contents[0].text;
  assert.match(html, /const demo = false/);
  assert.match(html, /ui\/request-display-mode/);
  assert.equal(
    (await rpc("tools/call", { name: "open_aside" }))._meta.keyRequired,
    true,
  );
  await assert.rejects(cmd("bad", "sync"), /access key/);
});
test("Invite once, presence, private chat, pins, offline and removal", async () => {
  for (const name of Object.keys(keys)) await cmd(name, "start", { name });
  await assert.rejects(cmd("m", "send", { buddy: "d", text: "no" }), /Connect/);
  const { invite } = await cmd("m", "invite");
  const d = await cmd("d", "accept", { invite });
  assert.equal(d.friends.length, 1);
  await assert.rejects(cmd("x", "accept", { invite }), /invalid/);
  await cmd("d", "status", { mode: "Away", text: "brb" });
  const m = await cmd("m", "send", {
    buddy: "d",
    topic: "Release",
    text: "hello",
  });
  assert.equal(m.friends[0].note, "brb");
  assert.equal(m.messages[0].topic, "Release");
  assert.equal(
    (await cmd("d", "sync", { buddy: "m" })).messages[0].mine,
    false,
  );
  assert.equal((await cmd("x", "sync", { buddy: "m" })).messages.length, 0);
  const pinned = await cmd("m", "pin", { buddy: "d", id: m.messages[0].id });
  assert.equal(pinned.messages[0].pin, true);
  assert.equal((await cmd("d", "sync", { buddy: "m" })).messages[0].pin, false);
  await cmd("d", "status", { mode: "Invisible", text: "hidden" });
  assert.equal((await cmd("m", "sync")).friends[0].note, "");
  db.exec("UPDATE users SET seen=1 WHERE id='m'");
  assert.equal((await cmd("d", "sync")).friends[0].mode, "Offline");
  await cmd("d", "remove", { buddy: "m" });
  assert.equal((await cmd("m", "sync", { buddy: "d" })).messages.length, 0);
});
import vm from "node:vm";
import { readFileSync } from "node:fs";
test("Solo view renders friends, topic, pin and reply", async () => {
  const code = readFileSync("index.html", "utf8")
    .split("<script>")[1]
    .split("</script>")[0];
  class Element {
    constructor() {
      this.children = [];
      this.classList = {
        add() {
          this.on = true;
        },
        remove() {
          this.on = false;
        },
        toggle() {
          this.on = !this.on;
        },
        contains() {
          return !!this.on;
        },
      };
      this.value = "";
      this.style = { setProperty() {} };
    }
    showModal() {
      this.open = true;
    }
    close() {
      this.open = false;
    }
    prepend(...a) {
      this.children.unshift(...a);
    }
    append(...a) {
      this.children.push(...a);
    }
    replaceChildren(...a) {
      this.children = a;
    }
    setAttribute() {}
    addEventListener() {}
    scrollIntoView() {}
    querySelector() {
      return new Element();
    }
  }
  const nodes = {},
    getElementById = (id) => (nodes[id] ??= new Element());
  const ctx = vm.createContext({
    document: {
      getElementById,
      createElement: () => new Element(),
      addEventListener() {},
    },
    matchMedia: () => ({ matches: false }),
  });
  vm.runInContext(code, ctx);
  assert.equal(nodes.log?.children.length, 5, nodes.feedback.textContent);
  assert.equal(nodes.friends.children.length, 9);
  assert.equal(nodes.peerName.textContent, "Riley Evans");
  assert.equal(
    nodes.log.children[1].children[0].children[0].textContent,
    "You",
  );
  nodes.buddyToggle.onclick();
  assert.equal(nodes.peerName.textContent, "Aside");
  nodes.friends.children[2].onclick();
  assert.equal(nodes.peerName.textContent, "Robin Lee");
  nodes.buddyToggle.onclick();
  nodes.friends.children[1].onclick();
  assert.equal(nodes.peerName.textContent, "Riley Evans");
  nodes.tabs.children[3].onclick();
  assert.equal(nodes.log.children.length, 3);
  nodes.text.value = "hello";
  nodes.compose.onsubmit({ preventDefault() {} });
  assert.equal(nodes.log.children.length, 5);
  nodes.tabs.children[1].onclick();
  assert.equal(nodes.log.children.length, 2);
  nodes.share.onclick();
  nodes.dialogForm.onsubmit({ preventDefault() {} });
  nodes.dialogForm.onsubmit({ preventDefault() {} });
  assert.equal(nodes.compose.hidden, true);
  assert.equal(
    nodes.log.children[0].children[0].textContent,
    "Launch planning",
  );
  nodes.log.children[2].children[0].onclick();
  nodes.fields.children[1].value = "test reply";
  nodes.dialogForm.onsubmit({ preventDefault() {} });
  assert.equal(nodes.log.children[4].textContent, "You · test reply");
  nodes.log.children[0].children[1].onclick();
  assert.equal(nodes.compose.hidden, false);
});
test("Only the recipient can open an invited copy, then reply to one message", async () => {
  const { invite } = await cmd("m", "invite");
  await cmd("d", "accept", { invite });
  const { copies } = await cmd("m", "share", {
    buddy: "d",
    topic: "Launch planning",
    text: JSON.stringify(["first", "second"]),
  });
  const id = copies[0].id;
  assert.equal((await cmd("d", "sync")).friends[0].waiting, true);
  assert.deepEqual(
    (await cmd("d", "sync", { buddy: "m" })).copies[0].blocks,
    [],
  );
  await assert.rejects(cmd("m", "joinCopy", { buddy: "d", id }));
  await assert.rejects(cmd("x", "joinCopy", { buddy: "m", id }));
  await assert.rejects(
    cmd("d", "reply", { buddy: "m", id, anchor: "1", text: "before joining" }),
  );
  assert.equal(
    (await cmd("d", "joinCopy", { buddy: "m", id })).copies[0].blocks[1],
    "second",
  );
  await assert.rejects(
    cmd("d", "reply", { buddy: "m", id, anchor: "10", text: "bad index" }),
  );
  await cmd("d", "reply", { buddy: "m", id, anchor: "1", text: "ok" });
  assert.deepEqual((await cmd("m", "sync", { buddy: "d" })).copies[0].replies, [
    { mine: false, anchor: 1, text: "ok" },
  ]);
  await cmd("m", "remove", { buddy: "d" });
  assert.equal((await cmd("d", "sync", { buddy: "m" })).copies.length, 0);
});
test("preview stays offline, and the standalone worker fails closed without configured keys", async () => {
  const res = await worker.fetch(new Request("https://example.org/"), {});
  assert.equal(await res.text(), readFileSync("index.html", "utf8"));
  const args = {
    name: "aside_controls",
    arguments: { op: "sync", token: "bad" },
  };
  const result = await rpc("tools/call", args, { DB });
  assert.equal(result.isError, true);
  const duplicate = await rpc("tools/call", args, {
    DB,
    ASIDE_KEYS: JSON.stringify({ a: keys.m, b: keys.m }),
  });
  assert.equal(duplicate.isError, true);
});
