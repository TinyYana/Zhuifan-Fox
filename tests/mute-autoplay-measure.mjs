/**
 * Headed Firefox measurements for mute fallback / ANIME_mute leak.
 * (a) default-like policy (allowed-muted) (b) autoplay allowed (c) SPA after user click.
 */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { firefox } from "playwright";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const types = {
  ".html": "text/html",
  ".js": "text/javascript",
  ".css": "text/css",
  ".png": "image/png",
  ".mp4": "video/mp4"
};

const fixtureHtml = `<!DOCTYPE html>
<html lang="zh-Hant"><head><meta charset="utf-8"><title>mute measure</title></head>
<body>
<h1>量測頁</h1>
<div class="season">
  <a class="playing" id="ep1" href="?sn=1">第1集</a>
  <a id="ep2" href="?sn=2">第2集</a>
</div>
<div class="video-js">
  <video id="vid" class="vjs-tech" playsinline src="/tests/fixtures/silence.mp4"></video>
  <div class="vjs-control-bar"><span class="volume_text">100</span></div>
</div>
<div class="video-cover-ncc">
  <button class="choose-btn-agree" id="adult" type="button">同意</button>
  <button class="choose-btn-disagree" id="not-adult" type="button">不同意</button>
</div>
<script>
window.__clicks = { adult: 0 };
(function () {
  var video = document.getElementById("vid");
  var text = document.querySelector(".volume_text");
  if (localStorage.getItem("ANIME_mute") == null) localStorage.setItem("ANIME_mute", "false");
  if (localStorage.getItem("ANIME_volume") == null) localStorage.setItem("ANIME_volume", "1");
  video.volume = Number(localStorage.getItem("ANIME_volume") || 1);
  video.muted = localStorage.getItem("ANIME_mute") === "true";
  function persist() {
    localStorage.setItem("ANIME_volume", String(video.volume));
    localStorage.setItem("ANIME_mute", String(video.muted));
    text.textContent = (video.muted || video.volume === 0) ? "0" : String(Math.ceil(video.volume * 100));
  }
  video.addEventListener("volumechange", persist);
  video.addEventListener("canplay", persist);
  Object.defineProperty(video, "duration", { configurable: true, get: function () { return 1400; } });
  document.getElementById("adult").onclick = function () {
    window.__clicks.adult += 1;
    document.querySelector(".video-cover-ncc").style.display = "none";
    setTimeout(function () {
      video.play().then(function () {
        window.__lastPlayErr = null;
      }).catch(function (err) {
        window.__lastPlayErr = String(err && err.name || err);
      });
    }, 30);
  };
  window.__snap = function () {
    var policy = null;
    var hasPolicyApi = typeof navigator.getAutoplayPolicy === "function";
    if (hasPolicyApi) {
      try { policy = navigator.getAutoplayPolicy("mediaelement"); } catch (e) { policy = "error"; }
    }
    return {
      paused: video.paused,
      muted: video.muted,
      currentTime: video.currentTime,
      volume: video.volume,
      animeMute: localStorage.getItem("ANIME_mute"),
      animeVolume: localStorage.getItem("ANIME_volume"),
      policy: policy,
      hasPolicyApi: hasPolicyApi,
      lastPlayErr: window.__lastPlayErr || null,
      adultClicks: window.__clicks.adult,
      spaPlay: window.__spaPlay || null
    };
  };
})();
</script>
<script src="/src/lib/browser.js"></script>
<script src="/src/lib/decisions.js"></script>
<script src="/src/lib/store.js"></script>
<script src="/src/lib/qr.js"></script>
<script src="/src/lib/gif.js"></script>
<script src="/src/content/main.js"></script>
</body></html>`;

const server = http.createServer(function (req, res) {
  const url = new URL(req.url, "http://127.0.0.1");
  if (url.pathname === "/measure.html" || url.pathname.startsWith("/measure.html")) {
    res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
    res.end(fixtureHtml);
    return;
  }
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
const origin = "http://127.0.0.1:" + port;

async function bootPage(context, query) {
  const page = await context.newPage();
  await page.addInitScript(function () {
    var memory = { sync: {}, local: {} };
    function area(name) {
      return {
        get: function () { return Promise.resolve(Object.assign({}, memory[name])); },
        set: function (values) { Object.assign(memory[name], values); return Promise.resolve(); },
        remove: function (keys) { keys.forEach(function (key) { delete memory[name][key]; }); return Promise.resolve(); }
      };
    }
    globalThis.browser = {
      runtime: {
        id: "test",
        getURL: function (p) { return p; },
        openOptionsPage: function () {},
        sendMessage: function () { return Promise.resolve({ ok: true, shots: [], text: "[]" }); },
        connect: function () { return { onDisconnect: { addListener: function () {} } }; },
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
  await page.goto(origin + "/measure.html" + (query || "?sn=1"), { waitUntil: "load" });
  await page.waitForFunction(function () {
    var v = document.getElementById("vid");
    return v && v.readyState >= 2;
  }, null, { timeout: 10000 });
  return page;
}

async function snap(page) {
  return page.evaluate(function () { return window.__snap(); });
}

async function waitAdult(page) {
  let s = await snap(page);
  for (let i = 0; i < 30 && s.adultClicks < 1; i++) {
    await page.waitForTimeout(150);
    s = await snap(page);
  }
  await page.waitForTimeout(700);
  return snap(page);
}

const report = {
  ok: true,
  firefox: null,
  getAutoplayPolicy: null,
  leak_repro_without_fix: null,
  a_default_policy: null,
  b_autoplay_allowed: null,
  c_spa_switch: null,
  live_ani_gamer: null,
  notes: []
};

/* media.autoplay.default=1 → allowed-muted（接近 Firefox 預設：禁有聲、允靜音） */
const browser = await firefox.launch({
  headless: false,
  firefoxUserPrefs: {
    "media.autoplay.default": 1,
    "media.autoplay.blocking_policy": 0
  }
});
report.firefox = await browser.version();

try {
  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    await page.goto(origin + "/measure.html?sn=leak", { waitUntil: "load" });
    await page.waitForFunction(function () {
      return document.getElementById("vid") && document.getElementById("vid").readyState >= 2;
    });
    const before = await page.evaluate(function () {
      return { mute: localStorage.getItem("ANIME_mute"), muted: document.getElementById("vid").muted };
    });
    await page.evaluate(function () { document.getElementById("vid").muted = true; });
    const after = await page.evaluate(function () {
      return { mute: localStorage.getItem("ANIME_mute"), muted: document.getElementById("vid").muted };
    });
    await page.reload({ waitUntil: "load" });
    await page.waitForFunction(function () {
      return document.getElementById("vid") && document.getElementById("vid").readyState >= 2;
    });
    const next = await page.evaluate(function () {
      return { mute: localStorage.getItem("ANIME_mute"), muted: document.getElementById("vid").muted };
    });
    report.leak_repro_without_fix = { before, afterMuteAssign: after, afterReload: next };
    report.notes.push("root-cause: video.muted=true → volumechange → ANIME_mute=true → next load muted");
    await ctx.close();
  }

  {
    const ctx = await browser.newContext();
    const page = await bootPage(ctx);
    report.getAutoplayPolicy = {
      hasApi: true,
      value: (await snap(page)).policy
    };
    const afterAge = await waitAdult(page);
    await page.waitForTimeout(500);
    const afterAge2 = await snap(page);
    await page.mouse.click(24, 24);
    await page.waitForTimeout(600);
    const afterGesture = await snap(page);
    report.a_default_policy = { afterAge: afterAge2, afterGesture, policy: afterAge2.policy };
    if (afterAge2.animeMute === "true") {
      report.ok = false;
      report.notes.push("a FAIL: ANIME_mute leaked true");
    } else if (!afterAge2.paused && afterAge2.muted === true) {
      report.notes.push("a: playing muted; ANIME_mute kept false");
    } else {
      report.notes.push("a note: afterAge paused=" + afterAge2.paused + " muted=" + afterAge2.muted);
    }
    if (afterGesture.muted === false && afterGesture.animeMute === "false") {
      report.notes.push("a: trusted gesture restored unmuted");
    } else if (afterAge2.muted && afterGesture.muted) {
      report.ok = false;
      report.notes.push("a FAIL: gesture did not unmute");
    }
    await ctx.close();
  }

  {
    const allowed = await firefox.launch({
      headless: false,
      firefoxUserPrefs: {
        "media.autoplay.default": 0,
        "media.autoplay.blocking_policy": 0
      }
    });
    try {
      const ctx = await allowed.newContext();
      const page = await bootPage(ctx);
      const after = await waitAdult(page);
      await page.waitForTimeout(500);
      const after2 = await snap(page);
      report.b_autoplay_allowed = { after: after2, policyPref: "media.autoplay.default=0" };
      if (after2.policy !== "allowed") {
        report.notes.push("b note: policy=" + after2.policy);
      }
      if (after2.muted) {
        report.ok = false;
        report.notes.push("b FAIL: muted under allow-autoplay");
      } else {
        report.notes.push("b: not muted when policy allowed; paused=" + after2.paused + " t=" + after2.currentTime);
      }
      await ctx.close();
    } finally {
      await allowed.close();
    }
  }

  {
    const ctx = await browser.newContext();
    const page = await bootPage(ctx, "?sn=1");
    await waitAdult(page);
    /* 先用真實點擊取得使用者啟用，再 SPA 換集。 */
    await page.evaluate(function () {
      document.getElementById("ep2").addEventListener("click", function (ev) {
        ev.preventDefault();
        history.pushState({}, "", "?sn=2");
        var video = document.getElementById("vid");
        video.pause();
        video.muted = localStorage.getItem("ANIME_mute") === "true";
        var cover = document.querySelector(".video-cover-ncc");
        cover.style.display = "";
        var adult = document.createElement("button");
        adult.id = "adult";
        adult.className = "choose-btn-agree";
        adult.type = "button";
        adult.textContent = "同意";
        cover.innerHTML = "";
        cover.appendChild(adult);
        adult.onclick = function () {
          window.__clicks.adult += 1;
          cover.style.display = "none";
          setTimeout(function () {
            video.play().then(function () {
              window.__spaPlay = "ok";
              window.__lastPlayErr = null;
            }).catch(function (err) {
              window.__spaPlay = String(err && err.name || err);
              window.__lastPlayErr = window.__spaPlay;
            });
          }, 30);
        };
        window.__clicks.adult = 0;
      }, { once: true });
    });
    await page.click("#ep2");
    const afterSpa = await waitAdult(page);
    await page.waitForTimeout(500);
    const afterSpa2 = await snap(page);
    report.c_spa_switch = { afterSpa: afterSpa2 };
    if (afterSpa2.muted && afterSpa2.animeMute === "true") {
      report.ok = false;
      report.notes.push("c FAIL: SPA left ANIME_mute true");
    } else if (!afterSpa2.muted) {
      report.notes.push("c: SPA after user click not muted; paused=" + afterSpa2.paused + " spaPlay=" + afterSpa2.spaPlay);
    } else {
      report.notes.push("c note: muted=" + afterSpa2.muted + " animeMute=" + afterSpa2.animeMute + " spaPlay=" + afterSpa2.spaPlay);
    }
    await ctx.close();
  }

  {
    const ctx = await browser.newContext();
    const page = await ctx.newPage();
    try {
      const resp = await page.goto("https://ani.gamer.com.tw/", { waitUntil: "domcontentloaded", timeout: 25000 });
      const body = await page.locator("body").innerText().catch(function () { return ""; });
      report.live_ani_gamer = {
        status: resp && resp.status(),
        title: await page.title(),
        url: page.url(),
        cloudflare: /just a moment|cf-browser-verification|attention required|系統異常|請完成下列動作/i.test(body),
        snippet: body.slice(0, 180)
      };
      report.notes.push("live ani.gamer blocked/challenged in this VM — 未驗證 on real site");
    } catch (err) {
      report.live_ani_gamer = { error: String(err && err.message || err) };
      report.notes.push("live ani.gamer unreachable — 未驗證");
    }
    await ctx.close();
  }
} catch (err) {
  report.ok = false;
  report.error = String(err && err.stack || err);
}

await browser.close();
server.close();
const out = path.join(root, "dist", "mute-autoplay-measure.json");
fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
if (!report.ok) process.exit(1);
