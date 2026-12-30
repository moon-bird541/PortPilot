const { _electron } = require("./references/PortPilot/node_modules/playwright");
const {
  makeWorld,
  fs,
  path,
  freePorts,
} = require("./references/PortPilot/tests/e2e-harness");
const assert = require("node:assert/strict");
async function run() {
  const w = makeWorld("pilot-project-"),
    [a, b] = await freePorts(2);
  function fixture(name, port) {
    const dir = w.mkdir(name);
    fs.writeFileSync(
      path.join(dir, "server.js"),
      `require('http').createServer((q,r)=>r.end('${name}')).listen(${port},'127.0.0.1');setTimeout(()=>process.exit(),45000)`,
    );
    return { name, port, dir, command: "node server.js" };
  }
  const first = fixture("商城", a),
    second = fixture("博客", a),
    third = fixture("订单", b);
  const file = path.join(w.configDir, "profiles.json");
  fs.writeFileSync(file, JSON.stringify([first]));
  fs.writeFileSync(path.join(w.configDir, "docker-hosts.json"), "{");
  const app = await _electron.launch({
    executablePath: path.resolve("PortPilot/PortPilot.exe"),
    args: [`--user-data-dir=${w.configDir}`],
  });
  try {
    const win = await app.firstWindow();
    win.setDefaultTimeout(15000);
    win.on("pageerror", console.error);
    await win.uncheck("#auto");
    await win.click('[data-tab="已保存"]');
    await win.waitForSelector(".row");
    assert(fs.existsSync(file + ".bak"));
    await win.evaluate(
      async (records) => {
        for (const r of records) await api.save(r);
        await refresh(true);
      },
      [second, third],
    );
    assert.equal(await win.locator(".row").count(), 3);
    assert.equal(await win.locator(".start").count(), 3);
    await win.click('.row:has-text("博客")', { button: "right" });
    await win.click('#rowMenu button:has-text("加入收藏")');
    await win.click('[data-tab="我的项目"]');
    assert.equal(await win.locator(".row").count(), 1);
    await win.click("#organize");
    await win.fill("#groupName", "开发环境");
    await win.check('#members label:has-text("订单") input');
    await win.click("#membershipForm .primary");
    await win.reload();
    await win.uncheck("#auto");
    await win.click('[data-tab="我的项目"]');
    await win.selectOption("#projectFilter", "开发环境");
    await win.waitForSelector(".row:nth-child(2)");
    await win.evaluate(() => (window.confirm = () => true));
    async function batch(op) {
      await win.click(`[data-batch="${op}"]`);
      await win.waitForFunction(() => !busy && !loading);
      console.log(await win.innerText("aside"));
    }
    await batch("start");
    assert.equal(await win.locator(".stop").count(), 2);
    assert.equal(await (await fetch(`http://127.0.0.1:${a}`)).text(), "博客");
    await win.click('[data-group="开发环境"]');
    await win.evaluate(() => refresh(true));
    const usage = await win.locator(".usage").allInnerTexts();
    console.log("usage", usage);
    assert(
      usage.length === 2 &&
        usage.every((text) => text.includes("%") && text.includes("MB")),
    );
    await win.screenshot({ path: "preview-project.png" });
    await win.click('[data-theme="dark"]');
    await win.click('.row:has-text("博客") .service div');
    await win.waitForSelector("#inspector .metrics");
    assert.match(await win.innerText("#facts"), /node server.js/);
    await win.screenshot({ path: "preview-inspector.png" });
    await win.press("#dismiss", "Escape");
    await win.waitForSelector("#inspector", { state: "hidden" });
    await win.click('[data-theme="light"]');
    await win.click('[data-tab="已保存"]');
    assert.equal(
      await win.locator('.row:has-text("商城") .blocked').count(),
      1,
    );
    await win.click('[data-tab="我的项目"]');
    await batch("stop");
    assert.equal(await win.locator(".start").count(), 2);
    const status = await app.evaluate(({ BrowserWindow, globalShortcut }) => {
      const w = BrowserWindow.getAllWindows()[0];
      w.close();
      return [
        w.isVisible(),
        ["Ctrl+Alt+P", "Ctrl+Alt+Shift+P"].find((key) =>
          globalShortcut.isRegistered(key),
        ),
      ];
    });
    console.log("visible after close, shortcut registered", status);
    assert.equal(status[0], false);
    assert(status[1]);
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
