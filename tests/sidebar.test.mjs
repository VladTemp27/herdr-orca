import assert from "node:assert/strict";
import test from "node:test";
import { runtime, cx } from "./runtime.mjs";

const agent = { address: "t9", pane: "p9", status: "idle", focused: false, program: null };
const sub = { t: { address: "t8", state: "live", status: "idle" }, lines: [] };

function rightClick(row, rt, terminal) {
  assert.ok(row.handlers.on_mouse_down, "Row has no right-click handler");
  assert.equal(row.handlers.on_mouse_down[0], "right");
  row.handlers.on_mouse_down[1]({}, cx());
  assert.equal(rt.state.overlays.at(-1).mod, "my-new-menu");
  assert.equal(rt.state.overlays.at(-1).props.target.terminal, terminal);
  assert.equal(rt.state.overlays.at(-1).props.view, "context-menu");
}

test("inline agent and child rows open the clicked terminal's context menu", async () => {
  const rt = await runtime();
  const { SpaceAgents } = await rt.import("better-sidebar/views/space-agents.js");
  const view = new SpaceAgents();
  view.label = () => "Agent";
  view.view = { status: new Map() };
  view.now = 0;
  rightClick(view.agentRow(agent, [], {}, 8), rt, "t9");
  rightClick(view.subRow(sub, {}, 8), rt, "t8");
});

test("separate agent, rail and child rows support the same right-click menu", async () => {
  const rt = await runtime();
  const { Agents } = await rt.import("better-sidebar/views/agents.js");
  const view = new Agents();
  view.changed = {};
  view.pins = [];
  view.listed = new Map();
  const info = { now: 0, byPriority: false, details: new Map(), label: () => "Agent", sort: { id: "priority" } };
  rightClick(view.agentRow(agent, [], info, {}), rt, "t9");
  rightClick(view.railRow(agent, 0, {}), rt, "t9");
  rightClick(view.subRow({}, sub, null, false), rt, "t8");
});

test("space menus route to the child-capable context menu", async () => {
  const rt = await runtime();
  const { Spaces } = await rt.import("better-sidebar/views/spaces.js");
  new Spaces().menu({ id: "s1" });
  assert.equal(rt.state.overlays[0].mod, "my-new-menu");
  assert.equal(rt.state.overlays[0].props.view, "context-menu");
  assert.equal(rt.state.overlays[0].props.target.id, "s1");
});
