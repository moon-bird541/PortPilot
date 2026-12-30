const { app, BrowserWindow, ipcMain, dialog, shell } = require("electron");
const fs = require("node:fs"),
  path = require("node:path");
const { spawn, execFile } = require("node:child_process");
const { promisify } = require("node:util");
const sleep = promisify(setTimeout);
const { scanPorts } = require("./vendor/portScanner");
const { tokenize } = require("./vendor/localhostDetect");
const { directories, resolveProject } = require("./projects");
const { identify } = require("./launch");
const file = path.join(app.getPath("userData"), "profiles.json");
const aliasFile = path.join(app.getPath("userData"), "aliases.json");
const store = require("./store");
const { randomUUID } = require("node:crypto");
let aliases = store.read(
  aliasFile,
  {},
  (x) => x && typeof x === "object" && !Array.isArray(x),
);
const logs = require("./logs");
const logPath = (port, id) => {
  const p = id && profiles.find((x) => x.id === id && x.port === port);
  if (id && !p) throw Error("服务配置已变化");
  return logs.logFile(
    app.getPath("userData"),
    port,
    p && !p.legacyLog ? p.id : null,
  );
};
let profiles = store.read(
  file,
  [],
  (x) =>
    Array.isArray(x) &&
    x.every(
      (p) =>
        p &&
        Number.isInteger(p.port) &&
        typeof p.command === "string" &&
        typeof p.dir === "string" &&
        (!p.id || /^[a-f0-9-]{36}$/.test(p.id)),
    ),
);
const check = (ok, msg) => {
  if (!ok) throw Error(msg);
};
function persist(next) {
  store.write(file, next);
  profiles = next;
}
function suggest(dir) {
  try {
    const pkg = JSON.parse(
      fs.readFileSync(path.join(dir, "package.json"), "utf8"),
    );
    const script = ["dev", "start", "serve"].find(
      (k) => typeof pkg.scripts?.[k] === "string",
    );
    const manager =
      ["pnpm", "yarn", "bun"].find(
        (m) =>
          pkg.packageManager?.startsWith(m + "@") ||
          fs.existsSync(
            path.join(
              dir,
              { pnpm: "pnpm-lock.yaml", yarn: "yarn.lock", bun: "bun.lock" }[m],
            ),
          ),
      ) || "npm";
    return {
      name: pkg.name || path.basename(dir),
      source: "package.json",
      command: script ? `${manager} run ${script}` : "",
    };
  } catch {
    const options = [
      ["manage.py", "python manage.py runserver"],
      ["go.mod", "go run ."],
      ["Cargo.toml", "cargo run"],
      ["gradlew.bat", "gradlew.bat bootRun"],
      ["mvnw.cmd", "mvnw.cmd spring-boot:run"],
      ["main.py", "python main.py"],
      ["app.py", "python app.py"],
      ["server.js", "node server.js"],
    ];
    const found = options.find(([f]) => fs.existsSync(path.join(dir, f)));
    if (found)
      return { name: path.basename(dir), command: found[1], source: found[0] };
    return { name: path.basename(dir) };
  }
}
const dev =
  /^(node|pythonw?|python[0-9.]+|javaw?|deno|bun|php|ruby|dotnet|go|uvicorn|flask|vite|tsx|cargo)\.exe$/i;
function describe(b, port, hints) {
  const { pid, born, processName: exe, commandLine: cmd } = b;
  const allowed = !!born && !!cmd && dev.test(exe) && pid > 4;
  const project = allowed ? resolveProject(cmd, hints, profiles) : {};
  const dir = project.dir || "";
  const pkg = dir ? suggest(dir) : {};
  const { signature, launch } = identify(hints, cmd, project);
  const args = tokenize(cmd);
  const runtime =
    /^python\.exe$/i.test(exe) &&
    /^[a-z]:[\p{L}\d _.\\()/\-]+[\\/]python\.exe$/iu.test(hints.python)
      ? `"${hints.python}"`
      : exe.slice(0, -4);
  let command = signature || !hints.runtime ? pkg.command || "" : "";
  let source = command ? `根据 ${pkg.source} 推断` : "";
  let cwd = dir;
  if (launch) {
    command = launch.command;
    cwd = launch.cwd;
    source = "来自启动脚本的父进程";
  } else if (
    signature &&
    allowed &&
    /^(node|python)\.exe$/i.test(exe) &&
    /^[\p{L}\d _.:\\/-]+\.(?:[cm]?js|py)$/iu.test(args[1]) &&
    !args[1].includes("node_modules") &&
    args.slice(2).every((s) => /^[\w.:/-]+$/.test(s)) &&
    !/secret|token|password|key/i.test(cmd)
  ) {
    command = [runtime, `"${args[1]}"`, ...args.slice(2)].join(" ");
    source = "来自运行中的进程";
    cwd = project.cwd || dir;
  } else if (
    signature &&
    allowed &&
    /^python\.exe$/i.test(exe) &&
    args[1] === "-m" &&
    args[2] === "http.server" &&
    args.slice(3).every((s) => /^[\w.:/-]+$/.test(s))
  ) {
    command = [runtime, ...args.slice(1)].join(" ");
    source = "来自运行中的进程";
    cwd = project.cwd || dir;
  }
  const key = `${port}-${pid}-${born}`;
  const aliasId = `${port}:${
    signature ||
    require("node:crypto")
      .createHash("sha256")
      .update(JSON.stringify([exe, hints.cwd, cmd || key]))
      .digest("hex")
  }`;
  // 同一目录可运行多个脚本，目录和端口相同不足以确认进程身份。
  const candidates = profiles.filter((p) => p.port === port);
  const matched = candidates.filter(
    (p) => signature && p.signature === signature,
  );
  const saved =
    candidates.find((p) => p.key === key) ||
    (matched.length === 1 ? matched[0] : null);
  return {
    aliasId,
    name:
      aliases[aliasId] ||
      pkg.name ||
      path.basename(dir) ||
      exe.replace(/\.exe$/i, ""),
    cwd,
    guessed: project.guessed,
    dir,
    command,
    source,
    ...saved,
    signature: saved?.signature || signature,
    port,
    pid,
    born,
    exe,
    key,
    allowed: allowed || (!!saved && !!born && pid > 4),
    address: b.address,
    saved: !!saved,
  };
}
async function scan() {
  const all = await scanPorts();
  check(all.length, "未获取到监听端口，请刷新");
  return all.flatMap((r) => [
    ...new Map(r.bindings.map((b) => [b.pid, { ...b, port: r.port }])).values(),
  ]);
}
const cores = require("node:os").cpus().length || 1;
let samples = new Map();
function measure(bindings) {
  const now = performance.now(),
    next = new Map();
  const stats = bindings.map((b) => {
    const key = `${b.pid}:${b.born}`,
      prev = samples.get(key);
    if (!b.born || !Number.isFinite(b.cpuMs)) return {};
    const elapsed = now - prev?.time;
    const cpu =
      elapsed >= 500
        ? Math.max(
            0,
            Math.min(100, (100 * (b.cpuMs - prev.ms)) / elapsed / cores),
          )
        : prev?.cpu;
    const sample = elapsed < 500 ? prev : { time: now, ms: b.cpuMs, cpu };
    next.set(key, sample);
    return { cpu, memory: b.memory == null ? undefined : Number(b.memory) };
  });
  samples = next;
  return stats;
}
async function list() {
  const bindings = await scan();
  const usage = measure(bindings);
  const hints = await directories(
    bindings.filter((b) => b.born && b.commandLine && dev.test(b.processName)),
  );
  const rows = bindings.map((b, i) => ({
    ...describe(b, b.port, hints(b)),
    ...usage[i],
  }));
  let changed = false;
  const next = profiles.map((p) => {
    const matches = rows.filter((r) => r.saved && r.id === p.id);
    if (matches.length > 1) for (const r of matches) r.saved = r.key === p.key;
    const row = matches.find((r) => r.saved);
    if (!row) return p;
    row.history = historyFor(p.history, row.born);
    if (
      p.history === row.history &&
      p.key === row.key &&
      p.signature === row.signature
    )
      return p;
    changed = true;
    return {
      ...p,
      key: row.key,
      signature: row.signature,
      history: row.history,
    };
  });
  if (changed) persist(next);
  for (const r of rows)
    r.ports = rows.filter((x) => x.pid === r.pid).map((x) => x.port);
  for (const p of profiles)
    if (!rows.some((r) => r.id === p.id && r.saved))
      rows.push({
        ...p,
        key: `saved-${p.id}`,
        saved: true,
        blocked: rows.some((r) => r.pid && r.port === p.port),
      });
  return rows.sort(
    (a, b) =>
      Number(!!(b.saved || b.allowed)) - Number(!!(a.saved || a.allowed)) ||
      a.port - b.port,
  );
}
function historyFor(history = [], born) {
  if (!born) return history;
  const time = Math.floor(Number(born) / 10000) - 11644473600000;
  return history.includes(time) ? history : [time, ...history].slice(0, 10);
}
function save({
  id,
  timeout = 30,
  name,
  dir,
  command,
  port,
  key,
  exe,
  cwd,
  signature,
  history,
  born,
}) {
  check(
    Number.isInteger(port) && port > 0 && port <= 65535,
    "端口应为 1 到 65535",
  );
  check(
    /^[a-z]:[\\/]/i.test(dir) && fs.statSync(dir).isDirectory(),
    "请选择本地项目目录",
  );
  check(
    name.trim() && command.trim() && !/[\r\n]/.test(command),
    "请填写服务名与单行命令",
  );
  const old = profiles.find((p) => p.id === id);
  check(!id || old?.port === port, "配置已变化，请刷新");
  check(
    Number.isInteger(timeout) && timeout >= 5 && timeout <= 300,
    "启动超时范围为 5 至 300 秒",
  );
  id = old?.id || randomUUID();
  persist([
    ...profiles.filter((p) => p.id !== id),
    {
      id,
      timeout,
      legacyLog: old?.legacyLog,
      name,
      dir,
      command,
      port,
      key,
      exe,
      cwd: cwd || dir,
      signature,
      history: historyFor(history, born),
    },
  ]);
  return id;
}
async function stop(row) {
  const now = (await list()).find((r) => r.key === row.key);
  check(
    now?.allowed && now.ports.join() === row.ports.join(),
    "进程或端口已变化，请刷新",
  );
  check(/^\d+$/.test(now.born), "无法确认进程身份");
  const ps = `$ErrorActionPreference='Stop';$p=Get-Process -Id ${now.pid};$null=$p.Handle;if([math]::Abs($p.StartTime.ToFileTimeUtc()-[long]${now.born}) -ge 10){exit 2};if($p.CloseMainWindow() -and $p.WaitForExit(3000)){exit 0};if(!$p.HasExited){$p.Kill();$null=$p.WaitForExit(3000)}`;
  await promisify(execFile)(
    "powershell.exe",
    ["-NoProfile", "-NonInteractive", "-Command", ps],
    { windowsHide: true, timeout: 8000 },
  ).catch(() => {
    throw Error("停止失败，请检查权限和进程状态");
  });
  check(
    !(await scan()).some((b) => b.port === row.port),
    "端口仍被占用，可能有其他进程或自动重启服务",
  );
}
async function start(port, id) {
  const p = profiles.find((p) => p.id === id && p.port === port);
  check(p, "请先保存启动配置");
  check(!(await scan()).some((b) => b.port === port), `端口 ${port} 已被占用`);
  const child = spawn(
    process.execPath,
    [path.join(__dirname, "log-runner.js")],
    {
      cwd: p.cwd || p.dir,
      env: {
        ...process.env,
        ELECTRON_RUN_AS_NODE: "1",
        PORTPILOT_RUN: JSON.stringify({
          file: logPath(port, id),
          command: p.command,
        }),
      },
      windowsHide: true,
      stdio: "ignore",
      detached: true,
    },
  );
  let failed = false;
  child.on("error", () => (failed = true));
  child.unref();
  const deadline = Date.now() + (p.timeout || 30) * 1000;
  while (Date.now() < deadline) {
    await sleep(650);
    const b = (await scan()).find((b) => b.port === port);
    if (b) {
      check(b.parents?.includes(child.pid), "端口被其他进程占用，未确认启动");
      save({
        ...p,
        key: `${port}-${b.pid}-${b.born}`,
        exe: b.processName,
        born: b.born,
        signature: undefined,
      });
      return;
    }
    check(!failed && child.exitCode === null, "命令已退出，请检查启动配置");
  }
  throw Error("等待监听超时，请检查启动命令及实际端口");
}
let busy = false;
const handlers = {
  ...require("./docker").create(app.getPath("userData")),
  list,
  async rename(key, value) {
    const name = value.trim();
    check(
      name && name.length <= 80 && !/[\r\n]/.test(name),
      "请输入 1 至 80 个字符的服务名称",
    );
    const row = (await list()).find((r) => r.key === key);
    check(row, "服务已变化，请刷新后重试");
    if (row.saved) {
      persist(profiles.map((p) => (p.id === row.id ? { ...p, name } : p)));
    } else {
      const next = { ...aliases, [row.aliasId]: name };
      store.write(aliasFile, next);
      aliases = next;
    }
  },
  logs: (port, previous, id) => logs.read(logPath(port, id), previous),
  clearLogs: (port, id) => fs.writeFileSync(logPath(port, id), ""),
  save,
  remove: (id) => persist(profiles.filter((p) => p.id !== id)),
  async run(action, r) {
    check(!busy, "有操作正在进行");
    const label = { start: "启动", restart: "重启", stop: "停止" }[action];
    check(["start", "stop", "restart"].includes(action), "无效操作");
    const output = logPath(r.port, r.id);
    busy = true;
    try {
      logs.append(output, "info", `正在${label} · 端口 ${r.port}`);
      if (["stop", "restart"].includes(action)) await stop(r);
      if (["start", "restart"].includes(action)) await start(r.port, r.id);
      logs.append(output, "info", `${label}成功`);
    } catch (e) {
      logs.append(output, "error", e.message);
      throw e;
    } finally {
      busy = false;
    }
  },
  async folder() {
    const dir = (await dialog.showOpenDialog({ properties: ["openDirectory"] }))
      .filePaths[0];
    return dir && { dir, name: path.basename(dir), ...suggest(dir) };
  },
  async open(dir) {
    check(
      /^[a-z]:[\\/]/i.test(dir) && fs.statSync(dir).isDirectory(),
      "目录不存在",
    );
    check(!(await shell.openPath(dir)), "打开目录失败");
  },
  async browse(port) {
    check(Number.isInteger(port) && port > 0 && port <= 65535, "无效端口");
    await shell.openExternal(`http://localhost:${port}`);
  },
};
let tray,
  quitting = false;
async function setupTray(win) {
  const { Tray, Menu, globalShortcut } = require("electron");
  const show = () => {
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  };
  app.on("second-instance", show);
  const image = await app.getFileIcon(process.execPath, { size: "small" });
  if (win.isDestroyed() || quitting) return;
  tray = new Tray(image);
  const shortcut = ["Ctrl+Alt+P", "Ctrl+Alt+Shift+P"].find((key) =>
    globalShortcut.register(key, () => {
      show();
      win.webContents.send("focus-search");
    }),
  );
  tray.setToolTip(
    shortcut ? "PortPilot · " + shortcut : "PortPilot · 快捷键已被占用",
  );
  tray.setContextMenu(
    Menu.buildFromTemplate([
      {
        label: shortcut ? `打开 PortPilot    ${shortcut}` : "打开 PortPilot",
        click: show,
      },
      { type: "separator" },
      { label: "退出", click: () => app.quit() },
    ]),
  );
  tray.on("click", show);
  win.on("close", (e) => {
    if (!quitting) {
      e.preventDefault();
      win.hide();
    }
  });
  app.on("before-quit", () => {
    quitting = true;
    globalShortcut.unregisterAll();
    tray.destroy();
  });
}
if (!app.requestSingleInstanceLock()) app.quit();
else
  app.whenReady().then(() => {
    if (profiles.some((p) => !p.id))
      persist(
        profiles.map((p) =>
          p.id ? p : { ...p, id: randomUUID(), legacyLog: true },
        ),
      );
    for (const [k, fn] of Object.entries(handlers))
      ipcMain.handle(k, (_, ...args) => fn(...args));
    const win = new BrowserWindow({
      width: 1160,
      height: 760,
      minWidth: 900,
      minHeight: 550,
      autoHideMenuBar: true,
      webPreferences: {
        preload: path.join(__dirname, "preload.js"),
        sandbox: true,
      },
    });
    win.removeMenu();
    win.webContents.on("will-navigate", (e) => e.preventDefault());
    win.webContents.setWindowOpenHandler(() => ({ action: "deny" }));
    setupTray(win).catch(console.error);
    win.loadFile("index.html");
  });
