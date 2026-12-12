var test = require("node:test");
var assert = require("node:assert/strict");
var D = require("../src/lib/decisions.js");

test("defaults and migration keep sane types", function () {
  var settings = D.migrate({
    schemaVersion: 0,
    keywords: "空降\n座標",
    nextCountdown: 99,
    recordFormat: "avi",
    darkMode: "blue",
    jumpPoints: [{ label: "片頭", seconds: 85 }, { label: "壞", seconds: -1 }],
    keyScreenshot: "KeyG",
    keyDanmaku: "KeyG"
  });
  assert.equal(settings.schemaVersion, 3);
  assert.deepEqual(settings.keywords, ["空降", "座標"]);
  assert.equal(settings.nextCountdown, 30);
  assert.equal(settings.recordFormat, "webm");
  assert.equal(settings.darkMode, "off");
  assert.equal(D.migrate({ schemaVersion: 1, darkMode: "follow" }).darkMode, "off");
  assert.equal(D.migrate({ schemaVersion: 2, darkMode: "system" }).darkMode, "system");
  assert.equal(settings.jumpPoints.length, 1);
  /* 與截圖同一顆的彈幕鍵被讓出，改回它自己的預設鍵。 */
  assert.equal(settings.keyScreenshot, "KeyG");
  assert.equal(settings.keyDanmaku, "KeyD");
  assert.equal(settings.enabled, true);
});

test("age gate clicks at most twice and skip-ad waits out the countdown", function () {
  assert.equal(D.shouldClickAgeGate({ enabled: true, gateVisible: true, attempts: 0 }), true);
  assert.equal(D.shouldClickAgeGate({ enabled: true, gateVisible: true, attempts: 2 }), false);
  assert.equal(D.shouldClickAgeGate({ enabled: false, gateVisible: true, attempts: 0 }), false);
  assert.equal(D.shouldClickSkipAd({ enabled: true, buttonVisible: true, disabled: false, countdownOnly: true, alreadyClicked: false }), false);
  assert.equal(D.shouldClickSkipAd({ enabled: true, buttonVisible: true, disabled: false, countdownOnly: false, alreadyClicked: false }), true);
  assert.equal(D.shouldClickSkipAd({ enabled: true, buttonVisible: true, disabled: false, countdownOnly: false, alreadyClicked: true }), false);
});

test("next episode stays off when disabled, during ads, or without a next sn", function () {
  var episodes = [
    { sn: "1", current: true },
    { sn: "2", current: false }
  ];
  assert.equal(D.pickNextEpisode(episodes, "1").sn, "2");
  assert.equal(D.pickNextEpisode(episodes, "2"), null);
  assert.equal(D.shouldAdvance({ enabled: false, ended: true, hasNext: true, isAd: false, duration: 1400 }), false);
  assert.equal(D.shouldAdvance({ enabled: true, ended: true, hasNext: true, isAd: true, duration: 1400 }), false);
  assert.equal(D.shouldAdvance({ enabled: true, ended: true, hasNext: true, isAd: false, duration: 10 }), false);
  assert.equal(D.shouldAdvance({ enabled: true, ended: true, hasNext: true, isAd: false, duration: 1400 }), true);
});

test("skip opening respects ads, current time, and duration", function () {
  assert.equal(D.shouldSkipOp({ enabled: true, videoReady: true, isAd: true, skipSeconds: 90, currentTime: 1, duration: 1400 }), false);
  assert.equal(D.shouldSkipOp({ enabled: true, videoReady: true, isAd: false, skipSeconds: 90, currentTime: 90, duration: 1400 }), false);
  assert.equal(D.shouldSkipOp({ enabled: true, videoReady: true, isAd: false, skipSeconds: 90, currentTime: 3, duration: 1400 }), true);
  assert.equal(D.shouldSkipOp({ enabled: true, videoReady: true, isAd: false, skipSeconds: 90, currentTime: 3, duration: 80 }), false);
});

test("keyword filter includes 空降 and ignores a broken regex", function () {
  assert.equal(D.keywordHits("這裡空降 12:34", ["空降"]), true);
  assert.equal(D.keywordHits("普通彈幕", ["空降"]), false);
  assert.equal(D.keywordHits("Spoil", ["re:spo"]), true);
  assert.equal(D.keywordHits("文字", ["re:("]), false);
  assert.equal(D.danmakuHidden({ text: "你好", user: "u1" }, { keywords: [], blockedUsers: ["u1"], blockedTexts: [] }), true);
});

test("typing and shortcut conflicts", function () {
  assert.equal(D.isTypingTarget({ tagName: "TEXTAREA", isContentEditable: false }), true);
  assert.equal(D.isTypingTarget({ tagName: "DIV", isContentEditable: true }), true);
  assert.equal(D.isTypingTarget({ tagName: "BUTTON", isContentEditable: false }), false);
  assert.equal(D.isTypingTarget({ tagName: "INPUT", type: "text", isContentEditable: false }), true);
  assert.equal(D.isTypingTarget({ tagName: "INPUT", type: "checkbox", isContentEditable: false }), false);
  assert.equal(D.isTypingTarget({ tagName: "SELECT", isContentEditable: false }), true);
  assert.equal(D.bindingsConflict("KeyG", "KeyG"), true);
  assert.equal(D.bindingsConflict("", "KeyG"), false);
});

test("danmaku payload, footprints, and density", function () {
  var items = D.normalizeDanmu({ a: { text: "空降 01:30", time: 90, userid: "x" }, b: { msg: "12:00 座標" } });
  assert.equal(items.length, 2);
  assert.equal(items[0].time, 90);
  var prints = D.parseFootprints(items);
  assert.equal(prints[0].seconds, 90);
  assert.equal(prints[0].airborne, true);
  assert.equal(prints[1].seconds, 12 * 60);
  var buckets = D.densityBuckets([1, 2, 3, 40], 50, 10);
  assert.equal(buckets[0], 3);
  assert.equal(buckets[4], 1);
  var hot = D.highDensityMask([1, 1, 9, 1]);
  assert.equal(hot[2], true);
  assert.equal(hot[0], false);
});

test("schedule baseline does not notify, a new sn does", function () {
  var first = D.scheduleUpdates([{ title: "葬送的芙莉蓮", lastSn: "", seen: false, href: "" }], [
    { title: "葬送的芙莉蓮", sn: "10", href: "https://ani.gamer.com.tw/animeVideo.php?sn=10" }
  ]);
  assert.equal(first.updates.length, 0);
  assert.equal(first.watchlist[0].lastSn, "10");
  var second = D.scheduleUpdates(first.watchlist, [
    { title: "葬送的芙莉蓮 第2集", sn: "11", href: "https://ani.gamer.com.tw/animeVideo.php?sn=11" }
  ]);
  assert.equal(second.updates.length, 1);
  assert.equal(second.updates[0].sn, "11");
});

test("bulky lists stay out of sync storage", function () {
  var settings = D.defaults();
  settings.keywords = new Array(100).fill("很長的關鍵字");
  var parts = D.splitStorage(settings, 70000);
  assert.ok(parts.local.keywords);
  assert.equal(parts.sync.keywords, undefined);
  assert.ok(parts.syncBytes < 70000);
  assert.equal(parts.sync.enabled, true);
});

test("filenames and clocks", function () {
  assert.equal(D.formatTime(65), "01:05");
  assert.equal(D.formatTime(3661), "1:01:01");
  assert.equal(D.sanitizeFilename("a/b:c"), "a_b_c");
  assert.equal(D.snFromUrl("https://ani.gamer.com.tw/animeVideo.php?sn=42&x=1"), "42");
  assert.equal(D.nagText("請關閉廣告攔截器"), true);
  assert.equal(D.skipAdLooksCountdown("5秒後可略過"), true);
});

test("shortcut defaults, migration keeps custom keys, explicit blanks stay blank", function () {
  var base = D.defaults();
  assert.equal(base.keyScreenshot, "KeyS");
  assert.equal(base.keyShots, "KeyG");
  var seen = {};
  D.KEY_FIELDS.forEach(function (field) {
    assert.ok(base[field.key], field.key);
    assert.equal(seen[base[field.key]], undefined, "default keys must not collide");
    seen[base[field.key]] = true;
  });
  /* 第 2 版的空白是「沒設」：補預設，但不搶使用者已經用掉的鍵。 */
  var old = D.migrate({ schemaVersion: 2, keyScreenshot: "", keyNext: "KeyS", keyDanmaku: "" });
  assert.equal(old.keyNext, "KeyS");
  assert.equal(old.keyScreenshot, "");
  assert.equal(old.keyDanmaku, "KeyD");
  /* 第 3 版之後的空白是刻意清空。 */
  assert.equal(D.migrate({ schemaVersion: 3, keyRecord: "" }).keyRecord, "");
  assert.equal(D.migrate({ schemaVersion: 3, keyRecord: "shift+r" }).keyRecord, "Shift+KeyR");
});

test("binding parsing and labels", function () {
  assert.equal(D.normalizeBinding("ctrl+shift+KeyA"), "Ctrl+Shift+KeyA");
  assert.equal(D.normalizeBinding("Shift+ShiftLeft"), "");
  assert.equal(D.normalizeBinding("Hyper+KeyA"), "");
  assert.equal(D.bindingFromEvent({ code: "KeyS", shiftKey: true }), "Shift+KeyS");
  assert.equal(D.bindingFromEvent({ code: "KeyS" }), "KeyS");
  assert.equal(D.bindingFromEvent({ code: "ControlLeft", ctrlKey: true }), "");
  assert.equal(D.bindingLabel("Shift+KeyS"), "Shift+S");
  assert.equal(D.bindingLabel("Digit3"), "3");
  assert.equal(D.bindingsConflict("KeyG", "keyg"), true);
});

test("screenshot keeps the video's own aspect and never upscales", function () {
  assert.deepEqual(D.frameSize(1920, 1080, 1920, 1080), { width: 1920, height: 1080 });
  assert.deepEqual(D.frameSize(1280, 720, 1920, 1080), { width: 1280, height: 720 });
  assert.deepEqual(D.frameSize(1440, 1080, 1920, 1080), { width: 1440, height: 1080 });
  assert.deepEqual(D.frameSize(3840, 2160, 1280, 1080), { width: 1280, height: 720 });
  assert.deepEqual(D.frameSize(0, 0, 1920, 1080), { width: 0, height: 0 });
});

test("shot filenames sort by playback time and carry capture time", function () {
  var created = new Date(2026, 11, 12, 13, 36, 5, 7).getTime();
  var a = D.shotFilename({ title: "葬送的芙莉蓮 [7]", sn: "52628", time: 83.4567, created: created, kind: "shot" });
  assert.equal(a.folder, "葬送的芙莉蓮_[7]_52628");
  assert.equal(a.name, "葬送的芙莉蓮_[7]_P00-01-23.457_C20261212-133605-007.jpg");
  assert.equal(a.path, "zhuifan-fox/" + a.folder + "/" + a.name);
  var cover = D.shotFilename({ title: "x", sn: "1", time: 3725, created: created, kind: "cover" }, "png");
  assert.equal(cover.name, "x_P01-02-05.000_C20261212-133605-007_cover.png");
  /* 晚截、但播放位置較前的那張，檔名排序要在前面。 */
  var early = D.shotFilename({ title: "t", sn: "9", time: 9.5, created: created + 60000 }).name;
  var late = D.shotFilename({ title: "t", sn: "9", time: 600, created: created }).name;
  assert.ok(early < late);
  assert.equal(D.playStamp(0), "00-00-00.000");
  assert.equal(D.sanitizeFilename("..a/b:c.."), "a_b_c");
});

test("stash sorting by playback or capture time", function () {
  var list = [
    { id: "a", sn: "20", time: 50, created: 1 },
    { id: "b", sn: "10", time: 300, created: 2 },
    { id: "c", sn: "10", time: 5, created: 3 },
    { id: "d", sn: "20", time: 10, created: 4 }
  ];
  assert.deepEqual(D.sortShots(list, "play").map(function (x) { return x.id; }), ["c", "b", "d", "a"]);
  assert.deepEqual(D.sortShots(list, "capture").map(function (x) { return x.id; }), ["a", "b", "c", "d"]);
  /* 沒有 sn 的放最後，並依作品名分開，不會跨作品穿插。 */
  var loose = [
    { id: 1, sn: "", title: "B", time: 1, created: 1 },
    { id: 2, sn: "", title: "A", time: 2, created: 2 },
    { id: 3, sn: "", title: "B", time: 3, created: 3 },
    { id: 4, sn: "5", title: "C", time: 9, created: 4 }
  ];
  assert.deepEqual(D.sortShots(loose, "play").map(function (x) { return x.id; }), [4, 2, 1, 3]);
});

test("long titles keep both time stamps in the filename", function () {
  var long = new Array(81).join("長");
  var names = D.shotFilename({ title: long, sn: "1", time: 1, created: Date.UTC(2026, 0, 1), kind: "cover" }, "jpg");
  assert.match(names.name, /_P00-00-01\.000_C\d{8}-\d{6}-\d{3}_cover\.jpg$/);
  assert.ok(Array.from(names.folder).length <= 42);
});

test("age gate is only auto-clicked when Firefox allows audible playback", function () {
  assert.equal(D.ageGateAction({ enabled: true, gateVisible: true, attempts: 0, audibleAllowed: true }), "click");
  assert.equal(D.ageGateAction({ enabled: true, gateVisible: true, attempts: 0, audibleAllowed: false }), "wait-gesture");
  assert.equal(D.ageGateAction({ enabled: false, gateVisible: true, attempts: 0, audibleAllowed: true }), "none");
  assert.equal(D.ageGateAction({ enabled: true, gateVisible: false, attempts: 0, audibleAllowed: true }), "none");
  assert.equal(D.ageGateAction({ enabled: true, gateVisible: true, attempts: 2, audibleAllowed: true }), "none");
});
