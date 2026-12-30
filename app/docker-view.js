let hosts = [],
  dockerGeneration = 0,
  renamingContainer;
const results = new Map(),
  pending = new Set();
const statusNames = {
  running: "运行中",
  created: "已创建",
  exited: "已停止",
  paused: "已暂停",
  restarting: "重启中",
  dead: "已失效",
  removing: "移除中",
};
const filterHost = $("#hostFilter");
function mappings(c) {
  const ports = new Map();
  for (const m of c.mappings) {
    const label =
      (!c.active && m.port ? "配置 " : "") +
      (m.port || "未发布") +
      " → " +
      m.target;
    ports.set(label, [...(ports.get(label) || []), m.ip].filter(Boolean));
  }
  return [...ports].map(([label, ips]) => ({ label, ips: ips.join(", ") }));
}
function dockerRows(q) {
  const dedicated = tab === "Docker";
  return containers
    .filter((c) => {
      if (dedicated && filterHost.value && filterHost.value !== c.host)
        return false;
      if (!containerTab(c, tab)) return false;
      return [
        c.name,
        c.alias,
        c.id,
        c.label,
        c.image,
        c.dir,
        ...c.mappings.flatMap((m) => [m.ip, m.port, m.target]),
      ]
        .join(" ")
        .toLowerCase()
        .includes(q);
    })
    .map((c) => {
      const ports = mappings(c),
        running = c.status === "running";
      const actions =
        btn("logs", "scroll-text", "容器日志") +
        (running
          ? btn("stats", "activity", "CPU 和内存") +
            btn("restart", "rotate-cw", "重启容器") +
            btn("stop", "square", "停止容器")
          : ["created", "exited"].includes(c.status)
            ? btn("start", "play", "启动容器", "启动")
            : "");
      return `<div data-container="${escape(c.key)}" class="dockerGrid containerRow row">
      <span class="state ${running ? "" : "off"}">${escape(statusNames[c.status] || c.status)}</span>
      <div class="dockerPorts mono">${ports.map((p) => `<div title="${escape(p.ips || "未发布到主机")}">${escape(p.label)}</div>`).join("") || escape(c.mode === "host" ? "host 网络" : "无端口映射")}</div>
      <div class="service"><span class="symbol">${icon("container")}</span><div title="${escape(c.name + " · " + c.image)}">${escape(c.alias || c.name)}<small>${escape(c.image)}</small></div>${btn("rename", "pencil", "修改容器显示名称")}</div>
      <div class="clip" title="${escape(c.label + " " + c.dir)}">${escape(c.label)}<small class="clip">${c.fromMount ? "挂载：" : ""}${escape(c.dir || "未获取到项目目录")}</small></div>
      <div class="actions">${pending.has(c.key) ? "操作中…" : actions}</div></div>`;
    })
    .join("");
}
function renderDocker(q) {
  const shown = hosts.filter(
    (h) => !filterHost.value || filterHost.value === h.id,
  );
  const failed = shown.filter((h) => results.get(h.id)?.error);
  const waiting = shown.filter((h) => !results.has(h.id));
  $("#hostStatus").textContent =
    `${shown.length - failed.length - waiting.length} 台已连接` +
    (waiting.length ? ` · ${waiting.length} 台连接中` : "") +
    (failed.length ? ` · ${failed.length} 台异常` : "");
  const html = dockerRows(q);
  $("#stamp").textContent = dockerStamp;
  $("section").innerHTML =
    failed
      .map(
        (h) =>
          `<div class="hostIssue">${icon("circle-alert")}<b>${escape(h.label)}</b><span>${escape(results.get(h.id).error)}</span></div>`,
      )
      .join("") +
    (html ||
      `<div class="empty">${icon("container")}${waiting.length ? "正在连接 Docker…" : !hosts.length ? "尚未添加主机" : q ? "没有匹配的容器" : failed.length === shown.length ? "未连接到 Docker" : "暂无容器"}</div>`);
  $("#total").textContent =
    `${document.querySelectorAll(".containerRow").length} 个容器`;
  markDetails();
}
let dockerStamp = "";
async function scanDocker() {
  const gen = ++dockerGeneration;
  await Promise.all(
    hosts.map(async (h) => {
      let result;
      try {
        result = { items: await api.dockerList(h.id) };
      } catch (e) {
        result = { error: error(e) };
      }
      if (gen !== dockerGeneration) return;
      results.set(h.id, result);
      dockerStamp = "更新于 " + new Date().toLocaleTimeString("zh-CN");
      containers = hosts.flatMap((x) => results.get(x.id)?.items || []);
      render();
    }),
  );
}
async function loadHosts() {
  hosts = await api.dockerHosts();
  const prev = filterHost.value;
  filterHost.replaceChildren(
    new Option("全部主机", ""),
    ...hosts.map((h) => new Option(h.label, h.id)),
  );
  if (hosts.some((h) => h.id === prev)) filterHost.value = prev;
  $("#hostList").innerHTML = hosts
    .map(
      (h, i) =>
        `<div class="line">${icon("server")}<span class="push clip">${escape(h.label)}</span><button type="button" data-remove="${i}" title="移除连接">${icon("trash-2")}</button></div>`,
    )
    .join("");
  containers = hosts.flatMap((x) => results.get(x.id)?.items || []);
  render();
  await scanDocker();
}
filterHost.onchange = render;
$("#manageHosts").onclick = () => {
  $("#hostError").textContent = "";
  $("#hostsDialog").showModal();
};
$("#hostsClose").onclick = () => $("#hostsDialog").close();
$("#hostType").onchange = () => {
  const type = $("#hostType").value;
  $("#targetLabel").hidden = $("#hostTarget").disabled = type === "local";
  $("#targetLabel span").textContent =
    type === "ssh" ? "SSH 主机" : "发行版名称";
  $("#hostTarget").placeholder =
    type === "ssh" ? "user@host 或 SSH 配置别名" : "例如 Ubuntu 或 Sub2API";
  $("#hostTarget").value = "";
};
$("#hostsForm").onsubmit = async (e) => {
  e.preventDefault();
  try {
    await api.dockerHost(
      "add",
      $("#hostType").value,
      $("#hostTarget").value.trim(),
    );
    $("#hostsDialog").close();
    $("#hostTarget").value = "";
    filterHost.value = "";
    await loadHosts();
  } catch (e) {
    $("#hostError").textContent = error(e);
  }
};
$("#hostList").onclick = async (e) => {
  const button = e.target.closest("[data-remove]");
  if (!button) return;
  const h = hosts[button.dataset.remove];
  if (!confirm(`移除 ${h.label} 的连接？容器将继续运行。`)) return;
  try {
    await api.dockerHost("remove", h.type, h.target);
    results.delete(h.id);
    if (view?.container?.host === h.id) $("#closeLogs").click();
    await loadHosts();
  } catch (e) {
    $("#hostError").textContent = error(e);
  }
};
$("#dockerCancel").onclick = () => $("#dockerRename").close();
$("#dockerNameForm").onsubmit = async (e) => {
  e.preventDefault();
  const c = renamingContainer;
  $("#dockerRename").close();
  try {
    await api.dockerAction(c.host, c.id, "rename", $("#dockerAlias").value);
    await scanDocker();
  } catch (e) {
    toast(error(e));
  }
};
async function dockerClick(button) {
  const c = containers.find(
    (x) => x.key === button.closest(".containerRow").dataset.container,
  );
  if (!c || pending.has(c.key)) return;
  const action = button.dataset.action;
  if (action === "logs") return showLogs(null, c);
  if (action === "rename") {
    renamingContainer = c;
    $("#dockerAlias").value = c.alias || c.name;
    $("#dockerAlias").placeholder = c.name;
    $("#dockerRename").showModal();
    $("#dockerAlias").select();
    return;
  }
  const title = `${c.label} · ${c.name}`;
  const label = { stop: "停止", start: "启动", restart: "重启" }[action];
  if (
    label &&
    !confirm(
      `${label}容器 ${title}？\n${action === "stop" && c.autoRemove ? "停止后 Docker 会自动删除此容器。\n" : ""}${mappings(
        c,
      )
        .map((p) => p.label)
        .join("\n")}`,
    )
  )
    return;
  pending.add(c.key);
  render();
  try {
    const data = await api.dockerAction(c.host, c.id, action, c.status);
    toast(`${title}：${data || label + "成功"}`);
  } catch (e) {
    toast(error(e));
  } finally {
    pending.delete(c.key);
    render();
    if (label) await scanDocker();
  }
}
loadHosts().catch((e) => toast(error(e)));
setInterval(() => {
  if (
    $("#auto").checked &&
    !document.querySelector("dialog[open]") &&
    !["开发服务", "已保存"].includes(tab)
  )
    scanDocker();
}, 20000);
