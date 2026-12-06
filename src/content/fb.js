(function () {
  var D = globalThis.AniPlusDecisions;
  function apply(settings, local) {
    var on = settings && settings.enabled && (settings.darkMode === "on" || (settings.darkMode === "system" && local && local.aniplusSiteDark));
    document.documentElement.classList.toggle("aniplus-fb-dark", Boolean(on));
  }
  function read() {
    var sync = {};
    var local = {};
    return browser.storage.sync.get(null).catch(function () { return {}; }).then(function (value) {
      sync = value || {};
      return browser.storage.local.get(null).catch(function () { return {}; });
    }).then(function (value) {
      local = value || {};
      apply(D.migrate(Object.assign({}, sync, local)), local);
    }).catch(function () { /* 留言外掛打不開設定時維持原樣 */ });
  }
  read();
  try {
    browser.storage.onChanged.addListener(read);
  } catch (e) { /* 權限頁被卸下 */ }
})();
