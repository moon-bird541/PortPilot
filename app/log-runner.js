const { spawn } = require("node:child_process");
const { append } = require("./logs");
const { file, command } = JSON.parse(process.env.PORTPILOT_RUN);
delete process.env.PORTPILOT_RUN;
delete process.env.ELECTRON_RUN_AS_NODE;
const child = spawn(command, {
  shell: true,
  windowsHide: true,
  stdio: ["ignore", "pipe", "pipe"],
  env: { ...process.env, PYTHONUNBUFFERED: "1" },
});
for (const stream of ["stdout", "stderr"]) {
  child[stream].setEncoding("utf8");
  child[stream].on("data", (text) => append(file, stream, text));
}
child.on("error", (e) => append(file, "error", e.message));
child.on("close", (code, signal) =>
  append(file, code ? "error" : "info", `命令已退出（${signal || code}）`),
);
