import assert from "node:assert/strict";
import test from "node:test";
import { runtime, cx, nodes } from "./runtime.mjs";

async function newMenu() {
  const rt = await runtime({
    props: { overlay: "new" },
    spaces: [{ id: "s1", active: true, machine: null, tabs: [{ id: "tab1" }] }],
  });
  const { default: NewMenu } = await rt.import("my-new-menu/main.js");
  const view = new NewMenu(), context = cx();
  view.init(null, context);
  await Promise.all(context.tasks);
  return { rt, view, context };
}

test("ordinary New menu keeps its existing actions and starts agents as tabs", async () => {
  const { rt, view } = await newMenu();
  const tree = nodes(view.render());
  const labels = tree.flatMap(node => node.kids ?? []);
  for (const label of ["Terminal", "Open in VS Code", "New project…", "New space", "Start an agent"])
    assert.ok(labels.includes(label), label);
  assert.ok(!labels.includes("New child"));
  const row = tree.find(node => node.kids?.some(k => k.kids?.includes("Copilot")));
  row.handlers.on_click[0]();
  assert.equal(rt.state.commands[0][0], "tab.new");
  assert.equal(rt.state.commands[0][1].space, "s1");
  assert.deepEqual(rt.state.closed, ["new"]);
  assert.equal(rt.state.launches.length, 0);
});

test("ordinary New menu retains numeric agent shortcuts", async () => {
  const { rt, view, context } = await newMenu();
  view.render().handlers.on_key_down[0]({ key: "1", modifiers: {} }, context);
  assert.equal(rt.state.commands[0][0], "tab.new");
  assert.deepEqual(rt.state.closed, ["new"]);
  assert.equal(rt.state.launches.length, 0);
});
