const { _electron } = require("./references/PortPilot/node_modules/playwright");
const {
  fs,
  path,
  makeWorld,
  freePort,
  until,
} = require("./references/PortPilot/tests/e2e-harness");
const assert = require("node:assert/strict");
const w = makeWorld("pilot-ui-"),
  dir = w.mkdir("商城 前端"),
  relative = process.argv.includes("--relative"),
  cwd = relative ? path.join(dir, "src") : dir,
  script = path.join(cwd, "server.js");
const extras = [];
const npm = process.argv.includes("--npm");
const logging = process.argv.includes("--logs");
const renaming = process.argv.includes("--rename");
async function rename(name) {
  await click(".rename");
  await win.fill("#newName", "   ");
  await win.click("#saveName");
  await win.waitForSelector("#renameError:not(:empty)");
  await win.fill("#newName", name);
  await win.press("#newName", "Enter");
  await win.waitForSelector("#renameDialog", { state: "hidden" });
  assert.equal(
    await win.locator(".service div").first().getAttribute("title"),
    name,
  );
}
async function launchNpm() {
  child = require("child_process").spawn(
    "cmd.exe",
    ["/d", "/c", "npm", "run", "preview:local", "--", "--port", String(port)],
    { cwd, windowsHide: true },
  );
  await until(async () => !!(await pid()), 7000, "npm listen");
}
let app, win, port, child;
async function open() {
  app = await _electron.launch({
    executablePath: path.resolve("PortPilot/PortPilot.exe"),
    args: [`--user-data-dir=${w.configDir}`],
  });
  win = await app.firstWindow();
  win.setDefaultTimeout(9000);
  win.on("pageerror", (e) => console.error(e.message));
  await win.fill("#query", String(port));
  await win.waitForSelector(`[data-port="${port}"]`);
}
async function pid() {
  try {
    return await (
      await fetch(`http://127.0.0.1:${port}`, {
        signal: AbortSignal.timeout(500),
      })
    ).text();
  } catch {
    return "";
  }
}
async function click(s) {
  await win.click(`[data-port="${port}"] ${s}`);
}
async function done() {
  await win.waitForFunction(
    () => document.querySelector("aside").textContent.includes("成功"),
    null,
    { timeout: 18000 },
  );
  await win.waitForTimeout(1300);
}
async function main() {
  port = await freePort();
  console.log(port);
  if (relative) {
    fs.mkdirSync(cwd);
    fs.writeFileSync(path.join(dir, "package.json"), "{}");
  }
  fs.writeFileSync(
    script,
    `require('http').createServer((q,r)=>{console.log('请求 '+q.url);r.end(String(process.pid))}).listen(+process.argv[3],'127.0.0.1');console.error('测试错误输出');setTimeout(()=>process.exit(),90000)`,
  );
  if (npm) {
    fs.writeFileSync(
      path.join(dir, "package.json"),
      JSON.stringify({
        scripts: { dev: "node wrong.js", "preview:local": "node server.js" },
      }),
    );
    await launchNpm();
  } else
    child = require("child_process").spawn(
      process.execPath,
      [relative ? "server.js" : script, "--port", String(port)],
      { cwd, windowsHide: true },
    );
  if (relative) {
    for (const py of [false, true]) {
      const folder = w.mkdir(py ? "静态 文件" : "商城 后端");
      const p = await freePort();
      if (!py) fs.copyFileSync(script, path.join(folder, "server.js"));
      const proc = require("child_process").spawn(
        py ? process.env.TEST_PYTHON : process.execPath,
        py
          ? ["-m", "http.server", String(p), "--bind", "127.0.0.1"]
          : ["server.js", "--port", String(p)],
        { cwd: folder, windowsHide: true },
      );
      extras.push({ proc, p, folder });
      await until(
        async () =>
          fetch(`http://127.0.0.1:${p}`).then(
            (r) => r.ok,
            () => false,
          ),
        5000,
        "test server",
      );
    }
  }
  await open();
  for (const { p, folder, proc } of extras) {
    await win.fill("#query", String(p));
    assert.equal(
      await win.locator(`[data-port="${p}"] .path`).getAttribute("title"),
      folder,
    );
    console.log(path.basename(folder), "ok");
    proc.kill();
  }
  await win.fill("#query", String(port));
  if (!npm) assert.equal(await pid(), String(child.pid));
  assert.equal(
    await win.locator(".row .path").first().getAttribute("title"),
    dir,
  );
  if (renaming) {
    await rename("商城 API");
    assert.equal(await pid(), String(child.pid));
    await app.close();
    await open();
    await win.fill("#query", "商城 API");
    assert.equal(
      await win.locator(".service div").first().getAttribute("title"),
      "商城 API",
    );
    await win.fill("#query", String(port));
    console.log("alias, search, persistence and PID ok");
  }
  await win.screenshot({
    path: renaming
      ? "preview-rename.png"
      : npm
        ? "preview-npm.png"
        : relative
          ? "preview-relative.png"
          : "preview.png",
  });
  await click(".stop");
  console.log(await win.inputValue("#command"));
  if (npm)
    assert.equal(
      await win.inputValue("#command"),
      `npm run preview:local -- --port ${port}`,
    );
  await win.click("#submit");
  await done();
  assert.equal(await pid(), "");
  console.log("stop ok");
  if (renaming) await rename("订单网关");
  await app.close();
  if (npm) {
    await launchNpm();
    await open();
    assert.equal(await win.locator(".blocked").count(), 0);
    await click(".edit");
    assert.equal(
      (await win.textContent("#history div")).split(" · ").length,
      2,
    );
    await win.click("#cancel");
    await click(".stop");
    await done();
    assert.equal(await pid(), "");
    console.log("external relaunch and history ok");
    await app.close();
  }
  const other = path.join(dir, "other.js");
  fs.copyFileSync(script, other);
  child = require("child_process").spawn(
    process.execPath,
    [other, "--port", String(port)],
    { cwd: dir, windowsHide: true },
  );
  await open();
  assert.equal(await pid(), String(child.pid));
  assert.equal(await win.locator(".blocked").count(), 1);
  assert.equal(await win.locator(".start").count(), 0);
  console.log("conflict ok");
  if (renaming) {
    assert.equal(
      await win
        .locator(".row:has(.blocked) .service div")
        .getAttribute("title"),
      "订单网关",
    );
    assert.equal(
      await win.locator(".row:has(.stop) .service div").getAttribute("title"),
      "商城 前端",
    );
  }
  child.kill();
  await until(async () => !(await pid()), 3000, "free");
  await win.click("#refresh");
  await click(".start");
  await done();
  const first = await pid();
  assert(first);
  console.log("restore ok");
  if (logging) {
    await click(".logs");
    await win.waitForSelector("#output .stdout");
    await win.check("#errorsOnly");
    assert.equal(await win.locator("#output .stdout").count(), 0);
    assert.match(await win.innerText("#output"), /测试错误输出/);
    const desktop = app.process();
    void app.close().catch(() => {});
    await until(async () => desktop.exitCode !== null, 5000, "desktop exit");
    console.log("desktop exited");
    const res = await fetch(`http://127.0.0.1:${port}/offline`);
    assert.equal(await res.text(), first);
    await open();
    await click(".logs");
    await win.waitForSelector('#output .stdout:text("请求 /offline")');
    await win.screenshot({ path: "preview-logs.png" });
    win.once("dialog", (d) => d.accept());
    await win.click("#clearLogs");
    await win.waitForSelector("#output .hint");
    await pid();
    await win.waitForSelector("#output .stdout");
    await win.click("#closeLogs");
    console.log("filter, offline logging, clear, live updates ok");
  }
  await click(".restart");
  await done();
  assert((await pid()) && (await pid()) !== first);
  console.log("restart ok");
  if (renaming)
    assert.equal(
      await win.locator(".service div").first().getAttribute("title"),
      "订单网关",
    );
  await click(".stop");
  await done();
  assert.equal(await pid(), "");
  console.log("released");
  if (logging) {
    await click(".edit");
    await win.fill("#command", "node missing-script.js");
    await win.click("#submit");
    await click(".start");
    await win.waitForSelector('#output .stderr:text("missing-script.js")');
    console.log("automatic failure output ok");
  }
}
main()
  .catch(async (e) => {
    console.error(
      e.message,
      await win
        ?.locator("aside")
        .textContent()
        .catch(() => ""),
    );
    process.exitCode = 1;
  })
  .finally(async () => {
    for (const { proc } of extras) proc.kill();
    child?.kill();
    await app?.close();
  });
