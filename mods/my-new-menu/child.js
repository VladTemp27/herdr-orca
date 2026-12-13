import { spaces, panes, terminals, hc } from "herdr";

export function resolveChildTarget({ terminal, space } = {}) {
  const all = terminals(), ps = panes(), sp = spaces();
  if (!terminal) {
    const owner = sp.find(s => s.id === space);
    if (!owner) return null;
    const tabs = new Set((owner.tabs ?? []).map(t => t.id));
    const mine = ps.filter(p => tabs.has(p.tab) && all.some(t => t.address === p.terminal && t.state === "live"));
    const pane = mine.find(p => p.focused) ?? mine[0];
    if (!pane) return null;
    terminal = pane.terminal;
  }
  const parent = all.find(t => t.address === terminal && t.state === "live");
  if (!parent) return null;
  const pane = ps.find(p => p.terminal === terminal);
  const folder = pane?.cwd || parent.foreground?.cwd || parent.cwd;
  if (!folder) return null;
  let ancestor = parent, owner;
  const seen = new Set();
  while (ancestor && !seen.has(ancestor.address)) {
    seen.add(ancestor.address);
    const label = ancestor.labels?.["herdr.space"];
    const tab = ps.find(p => p.terminal === ancestor.address)?.tab;
    const candidates = sp.filter(s => {
      const prefix = s.machine ? `${s.machine}/` : "";
      return prefix ? ancestor.address.startsWith(prefix) : !ancestor.address.includes("/");
    });
    owner = candidates.find(s => (s.tabs ?? []).some(t => t.id === tab))
      ?? candidates.find(s => s.id === label || (s.machine && s.id === `${s.machine}/${label}`));
    if (owner) break;
    ancestor = all.find(t => t.address === ancestor.parent);
  }
  if (!owner || (space && owner.id !== space)) return null;
  return { parent: terminal, folder, space: owner.id, machine: owner.machine ?? null };
}

export async function launchChild(target, agent) {
  const current = target && resolveChildTarget({ terminal: target.parent, space: target.space });
  if (!current) throw new Error("The parent terminal is no longer available.");
  if (!agent?.installed || !Array.isArray(agent.run) || !agent.run.length) throw new Error("This agent is not installed.");
  const { parent, folder, space, machine } = current;
  const prefix = machine ? `${machine}/` : "";
  const local = id => prefix && id.startsWith(prefix) ? id.slice(prefix.length) : id;
  const args = ["run", "--bg", "--parent", local(parent), "--cwd", folder,
    "--label", `herdr.space=${local(space)}`, "--name", `child-${Date.now().toString(36)}`];
  if (machine) args.push("--on", machine);
  args.push("--", ...agent.run);
  const result = await hc(args);
  if (result.code !== 0) throw new Error(result.stderr.trim() || result.stdout.trim() || "Could not create child.");
  const child = JSON.parse(result.stdout);
  if (typeof child?.address !== "string" || !child.address.trim()) throw new Error("Child launch returned no terminal address.");
  return child.address;
}
