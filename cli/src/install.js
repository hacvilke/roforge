// Plugin installation: copy a built .rbxm into the OS Roblox Studio plugins
// folder so it appears under Studio's plugin page.
//
// Sources are resolved in this order:
//   1. the npm package's bundled copy (cli/dist/<name>.rbxm) — works when
//      installed via `npm i -g roforge-cli`
//   2. the repo layout (<repoRoot>/studio-bridge/dist or <repoRoot>/client/dist)
//      — works when running from a git clone
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url)); // cli/src

export const PLUGINS = {
  bridge: {
    dest: "RoForgeBridge.rbxm",
    desc: "RoForge Bridge (loopback bridge driven by the roforge CLI — tools, vision, Pro status)",
    repoRel: path.join("..", "..", "studio-bridge", "dist"),
  },
  client: {
    dest: "RoForge.rbxm",
    desc: "RoForge (in-Studio chat dock; standalone mode)",
    repoRel: path.join("..", "..", "client", "dist"),
  },
};

// Studio scans these folders for plugins.
export function pluginsDir(env = process.env, platform = process.platform, home = os.homedir()) {
  switch (platform) {
    case "win32":
      return path.join(env.LOCALAPPDATA || path.join(home, "AppData", "Local"), "Roblox", "Plugins");
    case "darwin":
      return path.join(home, "Documents", "Roblox", "Plugins");
    default:
      return path.join(env.XDG_DATA_HOME || path.join(home, ".local", "share"), "Roblox", "Plugins");
  }
}

// Find the built .rbxm for `name`. Returns an absolute path or null.
export function findPluginSource(name, { packageDir = path.join(here, "..") } = {}) {
  const meta = PLUGINS[name];
  if (!meta) return null;
  const candidates = [
    path.join(packageDir, "dist", meta.dest), // npm bundle
    path.join(here, meta.repoRel, meta.dest), // git clone
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return null;
}

// Other RoForge*.rbxm files already in the plugins folder (excluding the
// file we just installed). Studio loads EVERY plugin file in the folder, so
// a stale RoForge2.rbxm next to RoForgeBridge.rbxm means two plugin
// instances running at once — duplicate docks and tools flapping between
// versions. Returns the offending filenames.
export function stalePluginFiles(destDir, installedName, env = process.env) {
  const dir = destDir || pluginsDir(env);
  try {
    return fs
      .readdirSync(dir)
      .filter((f) => /^RoForge.*\.(rbxm|rbxmx)$/i.test(f) && f !== installedName)
      .sort();
  } catch {
    return [];
  }
}

// Copy the plugin into the plugins folder. `destDir` overrides the target
// (tests); `destName` overrides the installed filename (Studio remembers a
// declined first-run prompt PER FILENAME, so a fresh name re-triggers it).
// Returns { src, dest }.
export function installPlugin(name, { destDir, destName } = {}) {
  const meta = PLUGINS[name];
  if (!meta) throw new Error(`unknown plugin: ${name} (expected: ${Object.keys(PLUGINS).join(" | ")})`);
  const src = findPluginSource(name);
  if (!src) {
    throw new Error(
      `no built plugin found (${meta.dest}). From a git clone run: ` +
        `rojo build -o studio-bridge/dist/RoForgeBridge.rbxm studio-bridge/default.project.json`
    );
  }
  const dir = destDir || pluginsDir();
  fs.mkdirSync(dir, { recursive: true });
  const destBase = destName
    ? /\.(rbxm|rbxmx)$/i.test(destName)
      ? destName
      : `${destName}.rbxm`
    : meta.dest;
  if (path.basename(destBase) !== destBase || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,127}\.(rbxm|rbxmx)$/i.test(destBase)) {
    throw new Error("plugin filename must be a simple filename (letters, numbers, dot, underscore, hyphen) ending in .rbxm or .rbxmx");
  }
  const dest = path.join(dir, destBase);
  const temp = path.join(dir, `.${destBase}.${process.pid}.${Date.now()}.tmp`);
  try {
    fs.copyFileSync(src, temp, fs.constants.COPYFILE_EXCL);
    fs.renameSync(temp, dest);
  } catch (e) {
    try { fs.unlinkSync(temp); } catch { /* no temp to clean */ }
    throw new Error(`could not install plugin atomically: ${e.message}`);
  }
  return { src, dest };
}
