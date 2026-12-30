const favorite = "我的收藏",
  picker = $("#projectFilter"),
  menu = $("#rowMenu");
const groups = new Map([[favorite, []]]);
try {
  for (const [name, ids] of JSON.parse(
    localStorage.getItem("projects") || "[]",
  ))
    if (Array.isArray(ids)) groups.set(name, ids);
} catch {}
const identity = (r) => (r.host ? r.identity || r.key : r.saved ? r.id : null);
const available = () => [...rows.filter((r) => r.saved), ...containers];
const titleOf = (r) => `${r.alias || r.name} · ${r.label || r.port}`;
function syncPicker(name) {
  picker.replaceChildren(...Array.from(groups.keys(), (g) => new Option(g, g)));
  picker.value = name;
}
syncPicker(favorite);
function updateGroup(name, ids) {
  if (ids) groups.set(name, ids);
  else groups.delete(name);
  localStorage.setItem("projects", JSON.stringify([...groups]));
  syncPicker(ids ? name : favorite);
  render();
}
function inProject(r) {
  return groups.get(picker.value)?.includes(identity(r));
}
function containerTab(c, k) {
  switch (k) {
    case "Docker":
      return true;
    case "运行中":
      return c.status === "running";
    case "已停止":
      return ["created", "exited"].includes(c.status);
    case "我的项目":
      return inProject(c);
    case "全部端口":
      return c.mappings.some((m) => m.port);
    default:
      return false;
  }
}
picker.onchange = render;
const groupName = $("#groupName");
function editGroup(name, added) {
  $("#groupOptions").replaceChildren(
    ...Array.from(groups.keys(), (g) => new Option(g, g)),
  );
  groupName.value = name;
  const items = new Map(available().map((r) => [identity(r), titleOf(r)]));
  function populate() {
    const g = groupName.value.trim(),
      ids = groups.get(g) || [];
    $("#deleteGroup").hidden = !groups.has(g) || g === favorite;
    const all = new Set([...items.keys(), ...ids]);
    $("#members").innerHTML =
      Array.from(
        all,
        (id) =>
          `<label><input type="checkbox" value="${escape(id)}" ${ids.includes(id) || id === added ? "checked" : ""}>${escape(items.get(id) || "成员不可用")}</label>`,
      ).join("") || "<small>暂无已保存的服务或容器</small>";
  }
  groupName.onchange = () => {
    if (groups.has(groupName.value.trim())) populate();
    else $("#deleteGroup").hidden = true;
  };
  populate();
  $("#membership").showModal();
  groupName.select();
}
$("#organize").onclick = () => editGroup(picker.value);
$("#newProject").onclick = () => editGroup("");
$("#cancelGroup").onclick = () => $("#membership").close();
$("#deleteGroup").onclick = () => {
  const name = groupName.value.trim();
  if (
    name !== favorite &&
    groups.has(name) &&
    confirm(`删除分组「${name}」？服务将保留。`)
  ) {
    updateGroup(name, null);
    $("#membership").close();
  }
};
$("#membershipForm").onsubmit = (e) => {
  e.preventDefault();
  const name = groupName.value.trim();
  if (!name) return;
  updateGroup(
    name,
    Array.from(
      document.querySelectorAll("#members input:checked"),
      (el) => el.value,
    ),
  );
  $("#membership").close();
};
$("section").oncontextmenu = (e) => {
  const el = e.target.closest(".row");
  if (!el || busy) return;
  e.preventDefault();
  const r = el.dataset.container
    ? containers.find((c) => c.key === el.dataset.container)
    : rows.find((r) => r.key === el.dataset.key);
  if (!r) return;
  menu.replaceChildren();
  function item(text, ico, fn) {
    const b = document.createElement("button");
    b.innerHTML = icon(ico) + text;
    b.onclick = async () => {
      menu.hidePopover();
      try {
        await fn();
      } catch (err) {
        toast(error(err));
      }
    };
    menu.append(b);
  }
  const copy = (value) => async () => {
    await navigator.clipboard.writeText(String(value));
    toast("已复制");
  };
  const id = identity(r),
    favs = groups.get(favorite);
  if (id) {
    const on = favs.includes(id);
    item(on ? "取消收藏" : "加入收藏", "star", () => {
      updateGroup(favorite, on ? favs.filter((x) => x !== id) : [...favs, id]);
      toast(on ? "已取消收藏" : "已加入收藏");
    });
    item("加入项目", "layers", () => editGroup("", id));
  } else if (r.allowed) item("保存启动配置", "bookmark", () => promptFor(r));
  if (!r.host) {
    if (r.pid) item("打开浏览器", "monitor", () => api.browse(r.port));
    if (r.dir) item("打开项目目录", "folder-open", () => api.open(r.dir));
    item("复制访问地址", "copy", copy(`http://localhost:${r.port}`));
    item("复制端口", "copy", copy(r.port));
    if (r.pid) item("复制 PID", "copy", copy(r.pid));
    if (r.command) item("复制启动命令", "terminal", copy(r.command));
  } else item("复制容器名称", "copy", copy(r.name));
  item("查看日志", "scroll-text", () =>
    showLogs(r.port, r.host ? r : null, r.id),
  );
  menu.showPopover();
  menu.style.left =
    Math.max(0, Math.min(e.clientX, innerWidth - menu.offsetWidth - 6)) + "px";
  menu.style.top =
    Math.max(0, Math.min(e.clientY, innerHeight - menu.offsetHeight - 6)) +
    "px";
};
$("#projectBar").onclick = async (e) => {
  const op = e.target.closest("[data-batch]")?.dataset.batch;
  if (!op || busy) return;
  const name = picker.value,
    ids = groups.get(name),
    label = { start: "启动", stop: "停止", restart: "重启" }[op];
  const members = available().filter(inProject);
  if (ids.length !== members.length)
    return toast("部分成员不可用，请检查主机连接或管理成员");
  const targets = members.filter((r) =>
    r.host
      ? op === "start"
        ? ["created", "exited"].includes(r.status)
        : r.status === "running"
      : op === "start"
        ? !r.pid
        : !!r.pid,
  );
  if (!targets.length) return toast(`没有可${label}的成员`);
  const ports = new Set();
  for (const r of targets) {
    if (r.host && pending.has(r.key)) return toast(`${r.name} 正在操作中`);
    if (op === "stop" && r.autoRemove)
      return toast(`${r.name} 停止后会自动删除，请单独操作`);
    if (!r.host) {
      if (r.blocked || ports.has(r.port))
        return toast(`端口 ${r.port} 冲突，请检查项目成员`);
      ports.add(r.port);
    }
  }
  if (
    !confirm(
      `${label}「${name}」中的 ${targets.length} 个服务？\n` +
        targets
          .map(
            (r) =>
              titleOf(r) +
              (r.ports?.length > 1 ? " 涉及 " + r.ports.join("、") : ""),
          )
          .join("\n"),
    )
  )
    return;
  busy = true;
  let count = 0,
    msg;
  try {
    for (const r of targets) {
      toast(`正在${label} ${titleOf(r)}…`);
      if (r.host) await api.dockerAction(r.host, r.id, op, r.status);
      else await api.run(op, r);
      count++;
    }
    msg = `已${label} ${count} 个服务`;
  } catch (err) {
    msg = `完成 ${count}/${targets.length}，${titleOf(targets[count])}：${error(err)}`;
  } finally {
    busy = false;
    toast(msg);
    refresh(true).catch((err) => toast(error(err)));
    scanDocker();
  }
};
