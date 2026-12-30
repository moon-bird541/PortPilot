const { _electron } = require("./references/PortPilot/node_modules/playwright");
const { path, makeWorld } = require("./references/PortPilot/tests/e2e-harness");
const assert = require("node:assert/strict");
async function run() {
  const w = makeWorld("pilot-layout-");
  const app = await _electron.launch({
    executablePath: path.resolve("PortPilot/PortPilot.exe"),
    args: [`--user-data-dir=${w.configDir}`],
  });
  try {
    const win = await app.firstWindow();
    await win.waitForSelector(".row");
    await win.evaluate(() => {
      document.querySelector("#auto").checked = false;
      rows = [
        [3000, "商城前端", "node", "mall-web", 12308, true],
        [4173, "组件预览", "node", "design-system", 9380],
        [5173, "管理后台", "node", "admin-console", null, true],
        [8000, "订单 API", "python", "store/services/order-api", 20416, true],
        [8080, "本地网关", "java", "gateway", 22704],
        [8080, "支付服务", "java", "payment-service", null, true, true],
        [
          9000,
          "文件服务",
          "python",
          "sandbox/temporary-projects/local-file-server",
          13450,
        ],
        [135, "svchost", "svchost", "", 1420],
        [445, "System", "System", "", 4],
        [9050, "数据同步与订单明细报表生成服务", "node", "reports", 3456],
      ].map(([port, name, exe, dir, pid, saved, blocked], i) => ({
        port,
        name,
        exe: exe + ".exe",
        pid,
        saved,
        blocked,
        key: "sample-" + i,
        allowed: !!dir,
        dir: dir ? "D:\\Workspace\\" + dir.replaceAll("/", "\\") : "",
        ports: [port],
      }));
      render();
    });
    for (const [width, height] of [
      [1160, 760],
      [900, 550],
    ]) {
      await app.evaluate(
        ({ BrowserWindow }, size) =>
          BrowserWindow.getAllWindows()[0].setSize(...size),
        [width, height],
      );
      await win.waitForFunction(
        (w) => Math.abs(window.outerWidth - w) < 25,
        width,
      );
      await win.screenshot({ path: `preview-ui-${width}.png` });
      assert(
        await win.evaluate(() =>
          ["body", "main", ".grid", ".service", ".row .actions"].every((s) =>
            [...document.querySelectorAll(s)].every(
              (el) => el.scrollWidth <= el.clientWidth + 1,
            ),
          ),
        ),
      );
    }
    await win.click('[data-theme="dark"]');
    await win.click('.service div >> nth=0');
    await win.waitForSelector('#inspector .metrics');
    await win.screenshot({path:'preview-dark-900.png'});
    await win.click('#dismiss');
    await win.click('[data-theme="auto"]');
    await win.click('[data-tab="已停止"]');
    assert.equal(await win.locator(".row").count(), 2);
    await win.click("#sort");
    await win.click("#sort");
    assert.equal(await win.locator(".port").first().innerText(), "8080");
    await win.click(".rename >> nth=0");
    await win.waitForSelector("#renameDialog");
    await win.click("#cancelRename");
    console.log("layout, filters, sort and dialog ok");
  } finally {
    await app.close();
  }
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
