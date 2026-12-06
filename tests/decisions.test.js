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
  assert.equal(settings.schemaVersion, 2);
  assert.deepEqual(settings.keywords, ["空降", "座標"]);
  assert.equal(settings.nextCountdown, 30);
  assert.equal(settings.recordFormat, "webm");
  assert.equal(settings.darkMode, "off");
  assert.equal(D.migrate({ schemaVersion: 1, darkMode: "follow" }).darkMode, "off");
  assert.equal(D.migrate({ schemaVersion: 2, darkMode: "system" }).darkMode, "system");
  assert.equal(settings.jumpPoints.length, 1);
  assert.equal(settings.keyDanmaku, "");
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
