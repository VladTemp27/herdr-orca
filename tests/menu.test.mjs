import assert from "node:assert/strict";
import test from "node:test";
import { runtime, cx, nodes } from "./runtime.mjs";

async function menu(overrides = {}) {
  const rt = await runtime({ props: { tab: "agent", target: { terminal: "t1" }, overlay: "o1" }, ...overrides });
  rt.state.props = { view: "context-menu", ...rt.state.props };
  const { default: Menu } = await rt.import("my-new-menu/main.js");
  const view = new Menu(), context = cx();
  view.init(null, context);
  await Promise.all(context.tasks);
  return { rt, view, context };
}

function choice(view) {
  return nodes(view.render()).find(node => node.kids?.some(k => k.kids?.includes("Copilot")));
}

test("right-click menu shows installed agent choices directly", async () => {
  const { view } = await menu();
  assert.ok(nodes(view.render()).some(node => node.kids?.includes("New child")));
  assert.ok(choice(view), "Copilot must be directly clickable");
});

test("a direct menu choice launches under the clicked terminal once", async () => {
  const { rt, view, context } = await menu({
    props: { tab: "agent", target: { terminal: "t9" }, overlay: "o1" },
    terminals: [{ address: "t9", state: "live", cwd: "/clicked", labels: { "herdr.space": "s1" } }],
  });
  const row = choice(view);
  assert.ok(row, "Missing direct child choice");
  row.handlers.on_click[0]({}, context);
  row.handlers.on_click[0]({}, context);
  await Promise.all(context.tasks);
  assert.equal(rt.state.launches.length, 1);
  assert.equal(rt.state.launches[0][rt.state.launches[0].indexOf("--parent") + 1], "t9");
  assert.deepEqual(rt.state.closed, ["o1"]);
});

test("failed child creation stays open and shows the failure", async () => {
  const { rt, view, context } = await menu({ reply: { code: 1, stdout: "", stderr: "parent not found" } });
  const row = choice(view);
  assert.ok(row, "Missing direct child choice");
  row.handlers.on_click[0]({}, context);
  await Promise.all(context.tasks);
  assert.deepEqual(rt.state.closed, []);
  assert.ok(nodes(view.render()).some(node => node.kids?.includes("parent not found")));
});

test("space menus retain Rename and Close alongside child choices", async () => {
  const { view } = await menu({ props: { tab: "space", target: { id: "s1" }, overlay: "o1" } });
  const labels = nodes(view.render()).flatMap(node => node.kids ?? []);
  assert.ok(choice(view), "Missing space child choice");
  assert.ok(labels.includes("Rename"));
  assert.ok(labels.includes("Close"));
});

test("keyboard Enter starts a child from the same direct list", async () => {
  const { rt, view, context } = await menu();
  const root = view.render();
  root.handlers.on_key_down[0]({ key: "enter" }, context);
  await Promise.all(context.tasks);
  assert.equal(rt.state.launches.length, 1);
});

test("dead clicked parents do not expose launchable agent choices", async () => {
  const { rt, view } = await menu({ terminals: [{ address: "t1", state: "finished", cwd: "/one" }] });
  assert.equal(choice(view), undefined);
  assert.ok(nodes(view.render()).some(node => node.kids?.includes("No live parent terminal")));
  assert.equal(rt.state.launches.length, 0);
});

test("agent discovery keeps the keyboard selection on Rename", async () => {
  let discover;
  const rt = await runtime({
    props: { view: "context-menu", tab: "space", target: { id: "s1" }, overlay: "o1" },
    agentPromise: new Promise(resolve => { discover = resolve; }),
  });
  const { default: Menu } = await rt.import("my-new-menu/main.js");
  const view = new Menu(), context = cx();
  view.init(null, context);
  view.render().handlers.on_key_down[0]({ key: "down" }, context);
  discover([
    { ...rt.state.agents[0], key: "a", name: "Agent A" },
    { ...rt.state.agents[0], key: "b", name: "Agent B" },
  ]);
  await Promise.all(context.tasks);
  view.render().handlers.on_key_down[0]({ key: "enter" }, context);
  await Promise.all(context.tasks);
  assert.equal(rt.state.launches.length, 0);
  assert.equal(rt.state.commands[0]?.[0], "space.rename");
});

test("a rendered Rename click keeps its action when agents arrive", async () => {
  let discover;
  const rt = await runtime({
    props: { view: "context-menu", tab: "space", target: { id: "s1" }, overlay: "o1" },
    agentPromise: new Promise(resolve => { discover = resolve; }),
  });
  const { default: Menu } = await rt.import("my-new-menu/main.js");
  const view = new Menu(), context = cx();
  view.init(null, context);
  const row = nodes(view.render()).find(node => node.kids?.some(k => k.kids?.includes("Rename")));
  discover([
    { ...rt.state.agents[0], key: "a", name: "Agent A" },
    { ...rt.state.agents[0], key: "b", name: "Agent B" },
  ]);
  await Promise.all(context.tasks);
  row.handlers.on_click[0]({}, context);
  await Promise.all(context.tasks);
  assert.equal(rt.state.launches.length, 0);
  assert.equal(rt.state.commands[0]?.[0], "space.rename");
});

test("a blank child address keeps the error visible and the menu open", async () => {
  const { rt, view, context } = await menu({ reply: { code: 0, stdout: '{"address":"   "}', stderr: "" } });
  choice(view).handlers.on_click[0]({}, context);
  await Promise.all(context.tasks);
  assert.equal(rt.state.closed.length, 0);
  assert.ok(view.error);
});
