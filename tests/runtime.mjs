import { readFile } from "node:fs/promises";
import { resolve, dirname } from "node:path";
import vm from "node:vm";

function uiElement() {
  const state = { kids: [], handlers: {} };
  const proxy = new Proxy(state, {
    get(target, key) {
      if (key in target) return target[key];
      return (...args) => {
        if (key === "child") target.kids.push(args[0]);
        else if (key === "children") target.kids.push(...args[0]);
        else if (key === "when" && args[0]) args[1](proxy);
        else if (key.startsWith("on_")) target.handlers[key] = args;
        else if (!["hover", "when"].includes(key)) target[key] = args[0];
        return proxy;
      };
    },
  });
  return proxy;
}

export async function runtime(overrides = {}) {
  const state = {
    spaces: [{ id: "s1", machine: null, folder: "/one", tabs: [{ id: "tab1" }] }],
    panes: [{ terminal: "t1", tab: "tab1", cwd: "/one", focused: true }],
    terminals: [{ address: "t1", state: "live", cwd: "/one", parent: null, labels: { "herdr.space": "s1" } }],
    focused: { terminal: "t1", space: "s1", cwd: "/one" },
    props: {},
    launches: [],
    overlays: [],
    closed: [],
    commands: [],
    agents: [{ key: "copilot", name: "Copilot", icon: "copilot.svg", tint: true, installed: true, run: ["copilot"] }],
    reply: { code: 0, stdout: '{"address":"t2"}', stderr: "" },
    ...overrides,
  };
  const context = vm.createContext({
    console, Date, JSON, Set, Map,
    localStorage: { getItem: () => null, setItem() {} },
  });
  const host = {
    spaces: () => state.spaces,
    panes: () => state.panes,
    terminals: () => state.terminals,
    agents: () => [],
    focused: () => state.focused,
    props: () => state.props,
    knownAgents: async () => state.agentPromise ? await state.agentPromise : state.agents,
    hc: async args => { state.launches.push(Array.from(args)); return state.reply; },
    checking: () => false,
    theme: () => ({}),
    keys: () => [],
    window: () => null,
    home: () => "/home",
    shared: () => null,
    setShared() {},
    run: (...args) => state.commands.push(args),
    exec: async () => ({ code: 1, stdout: "", stderr: "" }),
    openOverlay: options => state.overlays.push(options),
    closeOverlay: id => state.closed.push(id),
  };
  const cache = new Map();
  async function load(file) {
    const path = resolve(file);
    if (cache.has(path)) return cache.get(path);
    const pending = loadModule(path);
    cache.set(path, pending);
    return pending;
  }
  async function loadModule(path) {
    const source = await readFile(path, "utf8");
    const module = new vm.SourceTextModule(source, { context, identifier: path });
    await module.link(async (specifier, parent) => {
      if (specifier.startsWith(".")) return load(resolve(dirname(parent.identifier), specifier));
      const imports = source.match(new RegExp(`import\\s*\\{([^}]+)\\}\\s*from\\s*["']${specifier}["']`))?.[1] ?? "";
      const names = imports.split(",").map(s => s.trim().split(/\s+as\s+/)[0]).filter(Boolean);
      return new vm.SyntheticModule(names, function () {
        for (const name of names) this.setExport(name, specifier === "herdr" ? host[name] ?? (() => null) : name === "View" ? class {} : uiElement);
      }, { context });
    });
    return module;
  }
  return {
    state,
    async import(relative) {
      const module = await load(new URL(`../mods/${relative}`, import.meta.url).pathname);
      await module.evaluate();
      return module.namespace;
    },
  };
}

export function nodes(root) {
  return root && typeof root === "object" ? [root, ...(root.kids ?? []).flatMap(nodes)] : [];
}

export function cx() {
  const tasks = [];
  const context = {
    tasks,
    notify() {},
    stop_propagation() {},
    spawn(fn) { tasks.push(Promise.resolve().then(() => fn(context))); },
    focus_handle() { return { focus() {} }; },
  };
  return context;
}
