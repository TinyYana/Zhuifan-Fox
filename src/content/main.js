/* 播放頁行為。選擇器對不到就停，不把例外丟到頁面上。 */
(function () {
  if (globalThis.__ANIPLUS_BOOTED) return;
  globalThis.__ANIPLUS_BOOTED = true;

  var D = globalThis.AniPlusDecisions;
  var QR = globalThis.AniPlusQr;
  var GIF = globalThis.AniPlusGif;
  var Store = globalThis.AniPlusStore;
  var settings = D.defaults();
  var lastSiteDark;
  var destroyed = false;
  var navigating = false;
  var ageAttempts = {};
  var adClicked = new WeakSet();
  var boundVideos = new WeakSet();
  var record = null;
  var countdownTimer = 0;
  var locationTimer = 0;
  var lastHref = location.href;
  var root;
  var toastTimer = 0;

  function alive() {
    try { return !destroyed && Boolean(browser.runtime && browser.runtime.id); }
    catch (e) { return false; }
  }

  function isWatch() {
    return /animeVideo\.php/i.test(location.pathname) || Boolean(D.snFromUrl(location.href));
  }

  function seriesKey() {
    var node = document.querySelector("h1, .anime_name, .anime-title, .title");
    var text = ((node && node.textContent) || document.title || "").replace(/\s+/g, " ").trim();
    return text.slice(0, 80) || "未命名作品";
  }

  function toast(text) {
    if (!root) return;
    var el = root.querySelector(".aniplus-toast");
    if (!el) {
      el = document.createElement("div");
      el.className = "aniplus-toast";
      root.appendChild(el);
    }
    el.textContent = text;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { el.hidden = true; }, 4200);
  }

  function shutdown(showBanner) {
    destroyed = true;
    clearInterval(locationTimer);
    clearInterval(countdownTimer);
    if (record && record.stop) {
      try { record.stop(true); } catch (e) { /* 錄影收尾失敗就放掉 */ }
    }
    if (showBanner && document.body) {
      var banner = document.createElement("div");
      banner.className = "aniplus-reload-banner";
      banner.textContent = "動畫瘋·Plus 已重新載入，請重新整理頁面後繼續使用。";
      document.body.appendChild(banner);
    }
  }

  function findVideo() {
    var videos = Array.from(document.querySelectorAll("video"));
    var best = null;
    var bestArea = -1;
    videos.forEach(function (video) {
      if (video.closest && video.closest("#aniplus-root")) return;
      var rect = video.getBoundingClientRect();
      var area = rect.width * rect.height;
      if (!area) area = (video.videoWidth || 0) * (video.videoHeight || 0) / 100;
      if (area >= bestArea) {
        best = video;
        bestArea = area;
      }
    });
    return best;
  }

  function findAge() {
    var adult = document.querySelector("#adult");
    if (adult) return adult;
    var nodes = document.querySelectorAll("button, a, input, label");
    for (var i = 0; i < nodes.length; i++) {
      var text = (nodes[i].innerText || nodes[i].value || nodes[i].textContent || "").replace(/\s+/g, "");
      if (/年滿18|已滿18|我已年滿|我同意/.test(text)) return nodes[i];
    }
    return null;
  }

  function findSkipButton() {
    return document.querySelector("#adSkipButton, .vast-skip-button");
  }

  function skipState(button) {
    if (!button) return { enabled: settings.clickSkipAd && settings.enabled, buttonVisible: false };
    var text = button.innerText || button.textContent || "";
    var disabled = Boolean(button.disabled) || button.getAttribute("aria-disabled") === "true" || /disabled/.test(String(button.className || ""));
    return {
      enabled: settings.clickSkipAd && settings.enabled,
      buttonVisible: true,
      disabled: disabled,
      countdownOnly: D.skipAdLooksCountdown(text),
      alreadyClicked: adClicked.has(button)
    };
  }

  function collectEpisodes() {
    var sn = D.snFromUrl(location.href);
    var scopes = Array.from(document.querySelectorAll(".season, [class*='episode'], [class*='season']"));
    var pool = scopes.filter(function (scope) {
      return scope.querySelector("a[href*='sn=']");
    });
    pool.sort(function (a, b) {
      return a.querySelectorAll("a[href*='sn=']").length - b.querySelectorAll("a[href*='sn=']").length;
    });
    var host = null;
    for (var i = 0; i < pool.length; i++) {
      if (sn && pool[i].querySelector("a[href*='sn=" + sn + "']")) { host = pool[i]; break; }
    }
    if (!host) host = document;
    var links = Array.from(host.querySelectorAll("a[href*='sn=']"));
    var seen = {};
    var out = [];
    links.forEach(function (anchor) {
      if (anchor.closest && anchor.closest("#aniplus-root")) return;
      var itemSn = D.snFromUrl(anchor.getAttribute("href") || "");
      if (!itemSn || seen[itemSn]) return;
      seen[itemSn] = true;
      var cls = String(anchor.className || "") + " " + String((anchor.parentElement && anchor.parentElement.className) || "");
      var marked = /playing|active|current|selected/i.test(cls) || anchor.getAttribute("aria-current") === "page" || anchor.getAttribute("aria-current") === "true";
      out.push({ sn: itemSn, href: anchor.href, title: (anchor.textContent || "").trim(), current: itemSn === sn && marked });
    });
    if (sn && !out.some(function (item) { return item.current; })) {
      out.forEach(function (item) { if (item.sn === sn) item.current = true; });
    }
    return out;
  }

  function isAdPlaying(video) {
    if (findSkipButton()) return true;
    var src = (video && (video.currentSrc || video.src)) || "";
    return /vast|doubleclick|googlevideo|imasdk/i.test(src);
  }

  function systemPrefersDark() {
    try {
      return Boolean(window.matchMedia && window.matchMedia("(prefers-color-scheme: dark)").matches);
    } catch (e) {
      return false;
    }
  }

  function setVar(name, value) {
    if (value) document.documentElement.style.setProperty(name, value);
    else document.documentElement.style.removeProperty(name);
  }

  function applyAppearance() {
    var html = document.documentElement;
    var active = Boolean(settings.enabled);
    var dark = active && (settings.darkMode === "on" || (settings.darkMode === "system" && systemPrefersDark()));
    html.classList.toggle("aniplus-dark", dark);
    html.classList.remove("aniplus-dark-follow");
    html.classList.remove("aniplus-site-dark");
    var siteTheme = "light";
    try { if (localStorage.getItem("ANIME_dark_theme") === "1") siteTheme = "dark"; }
    catch (e) { /* 讀不到網站開關就用淺色 */ }
    html.setAttribute("data-theme", dark ? "dark" : siteTheme);
    html.classList.toggle("aniplus-hover-pause", active && settings.hoverPause);
    html.classList.toggle("aniplus-danmaku-off", active && !settings.danmakuEnabled);
    html.classList.toggle("aniplus-custom-font", active && Boolean(settings.danmakuFont));
    html.classList.toggle("aniplus-custom-size", active && settings.danmakuSize > 0);
    html.classList.toggle("aniplus-custom-opacity", active && settings.danmakuOpacity < 0.999);
    html.classList.toggle("aniplus-custom-shadow", active && settings.danmakuShadow > 0);
    html.classList.toggle("aniplus-custom-outline", active && settings.danmakuOutline > 0);
    setVar("--aniplus-font", active && settings.danmakuFont ? settings.danmakuFont : "");
    setVar("--aniplus-size", active && settings.danmakuSize > 0 ? (settings.danmakuSize + "px") : "");
    setVar("--aniplus-opacity", active && settings.danmakuOpacity < 0.999 ? String(settings.danmakuOpacity) : "");
    setVar("--aniplus-shadow", active && settings.danmakuShadow > 0 ? ("0 0 " + settings.danmakuShadow + "px #000") : "");
    setVar("--aniplus-outline", active && settings.danmakuOutline > 0 ? (settings.danmakuOutline + "px") : "");
    if (alive() && lastSiteDark !== dark) {
      lastSiteDark = dark;
      browser.storage.local.set({ aniplusSiteDark: dark }).catch(function () {});
    }
  }

  function danmakuNodes(video) {
    var host = (video && video.closest && (video.closest(".video-js") || video.parentElement)) || document;
    var nodes = host.querySelectorAll("[class*='danmu'], [class*='danmaku'], [class*='cmt']");
    return Array.from(nodes).filter(function (node) {
      return !(node.closest && node.closest("#aniplus-root"));
    });
  }

  function nodeInfo(node) {
    return {
      text: (node.innerText || node.textContent || "").trim(),
      user: node.getAttribute("data-user") || node.getAttribute("data-userid") || node.getAttribute("data-uid") || ""
    };
  }

  function applyDanmakuFilter() {
    if (!settings.enabled) return;
    danmakuNodes(findVideo()).forEach(function (node) {
      var hide = D.danmakuHidden(nodeInfo(node), settings);
      node.classList.toggle("aniplus-filtered", hide);
    });
  }

  function maybeHideNag(node) {
    if (!settings.enabled || !settings.hideAdblockNag || !node || node.nodeType !== 1) return;
    if (node.closest && node.closest("#aniplus-root, .video-js")) return;
    var text = "";
    try { text = (node.innerText || "").trim(); } catch (e) { return; }
    if (!text || text.length > 160) return;
    if (!D.nagText(text)) return;
    node.classList.add("aniplus-nag-hidden");
  }

  function tickGuards() {
    if (!alive() || !settings.enabled || !isWatch()) return;
    var sn = D.snFromUrl(location.href) || "page";
    var age = findAge();
    var storedOk = false;
    try { storedOk = sessionStorage.getItem("aniplus-gate:" + sn) === "ok"; } catch (e) { storedOk = false; }
    if (!age && ageAttempts[sn]) {
      try { sessionStorage.setItem("aniplus-gate:" + sn, "ok"); } catch (e) { /* 無痕可能封鎖 */ }
    }
    if (age && !storedOk && D.shouldClickAgeGate({ enabled: settings.ageGate, gateVisible: true, attempts: ageAttempts[sn] || 0 })) {
      ageAttempts[sn] = (ageAttempts[sn] || 0) + 1;
      try {
        if (String(age.type).toLowerCase() === "checkbox") age.checked = true;
        age.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true }));
      } catch (e) { /* 網站改版時不要炸掉 */ }
    }
    var skip = findSkipButton();
    if (skip && D.shouldClickSkipAd(skipState(skip))) {
      adClicked.add(skip);
      try { skip.dispatchEvent(new MouseEvent("click", { bubbles: true, cancelable: true })); }
      catch (e) { /* 按鈕可能已卸下 */ }
    }
    applyDanmakuFilter();
  }

  function goNext(next) {
    if (!next || navigating) return;
    navigating = true;
    try { sessionStorage.setItem("aniplus-autostart", "1"); } catch (e) { /* 繼續導頁 */ }
    location.assign(next.href);
  }

  function clearCountdown() {
    clearInterval(countdownTimer);
    countdownTimer = 0;
    var box = document.getElementById("aniplus-countdown");
    if (box) box.remove();
  }

  function showCountdown(next) {
    clearCountdown();
    var left = Math.round(settings.nextCountdown);
    var box = document.createElement("div");
    box.id = "aniplus-countdown";
    var label = document.createElement("span");
    var cancel = document.createElement("button");
    cancel.type = "button";
    cancel.textContent = "取消";
    cancel.addEventListener("click", function () {
      navigating = true;
      clearCountdown();
      toast("已取消接續下一集");
      setTimeout(function () { navigating = false; }, 1500);
    });
    box.appendChild(label);
    box.appendChild(cancel);
    (document.querySelector(".video-js") || document.body).appendChild(box);
    function paint() { label.textContent = left + " 秒後接續下一集"; }
    paint();
    countdownTimer = setInterval(function () {
      if (!settings.enabled || !settings.nextEpisode) { clearCountdown(); return; }
      left -= 1;
      if (left <= 0) {
        clearCountdown();
        goNext(next);
        return;
      }
      paint();
    }, 1000);
  }

  function onEnded() {
    if (!alive() || !settings.enabled || !settings.nextEpisode) return;
    var video = findVideo();
    var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
    var allow = D.shouldAdvance({
      enabled: true,
      ended: true,
      hasNext: Boolean(next),
      isAd: isAdPlaying(video),
      navigating: navigating,
      duration: video ? video.duration : 0
    });
    if (!allow) {
      if (settings.nextEpisode && !next) toast("找不到下一集");
      return;
    }
    if (settings.nextCountdown > 0) showCountdown(next);
    else goNext(next);
  }

  function maybeAutostart(video) {
    var flag = "";
    try { flag = sessionStorage.getItem("aniplus-autostart") || ""; } catch (e) { flag = ""; }
    if (flag !== "1" || !video) return;
    try { sessionStorage.removeItem("aniplus-autostart"); } catch (e) { /* 略過 */ }
    var play = video.play();
    if (play && play.catch) {
      play.catch(function () {
        toast("Firefox 可能擋住了有聲自動播放。請在網站權限把 ani.gamer.com.tw 的自動播放設為允許。");
      });
    }
  }

  function bindVideo(video) {
    if (!video || boundVideos.has(video)) return;
    boundVideos.add(video);
    video.addEventListener("ended", onEnded);
    video.addEventListener("loadedmetadata", function () { maybeAutostart(video); refreshPlayerChrome(); });
    video.addEventListener("emptied", function () { refreshPlayerChrome(); });
    maybeAutostart(video);
  }

  function currentSkipSeconds() {
    var key = seriesKey();
    if (settings.rememberOpBySeries && settings.opBySeries && settings.opBySeries[key] != null) return settings.opBySeries[key];
    return settings.skipOpSeconds;
  }

  function skipOp() {
    var video = findVideo();
    if (!video) { toast("找不到影片"); return; }
    var target = currentSkipSeconds();
    if (!D.shouldSkipOp({
      enabled: settings.enabled && settings.skipOp,
      videoReady: video.readyState > 0,
      isAd: isAdPlaying(video),
      skipSeconds: target,
      currentTime: video.currentTime,
      duration: video.duration
    })) {
      toast(isAdPlaying(video) ? "廣告播放中，先不跳片頭" : "現在的位置不需要跳片頭");
      return;
    }
    try { video.currentTime = target; } catch (e) { toast("這個影片不允許跳轉"); }
  }

  function seekTo(seconds) {
    var video = findVideo();
    if (!video) { toast("找不到影片"); return; }
    var duration = video.duration;
    if (Number.isFinite(duration) && seconds >= duration) { toast("超過影片長度"); return; }
    try { video.currentTime = seconds; } catch (e) { toast("這個影片不允許跳轉"); }
  }

  function toggleDanmaku() {
    var button = document.querySelector(".video-js button[title*='彈幕'], .video-js [aria-label*='彈幕'], .video-js [class*='danmu-switch'], .video-js [class*='danmaku-toggle']");
    if (button) {
      try { button.click(); toast("已切換網站的彈幕開關"); return; }
      catch (e) { /* 改走自己的隱藏 */ }
    }
    settings.danmakuEnabled = !settings.danmakuEnabled;
    applyAppearance();
    saveSettings();
    toast(settings.danmakuEnabled ? "已顯示彈幕" : "已隱藏彈幕");
  }

  function paintInfo(ctx, title, timeText) {
    ctx.save();
    ctx.font = "bold 28px sans-serif";
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    var line = (title || seriesKey()) + "  " + timeText;
    var width = Math.min(ctx.canvas.width - 24, ctx.measureText(line).width + 24);
    ctx.fillRect(16, ctx.canvas.height - 64, width, 42);
    ctx.fillStyle = "#fff";
    ctx.fillText(line, 28, ctx.canvas.height - 34);
    ctx.restore();
  }

  function paintDanmaku(ctx, video, withShadow) {
    var rect = video.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    var scaleX = ctx.canvas.width / rect.width;
    var scaleY = ctx.canvas.height / rect.height;
    ctx.save();
    var size = (settings.danmakuSize || 28) * (scaleY || 1);
    ctx.font = (settings.danmakuFont ? settings.danmakuFont + ", " : "") + "sans-serif";
    ctx.font = Math.max(14, size) + "px " + ctx.font;
    ctx.globalAlpha = settings.danmakuOpacity || 1;
    ctx.lineWidth = (settings.danmakuOutline || 0) * scaleY;
    ctx.strokeStyle = "rgba(0,0,0,0.9)";
    ctx.fillStyle = "#fff";
    if (withShadow && settings.danmakuShadow) ctx.shadowBlur = settings.danmakuShadow;
    danmakuNodes(video).forEach(function (node) {
      if (node.classList.contains("aniplus-filtered")) return;
      var info = nodeInfo(node);
      if (!info.text || info.text.length > 80) return;
      var box = node.getBoundingClientRect();
      if (box.bottom < rect.top || box.top > rect.bottom || box.right < rect.left || box.left > rect.right) return;
      var x = (box.left - rect.left) * scaleX;
      var y = (box.bottom - rect.top) * scaleY - 4;
      if (settings.danmakuOutline) ctx.strokeText(info.text, x, y);
      ctx.fillText(info.text, x, y);
    });
    ctx.restore();
  }

  function drawFrame(video, includeDanmaku, includeInfo, withShadow) {
    var canvas = document.createElement("canvas");
    var width = settings.screenshotWidth;
    var height = settings.screenshotHeight;
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    ctx.fillStyle = "#000";
    ctx.fillRect(0, 0, width, height);
    ctx.drawImage(video, 0, 0, width, height);
    ctx.getImageData(0, 0, 1, 1);
    if (includeDanmaku) paintDanmaku(ctx, video, withShadow);
    if (includeInfo) paintInfo(ctx, seriesKey(), D.formatTime(video.currentTime || 0));
    return canvas;
  }

  function filename(kind, ext) {
    var sn = D.snFromUrl(location.href) || "sn";
    return D.sanitizeFilename(seriesKey()) + "_" + sn + "_" + D.formatTime(findVideo() ? findVideo().currentTime : 0).replace(/:/g, "-") + (kind ? ("_" + kind) : "") + "." + ext;
  }

  async function storeAndDownload(canvas, kind, auto) {
    var dataUrl = canvas.toDataURL("image/jpeg", 0.86);
    var shot = {
      id: Date.now() + "-" + Math.random().toString(16).slice(2),
      created: Date.now(),
      title: seriesKey(),
      sn: D.snFromUrl(location.href),
      time: findVideo() ? findVideo().currentTime : 0,
      href: location.href,
      kind: kind,
      dataUrl: dataUrl
    };
    try { await browser.runtime.sendMessage({ type: "save-shot", shot: shot }); }
    catch (e) { toast("預覽存不起來，仍會嘗試下載"); }
    renderThumbs();
    if (auto || settings.shotAutoDownload) {
      var result = { ok: false };
      try { result = await browser.runtime.sendMessage({ type: "download", filename: filename(kind, "jpg"), dataUrl: dataUrl }); }
      catch (e) { result = { ok: false }; }
      if (!result || !result.ok) {
        var link = document.createElement("a");
        link.href = dataUrl;
        link.download = filename(kind, "jpg");
        link.click();
      }
    }
    toast(kind === "cover" ? "已擷取封面" : "已截圖");
  }

  async function capture(kind) {
    var video = findVideo();
    if (!video || !video.videoWidth) { toast("影片還沒準備好"); return; }
    try {
      var canvas = drawFrame(video, kind !== "cover" && settings.shotDanmaku, kind !== "cover" && settings.shotInfo, false);
      await storeAndDownload(canvas, kind || "shot", true);
    } catch (e) {
      toast("讀不到畫面。影片若是跨網域且沒有開放 CORS，瀏覽器會擋住截圖。");
    }
  }

  function stopRecord(silent) {
    if (!record) return;
    var current = record;
    record = null;
    current.closed = true;
    if (current.timer) clearInterval(current.timer);
    if (current.recorder && current.recorder.state !== "inactive") current.recorder.stop();
    if (current.button) current.button.textContent = "錄影";
    if (!silent && current.mode === "gif") finishGif(current);
  }

  async function finishGif(current) {
    if (!current.frames.length) { toast("沒有錄到畫面"); return; }
    var gif = GIF.encode(current.frames, current.width, current.height, Math.round(100 / current.fps));
    var blob = new Blob([gif], { type: "image/gif" });
    var dataUrl = await blobToDataUrl(blob);
    var sent = { ok: false };
    try { sent = await browser.runtime.sendMessage({ type: "download", filename: filename("rec", "gif"), dataUrl: dataUrl }); }
    catch (e) { sent = { ok: false }; }
    if (!sent || !sent.ok) {
      var link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename("rec", "gif");
      link.click();
    }
    toast("GIF 已輸出");
  }

  function blobToDataUrl(blob) {
    return new Promise(function (resolve) {
      var reader = new FileReader();
      reader.onload = function () { resolve(reader.result); };
      reader.readAsDataURL(blob);
    });
  }

  function mimeFor(format) {
    if (typeof MediaRecorder === "undefined" || !MediaRecorder.isTypeSupported) return "";
    var list = format === "mp4"
      ? ["video/mp4", "video/webm;codecs=vp9,opus", "video/webm"]
      : ["video/webm;codecs=vp9,opus", "video/webm", "video/mp4"];
    for (var i = 0; i < list.length; i++) if (MediaRecorder.isTypeSupported(list[i])) return list[i];
    return "";
  }

  async function startRecord() {
    if (record) { stopRecord(false); return; }
    var video = findVideo();
    if (!video || !video.videoWidth) { toast("影片還沒準備好"); return; }
    var format = settings.recordFormat;
    if (format === "gif") {
      record = { mode: "gif", frames: [], fps: Math.min(settings.recordFps, 10), width: 480, height: 270, started: Date.now(), closed: false };
    } else {
      var mime = mimeFor(format);
      if (!mime) { toast("這個 Firefox 沒有可用的錄影格式"); return; }
      if (format === "mp4" && mime.indexOf("mp4") < 0) toast("這個 Firefox 不能直接錄 MP4，已改存 WebM。");
      record = { mode: "media", mime: mime, started: Date.now(), closed: false };
    }
    var width = format === "gif" ? 480 : Math.min(1280, settings.screenshotWidth);
    var height = format === "gif" ? 270 : Math.round(width * 9 / 16);
    var canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    var ctx = canvas.getContext("2d");
    record.width = width;
    record.height = height;
    var tainted = false;
    function sample() {
      if (!record || record.closed) return;
      var active = findVideo() || video;
      try {
        ctx.drawImage(active, 0, 0, width, height);
        if (settings.recordDanmaku && !tainted) paintDanmaku(ctx, active, true);
        if (settings.recordInfo) paintInfo(ctx, seriesKey(), D.formatTime(active.currentTime || 0));
        if (record.mode === "gif") {
          record.frames.push(ctx.getImageData(0, 0, width, height).data);
          if (record.frames.length > settings.recordMaxSeconds * record.fps) record.frames.shift();
        } else ctx.getImageData(0, 0, 1, 1);
      } catch (e) {
        tainted = true;
      }
      if (Date.now() - record.started > settings.recordMaxSeconds * 1000) stopRecord(false);
    }
    if (record.mode === "gif") {
      record.timer = setInterval(sample, Math.round(1000 / record.fps));
      toast("開始錄製 GIF，再按一次停止");
      return;
    }
    var stream;
    try {
      sample();
      stream = canvas.captureStream(settings.recordFps);
    } catch (e) {
      record = null;
      toast("無法建立錄影串流");
      return;
    }
    try {
      var captured = video.captureStream ? video.captureStream() : (video.mozCaptureStream ? video.mozCaptureStream() : null);
      if (captured) captured.getAudioTracks().forEach(function (track) { stream.addTrack(track); });
    } catch (e) { toast("這支影片讀不到音軌，會錄成無聲。"); }
    var chunks = [];
    var recorder;
    try { recorder = new MediaRecorder(stream, { mimeType: record.mime }); }
    catch (e) {
      record = null;
      toast("無法開始錄影");
      return;
    }
    recorder.ondataavailable = function (event) { if (event.data && event.data.size) chunks.push(event.data); };
    recorder.onstop = async function () {
      var blob = new Blob(chunks, { type: record && record.mime ? record.mime : recorder.mimeType });
      var ext = /mp4/.test(blob.type) ? "mp4" : "webm";
      var dataUrl = await blobToDataUrl(blob);
      var sent = { ok: false };
      try { sent = await browser.runtime.sendMessage({ type: "download", filename: filename("rec", ext), dataUrl: dataUrl }); }
      catch (e) { sent = { ok: false }; }
      if (!sent || !sent.ok) {
        var link = document.createElement("a");
        link.href = URL.createObjectURL(blob);
        link.download = filename("rec", ext);
        link.click();
      }
      if (tainted) toast("畫面有跨網域限制，錄影可能是黑畫面。檔案已輸出。");
      else toast("錄影已輸出");
    };
    record.recorder = recorder;
    record.timer = setInterval(sample, 100);
    recorder.start(1000);
    toast("開始錄影，再按一次停止");
  }

  async function openPip() {
    var video = findVideo();
    if (!video) { toast("找不到影片"); return; }
    if (settings.pipDanmaku && globalThis.documentPictureInPicture && documentPictureInPicture.requestWindow) {
      try {
        var pipWin = await documentPictureInPicture.requestWindow({ width: 480, height: 270 });
        buildDocumentPip(pipWin);
        return;
      } catch (e) { /* 使用者取消時改試影片子母畫面 */ }
    }
    if (!video.requestPictureInPicture) {
      toast("此 Firefox 沒有子母畫面（Android 與 151 以前的桌面版沒有文件子母畫面）");
      return;
    }
    try {
      await video.requestPictureInPicture();
      if (settings.pipDanmaku) toast("系統子母畫面不能疊彈幕。桌面版 Firefox 151 以上才會用文件子母畫面。");
    } catch (e) { toast("無法開啟子母畫面"); }
  }

  function buildDocumentPip(pipWin) {
    var doc = pipWin.document;
    doc.title = "子母畫面";
    var style = doc.createElement("style");
    style.textContent = "html,body{margin:0;background:#000;height:100%}canvas{width:100%;height:calc(100% - 28px);display:block}input{width:100%;height:28px;margin:0}";
    doc.head.appendChild(style);
    var canvas = doc.createElement("canvas");
    var bar = doc.createElement("input");
    bar.type = "range";
    bar.min = "0";
    bar.step = "0.1";
    doc.body.appendChild(canvas);
    doc.body.appendChild(bar);
    var ctx = canvas.getContext("2d");
    var stop = false;
    function frame() {
      if (stop || pipWin.closed) return;
      var video = findVideo();
      if (video && video.videoWidth) {
        canvas.width = video.videoWidth;
        canvas.height = video.videoHeight;
        try {
          ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
          if (settings.pipDanmaku) paintDanmaku(ctx, video, false);
        } catch (e) { /* 跨網域時子母畫面只留進度列 */ }
        bar.max = String(video.duration || 0);
        if (document.activeElement !== bar) bar.value = String(video.currentTime || 0);
      }
      if (video && video.requestVideoFrameCallback) video.requestVideoFrameCallback(frame);
      else pipWin.requestAnimationFrame(frame);
    }
    bar.addEventListener("input", function () {
      var video = findVideo();
      if (video) {
        try { video.currentTime = Number(bar.value); } catch (e) { /* 不允許跳轉 */ }
      }
    });
    pipWin.addEventListener("pagehide", function () { stop = true; });
    frame();
  }

  function openQr() {
    var old = document.getElementById("aniplus-qr");
    if (old) { old.remove(); return; }
    var wrap = document.createElement("div");
    wrap.id = "aniplus-qr";
    var title = document.createElement("p");
    title.textContent = "用動畫瘋 App 掃描此頁";
    var holder = document.createElement("div");
    try {
      var built = QR.toSvg(location.href);
      var svg = new DOMParser().parseFromString(built.svg, "image/svg+xml").documentElement;
      holder.appendChild(document.importNode(svg, true));
    } catch (e) {
      holder.textContent = "這個網址太長，沒辦法做成 QR Code。";
    }
    var close = document.createElement("button");
    close.type = "button";
    close.textContent = "關閉";
    close.addEventListener("click", function () { wrap.remove(); });
    wrap.appendChild(title);
    wrap.appendChild(holder);
    wrap.appendChild(close);
    root.appendChild(wrap);
  }

  async function loadDanmu(sn) {
    if (!sn) return [];
    try {
      var response = await fetch("https://ani.gamer.com.tw/ajax/danmuGet.php", {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/x-www-form-urlencoded;charset=UTF-8" },
        body: "sn=" + encodeURIComponent(sn)
      });
      if (!response.ok) throw new Error(String(response.status));
      return D.normalizeDanmu(await response.text());
    } catch (e) {
      try {
        var proxied = await browser.runtime.sendMessage({ type: "proxy-danmu", sn: sn });
        if (proxied && proxied.ok) return D.normalizeDanmu(proxied.text);
      } catch (e2) { /* 沒有權限 */ }
      return [];
    }
  }

  async function renderTrajectory() {
    var mount = document.getElementById("aniplus-track");
    if (!mount) return;
    mount.textContent = "";
    if (!settings.enabled || !settings.trajectory || !isWatch()) return;
    var video = findVideo();
    var items = await loadDanmu(D.snFromUrl(location.href));
    if (destroyed || !mount.isConnected) return;
    var duration = video && Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 24 * 60;
    var times = items.map(function (item) { return item.time; }).filter(function (time) { return Number.isFinite(time); });
    var buckets = D.densityBuckets(times, duration, 10);
    var hot = D.highDensityMask(buckets);
    var canvas = document.createElement("canvas");
    canvas.width = Math.max(300, buckets.length);
    canvas.height = 48;
    canvas.title = "彈魂軌跡";
    var ctx = canvas.getContext("2d");
    var max = 0;
    buckets.forEach(function (n) { if (n > max) max = n; });
    buckets.forEach(function (n, index) {
      var h = max ? Math.max(2, Math.round(n / max * 40)) : 2;
      ctx.fillStyle = hot[index] ? "#ff7aa2" : "#7eb6ff";
      ctx.fillRect(index, 44 - h, 1, h);
    });
    canvas.addEventListener("click", function (event) {
      var ratio = event.offsetX / canvas.clientWidth;
      seekTo(ratio * duration);
    });
    var caption = document.createElement("p");
    caption.textContent = items.length ? ("彈魂軌跡　" + items.length + " 則，粉紅是高強度區") : "還沒讀到彈幕。未登入、權限未允許，或這集沒有彈幕時會是空的。";
    mount.appendChild(caption);
    mount.appendChild(canvas);
    var prints = D.parseFootprints(items).slice(0, 24);
    if (prints.length) {
      var list = document.createElement("div");
      list.className = "aniplus-prints";
      prints.forEach(function (print) {
        var chip = document.createElement("button");
        chip.type = "button";
        chip.textContent = (print.airborne ? "空降 " : "") + D.formatTime(print.seconds);
        chip.title = print.text;
        chip.addEventListener("click", function () { seekTo(print.seconds); });
        list.appendChild(chip);
      });
      mount.appendChild(list);
    }
  }

  async function renderThumbs() {
    var mount = document.getElementById("aniplus-thumbs");
    if (!mount || !alive()) return;
    mount.textContent = "";
    var response = { shots: [] };
    try { response = await browser.runtime.sendMessage({ type: "list-shots" }); }
    catch (e) { return; }
    var shots = (response && response.shots ? response.shots : []).filter(function (shot) {
      return !shot.sn || shot.sn === D.snFromUrl(location.href);
    }).slice(-8);
    shots.forEach(function (shot) {
      var img = document.createElement("img");
      img.src = shot.dataUrl;
      img.alt = shot.kind || "截圖";
      img.addEventListener("click", function () {
        if (shot.href && shot.href !== location.href) location.assign(shot.href);
        else if (Number.isFinite(shot.time)) seekTo(shot.time);
      });
      mount.appendChild(img);
    });
  }

  function showDanmakuMenu(x, y, info, node) {
    var old = document.getElementById("aniplus-menu");
    if (old) old.remove();
    var menu = document.createElement("div");
    menu.id = "aniplus-menu";
    menu.style.left = Math.max(8, x) + "px";
    menu.style.top = Math.max(8, y) + "px";
    function item(label, fn) {
      var button = document.createElement("button");
      button.type = "button";
      button.textContent = label;
      button.addEventListener("click", function (event) {
        event.stopPropagation();
        fn();
        menu.remove();
      });
      menu.appendChild(button);
    }
    if (info) {
      item("複製彈幕", function () {
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(info.text).catch(function () {});
        toast("已複製");
      });
      item("屏蔽這則文字", function () {
        if (settings.blockedTexts.indexOf(info.text) < 0) settings.blockedTexts.push(info.text);
        saveSettings();
        applyDanmakuFilter();
      });
      if (info.user) {
        item("屏蔽使用者", function () {
          if (settings.blockedUsers.indexOf(info.user) < 0) settings.blockedUsers.push(info.user);
          saveSettings();
          applyDanmakuFilter();
        });
      }
      item("檢舉", function () {
        var report = document.querySelector("[data-action='report'], button[title*='檢舉'], a[title*='檢舉']");
        if (report) {
          try { report.click(); toast("已點擊網站的檢舉按鈕"); return; }
          catch (e) { /* 下面改複製 */ }
        }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(info.text).catch(function () {});
        toast("找不到動畫瘋的檢舉按鈕，已改為複製內容");
      });
    }
    settings.jumpPoints.forEach(function (point) {
      item("跳到 " + point.label, function () { seekTo(point.seconds); });
    });
    item("跳過片頭", skipOp);
    document.body.appendChild(menu);
    setTimeout(function () {
      document.addEventListener("click", function once() {
        menu.remove();
        document.removeEventListener("click", once);
      });
    }, 0);
    if (node) node.classList.add("aniplus-picked");
  }

  function onContextMenu(event) {
    if (!settings.enabled || !isWatch()) return;
    var node = event.target && event.target.closest ? event.target.closest("[class*='danmu'], [class*='danmaku']") : null;
    if (node && node.closest && node.closest("#aniplus-root")) node = null;
    if (!node) return;
    event.preventDefault();
    event.stopPropagation();
    showDanmakuMenu(event.clientX, event.clientY, nodeInfo(node), node);
  }

  function onKeyDown(event) {
    if (!settings.enabled || !isWatch() || event.repeat) return;
    if (D.isTypingTarget(event.target)) return;
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    var code = event.code || "";
    if (code && code === settings.keyScreenshot && code === settings.keyDanmaku) return;
    if (code && code === settings.keyScreenshot) { event.preventDefault(); capture("shot"); }
    else if (code && code === settings.keyDanmaku) { event.preventDefault(); toggleDanmaku(); }
    else if (code && code === settings.keySkipOp) { event.preventDefault(); skipOp(); }
    else if (code && code === settings.keyNext) {
      event.preventDefault();
      var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
      if (next) goNext(next);
      else toast("找不到下一集");
    }
  }

  function onCommand(command) {
    if (command === "screenshot") capture("shot");
    else if (command === "toggle-danmaku") toggleDanmaku();
    else if (command === "skip-op") skipOp();
    else if (command === "next-episode") {
      var next = D.pickNextEpisode(collectEpisodes(), D.snFromUrl(location.href));
      if (next) goNext(next);
      else toast("找不到下一集");
    }
  }

  function button(label, title, fn) {
    var el = document.createElement("button");
    el.type = "button";
    el.className = "aniplus-vjs";
    el.textContent = label;
    el.title = title;
    el.addEventListener("click", function (event) {
      event.preventDefault();
      event.stopPropagation();
      fn(el);
    });
    return el;
  }

  function refreshPlayerChrome() {
    if (!settings.enabled || !isWatch()) return;
    var bar = document.querySelector(".vjs-control-bar");
    if (!bar || bar.querySelector(".aniplus-vjs")) return;
    var anchor = bar.querySelector(".vjs-fullscreen-control") || bar.lastElementChild;
    var buttons = [
      button("子母", "子母畫面", openPip),
      button("截圖", "截圖", function () { capture("shot"); }),
      button("封面", "擷取封面圖", function () { capture("cover"); }),
      button("錄影", "開始或停止錄影", function (el) {
        if (record) stopRecord(false);
        else { startRecord(); if (record) el.textContent = "停止"; }
        if (record) record.button = el;
      }),
      button("片頭", "跳過片頭曲", skipOp)
    ];
    buttons.forEach(function (el) {
      if (anchor) bar.insertBefore(el, anchor);
      else bar.appendChild(el);
    });
  }

  function field(labelText, control) {
    var wrap = document.createElement("label");
    wrap.className = "aniplus-field";
    var span = document.createElement("span");
    span.textContent = labelText;
    wrap.appendChild(span);
    wrap.appendChild(control);
    return wrap;
  }

  function checkbox(key, labelText) {
    var input = document.createElement("input");
    input.type = "checkbox";
    input.checked = Boolean(settings[key]);
    input.addEventListener("change", function () {
      settings[key] = input.checked;
      if (key === "nextEpisode" && !input.checked) clearCountdown();
      applyAppearance();
      saveSettings();
    });
    return field(labelText, input);
  }

  function buildPanel() {
    if (root) root.remove();
    root = document.createElement("div");
    root.id = "aniplus-root";
    var toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "aniplus-launcher";
    toggle.textContent = "動畫瘋·Plus";
    var panel = document.createElement("div");
    panel.className = "aniplus-panel";
    panel.hidden = true;
    toggle.addEventListener("click", function () { panel.hidden = !panel.hidden; });
    var head = document.createElement("h2");
    head.textContent = isWatch() ? seriesKey() : "動畫瘋·Plus";
    panel.appendChild(head);
    if (!settings.enabled) {
      var off = document.createElement("p");
      off.textContent = "擴充功能目前關閉。打開下面的總開關才會動作。";
      panel.appendChild(off);
    }
    panel.appendChild(checkbox("enabled", "啟用擴充功能"));
    panel.appendChild(checkbox("ageGate", "自動同意分級標識（每集最多點兩次）"));
    panel.appendChild(checkbox("nextEpisode", "播畢後接續下一集"));
    panel.appendChild(checkbox("clickSkipAd", "點擊網站自己的跳過廣告按鈕"));
    panel.appendChild(checkbox("hideAdblockNag", "隱藏擋廣告提示"));
    panel.appendChild(checkbox("skipOp", "跳過片頭曲"));
    panel.appendChild(checkbox("trajectory", "彈魂軌跡"));
    panel.appendChild(checkbox("hoverPause", "滑過彈幕時暫停該則"));
    panel.appendChild(checkbox("searchSelection", "反白右鍵搜尋動畫瘋"));
    panel.appendChild(checkbox("seasonNotify", "本季訂閱通知（測試版）"));
    var dark = document.createElement("select");
    [["off", "淺色"], ["on", "深色"], ["system", "跟隨系統"]].forEach(function (pair) {
      var option = document.createElement("option");
      option.value = pair[0];
      option.textContent = pair[1];
      option.selected = settings.darkMode === pair[0];
      dark.appendChild(option);
    });
    dark.addEventListener("change", function () { settings.darkMode = dark.value; applyAppearance(); saveSettings(); });
    panel.appendChild(field("外觀", dark));
    var keywords = document.createElement("textarea");
    keywords.rows = 3;
    keywords.value = (settings.keywords || []).join("\n");
    keywords.placeholder = "一行一個關鍵字，re: 開頭表示正規表達式";
    keywords.addEventListener("change", function () {
      settings.keywords = keywords.value.split(/\n/).map(function (line) { return line.trim(); }).filter(Boolean);
      saveSettings();
      applyDanmakuFilter();
    });
    panel.appendChild(field("過濾關鍵字 Plus", keywords));
    var jumps = document.createElement("div");
    jumps.className = "aniplus-jumps";
    settings.jumpPoints.forEach(function (point) {
      var jump = document.createElement("button");
      jump.type = "button";
      jump.textContent = point.label;
      jump.addEventListener("click", function () { seekTo(point.seconds); });
      jumps.appendChild(jump);
    });
    panel.appendChild(jumps);
    var remember = document.createElement("button");
    remember.type = "button";
    remember.textContent = "把目前時間記成這部的片頭";
    remember.addEventListener("click", function () {
      var video = findVideo();
      if (!video) return;
      settings.opBySeries[seriesKey()] = Math.round(video.currentTime || 0);
      settings.rememberOpBySeries = true;
      saveSettings();
      toast("已記住片頭 " + D.formatTime(video.currentTime || 0));
    });
    panel.appendChild(remember);
    var row = document.createElement("div");
    row.className = "aniplus-jumps";
    [["QR", openQr], ["封面", function () { capture("cover"); }], ["圖像融合", function () {
      try { browser.tabs.create({ url: browser.runtime.getURL("src/collage/collage.html") }); }
      catch (e) { toast("打不開圖像融合"); }
    }]].forEach(function (pair) {
      var el = document.createElement("button");
      el.type = "button";
      el.textContent = pair[0];
      el.addEventListener("click", pair[1]);
      row.appendChild(el);
    });
    var subscribe = document.createElement("button");
    subscribe.type = "button";
    subscribe.textContent = "加入本季訂閱";
    subscribe.addEventListener("click", function () {
      var title = seriesKey();
      var sn = D.snFromUrl(location.href);
      settings.watchlist = settings.watchlist.filter(function (item) {
        return D.normalizeTitle(item.title) !== D.normalizeTitle(title);
      });
      settings.watchlist.push({ title: title, lastSn: sn, href: location.href, seen: Boolean(sn) });
      saveSettings();
      toast("已加入訂閱：" + title);
    });
    row.appendChild(subscribe);
    panel.appendChild(row);
    var thumbs = document.createElement("div");
    thumbs.id = "aniplus-thumbs";
    panel.appendChild(thumbs);
    var track = document.createElement("div");
    track.id = "aniplus-track";
    panel.appendChild(track);
    var more = document.createElement("button");
    more.type = "button";
    more.textContent = "完整設定";
    more.addEventListener("click", function () {
      try { browser.runtime.openOptionsPage(); } catch (e) { toast("打不開設定頁"); }
    });
    panel.appendChild(more);
    root.appendChild(toggle);
    root.appendChild(panel);
    document.body.appendChild(root);
    renderThumbs();
  }

  function placeRoot() {
    if (!root) return;
    var parent = document.fullscreenElement || document.body;
    if (root.parentElement !== parent) parent.appendChild(root);
  }

  async function saveSettings() {
    settings = D.migrate(settings);
    try { await Store.save(settings); }
    catch (e) { toast("設定儲存失敗"); }
  }

  async function reloadSettings() {
    if (!alive()) return;
    try {
      var loaded = await Store.load();
      settings = loaded.settings;
    } catch (e) { settings = D.defaults(); }
    applyAppearance();
    if (!settings.nextEpisode) clearCountdown();
    if (root) buildPanel();
  }

  function refreshPlayerChromeSafe() {
    try { refreshPlayerChrome(); } catch (e) { /* 控制列還沒長出來 */ }
  }

  function scheduleRefresh() {
    if (destroyed) return;
    var href = location.href;
    if (href !== lastHref) {
      lastHref = href;
      navigating = false;
      clearCountdown();
      buildPanel();
      renderTrajectory();
      bootMediaSession();
    }
    try { bindVideo(findVideo()); } catch (e) { /* 播放器被換掉 */ }
    refreshPlayerChromeSafe();
    try { tickGuards(); } catch (e) { /* 分級或廣告節點消失 */ }
    applyAppearance();
  }

  function bootMediaSession() {
    try {
      if (!("mediaSession" in navigator) || !isWatch()) return;
      navigator.mediaSession.metadata = new MediaMetadata({
        title: seriesKey(),
        artist: "巴哈姆特動畫瘋",
        album: "動畫瘋·Plus"
      });
    } catch (e) { /* 媒體工作階段不可用 */ }
  }

  async function focusComment(dataUrl) {
    var box = document.querySelector("textarea, [contenteditable='true']");
    if (box && box.focus) box.focus();
    toast(dataUrl ? "圖片已在擴充頁複製。若留言框是 Facebook，請在框裡貼上。" : "請在留言框貼上圖片");
  }

  try {
    browser.runtime.onMessage.addListener(function (message) {
      if (!message || destroyed) return;
      if (message.type === "command") onCommand(message.command);
      if (message.type === "insert-image") focusComment(message.dataUrl);
    });
    var port = browser.runtime.connect({ name: "aniplus" });
    port.onDisconnect.addListener(function () { shutdown(true); });
  } catch (e) {
    shutdown(true);
    return;
  }

  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("contextmenu", onContextMenu, true);
  document.addEventListener("fullscreenchange", placeRoot);
  window.addEventListener("popstate", scheduleRefresh);
  window.addEventListener("hashchange", scheduleRefresh);
  window.addEventListener("pageshow", function (event) {
    if (event.persisted) scheduleRefresh();
  });

  var observer = new MutationObserver(function (records) {
    if (destroyed) return;
    records.forEach(function (record) {
      Array.from(record.addedNodes || []).forEach(maybeHideNag);
    });
    scheduleRefresh();
  });
  observer.observe(document.documentElement, { childList: true, subtree: true });

  browser.storage.onChanged.addListener(function (changes, area) {
    if (!alive()) return;
    var keys = changes ? Object.keys(changes) : [];
    if (area === "local" && keys.length && keys.every(function (key) { return key === "aniplusSiteDark"; })) return;
    reloadSettings();
  });

  try {
    var colorScheme = window.matchMedia("(prefers-color-scheme: dark)");
    var onScheme = function () { if (alive() && settings.darkMode === "system") applyAppearance(); };
    if (colorScheme.addEventListener) colorScheme.addEventListener("change", onScheme);
    else if (colorScheme.addListener) colorScheme.addListener(onScheme);
  } catch (e) { /* 沒有 matchMedia 就維持淺色，除非使用者選深色 */ }

  locationTimer = setInterval(function () {
    if (!alive()) { clearInterval(locationTimer); return; }
    if (location.href !== lastHref) scheduleRefresh();
  }, 800);

  reloadSettings().then(function () {
    if (!document.body) return;
    buildPanel();
    scheduleRefresh();
    bootMediaSession();
    renderTrajectory();
    Array.from(document.querySelectorAll("[role='dialog'], .modal")).forEach(maybeHideNag);
  }).catch(function () {
    buildPanel();
  });
})();
