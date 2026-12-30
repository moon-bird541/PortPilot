const fs = require("node:fs");
const path = require("node:path");
const { promisify, stripVTControlCharacters } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const validId = (id) => typeof id === "string" && /^[a-f0-9]{64}$/.test(id);
function host(type, target = "") {
  if (type === "local" && !target)
    return { id: "local", type, label: "Docker Desktop" };
  if (typeof target !== "string" || target.length > 255)
    throw Error("主机名称无效");
  if (
    type === "ssh" &&
    /^(?:[a-zA-Z0-9_][\w.-]*@)?[a-zA-Z0-9_][\w.-]*$/.test(target)
  )
    return { id: "ssh:" + target, type, target, label: target };
  if (type === "wsl" && /^[\p{L}\d_][\p{L}\d_. -]*$/u.test(target))
    return { id: "wsl:" + target, type, target, label: "WSL · " + target };
  throw Error("请检查 WSL 发行版名称或 SSH 主机地址");
}
function command(h, args) {
  const sys = path.join(process.env.SystemRoot || "C:\\Windows", "System32");
  const docker = ["--context", "default", ...args];
  if (h.type === "ssh")
    return [
      path.join(sys, "OpenSSH", "ssh.exe"),
      [
        "-T",
        "-o",
        "BatchMode=yes",
        "-o",
        "StrictHostKeyChecking=yes",
        "-o",
        "ConnectTimeout=6",
        h.target,
        "docker " +
          docker.map((x) => "'" + x.replaceAll("'", "'\\''") + "'").join(" "),
      ],
    ];
  if (h.type === "wsl")
    return [
      path.join(sys, "wsl.exe"),
      ["-d", h.target, "--exec", "docker", ...docker],
    ];
  const desktop = path.join(
    process.env.ProgramFiles || "C:\\Program Files",
    "Docker",
    "Docker",
    "resources",
    "bin",
    "docker.exe",
  );
  return [fs.existsSync(desktop) ? desktop : "docker.exe", docker];
}
async function run(h, args, timeout = 12000) {
  const [file, argv] = command(h, args);
  try {
    return await exec(file, argv, {
      windowsHide: true,
      timeout,
      maxBuffer: 4 * 1024 * 1024,
    });
  } catch (e) {
    if (e.code === "ENOENT") throw Error("未找到 " + path.basename(file));
    if (e.killed) throw Error("连接或操作超时，请刷新确认状态");
    const message = String(e.stderr || e.stdout || "Docker 命令失败")
      .replaceAll("\0", "")
      .trim();
    if (
      h.type === "wsl" &&
      /docker.*(?:not found|No such file|failed)/i.test(message)
    )
      throw Error("该发行版未找到 Docker CLI");
    throw Error(message.slice(-400));
  }
}
// 仅取端口、状态和项目元数据，排除容器环境变量。
const format =
  "[" +
  [
    "Id",
    "Name",
    "State.Status",
    "Config.Image",
    "NetworkSettings.Ports",
    "HostConfig.PortBindings",
    "Config.ExposedPorts",
    "HostConfig.NetworkMode",
    "HostConfig.AutoRemove",
  ]
    .map((k) => `{{json .${k}}}`)
    .concat([
      '{{if .Config.Labels}}{{json (index .Config.Labels "com.docker.compose.project.working_dir")}}{{else}}null{{end}}',
      "{{json .Mounts}}",
      ...["project", "service", "container-number", "oneoff"].map(
        (k) =>
          `{{if .Config.Labels}}{{json (index .Config.Labels "com.docker.compose.${k}")}}{{else}}null{{end}}`,
      ),
    ])
    .join(",") +
  "]";
function parse(h, line) {
  const [
    id,
    name,
    status,
    image,
    ports,
    bindings,
    exposed,
    mode,
    autoRemove,
    dir,
    mounts,
    project,
    service,
    replica,
    oneoff,
  ] = JSON.parse(line);
  if (!validId(id)) throw Error("容器 ID 无效");
  const mappings = [];
  const active = ["running", "paused", "restarting"].includes(status);
  const map = active ? ports : bindings;
  for (const target of mode === "host"
    ? []
    : Object.keys({ ...exposed, ...map })) {
    const entries = map?.[target];
    if (!entries?.length) mappings.push({ target });
    else
      for (const b of entries)
        mappings.push({
          target,
          ip: b.HostIp || "*",
          port: b.HostPort || "动态",
        });
  }
  const mount = mounts?.find((m) => m.Type === "bind");
  return {
    id,
    key: h.id + "/" + id,
    identity:
      project && service && replica && String(oneoff).toLowerCase() !== "true"
        ? JSON.stringify([h.id, project, service, replica])
        : h.id + "/" + id,
    host: h.id,
    label: h.label,
    name: name.replace(/^\//, ""),
    status,
    image,
    mode,
    autoRemove,
    active,
    dir: dir || mount?.Source || "",
    fromMount: !dir && !!mount,
    mappings,
  };
}
function create(folder, invoke = run) {
  const file = path.join(folder, "docker-hosts.json");
  const store = require("./store");
  let config = store.read(
    file,
    { hosts: [host("local")], names: {} },
    (x) =>
      Array.isArray(x.hosts) &&
      x.names &&
      typeof x.names === "object" &&
      x.hosts.every((h) => host(h.type, h.target)),
  );
  const hosts = () => config.hosts.map((h) => host(h.type, h.target));
  function save(next) {
    store.write(file, next);
    config = next;
  }
  function find(key, id) {
    const h = hosts().find((x) => x.id === key);
    if (!h || !validId(id)) throw Error("主机或容器无效");
    return h;
  }
  async function inspect(h, ids) {
    const result = [];
    for (let i = 0; i < ids.length; i += 80) {
      const { stdout } = await invoke(h, [
        "inspect",
        "--type",
        "container",
        "--format",
        format,
        ...ids.slice(i, i + 80),
      ]);
      for (const line of stdout.split(/\r?\n/).filter(Boolean)) {
        const c = parse(h, line);
        if (!ids.includes(c.id)) throw Error("容器信息不匹配");
        result.push({
          ...c,
          alias: config.names[c.identity] ?? config.names[c.key],
        });
      }
    }
    return result;
  }
  return {
    dockerHosts: hosts,
    dockerHost(action, type, target) {
      const h = host(type, target);
      const next = hosts().filter((x) => x.id !== h.id);
      if (action === "add") next.push(h);
      else if (action !== "remove") throw Error("操作无效");
      save({ ...config, hosts: next });
      return next;
    },
    async dockerList(key) {
      const h = hosts().find((x) => x.id === key);
      if (!h) throw Error("主机已移除");
      const { stdout } = await invoke(h, ["ps", "-aq", "--no-trunc"]);
      const ids = stdout.split(/\s+/).filter(Boolean);
      if (!ids.every(validId)) throw Error("Docker 返回了无效容器列表");
      return inspect(h, ids);
    },
    async dockerAction(key, id, action, value) {
      const h = find(key, id);
      if (action === "rename") {
        if (typeof value !== "string" || value.length > 80)
          throw Error("名称过长");
        const [container] = await inspect(h, [id]);
        save({
          ...config,
          names: { ...config.names, [container.identity]: value.trim() },
        });
        return;
      }
      if (action === "logs") {
        const { stdout, stderr } = await invoke(h, [
          "logs",
          "--timestamps",
          "--tail",
          "200",
          id,
        ]);
        return Object.entries({ stdout, stderr })
          .flatMap(([type, text]) =>
            stripVTControlCharacters(text)
              .split(/\r?\n/)
              .filter(Boolean)
              .map((s) => {
                const ts = Date.parse(s.split(" ")[0]);
                return [
                  ts || Date.now(),
                  type,
                  ts ? s.slice(s.indexOf(" ") + 1) : s,
                ];
              }),
          )
          .sort((a, b) => a[0] - b[0]);
      }
      if (action === "stats")
        return (
          await invoke(h, [
            "stats",
            "--no-stream",
            "--format",
            "CPU {{.CPUPerc}} · 内存 {{.MemUsage}}",
            id,
          ])
        ).stdout.trim();
      if (!["start", "stop", "restart"].includes(action))
        throw Error("操作无效");
      const [before] = await inspect(h, [id]);
      if (
        !before ||
        before.status !== value ||
        !(action === "start"
          ? ["created", "exited"].includes(value)
          : value === "running")
      )
        throw Error("容器状态已变化，请刷新");
      await invoke(h, [action, id], 45000);
      if (action === "stop" && before.autoRemove)
        return "已停止，Docker 将自动移除容器";
      const [after] = await inspect(h, [id]);
      if (after?.status !== (action === "stop" ? "exited" : "running"))
        throw Error("操作后容器状态：" + (after?.status || "已移除"));
    },
  };
}
module.exports = { create, command, host, parse };
