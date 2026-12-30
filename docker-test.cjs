const assert = require("node:assert/strict");
const { create, host, command } = require("./app/docker");
const { _electron } = require("./references/PortPilot/node_modules/playwright");
const { path, makeWorld } = require("./references/PortPilot/tests/e2e-harness");
async function run() {
  const id = "a".repeat(64),
    states = new Map(),
    actions = [];
  const mock = async (h, [op]) => {
    const status = states.get(h.id) || "running";
    const [name, image, port, target] = {
      local: ["web", "nginx:alpine", "8080", "80/tcp"],
      wsl: ["cache", "redis:7", "6379", "6379/tcp"],
      ssh:
        h.target === "nas"
          ? ["dns", "dns:latest", "5353", "53/udp"]
          : ["api", "orders:v2", "8080", "3000/tcp"],
    }[h.type];
    const ports = {
      [target]: [
        { HostIp: "0.0.0.0", HostPort: port },
        { HostIp: "::", HostPort: port },
      ],
    };
    if (op === "ps") return { stdout: id + "\n" };
    if (op === "inspect")
      return {
        stdout: JSON.stringify([
          id,
          "/" + name,
          status,
          image,
          status === "running" ? ports : null,
          ports,
          { [target]: {}, ...(h.type === "local" ? { "443/tcp": {} } : {}) },
          "bridge",
          false,
          h.type === "wsl" ? null : "/srv/" + name,
          [{ Type: "bind", Source: "/data" }],
        ]),
      };
    if (op === "logs")
      return {
        stdout: "2026-01-01T10:00:00Z ready",
        stderr: "2026-01-01T09:00:00Z warning",
      };
    if (op === "stats") return { stdout: "CPU 2%" };
    actions.push([h.id, op]);
    states.set(h.id, op === "stop" ? "exited" : "running");
    return {};
  };
  const folder = makeWorld("pilot-host-").configDir;
  const api = create(folder, mock);
  assert.throws(() => host("ssh", "-oProxyCommand=x"));
  assert.throws(() => host("ssh", "server;cmd"));
  const ws = host("wsl", "Sub2API");
  assert.deepEqual(command(ws, ["ps"])[1].slice(0, 4), [
    "-d",
    "Sub2API",
    "--exec",
    "docker",
  ]);
  assert(
    command(host("ssh", "nas"), ["ps"])[1].includes(
      "StrictHostKeyChecking=yes",
    ),
  );
  api.dockerHost("add", "wsl", ws.target);
  api.dockerHost("add", "ssh", "nas");
  const hosts = api.dockerHost("add", "ssh", "deploy@cloud");
  const act = (op, value) =>
    api.dockerAction("ssh:deploy@cloud", id, op, value);
  await assert.rejects(api.dockerAction("local", "bad", "stop", "running"));
  await assert.rejects(act("stop", "exited"));
  await act("restart", "running");
  await act("stop", "running");
  await act("rename", "订单服务");
  const saved = create(folder, mock);
  assert.deepEqual(saved.dockerHosts(), hosts);
  const items = await Promise.all(
    hosts.map(async (h) => (await saved.dockerList(h.id))[0]),
  );
  assert.equal(items[0].alias, undefined);
  assert.equal(items[0].mappings.length, 3);
  assert.equal(items[1].dir, "/data");
  assert.equal(items[2].mappings[0].target, "53/udp");
  assert.equal(items[3].alias, "订单服务");
  assert.equal(items[3].mappings[0].port, "8080");
  assert.equal(items[3].status, "exited");
  await act("start", "exited");
  assert.deepEqual(
    actions,
    ["restart", "stop", "start"].map((op) => ["ssh:deploy@cloud", op]),
  );
  assert.equal((await act("logs"))[0][2], "warning");
  assert.equal(await act("stats"), "CPU 2%");
  api.dockerHost("remove", "ssh", "deploy@cloud");
  await assert.rejects(act("stop", "running"));
  console.log("Docker backend fixtures passed");
  const app = await _electron.launch({
    executablePath: path.resolve("PortPilot/PortPilot.exe"),
    args: [`--user-data-dir=${makeWorld("pilot-docker-").configDir}`],
  });
  try {
    const win = await app.firstWindow();
    win.setDefaultTimeout(6000);
    win.on("pageerror", console.error);
    await win.uncheck("#auto");
    await win.click('[data-tab="Docker"]');
    await win.waitForFunction(() => results.has("local"));
    console.log(
      await win.innerText("#hostStatus"),
      await win.locator(".hostIssue").allInnerTexts(),
    );
    await win.click("#manageHosts");
    await win.fill("#hostTarget", "-bad");
    await win.click("#hostsForm .primary");
    await win.waitForSelector("#hostError:not(:empty)");
    await win.click("#hostsClose");
    await app.evaluate(
      ({ ipcMain }, { hosts, items }) => {
        for (const [key, fn] of Object.entries({
          dockerHosts: () => hosts,
          dockerList: (_, h) => items.filter((c) => c.host === h),
          dockerAction: (_, h, id, op, value) => {
            const c = items.find((x) => x.host === h && x.id === id);
            if (op === "logs") return [[Date.now(), "stdout", "ready"]];
            if (op === "rename") c.alias = value;
            if (op === "start") {
              c.status = "running";
              c.active = true;
            }
          },
        })) {
          ipcMain.removeHandler(key);
          ipcMain.handle(key, fn);
        }
      },
      { hosts, items },
    );
    await win.evaluate(() => loadHosts());
    assert.equal(await win.locator(".containerRow").count(), 4);
    await win.screenshot({ path: "preview-docker.png" });
    await app.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows()[0].setSize(900, 550),
    );
    await win.waitForFunction(() => outerWidth < 930);
    assert(
      await win.evaluate(() =>
        ["main", "body", "nav", ".dockerGrid"].every(
          (s) =>
            document.querySelector(s).scrollWidth <=
            document.querySelector(s).clientWidth + 1,
        ),
      ),
    );
    await win.selectOption("#hostFilter", "ssh:deploy@cloud");
    assert.equal(await win.locator(".containerRow").count(), 1);
    await win.click(".containerRow .rename");
    await win.fill("#dockerAlias", "新名称");
    await win.click("#dockerNameForm .primary");
    await win.waitForSelector('.containerRow:has-text("新名称")');
    await win.click(".containerRow .logs");
    await win.waitForSelector('#output:has-text("ready")');
    await win.click("#closeLogs");
    await win.evaluate(() => (window.confirm = () => true));
    await win.click(".containerRow .start");
    await win.waitForSelector(".containerRow .stop");
    await win.click('[data-tab="全部端口"]');
    await win.fill("#query", "5353");
    assert.equal(await win.locator(".containerRow").count(), 1);
    console.log("Docker Electron UI passed");
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
