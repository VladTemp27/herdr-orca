// Modified 2026-12-13: add direct child-agent choices to the existing context menus.
// Context menus (Herdr's items). Opened as a popup with
// props { tab: "pane" | "tab" | "space" | "global", target }.
// ↑/↓ move, Enter runs, Esc closes. An item is [label, command, args];
// a command "worktree" opens the worktree dialog instead.

import { View, div, svg, image } from "gpui-kit";
import { v_flex, h_flex } from "gpui-base";
import { home, focused as focusedNow, run, props, closeOverlay, openOverlay, theme, keys, terminals, spaces, panes, exec, shared, setShared, knownAgents, checking } from "herdr";
import { resolveChildTarget, launchChild } from "./child.js";

// Where a space is now: its first terminal's live folder, else where it was made.
function place(s) {
  const tabs = new Set((s.tabs ?? []).map((c) => c.id));
  return panes().find((p) => tabs.has(p.tab) && p.cwd)?.cwd || s.folder;
}

// This Mac: its home; another machine: space.new starts in that machine's home by itself.
const newSpaceArgs = () => {
  const m = spaces().find((x) => x.id === focusedNow()?.space)?.machine ?? null;
  return m ? { machine: m } : { machine: "", folder: home() };
};

// A space's checkout: "main" (a repo's own), "linked" (a worktree), or null.
async function checkout(folder, on) {
  const top = await exec("git", ["rev-parse", "--show-toplevel"], { cwd: folder, on });
  const common = await exec("git", ["rev-parse", "--path-format=absolute", "--git-common-dir"], { cwd: folder, on });
  if (top.code !== 0 || common.code !== 0) return null;
  return common.stdout.trim() === `${top.stdout.trim()}/.git` ? "main" : "linked";
}

function items(p, git) {
  p = p ?? {};
  const tg = p.target ?? {};
  switch (p.tab) {
    case "agent":
      return [];
    case "pane": {
      // A kept sub-agent can go back under its parent, still running.
      const all = terminals();
      const term = all.find((t) => t.address === tg.terminal);
      const parent = term?.parent && all.find((t) => t.address === term.parent);
      // Once they go to the program, Shift+right-click still opens this menu.
      const toProgram = term?.labels?.["herdr.right-click"] === "program";
      return [
        ["Split right", "pane.split", { direction: "right", pane: tg.pane }],
        ["Split down", "pane.split", { direction: "down", pane: tg.pane }],
        ["Zoom", "pane.zoom", { pane: tg.pane }],
        ...(term
          ? [
              toProgram
                ? ["Use Herdr right-click menu", "terminal.right_click", { terminal: term.address, to: "menu" }]
                : ["Send right-clicks to pane", "terminal.right_click", { terminal: term.address, to: "program" }],
            ]
          : []),
        ...(parent ? [[`Send back to ${parent.name || parent.address}`, "terminal.park", { terminal: term.address }]] : []),
        ["Close pane", `my-tabs.close-pane:${tg.pane}`, {}],
      ];
    }
    case "tab":
      return [
        ["Rename", "tab.rename", { id: tg.id }],
        ["New tab", "tab.new", { space: tg.space }],
        // my-tabs checks it: the last tab of a worktree space removes the worktree instead.
        ["Close", `my-tabs.close-tab:${tg.id}`, {}],
      ];
    case "space":
      return [
        ["Rename", "space.rename", { id: tg.id }],
        ...(git ? [["Project settings…", "project-settings", { space: tg.id }]] : []),
        ...(git ? [["New worktree", "worktree", { space: tg.id, action: "new" }], ["Open worktree", "worktree", { space: tg.id, action: "open" }]] : []),
        // hibernate mod: stop a space's programs (on this computer or another machine), or start them again.
        // better-sidebar's folders: a repo files with its worktrees, any other space by itself.
        // better-sidebar's worktree notes: one note per checkout, edited in its dialog.
        ["Note…", "note", { space: tg.id }],
        ["Move to folder…", "move-folder", { space: tg.id }],
        ...(tg.id ? [shared("hibernate.sleeping")?.[tg.id] ? ["Wake space", "hibernate", { action: "wake", space: tg.id }] : ["Sleep space", "hibernate", { action: "sleep", space: tg.id }]] : []),
        // A worktree space closes by removing its worktree (the dialog checks for unsaved work first).
        git === "linked" ? ["Close & remove worktree", "worktree", { space: tg.id, action: "remove" }] : ["Close", "space.close", { id: tg.id }],
      ];
    default:
      return [
        // At home, not in the focused (maybe worktree) folder: a second space there shares its removal.
        ["New space", "space.new", newSpaceArgs()],
        ["Keybinds", "app.help", {}],
        ["Theme: graphite", "app.theme", { name: "graphite" }],
        ["Theme: ink", "app.theme", { name: "ink" }],
        ["Theme: moss", "app.theme", { name: "moss" }],
        ["Theme: atom one dark", "app.theme", { name: "atom-one-dark" }],
      ];
  }
}

const closes = (it) => it[0].startsWith("Close");
const itemKey = it => it[1] === "child" ? `child:${it[2].key}` : JSON.stringify(it);

function menuIcon(it) {
  const command = it[1] ?? "";
  if (command === "hibernate") return `mods/hibernate/${it[2].action === "wake" ? "sun" : "moon"}.svg`;
  const name = closes(it) ? "x" : command.endsWith(".rename") ? "square-pen" : command.endsWith(".new") ? "plus" : command === "worktree" ? "git-branch" : command === "move-folder" ? "folder" : command === "note" ? "file-text" : command === "app.help" ? "terminal" : command === "app.theme" || command === "project-settings" ? "settings" : command === "pane.split" ? "panel-right" : command === "pane.zoom" ? "square" : "terminal";
  return `mods/workspace-chrome/${name}.svg`;
}

// The key bound to a command, for the hint on the right.
function shortcut(name, args) {
  // `pane.split:right` binds pane.split with { direction: "right" }.
  const value = args && Object.values(args)[0];
  const k = keys().find((b) => b.section === "global" && (b.action === name || b.action === `${name}:${value}`));
  return k ? k.keys : "";
}

export default class Menu extends View {
  init(_props, cx) {
    this.at = 0;
    this.git = null;
    this.handle = cx.focus_handle();
    this.handle.focus();
    const p = props();
    this.childMenu = p?.tab === "space" || p?.tab === "agent";
    this.target = this.childMenu ? resolveChildTarget(p.tab === "space" ? { space: p.target?.id } : { terminal: p.target?.terminal }) : null;
    this.agents = [];
    this.loaded = false;
    if (this.target && !checking()) cx.spawn(async cx => {
      try { this.agents = (await knownAgents({ on: this.target.machine })).filter(a => a.installed); }
      catch { this.error = "Could not load installed agents."; }
      this.loaded = true;
      cx.notify();
    });
    const space = p?.tab === "space" && spaces().find((s) => s.id === p.target?.id);
    const folder = space && place(space);
    if (folder && !checking())
      cx.spawn(async (cx) => {
        this.git = await checkout(folder, space.machine).catch(() => null);
        cx.notify();
      });
  }

  list() {
    const children = !this.childMenu ? [] : !this.target ? [["No live parent terminal", null, {}]]
      : !this.loaded ? [["Checking agents…", null, {}]]
      : this.agents.length ? this.agents.map(a => [a.name, "child", a])
      : [["No installed agents", null, {}]];
    return [...children, ...items(props(), this.git)];
  }

  choose(it, cx) {
    if (!it?.[1] || this.launching) return;
    if (it[1] === "child") {
      this.launching = true;
      this.error = null;
      cx.notify();
      cx.spawn(async cx => {
        try {
          await launchChild(this.target, it[2]);
          closeOverlay(props()?.overlay);
        } catch (error) {
          this.error = String(error.message ?? error);
          this.launching = false;
          cx.notify();
        }
      });
      return;
    }
    closeOverlay(props()?.overlay);
    // Remove uses my-worktree's restyled confirm.
    if (it[1] === "project-settings") openOverlay({ mod: "project-settings", kind: "dialog", width: 660, height: 700, props: it[2] });
    else if (it[1] === "worktree" && it[2].action === "remove") openOverlay({ mod: "my-worktree", kind: "dialog", width: 460, height: 350, props: it[2] });
    // New and open use the Create worktree dialog (new-worktree); open starts on its Branch tab.
    else if (it[1] === "worktree") openOverlay({ mod: "new-worktree", kind: "dialog", width: 560, height: 780, props: { space: it[2].space, ...(it[2].action === "open" ? { mode: "branch" } : {}) } });
    else if (it[1] === "move-folder") {
      const s = spaces().find((x) => x.id === it[2].space);
      const key = shared("better-sidebar.space-parents")?.[it[2].space]?.key ?? `space:${it[2].space}`;
      const count = (shared("better-sidebar.groups")?.groups ?? []).length;
      openOverlay({ mod: "better-sidebar", kind: "popup", width: 260, height: Math.min(460, 112 + (count + 1) * 31),
        props: { view: "groups", mode: "move", key, name: s?.name, machine: s?.machine ?? null } });
    }
    else if (it[1] === "note") openOverlay({ mod: "better-sidebar", kind: "dialog", width: 460, height: 290, props: { view: "note", space: it[2].space } });
    else if (it[1] === "hibernate") setShared("hibernate.request", { nonce: Date.now(), ...it[2] });
    else run(it[1], it[2]);
  }

  render(cx) {
    const t = theme();
    const list = this.list();
    if (this.selected) {
      const index = list.findIndex(it => itemKey(it) === this.selected);
      this.at = index < 0 ? 0 : index;
    }
    if (list[this.at]) this.selected = itemKey(list[this.at]);
    return v_flex()
      .id("menu")
      .track_focus(this.handle)
      .w_full()
      .min_h(0)
      .max_h(560)
      .overflow_y_scrollbar()
      .p(5)
      .bg(t.popover)
      .text_size(12.8)
      .on_key_down((e, cx) => {
        if (!list.length) return;
        if (e.key === "down") this.at = (this.at + 1) % list.length;
        else if (e.key === "up") this.at = (this.at + list.length - 1) % list.length;
        else if (e.key === "enter") this.choose(list[this.at], cx);
        else if (e.key === "escape") closeOverlay(props().overlay);
        else return;
        this.selected = itemKey(list[this.at]);
        cx.notify();
      })
      .when(Boolean(this.error), el => el.child(div().px(8).py(6).text_color(t.blocked).child(this.error)))
      .when(Boolean(this.launching), el => el.child(div().px(8).py(6).text_color(t.dim).child("Creating child…")))
      .children(
        list.map((it, i) =>
          v_flex()
            .when(i === 0 && this.childMenu, el => el.child(div().px(8).pt(6).pb(3).text_size(11).text_color(t.dim).child("New child")))
            .when(i > 0 && (closes(it) || it[1] === "app.help" || (it[1] === "app.theme" && list[i - 1][1] !== "app.theme") || (this.childMenu && it[1] !== "child" && list[i - 1][1] === "child")), el => el.child(div().mx(7).my(4).h(1).bg(t.border)))
            .child(h_flex()
            .id(`mi-${i}`)
            .h(31)
            .px(8)
            .gap(9)
            .rounded(7)
            .items_center()
            .justify_between()
            .text_color(it[1] && !this.launching ? t.foreground : t.dim)
            .role("button").accessibility_label(it[1] === "child" ? `New child: ${it[0]}` : it[0])
            .when(i === this.at, (el) => el.bg(t.selected))
            .hover((s) => s.bg(t.hover))
            .on_click((_e, cx) => this.choose(it, cx))
            .child(it[1] === "child" ? (it[2].tint ? svg(it[2].icon).text_color(t.foreground) : image(it[2].icon)).size(14).flex_none() : svg(menuIcon(it)).size(14).flex_none().text_color(t.muted))
            .child(div().flex_1().child(it[0]))
            .child(div().text_size(11).text_color(t.dim).child(shortcut(it[1], it[2])))),
        ),
      );
  }
}
