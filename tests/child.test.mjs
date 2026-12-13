import assert from "node:assert/strict";
import { access } from "node:fs/promises";
import test from "node:test";
import { runtime } from "./runtime.mjs";

async function child(rt) {
  const exists = await access(new URL("../mods/my-new-menu/child.js", import.meta.url)).then(() => true, () => false);
  assert.ok(exists, "Shared child resolver and launcher are not implemented");
  return rt.import("my-new-menu/child.js");
}

test("a clicked nonfocused terminal is the parent", async () => {
  const rt = await runtime();
  rt.state.terminals.push({ address: "t9", state: "live", cwd: "/clicked", labels: { "herdr.space": "s1" } });
  const { resolveChildTarget } = await child(rt);
  assert.deepEqual(JSON.parse(JSON.stringify(resolveChildTarget({ terminal: "t9" }))),
    { parent: "t9", folder: "/clicked", space: "s1", machine: null });
});

test("current pane membership wins over an old space label", async () => {
  const rt = await runtime({
    spaces: [
      { id: "s1", machine: null, tabs: [{ id: "tab1" }] },
      { id: "s2", machine: null, tabs: [{ id: "tab2" }] },
    ],
    panes: [{ terminal: "t9", tab: "tab2", cwd: "/two", focused: true }],
    terminals: [{ address: "t9", state: "live", cwd: "/two", labels: { "herdr.space": "s1" } }],
  });
  const { resolveChildTarget } = await child(rt);
  assert.equal(resolveChildTarget({ terminal: "t9" }).space, "s2");
  assert.equal(resolveChildTarget({ space: "s2" }).parent, "t9");
});

test("a space uses its focused terminal, never another space's focus", async () => {
  const rt = await runtime({
    focused: { terminal: "elsewhere", space: "s2", cwd: "/wrong" },
    panes: [{ terminal: "t3", tab: "tab1", cwd: "/three", focused: false }, { terminal: "t4", tab: "tab1", cwd: "/four", focused: true }],
    terminals: [{ address: "t3", state: "live", cwd: "/three" }, { address: "t4", state: "live", cwd: "/four" }],
  });
  const { resolveChildTarget } = await child(rt);
  assert.equal(resolveChildTarget({ space: "s1" }).parent, "t4");
});

test("a space skips dead terminals when falling back", async () => {
  const rt = await runtime({
    panes: [{ terminal: "dead", tab: "tab1", cwd: "/dead", focused: true }, { terminal: "t3", tab: "tab1", cwd: "/three" }],
    terminals: [{ address: "dead", state: "finished", cwd: "/dead" }, { address: "t3", state: "live", cwd: "/three" }],
  });
  const { resolveChildTarget } = await child(rt);
  assert.equal(resolveChildTarget({ space: "s1" }).parent, "t3");
});

test("a hidden nested child inherits its ancestor's space but keeps its own cwd", async () => {
  const rt = await runtime();
  rt.state.terminals.push({ address: "t8", state: "live", parent: "t1", cwd: "/child", labels: {} });
  const { resolveChildTarget } = await child(rt);
  assert.equal(resolveChildTarget({ terminal: "t8" }).parent, "t8");
  assert.equal(resolveChildTarget({ terminal: "t8" }).folder, "/child");
});

test("dead, missing and folderless clicked terminals cannot fall back to focus", async () => {
  const rt = await runtime();
  rt.state.terminals.push({ address: "dead", state: "finished", cwd: "/dead" }, { address: "empty", state: "live", labels: { "herdr.space": "s1" } });
  const { resolveChildTarget } = await child(rt);
  for (const terminal of ["dead", "missing", "empty"]) assert.equal(resolveChildTarget({ terminal }), null);
});

test("remote children launch on their machine with local core IDs", async () => {
  const rt = await runtime({
    spaces: [{ id: "vps/s1", machine: "vps", tabs: [{ id: "vps/tab1" }] }],
    panes: [{ terminal: "vps/t1", tab: "vps/tab1", cwd: "/srv/app" }],
    terminals: [{ address: "vps/t1", state: "live", cwd: "/srv/app", labels: { "herdr.space": "s1" } }],
  });
  const { resolveChildTarget, launchChild } = await child(rt);
  assert.equal(await launchChild(resolveChildTarget({ terminal: "vps/t1" }), rt.state.agents[0]), "t2");
  const args = rt.state.launches[0];
  assert.equal(args[args.indexOf("--parent") + 1], "t1");
  assert.equal(args[args.indexOf("--label") + 1], "herdr.space=s1");
  assert.equal(args[args.indexOf("--on") + 1], "vps");
  assert.deepEqual(args.slice(args.indexOf("--") + 1), ["copilot"]);
});

test("a parent that exits after the menu opened is not launched", async () => {
  const rt = await runtime();
  const { resolveChildTarget, launchChild } = await child(rt);
  const target = resolveChildTarget({ terminal: "t1" });
  rt.state.terminals[0].state = "finished";
  await assert.rejects(launchChild(target, rt.state.agents[0]));
  assert.equal(rt.state.launches.length, 0);
});

test("hc failures and malformed replies reject creation", async () => {
  const rt = await runtime();
  const { resolveChildTarget, launchChild } = await child(rt);
  for (const reply of [
    { code: 1, stdout: "", stderr: "parent not found" },
    { code: 0, stdout: "not json", stderr: "" },
    { code: 0, stdout: "{}", stderr: "" },
  ]) {
    rt.state.reply = reply;
    await assert.rejects(launchChild(resolveChildTarget({ terminal: "t1" }), rt.state.agents[0]));
  }
});
