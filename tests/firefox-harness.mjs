import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firefox } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const types = { ".html": "text/html", ".js": "text/javascript", ".css": "text/css", ".png": "image/png" };

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  const file = path.normalize(path.join(root, decodeURIComponent(url.pathname)));
  if (!file.startsWith(root) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) {
    res.writeHead(404);
    res.end("missing");
    return;
  }
  res.writeHead(200, { "content-type": types[path.extname(file)] || "application/octet-stream" });
  fs.createReadStream(file).pipe(res);
});

await new Promise(function (resolve) { server.listen(0, "127.0.0.1", resolve); });
const port = server.address().port;
/* 分級只在 Firefox 允許有聲播放時才代按，所以這裡把自動播放設成「允許音訊與視訊」。 */
const browser = await firefox.launch({
  headless: true,
  firefoxUserPrefs: { "media.autoplay.default": 0, "dom.media.autoplay-policy-detection.enabled": true }
});
const page = await browser.newPage();
await page.addInitScript(function () {
  var memory = { sync: {}, local: {} };
  function area(name) {
    return {
      get: function () { return Promise.resolve(Object.assign({}, memory[name])); },
      set: function (values) { Object.assign(memory[name], values); return Promise.resolve(); },
      remove: function (keys) { keys.forEach(function (key) { delete memory[name][key]; }); return Promise.resolve(); }
    };
  }
  /* 模擬 Firefox MV3 事件頁卸載：port 斷了但 runtime.id 還在。 */
  globalThis.__aniplusPorts = [];
  globalThis.browser = {
    runtime: {
      id: "test",
      getURL: function (p) { return p; },
      openOptionsPage: function () {},
      sendMessage: function () { return Promise.resolve({ ok: true, shots: [], text: "[]" }); },
      connect: function () {
        var listeners = [];
        var port = {
          name: "aniplus",
          onDisconnect: { addListener: function (fn) { listeners.push(fn); } },
          disconnect: function () {
            listeners.slice().forEach(function (fn) { fn(); });
          }
        };
        globalThis.__aniplusPorts.push(port);
        return port;
      },
      onMessage: { addListener: function () {} }
    },
    storage: {
      sync: area("sync"),
      local: area("local"),
      onChanged: { addListener: function () {} }
    },
    permissions: {
      contains: function () { return Promise.resolve(false); },
      request: function () { return Promise.resolve(false); }
    },
    tabs: { create: function () { return Promise.resolve(); } }
  };
});

const report = { ok: true, notes: [] };
try {
  await page.goto("http://127.0.0.1:" + port + "/tests/fixtures/player.html?sn=1", { waitUntil: "load" });
  await page.waitForSelector("[data-aniplus='shot']");
  const clicked = await page.evaluate(function () { return window.__clicks; });
  const buttons = await page.locator(".aniplus-ctl").count();
  const panel = await page.locator(".aniplus-panel, .aniplus-launcher, #aniplus-root").count();
  if (clicked.adult < 1 || clicked.adult > 2) throw new Error("age gate clicks " + clicked.adult);
  if (clicked.disagree) throw new Error("disagree clicks " + clicked.disagree);
  if (clicked.skip !== 1) throw new Error("skip clicks " + clicked.skip);
  if (buttons < 4) throw new Error("control buttons " + buttons);
  if (panel) throw new Error("floating panel still present");
  const titles = await page.locator(".aniplus-ctl").evaluateAll(function (nodes) {
    return nodes.map(function (node) { return node.getAttribute("title"); });
  });
  /* 標題後面可能帶快捷鍵，例如「截圖（S）」。 */
  function hasTitle(name) { return titles.some(function (t) { return t === name || (t || "").indexOf(name + "（") === 0; }); }
  if (!hasTitle("截圖") || !hasTitle("跳過片頭")) throw new Error("titles " + titles.join(","));
  await page.locator(".danmu-item").click({ button: "right" });
  await page.waitForSelector("#aniplus-menu");
  const menu = await page.locator("#aniplus-menu").innerText();
  if (menu.indexOf("複製彈幕") < 0) throw new Error("menu " + menu);
  await page.evaluate(function () {
    var video = document.getElementById("vid");
    Object.defineProperty(video, "duration", { configurable: true, get: function () { return 1400; } });
    Object.defineProperty(video, "currentTime", { configurable: true, writable: true, value: 10 });
    document.getElementById("adSkipButton").remove();
    video.dispatchEvent(new Event("ended"));
  });
  await page.waitForURL(/sn=2/, { timeout: 5000 });
  report.notes.push("age-gate click, skip button, control-bar buttons, danmaku menu, auto-next");

  /* 事件頁卸載：port 斷開但擴充功能仍有效 → 不應出現重新載入橫幅，功能繼續。 */
  const afterIdle = await page.evaluate(function () {
    var before = globalThis.__aniplusPorts.length;
    var last = globalThis.__aniplusPorts[before - 1];
    if (!last) throw new Error("no lifetime port");
    last.disconnect();
    return {
      before: before,
      after: globalThis.__aniplusPorts.length,
      banner: Boolean(document.querySelector(".aniplus-reload-banner")),
      controls: document.querySelectorAll(".aniplus-ctl").length,
      runtimeId: browser.runtime.id
    };
  });
  if (afterIdle.banner) throw new Error("false reload banner after event-page disconnect");
  if (afterIdle.after <= afterIdle.before) throw new Error("lifetime port did not reconnect");
  if (afterIdle.controls < 4) throw new Error("controls gone after reconnect " + afterIdle.controls);
  report.notes.push("event-page port disconnect reconnects without reload banner");

  /* 真正失效：runtime.id 沒了 → 應顯示橫幅並停用。 */
  const afterInvalidate = await page.evaluate(function () {
    browser.runtime.id = undefined;
    var last = globalThis.__aniplusPorts[globalThis.__aniplusPorts.length - 1];
    last.disconnect();
    return {
      banner: (document.querySelector(".aniplus-reload-banner") || {}).textContent || "",
      controls: document.querySelectorAll(".aniplus-ctl").length
    };
  });
  if (afterInvalidate.banner.indexOf("重新載入") < 0) {
    throw new Error("missing reload banner after invalidation: " + afterInvalidate.banner);
  }
  report.notes.push("real extension invalidation still shows reload banner");

  await page.goto("http://127.0.0.1:" + port + "/src/popup/popup.html", { waitUntil: "load" });
  await page.waitForSelector("h1");
  const popup = await page.locator("body").innerText();
  if (popup.indexOf("允許動畫瘋網站") < 0) throw new Error("popup missing grant prompt: " + popup);
  report.notes.push("popup asks for host permission");
} catch (error) {
  report.ok = false;
  report.error = String(error && error.stack || error);
}
await browser.close();
server.close();
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
