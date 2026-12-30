const fs = require("node:fs");
const path = require("node:path");
const exec = require("node:util").promisify(
  require("node:child_process").execFile,
);
const { deriveProject, tokenize } = require("./vendor/localhostDetect");
const markers = [
  "package.json",
  "pyproject.toml",
  "requirements.txt",
  "manage.py",
  "pom.xml",
  "build.gradle",
  "build.gradle.kts",
  "global.json",
  "go.mod",
  "Cargo.toml",
  "composer.json",
  ".git",
];
const cache = new Map();
const key = (b) => `${b.pid}:${b.born}`;
const local = (dir) =>
  /^[a-z]:[\\/]/i.test(dir) &&
  fs.statSync(dir, { throwIfNoEntry: false })?.isDirectory();

async function directories(bindings) {
  const ids = new Set(bindings.map(key));
  for (const id of cache.keys()) if (!ids.has(id)) cache.delete(id);
  const missing = [...ids].filter(
    (id) => !(cache.get(id)?.expires > Date.now()),
  );
  if (missing.length) {
    let data = {};
    try {
      const { stdout } = await exec(
        path.join(__dirname, "vendor", "project_dirs", "project_dirs.exe"),
        missing,
        { windowsHide: true, timeout: 3500 },
      );
      data = JSON.parse(stdout);
    } catch {
      /* Fall back to command-line hints. */
    }
    for (const id of missing)
      cache.set(id, {
        ...data[id],
        expires: Date.now() + (data[id]?.cwd ? 30000 : 8000),
      });
  }
  return (b) => cache.get(key(b)) || {};
}

function root(dir) {
  for (
    let i = 0;
    i < 8 && path.dirname(dir) !== dir;
    i++, dir = path.dirname(dir)
  ) {
    if (markers.some((m) => fs.existsSync(path.join(dir, m)))) return dir;
  }
}
function resolveProject(cmd, hints, profiles) {
  try {
    const cwd = local(hints.cwd) ? path.resolve(hints.cwd) : "";
    const script = tokenize(cmd)[1] || "";
    const direct = !cmd.includes("\\\\") ? deriveProject(cmd).cwd : "";
    const rel =
      /^[^:]+\.(?:[cm]?js|py|php|jar|rb|dll)$/i.test(script) &&
      !path.isAbsolute(script);
    let dir = direct;
    if (cwd) {
      const entry = rel ? path.resolve(cwd, script) : "";
      const nested = entry && fs.existsSync(entry) && root(path.dirname(entry));
      dir = nested || root(cwd) || direct || cwd;
      if (direct && path.isAbsolute(script) && !script.includes("node_modules"))
        dir = direct;
    }
    if (!dir && local(hints.parent)) dir = root(hints.parent);
    if (!dir && rel && !script.split(/[\\/]/).includes("..")) {
      const matches = [...new Set(profiles.map((p) => p.cwd || p.dir))].filter(
        (d) => local(d) && fs.existsSync(path.join(d, script)),
      );
      if (matches.length === 1)
        return {
          dir: root(matches[0]) || matches[0],
          cwd: matches[0],
          guessed: true,
        };
    }
    if (dir && local(dir) && path.dirname(dir) !== dir)
      return { dir, cwd: cwd || dir };
  } catch {
    /* A process or its directory may have disappeared. */
  }
  return {};
}
module.exports = { directories, resolveProject };
