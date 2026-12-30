let view;
const output = $("#output");
function showLogs(port, container, id) {
  view = { port, rows: [], container, id };
  $("#clearLogs").hidden = !!container;
  $("#logs").hidden = false;
  $("#logPort").textContent = container
    ? `${container.label} · ${container.name}`
    : `端口 ${port}`;
  $("#errorsOnly").checked = false;
  $("#follow").checked = true;
  output.textContent = "正在读取…";
  poll();
}
async function poll() {
  const current = view;
  if (!current || current.loading) return;
  current.loading = true;
  try {
    const c = current.container;
    if (c && Date.now() < current.next) return;
    current.next = Date.now() + 3500;
    const data = c
      ? { rows: await api.dockerAction(c.host, c.id, "logs") }
      : await api.logs(current.port, current.version, current.id);
    if (view !== current || !data) return;
    Object.assign(current, data);
    drawLogs();
  } catch (e) {
    if (view === current) {
      output.textContent = error(e);
      current.version = null;
    }
  } finally {
    current.loading = false;
  }
}
function drawLogs() {
  const oldScroll = output.scrollTop;
  const fragment = document.createDocumentFragment();
  for (const [ts, kind, text] of view.rows) {
    if ($("#errorsOnly").checked && !["error", "stderr"].includes(kind))
      continue;
    const line = document.createElement("div");
    const time = document.createElement("time");
    time.textContent = new Date(ts).toTimeString().slice(0, 8);
    time.title = new Date(ts).toLocaleString("zh-CN");
    line.className = kind;
    line.append(time, " ", text);
    fragment.append(line);
  }
  const empty = !fragment.childElementCount;
  $("#copyLogs").disabled = empty;
  $("#clearLogs").disabled = !view.rows.length;
  if (empty) {
    const hint = document.createElement("div");
    hint.className = "hint";
    hint.textContent = view.rows.length
      ? "暂无错误输出"
      : view.container
        ? "暂无容器日志"
        : "暂无日志。由 PortPilot 启动或重启后开始采集。";
    fragment.append(hint);
  }
  output.replaceChildren(fragment);
  output.scrollTop = $("#follow").checked ? output.scrollHeight : oldScroll;
}
$("#closeLogs").onclick = () => {
  view = null;
  $("#logs").hidden = true;
  output.replaceChildren();
};
$("#errorsOnly").onchange = drawLogs;
$("#follow").onchange = () => {
  if ($("#follow").checked) output.scrollTop = output.scrollHeight;
};
$("#copyLogs").onclick = async () => {
  try {
    await navigator.clipboard.writeText(output.innerText);
    toast("日志已复制");
  } catch {
    toast("无法写入剪贴板");
  }
};
$("#clearLogs").onclick = async () => {
  const current = view;
  if (!confirm(`清空端口 ${current.port} 的全部日志？`)) return;
  try {
    await api.clearLogs(current.port, current.id);
    if (view === current) poll();
  } catch (e) {
    toast(error(e));
  }
};
setInterval(poll, 500);
