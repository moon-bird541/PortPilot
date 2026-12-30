const $ = (s) => document.querySelector(s),
  api = window.pilot,
  modal = $("dialog");
const escape = (s) =>
  String(s ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
const icon = (k) => `<i style="--icon:url('vendor/${k}.svg')"></i>`;
document
  .querySelectorAll("[data-i]")
  .forEach((el) => (el.outerHTML = icon(el.dataset.i)));
const btn = (action, img, title, label = "") =>
  `<button title="${title}" aria-label="${title}" class="${action}" data-action="${action.split(" ")[0]}">${icon(img)}${label}</button>`;
let containers = [],
  rows = [],
  tab = "全部端口",
  direction = 0,
  loading = false,
  busy = false,
  timer;
const filters = {
  全部端口: () => true,
  我的项目: (r) => inProject(r),
  开发服务: (r) => r.allowed || r.saved,
  Docker: () => false,
  运行中: (r) => r.pid,
  已停止: (r) => !r.pid,
  已保存: (r) => r.saved,
};
const tabIcons = {
  全部端口: "layers",
  我的项目: "star",
  开发服务: "terminal",
  Docker: "container",
  运行中: "activity",
  已停止: "circle-stop",
  已保存: "bookmark",
};
function toast(text) {
  clearTimeout(timer);
  $("aside").textContent = text;
  $("aside").hidden = false;
  if (!busy) timer = setTimeout(() => ($("aside").hidden = true), 4800);
}
const error = (e) => e.message.split("Error: ").pop();
function render() {
  $("#sort").innerHTML =
    "端口" +
    icon(
      direction === 1
        ? "arrow-up"
        : direction === -1
          ? "arrow-down"
          : "arrow-up-down",
    );
  $("#sort").title = direction === 1 ? "按端口降序排列" : "按端口升序排列";
  $("nav").innerHTML = Object.entries(filters)
    .map(
      ([k, f]) =>
        `<button class="${tab === k ? "active" : ""}" aria-pressed="${tab === k}" data-tab="${k}">${icon(tabIcons[k])}${k}<b>${rows.filter(f).length + containers.filter((c) => containerTab(c, k)).length}</b></button>`,
    )
    .join("");
  const q = $("#query").value.trim().toLowerCase();
  const docker = tab === "Docker";
  renderDashboard();
  $("#projectBar").hidden = tab !== "我的项目";
  $("#scope").textContent = docker
    ? "Docker"
    : containers.length
      ? "服务概览"
      : "Windows 本机";
  $("#dockerBar").hidden = $(".dockerGrid.head").hidden = !docker;
  $(".grid.head").hidden = docker;
  $("#query").placeholder = docker
    ? "搜索主机、容器、镜像或端口"
    : "搜索端口、服务、目录或 PID";
  if (docker) return renderDocker(q);
  $("#stamp").textContent = localStamp;
  const view = rows.filter(
    (r) =>
      filters[tab](r) &&
      [r.port, r.name, r.dir, r.exe, r.pid, r.address]
        .join(" ")
        .toLowerCase()
        .includes(q),
  );
  if (direction) view.sort((a, b) => direction * (a.port - b.port));
  const extra = dockerRows(q);
  $("section").innerHTML =
    view
      .map((r) => {
        const edit =
          btn("logs", "scroll-text", "运行日志") +
          btn("edit", "settings-2", "启动配置");
        const controls = r.pid
          ? r.allowed
            ? edit +
              btn("restart", "rotate-cw", "重启") +
              btn("stop", "square", "停止")
            : `<span class="muted" title="仅允许停止已识别的开发进程">${icon("lock-keyhole")}只读</span>`
          : edit +
            (r.blocked ? "端口占用" : btn("start", "play", "启动", "启动"));
        const service = `<div class="service ${r.allowed || r.saved ? "dev" : ""} ${r.saved ? "saved" : ""}"><span class="symbol">${icon(r.saved ? "bookmark" : r.allowed ? "terminal" : "server")}</span><div title="${escape(r.name)}">${escape(r.name)}<small>${escape(r.exe || "本地项目")}</small></div>${btn("rename", "pencil", "修改服务名称")}</div>`;
        return `<div class="grid row" data-key="${escape(r.key)}" data-port="${r.port}"><span class="state ${r.pid ? "" : r.blocked ? "blocked" : "off"}">${r.pid ? "运行中" : r.blocked ? "冲突" : "已停止"}</span><span class="port mono" title="${escape(r.address)}">${r.port}</span>${service}<div class="actions">${r.dir ? `<button data-action="open" class="path" title="${escape(r.dir)}" style="width:auto;max-width:100%">${icon("folder-open")}<span><bdi>${escape(r.dir)}</bdi></span></button>` : r.allowed ? btn("edit link", "folder-search", "关联目录", "关联目录") : '<span class="muted">—</span>'}</div><span class="pidCol mono muted">${r.pid || "—"}</span><span class="usage">${usageText(r)}</span><div class="actions">${controls}</div></div>`;
      })
      .join("") +
      (extra
        ? `<div class="dockerGrid head">${$(".dockerGrid.head").innerHTML}</div>` +
          extra
        : "") ||
    `<div class="empty">${icon(q ? "search-x" : tabIcons[tab])}${q ? "没有匹配的服务" : "暂无" + tab + (tab === "已停止" || tab === "运行中" || tab === "已保存" ? "的服务" : "")}</div>`;
  $("#total").textContent =
    `${new Set(rows.filter((r) => r.pid).map((r) => r.port)).size} 个本机 TCP 端口 · ${rows.filter((r) => r.saved).length} 个已保存服务 · ${containers.length} 个容器`;
  markDetails();
}
let scanId = 0,
  localStamp = "";
async function refresh(afterAction = false) {
  if ((loading || busy) && !afterAction) return;
  const id = ++scanId;
  loading = true;
  $("#refresh").disabled = true;
  try {
    const result = await api.list();
    if (id === scanId && (!busy || afterAction) && !renameDialog.open) {
      rows = result;
      localStamp = "更新于 " + new Date().toLocaleTimeString("zh-CN");
      render();
    }
  } catch (e) {
    if (afterAction) throw e;
    if (id === scanId) toast(error(e));
  } finally {
    if (id === scanId) {
      loading = false;
      $("#refresh").disabled = false;
    }
  }
}
$("#query").oninput = render;
$("#refresh").onclick = () => {
  if (tab !== "Docker") refresh();
  if (tab !== "已保存" && tab !== "开发服务") scanDocker();
};
$("#sort").onclick = () => {
  direction = direction === 1 ? -1 : 1;
  render();
};
$("nav").onclick = (e) => {
  const t = e.target.closest("button");
  if (t) {
    tab = t.dataset.tab;
    render();
    if (tab === "Docker" || tab === "我的项目") scanDocker();
  }
};
let selected, mode;
const fields = ["name", "port", "dir", "command"];
function promptFor(r = {}, action = "edit") {
  selected = r;
  mode = action;
  const editing = action === "edit" || (!r.saved && action !== "remove");
  $("fieldset").hidden = $("fieldset").disabled = !editing;
  for (const f of fields) $("#" + f).value = r[f] || "";
  $("#port").readOnly = !!r.port;
  $("#timeout").value = r.timeout || 30;
  $("#error").textContent = "";
  $("#forget").hidden = !r.saved || action !== "edit";
  $("#only").hidden = action !== "stop" || r.saved;
  $("h2").textContent = {
    edit: r.port ? "启动配置" : "添加服务",
    stop: "停止服务",
    restart: "重启服务",
    remove: "移除配置",
  }[action];
  $("#note").textContent =
    action === "remove"
      ? `移除 ${r.name} 的启动配置，不会停止进程。`
      : action === "edit"
        ? ""
        : `将结束 ${r.name}（PID ${r.pid}），涉及端口 ${r.ports.join("、")}。`;
  $("#submit").textContent = {
    edit: "保存",
    stop: r.saved ? "确认停止" : "保存并停止",
    restart: r.saved ? "确认重启" : "保存并重启",
    remove: "确认移除",
  }[action];
  if (!modal.open) modal.showModal();
  if (editing && r.guessed && !r.saved)
    $("#note").textContent += " 目录来自历史记录，请确认。";
  if (editing && r.cwd && r.cwd !== r.dir)
    $("#note").textContent += ` 启动目录：${r.cwd}`;
  if (editing && !r.saved && r.source)
    $("#note").textContent += ` ${r.source}，请确认命令。`;
  $("#history").hidden = !editing || !r.history?.length;
  $("#history").open = false;
  $("#history div").textContent = (r.history || [])
    .map((t) => new Date(t).toLocaleString("zh-CN", { hour12: false }))
    .join(" · ");
}
async function perform(action, r) {
  if (busy) return;
  busy = true;
  const op = { start: "启动", stop: "停止", restart: "重启" }[action];
  toast(`正在${op} ${r.name}…`);
  let msg;
  try {
    await api.run(action, r);
    msg = `${r.name} ${op}成功`;
  } catch (e) {
    msg = error(e);
    showLogs(r.port, null, r.id);
  } finally {
    try {
      await refresh(true);
    } catch (e) {
      msg += `，列表刷新失败：${error(e)}`;
    }
    busy = false;
    toast(msg);
  }
}
const renameDialog = $("#renameDialog");
renameDialog.oncancel = (e) => {
  if ($("#saveName").disabled) e.preventDefault();
};
$("#cancelRename").onclick = () => renameDialog.close();
$("#renameForm").onsubmit = async (e) => {
  e.preventDefault();
  const name = $("#newName").value.trim();
  if (!name) {
    $("#renameError").textContent = "服务名称不能为空";
    return;
  }
  $("#cancelRename").disabled = $("#saveName").disabled = true;
  try {
    await api.rename(selected.key, name);
    selected.name = name;
    renameDialog.close();
    render();
    toast("服务名称已更新");
  } catch (e) {
    $("#renameError").textContent = error(e);
  } finally {
    $("#cancelRename").disabled = $("#saveName").disabled = false;
  }
};
$("section").onclick = async (e) => {
  if (busy) return;
  const port = e.target.closest(".port");
  if (port && port.closest(".row").querySelector(".state:not(.off,.blocked)"))
    return api.browse(Number(port.textContent)).catch((e) => toast(error(e)));
  const button = e.target.closest("[data-action]");
  if (!button) return;
  if (button.closest(".containerRow")) return dockerClick(button);
  const r = rows.find((x) => x.key === button.closest(".row").dataset.key);
  const action = button.dataset.action;
  if (action === "logs") return showLogs(r.port, null, r.id);
  if (busy) return;
  if (action === "rename") {
    selected = r;
    $("#renameTitle").textContent = `修改服务名称 · 端口 ${r.port}`;
    $("#renameError").textContent = "";
    $("#newName").value = r.name;
    renameDialog.showModal();
    $("#newName").select();
    return;
  }
  if (action === "open") {
    try {
      await api.open(r.dir);
    } catch (e) {
      toast(error(e));
    }
    return;
  }
  if (
    action === "start" ||
    (r.saved && r.ports?.length === 1 && action !== "edit")
  )
    return perform(action, r);
  promptFor(r, action);
};
$("#add").onclick = () => {
  if (!busy) promptFor();
};
$("#cancel").onclick = $("#close").onclick = () => modal.close();
$("#forget").onclick = () => promptFor(selected, "remove");
$("#only").onclick = () => {
  modal.close();
  perform("stop", selected);
};
$("#browse").onclick = async () => {
  const item = await api.folder();
  if (item) {
    $("#dir").value = item.dir;
    $("#name").value = item.name || selected.name || "";
    $("#command").value = item.command || selected.command || "";
  }
};
$("form").onsubmit = async (e) => {
  e.preventDefault();
  const data = { ...selected };
  try {
    if (mode === "remove") await api.remove(selected.id);
    else if (!$("fieldset").disabled) {
      for (const f of fields) data[f] = $("#" + f).value.trim();
      data.port = Number(data.port);
      if (data.dir !== selected.dir) data.cwd = data.dir;
      if (data.dir !== selected.dir || data.command !== selected.command) {
        data.signature = undefined;
        if (!selected.pid) data.key = undefined;
      }
      data.timeout = Number($("#timeout").value);
      if (!data.pid) data.key = undefined;
      data.id = await api.save(data);
    }
    modal.close();
    if (["stop", "restart"].includes(mode)) await perform(mode, data);
    else {
      toast(mode === "edit" ? "配置已保存" : "已移除配置");
      await refresh();
    }
  } catch (e) {
    $("#error").textContent = error(e);
  }
};
window.addEventListener("DOMContentLoaded", () => refresh());
setInterval(() => {
  if (
    tab !== "Docker" &&
    $("#auto").checked &&
    !modal.open &&
    !renameDialog.open
  )
    refresh();
}, 4000);
