/* Firefox 以 browser.* Promise API 為準。只有在沒有 browser 物件時才把 chrome 掛上去。 */
(function (root) {
  if (typeof root.browser === "undefined" && typeof root.chrome !== "undefined") {
    root.browser = root.chrome;
  }
})(typeof globalThis !== "undefined" ? globalThis : this);
