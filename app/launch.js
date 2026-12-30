const fs = require("node:fs");
const path = require("node:path");
const { createHash } = require("node:crypto");

function packageLaunch(hints) {
  const [manager, ...args] = hints.launcher || [];
  if (
    !["npm", "pnpm", "yarn", "bun"].includes(manager) ||
    !/^\w:[\\/]/.test(hints.parent)
  )
    return;
  const explicit = ["run", "run-script"].includes(args[0]);
  const script = args[explicit ? 1 : 0];
  if (
    !script ||
    !/^(?!-)[\w:.-]+$/.test(script) ||
    !args.every((s) => /^[\w.:=/-]+$/.test(s))
  )
    return;
  if (!explicit && manager === "npm" && script !== "start") return;
  try {
    const { scripts } = JSON.parse(
      fs.readFileSync(path.join(hints.parent, "package.json"), "utf8"),
    );
    if (!Object.hasOwn(scripts, script) || typeof scripts[script] !== "string")
      return;
    return {
      command: [manager, ...args].join(" "),
      cwd: hints.parent,
      scriptBody: scripts[script],
    };
  } catch {
    return;
  }
}
function identify(hints, cmd, project) {
  if (
    !project.dir ||
    project.guessed ||
    !hints.runtime ||
    !hints.cwd ||
    /secret|token|password|passwd|api[-_]?key|authorization|credential|:\/\/[^/\s]*@/i.test(
      [cmd, ...(hints.launcher || [])].join(" "),
    )
  )
    return {};
  const launch = packageLaunch(hints);
  const signature = createHash("sha256")
    .update(
      JSON.stringify([
        project.dir,
        hints.cwd,
        hints.runtime,
        cmd,
        hints.launcher,
        hints.launcher && hints.parent,
        launch?.scriptBody,
      ]),
    )
    .digest("hex");
  return { signature, launch };
}
module.exports = { identify };
