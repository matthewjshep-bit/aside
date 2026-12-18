import { handle } from "./worker.js";
import { test } from "node:test";
import assert from "node:assert/strict";
test("MCP exposes only the open tool and no message access", () => {
  assert.equal(handle("initialize").serverInfo.name, "aside");
  assert.deepEqual(
    handle("tools/list").tools.map((t) => t.name),
    ["open_aside"],
  );
  const uri = handle("resources/list").resources[0].uri;
  assert.equal(
    handle("resources/read", { uri }, "html").contents[0].text,
    "html",
  );
  assert.throws(() => handle("tools/call", { name: "aside_controls" }));
  const result = handle("tools/call", {
    name: "open_aside",
    arguments: { buddy: "Test", token: "private" },
  });
  assert.deepEqual(result._meta, { buddy: "Test", topic: "", draft: "" });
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
