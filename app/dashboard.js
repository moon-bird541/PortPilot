const systemTheme = matchMedia("(prefers-color-scheme: dark)");
function theme() {
  const mode = localStorage.getItem("theme") || "auto";
  document.documentElement.classList.toggle(
    "dark",
    mode === "dark" || (mode === "auto" && systemTheme.matches),
  );
  for (const b of document.querySelectorAll("#themes button"))
    b.setAttribute("aria-pressed", b.dataset.theme === mode);
}
$("#themes").onclick = (e) => {
  const b = e.target.closest("button");
  if (b) {
    localStorage.setItem("theme", b.dataset.theme);
    theme();
  }
};
systemTheme.onchange = theme;
theme();
const cpuLabel = (r) => (Number.isFinite(r.cpu) ? r.cpu.toFixed(1) + "%" : "—");
const ramLabel = (r) =>
  Number.isFinite(r.memory) ? (r.memory / 1048576).toFixed(1) + " MB" : "—";
const usageText = (r) =>
  r.pid ? `${cpuLabel(r)}<small>${ramLabel(r)}</small>` : "—";
const inspector = $("#inspector");
let inspected;
function renderDashboard() {
  $("h1").textContent = tab;
  const services = new Map(available().map((r) => [identity(r), r]));
  $("#projects").innerHTML = Array.from(groups, ([name, ids]) => {
    const live = ids.filter(
      (id) => services.get(id)?.pid || services.get(id)?.status === "running",
    ).length;
    const missing = ids.filter((id) => !services.has(id)).length;
    return `<button data-group="${escape(name)}" aria-pressed="${tab === "我的项目" && picker.value === name}" title="${escape(name)} · ${live} 个运行中，${missing} 个不可用">${icon(name === favorite ? "star" : "folder")}<span class="clip push">${escape(name)}</span><small>${live}/${ids.length}</small></button>`;
  }).join("");
  if (inspector.open) drawInspector();
}
$("#projects").onclick = (e) => {
  const b = e.target.closest("button");
  if (!b) return;
  picker.value = b.dataset.group;
  $("#query").value = "";
  $('[data-tab="我的项目"]').click();
};
$("#quickGroup").onclick = () => {
  $('[data-tab="我的项目"]').click();
  editGroup("");
};
function markDetails() {
  for (const el of document.querySelectorAll(".service div")) {
    el.tabIndex = 0;
    el.setAttribute("role", "button");
    el.setAttribute("aria-label", el.title + " · 查看详情");
  }
}
function inspectRow(e) {
  const row = e.target.closest(".row");
  if (!row || !e.target.closest(".service div,.symbol,.usage")) return;
  const r = row.dataset.container
    ? containers.find((c) => c.key === row.dataset.container)
    : rows.find((x) => x.key === row.dataset.key);
  if (!r) return;
  inspected = { key: r.key, host: r.host, id: r.id };
  drawInspector();
  inspector.showModal();
  loadStats();
}
$("section").addEventListener("click", inspectRow);
$("section").addEventListener("keydown", (e) => {
  if (e.target.matches(".service div") && ["Enter", " "].includes(e.key)) {
    e.preventDefault();
    inspectRow(e);
  }
});
$("#dismiss").onclick = () => inspector.close();
inspector.onclick = (e) => {
  if (
    e.target === inspector &&
    e.clientX < inspector.getBoundingClientRect().left
  )
    inspector.close();
};
inspector.onclose = () => {
  inspected = null;
};
function currentItem() {
  return inspected.host
    ? containers.find((c) => c.key === inspected.key)
    : rows.find((r) =>
        inspected.id ? r.id === inspected.id : r.key === inspected.key,
      );
}
function drawInspector() {
  const r = currentItem();
  $("#detailLogs").disabled = !r;
  if (!r) {
    $("#facts").textContent = "服务已不可用";
    return;
  }
  $("#detailName").textContent = r.alias || r.name;
  const fields = r.host
    ? {
        状态: statusNames[r.status] || r.status,
        主机: r.label,
        容器: r.name,
        镜像: r.image,
        "容器 ID": r.id,
        网络: r.mode,
        端口映射: mappings(r)
          .map((m) => [m.ips, m.label].filter(Boolean).join(" · "))
          .join("\n"),
        [r.fromMount ? "挂载目录" : "项目目录"]: r.dir,
        资源占用: r.status === "running" ? inspected.stats || "正在采集…" : "—",
      }
    : {
        状态: r.pid ? "运行中" : r.blocked ? "端口冲突" : "已停止",
        监听地址: r.pid ? r.address : null,
        端口: r.port,
        进程: r.exe,
        PID: r.pid,
        启动时间:
          r.pid && r.born
            ? new Date(Number(r.born) / 10000 - 11644473600000).toLocaleString(
                "zh-CN",
              )
            : null,
        关联端口: r.ports?.join("、"),
        项目目录: r.dir,
        启动目录: r.cwd !== r.dir ? r.cwd : null,
        启动命令: r.command,
      };
  $("#facts").innerHTML =
    (!r.host && r.pid
      ? `<div class="line metrics"><span>${icon("cpu")} CPU <b>${cpuLabel(r)}</b></span><span>${icon("memory-stick")} 内存 <b>${ramLabel(r)}</b></span></div>`
      : "") +
    "<dl>" +
    Object.entries(fields)
      .filter(([, v]) => v != null && v !== "")
      .map(([k, v]) => `<dt>${escape(k)}</dt><dd>${escape(v)}</dd>`)
      .join("") +
    "</dl>";
}
async function loadStats() {
  const ref = inspected;
  if (!ref?.host || ref.loading) return;
  const r = currentItem();
  if (r?.status !== "running") return;
  ref.loading = true;
  try {
    ref.stats = await api.dockerAction(r.host, r.id, "stats");
  } catch (e) {
    ref.stats = error(e);
  } finally {
    ref.loading = false;
    if (inspected === ref) drawInspector();
  }
}
setInterval(() => {
  if (inspector.open && $("#auto").checked) loadStats();
}, 5000);
$("#detailLogs").onclick = () => {
  const r = currentItem();
  inspector.close();
  if (r) showLogs(r.port, r.host ? r : null, r.id);
};
