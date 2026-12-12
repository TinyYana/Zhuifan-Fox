# 動畫瘋·Plus（Firefox）

巴哈姆特動畫瘋（`ani.gamer.com.tw`）的播放輔助擴充功能，給 Firefox 桌面版與合理範圍內的 Firefox for Android 使用。介面是繁體中文。預計放在私人倉庫 <https://github.com/TinyYana/anigamer-plus-firefox>。

這是依公開說明做的**清室重寫**，不是把 Chrome 版拆開來改。它和巴哈姆特沒有關係，也不取代動畫瘋的付費、登入或廣告。

## 授權

| 來源 | 結果 |
| --- | --- |
| Chrome 線上應用程式商店 `jkpkmeimgkhodlppajjgikfcodlilmpd` | 更新伺服器回 HTTP 204／空的 `gupdate`，套件下不下來。chrome-stats 記為 2025-01-09 下架，最後公開封包約 3.13.7。作者網站更新日誌寫到 **3.19.0**（2026-10）。 |
| `xu3u04u48/Anime_Crazy_Dot_Plus` | 只有介紹頁，**沒有授權條款**。 |
| Greasy Fork 腳本 369990（2.2.4） | 頁面上沒有授權，不能當成可移植的原始碼。 |

因此這個目錄裡的程式是依行為重新寫的。本專案採用 [MIT License](LICENSE)。請不要把這裡的檔案說成原作者的原始碼。

## 安裝

需要 **Firefox 128** 或更新版本（`strict_min_version` 是 128.0，簽章憑證能正常更新的範圍）。文件子母畫面（彈幕叠在浮動視窗上）要 **Firefox 151+**；更舊的版本會改用系統的影片子母畫面。

### 暫時載入

1. 用這個目錄，或用 `dist/anigamer-plus-firefox-1.0.0.xpi`。
2. 打開 `about:debugging#/runtime/this-firefox`。
3. 「載入暫用附加元件」，選 `manifest.json`（未打包）或該 `.xpi`。
4. 按工具列圖示，**允許 `ani.gamer.com.tw`**。Firefox MV3 的網站權限是選用的，沒按允許就不會在每次開頁時注入。
5. 真・闇黑模式要套到影片下方的 Facebook 留言時，再允許 `facebook.com/plugins/feedback.php`。
6. 無痕視窗要在附加元件頁勾選「在無痕視窗中執行」。沒勾的話，同步儲存會失敗，設定改放在這台電腦。
7. 若接續下一集後沒有聲音，到網站權限把 `ani.gamer.com.tw` 的自動播放設為允許。

重新載入擴充功能時，已經開著的播放頁會留下「請重新整理」提示。舊的內容腳本不會再對已失效的 `browser.*` 狂丟例外。

### 正式安裝（AMO）

暫用載入一關瀏覽器就沒了。要給自己或朋友長期用：

1. 到 [Firefox 附加元件開發者中心](https://addons.mozilla.org/developers/) 上傳 `web-ext build` 產生的 zip。
2. 選 **未上架（Unlisted）** 或自行審核上架。未上架會給一條簽名後的安裝網址，只有拿到連結的人能裝。
3. 附加元件 ID 已固定為 `anigamer-plus@tinyyana.github.io`，之後更新才會蓋掉同一份。

本機重新打包：

```bash
npm install
npm test
npm run lint
npm run build
```

`npm run lint` 是 `web-ext lint`。產出在 `dist/`。

## 原版對到 Firefox

下面以作者公開更新日誌裡還留著的行為為準（到 3.19.0）。原版後來拿掉的功能不重新做。

| 原版 | Firefox 版 | 說明 |
| --- | --- | --- |
| 自動同意分級標識 | 有 | 播放器對 `#adult` 指定 `onclick` 後才 `click()`，同一顆最多兩次，不點 `#not-adult`。內容腳本的 `click()` 沒有使用者手勢，Firefox 預設會拒絕網站接著呼叫的有聲 `play()`。所以只有在 Firefox 已允許有聲播放時（這頁已有點擊或按鍵，或網站權限的自動播放設為「允許音訊與視訊」）才代按；否則先提示，等你第一次點頁面或按鍵再代按，播出來就有聲音。**不會**把影片改成靜音再播。 |
| 播畢後接續下一集 | 有 | 可設 0–30 秒倒數，倒數中可取消。關掉就完全不導頁。廣告、找不到下一集、短於 15 秒的片子都不會跳。 |
| 點擊「跳過廣告」 | 有 | 只點網站自己畫出來、且不是倒數中的按鈕。不改網路請求，也不拆廣告。 |
| 阻擋擋廣告提示 | 部分 | 只藏頁面上文字像擋廣告警告的小區塊。**沒有** `declarativeNetRequest` 規則；原版規則不在公開套件裡，所以不猜測、不擋廣告網址。 |
| 跳過片頭曲 | 有 | 預設 90 秒，可改，也可記住這部作品的片頭。廣告中、已經過了片頭、或片頭比影片還長時不跳。 |
| 時間跳躍 | 有 | 設定頁用「名稱,秒」。播放頁有按鈕；在彈幕上按右鍵也會列出。一般影片右鍵留給網站自己的選單。 |
| 空降座標（獨立功能） | 不做 | 原版 3.8.0 移除，改成時間跳躍。 |
| 空降足跡 | 有，放在彈魂軌跡 | 從彈幕文字抓 `分:秒`，含「空降」「座標」的會標出來。 |
| 彈魂軌跡 | 有 | 向 `ajax/danmuGet.php` 要彈幕，每 10 秒一格，高強度區用粉紅色。讀不到就留說明，不丟例外。 |
| 過濾關鍵字 Plus | 有 | 一行一個。`re:` 開頭當正規表達式，寫錯就略過該行。3.17.0 之後「空降」「座標」「：」也可以濾。增刪後會重套到畫面上的彈幕。 |
| 彈幕右鍵：複製、屏蔽、檢舉 | 有 | 找得到網站的檢舉按鈕就點它，否則改為複製內容並提示。屏蔽依 `data-user`／`data-userid`／`data-uid`，沒有 id 就屏蔽整句文字。 |
| 彈幕格式 | 有 | 字型、字級、透明度、陰影、外框距離。截圖依 3.13.7 **不加文字陰影**。 |
| 滑過彈幕暫停 | 有 | CSS。選不到彈幕節點時什麼都不做。 |
| 截圖、暫存區、全部下載、封面 | 有 | 只取 `<video>` 本身的畫面，不含彈幕、播放器介面與文字。照影片原始比例，超過設定上限才等比縮小。截圖先存進「截圖暫存區」（最多 300 張，滿了刪最舊的），預設不自動下載。播放頁按 G（或控制列的暫存區按鈕、Alt+Shift+G）會在集數列表下方開關這一集的暫存區，可依播放時間或截圖時間排序、點縮圖跳到那個時間、選取後下載或刪除；要看全部作品再開完整暫存區頁（擴充選單或設定頁）。檔名例如 `aniplus/作品_52629/作品_P00-12-34.321_C20261212-140000-005.jpg`：`P` 是播放位置（時-分-秒.毫秒），`C` 是截圖當下的本機時間，封面再加 `_cover`。同一集一個資料夾，依名稱排序就是播放順序。跨網域且沒有 CORS 時會提示，不讓頁面當掉。 |
| 錄影 WebM／MP4／GIF | 有，MP4 看瀏覽器 | WebM 用 `MediaRecorder`。MP4 只有 Firefox 回報支援 `video/mp4` 才用，否則改存 WebM 並說明。GIF 用自帶的 GIF89a 編碼，張數與秒數有上限，畫面較軟和原版用畫布逐幀的說明相同。 |
| 圖像融合 | 有 | 文字、圓形、三角形、星形、滿版拼貼、JPG／PNG、複製。插入留言板會複製圖片並請播放頁聚焦留言框；Facebook 留言在跨網域 iframe 裡，需要自己貼上。 |
| 子母畫面含彈幕與進度條 | 有條件 | Firefox 151+ 用 Document Picture-in-Picture，彈幕畫在浮動視窗上，進度條控制原影片。較舊版本與 Android 只有系統影片子母畫面，**不能**把彈幕畫進去。換集時視窗會跟著新的 `<video>`。 |
| 網頁全螢幕 | 不做 | 原版 3.11.0 刪除。 |
| 外觀：淺色／深色／跟隨系統 | 有 | 預設淺色，不改網站配色與彈幕顏色。深色要自己選，或選跟隨系統（`prefers-color-scheme`）。舊版誤存的「跟隨網站」會遷回淺色。 |
| QR Code | 有 | 目前這頁的網址，給動畫瘋 App 掃。網址長到放不進版本 10 會提示。 |
| 反白右鍵搜尋 | 有 | 選單文字是「動畫瘋搜尋」。關掉後背景會移除選單，重新開瀏覽器也不會自己回來。 |
| 全域媒體控制 | 有 | `Media Session`，標題用頁面上的作品名。 |
| 本季訂閱通知（測試版） | 有 | 工具列或設定頁開啟。每 30 分鐘抓首頁與 `animeList.php`。訂閱名單是你自己加的。第一次只記基準集數，之後 `sn` 變了才通知。頁面被驗證擋下時只回報失敗，不亂通知。通知用 `browser.notifications`（原版寫的是 Windows 系統通知）。 |
| 總開關、Beta 也能用 | 有 | 一個總開關。Firefox Beta／Nightly／ESR 只要版本夠就不用另開頻道開關。 |
| 快捷鍵 | 有 | 播放頁內預設：S 截圖、Shift+S 封面、G 開關頁內截圖暫存區、R 錄影、P 子母畫面、D 彈幕、O 跳過片頭、N 下一集，可在設定頁按鍵錄製或清空，不能重複。附加元件捷徑（about:addons 可改）：Alt+Shift+S／C／G／R／D／O／N。子母畫面需要使用者手勢，所以沒有附加元件捷徑。在輸入框打字、組字中都不會觸發。 |
| 設定遷移與預設值 | 有 | `schemaVersion`。壞掉的型別會拉回預設。JSON 可匯出再匯入。Chrome 的 `storage` 讀不到，這是另一個瀏覽器。 |
| 同步配額 | 有 | 關鍵字、訂閱、時間跳躍、屏蔽名單放 `storage.local`。小開關放 `storage.sync`。同步失敗（常見於無痕）整包改存本地並在設定頁說明。 |
| `storage.session` | 有 | 本季檢查的狀態優先寫 session；無痕或不支援時改寫 local 鏡像。分級是否已同意則放頁面的 `sessionStorage`，擴充功能重載後也不會再狂點。 |
| 多個分頁、全螢幕、換集不重整 | 有 | 每個分頁各自跑。播放功能在網站的 video.js 控制列，彈幕設定在網站的進階設定，熱度在進度條上。網址變了、`<video>` 被換掉、從往返快取回來，都會再綁一次，不會重複加按鈕。 |
| 登入、VIP、年齡、廣告 | 有防守 | 找不到影片、不能跳轉、未登入、彈幕 API 失敗都只提示。不繞過登入、不升畫質、不拿串流位址。 |

### Chrome API 怎麼對

| Chrome | Firefox |
| --- | --- |
| MV3 service worker | `background.scripts` 事件頁。Firefox 不把 service worker 當背景頁。 |
| `chrome.*` 回呼 | 直接用 `browser.*` Promise。`src/lib/browser.js` 只在沒有 `browser` 時才把 `chrome` 掛上。 |
| `sidePanel` | 原版權限清單裡沒有。不做側邊欄。 |
| Document Picture-in-Picture | 有就用（Firefox 151+）。沒有就 `HTMLVideoElement.requestPictureInPicture()`。 |
| offscreen document | 不需要。截圖、錄影、圖像融合都在分頁或擴充頁。 |
| `declarativeNetRequest` | 規則不可考，不移植。 |
| `storage.session` | 有就用，失敗就退回 `storage.local`。 |
| `commands` | 有。Android 上系統捷徑可能很少，頁面內快捷鍵仍可設。 |

## 還沒能在真的動畫瘋上核對的事

測試機打 `https://ani.gamer.com.tw/` 會進 Cloudflare「請完成下列動作以繼續瀏覽」，沒有登入、沒有 VIP、也沒有播到播放器。所以下面這些是用**模擬 DOM 和純函式**驗證，不是在你的帳號上點過：

- 真正的分級框、VAST 廣告、VIP 試看、登入牆長什麼樣子
- `danmuGet.php` 現在的 JSON 欄位（程式接受陣列、物件、以及 `text`／`msg`／`content` 與 `time`／`userid`）
- 首頁週期表的 HTML 是否仍有 `sn=` 連結（沒有的話檢查會回「讀不到」，不會亂通知）
- 畫布被跨網域影片污染時，截圖與錄影只能提示
- Facebook 留言外掛的暗色是否蓋得完整

## 測試結果

2026-12-05，在這台環境：

| 項目 | 結果 |
| --- | --- |
| `web-ext lint` | **0 errors、0 notices、0 warnings** |
| `node --test tests/*.test.js` | **14 項通過**（遷移、分級最多兩次、關掉就不會接續下一集、廣告中不跳片頭、關鍵字含「空降」、快捷鍵衝突、彈幕密度、訂閱第一次不通知、同步配額、QR 可被 jsQR 解回網址、GIF 檔頭） |
| Playwright Firefox（159）開模擬播放頁，載入真正的 `main.js` | 通過：分級鈕的 `onclick` 被 `click()` 點到、不點不同意、跳過廣告只點一次、控制列按鈕、沒有浮動面板、彈幕右鍵選單、播完導向 `sn=2`、彈出視窗出現「允許動畫瘋網站」 |
| Pillow 讀自製 GIF | 2 幀、16×16，格式 GIF |
| 官方 Firefox **161.0.1** `install_addon` | 成功，ID `anigamer-plus@tinyyana.github.io`。WebDriver 不允許再開 `moz-extension://` 或 `about:addons`，所以彈出視窗改在 Playwright 裡開擴充頁檔案驗證 |
| 模擬播放頁 `tests/firefox-harness.mjs` | 只測腳本邏輯，不算真實網站行為 |

2026-12-06，有畫面的 Firefox 161 打開真實網站（已通過 Cloudflare）：

`https://ani.gamer.com.tw/animeVideo.php?sn=52629`（學生會也有洞！第 8 集）。播放器顯示「本節目因授權因素無法在您的所在區域播放」，所以畫面上飛過的彈幕、年齡分級、廣告略過、截圖與子母畫面沒有可操作的影片，這些是未驗證。

| 真實頁面 | 結果 |
| --- | --- |
| 淺色、擴充功能開著 | 頁首、頁面底、彈幕列表、集數按鈕是網站原色。當時只多了右下角「動畫瘋·Plus」。截圖 `docs/verify/light-on-final.png` |
| 淺色、擴充功能卸下後同一畫面 | 按鈕消失。截圖 `docs/verify/light-off-final.png` |
| 深色 | 打開網站自己的 `data-theme=dark`。列表懸停列底是深灰、字是淺色；評分人數是淺色、分數軌道是深色。第 8 集按鈕仍是青色。截圖 `docs/verify/dark-on-top.png`、`docs/verify/dark-on-info.png` |
| 用滑鼠從第 8 集點到第 7 集 | 標題變成［7］，上架日變成 2026/11/15，網址 `sn=52628`，擴充功能按鈕還在，播放器節點還在。截圖 `docs/verify/light-ep7.png` |
| 畫面上飛過的彈幕顏色 | 未驗證。區域限制下沒有彈幕飛過；列表文字在淺色開／關之間沒有被改色 |

2026-12-09，有畫面的 Firefox 159 再開 `animeVideo.php?sn=52629`。Cloudflare 停在「請完成下列動作以繼續瀏覽」，勾選驗證後又回到同一頁，沒有進到播放器。控制列與年齡分級框都沒看到，這兩項未驗證。播放器腳本 `anime_player.js`（2026-11-25）裡 `#adult` 的 `onclick`，以及 `agreeAgeGate()` 呼叫的 `click()`，已對過。同一支 Firefox 載入這份擴充功能後，工具列彈出頁與設定頁是淺色，截圖 `docs/verify/popup-light.png`、`docs/verify/options-light.png`。

## 開發

```bash
npm test
npm run lint
npm run build
node tests/firefox-harness.mjs
FIREFOX_BIN=/path/to/firefox python3 tests/firefox_extension.py
```

`tests/`、`docs/` 與 `node_modules/` 不會被打進 xpi。建置檔放在 `dist/`，不提交。
