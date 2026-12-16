# w-docx2pdf 現況

(只記現況,不寫過程;過程見 `sgud/exp/experience.md`.最後更新:2026-12-07)

## 功能

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| `WDocx2pdf(fpIn, fpOut, opt)`:`mode='MicrosoftOffice'` 經 `cv.exe`(Word)轉檔 | 可用;`cv.exe` 經 `ensureBins({ names: 'cv.exe' })` 取得 | R-BIN-03 | `test/WDocx2pdf.test.mjs`(需 Windows＋Word,以本地鏡像供檔) |
| **轉檔失敗之回報與暫存清除**(排程第 410 項,2026-11-11):`cv.exe` 不論成敗離開碼皆 0,`WDocx2pdf()` 依其輸出判定(`src/judgeConvertOutput.mjs`:`error:` 行或 `cv.py` 之錯誤字典行任一為失敗、須有整行 `success` 才成功),判成功後另驗輸出暫存檔存在且大小 > 0(兩模式共用);失敗 reject `[E_CONVERT_FAILED] 原因`(原因為 Word 之診斷,不回顯路徑;輸出以 `codeCmd: 'auto'` 解碼);所有返回路徑(成功、取不到 `cv.exe`、各 reject)皆於 `finally` 清除本次之 `fdTemp` 內輸入複本與輸出暫存,不刪 `fdTemp` 資料夾、不動他次暫存檔.成功時 resolve `'ok'` 與輸出內容不變;對外行為變化(固定字串 `can not convert` 不再出現)見 README〈轉檔失敗之回報〉.exe 未重建 | 已完成 | R-CONVERT-RESULT-01～04、R-CONVERT-TEMP-01 | `test/unit-judgeConvertOutput.test.mjs`(純函數)、`test/unit-WDocx2pdfTemp.test.mjs`(不需 Word 之清除)、`test/WDocx2pdf.test.mjs`〈when cv.exe fails internally〉(真 Word 4 案) |
| **入口檢測與寫出**(排程第 916 項,2026-12-06,版本仍 1.0.84、未發布):全部參數檢測先於任何副作用(`src/chkInput.mjs`);`fpOut` 與 `fpIn` 同一檔即拒(原會刪掉原 docx):路徑字串層含大小寫、分隔字元、`\\?\` 寫法,`fpOut` 已存在者另比檔案身分,別名(UNC 管理分享、8.3 短名、junction、硬連結)亦拒;裝置命名空間寫法拒收;`fdTemp`、`fpExeLibreOffice` 給了而無效即拒;路徑於呼叫當下固定;建暫存夾、複製、寫出之失敗回固定訊息之 `Error`;寫出改 `fsCopyFileSafe`(原子取代);`judgeConvertOutput` 改用 `sep`;錯誤訊息不回顯傳入值.破壞性變更見 README〈轉檔失敗之回報〉.成功時回傳與輸出內容不變 | 已完成 | R-INPUT-01～05、R-CONVERT-WRITE-01～02 | `test/unit-WDocx2pdfInput.test.mjs`(不需 Word,替身轉檔器 `test/tools/fakeSoffice.mjs`)、`test/WDocx2pdf.test.mjs`〈read-only fpOut〉(真 Word) |
| 轉檔器 `cv.exe` 之 Word 取得與收尾:`DispatchEx` 每次另起實例、輸入唯讀開啟、只結束自己之實例(實例內有他人文件或無法判定時不 Quit),不再依賴第三方 `docx2pdf` | 完成;原始碼、`bin/cv.exe`、`src/cv.exe`、清單 `bin/manifest.json` 皆已換新(見下) | R-WORD-01～07 | `test/WDocx2pdf.test.mjs`〈Word instance isolation〉6 案(①③②交錯②同時②同檔④) |
| `WDocx2pdf`:`mode='LibreOffice'` | 可用;本機未裝 LibreOffice,以替身啟動檔測本套件之流程(非真 LibreOffice) | — | `test/unit-WDocx2pdfTemp.test.mjs`、`test/unit-WDocx2pdfInput.test.mjs` |
| 外部執行檔 `cv.exe`:釘選模式,清單 `bin/manifest.json`(釘選提交 `ba266e1d88ddf4ba2652c5a5ba3e7a68e6353525`,sha256／大小為新 `cv.exe`),首次使用才下載,快取 `bin-cache/`,支援 `W_BIN_CACHE`／`W_BIN_MIRROR`／`W_BIN_OFFLINE` | 完成 | R-BIN-01～09 | `test/unit-binManifest.test.mjs`(T1、T2)、`test/unit-ensureBins.test.mjs`(T3～T7);T8 不適用 |
| `ensureBins()` 匯出:`w-docx2pdf/src/ensureBins.mjs`、`WDocx2pdf.ensureBins` | 完成 | R-BIN-05 | `test/unit-ensureBins.test.mjs`;UMD 於 tmp 建置驗證(未重建追蹤中之 `dist/`) |
| `autoDownloadFiles()`(舊公開子路徑) | 保留為相容轉接,回傳 `{ fpExe }` | R-BIN-06 | `test/unit-ensureBins.test.mjs` |

## 執行檔換版(兩段皆已完成)

- 第一段(排程第 408 項,2026-11-11):`srcPython/cv.py` 改自寫 Word COM,重建 `bin/cv.exe` 並同步 `src/cv.exe`(兩者位元相同).新 `cv.exe`:sha256 `e7542543890f423a6e23baaa25372328a8ae8334ad0f01dc4a531de4e6d827bd`,9517102 位元組(前版 `cd1d36ac…`/12601507).
- 第二段(主控提交 `e7e65e0`):`bin/manifest.json` 已依新提交 `ba266e1d…` 重產(`commit`、`sha256`、`size`);排程第 410 項實測全套含 `unit-binManifest`、`unit-ensureBins` 皆綠.
- **`cv.exe` 之成敗信號形態**(排程第 410 項實測,本輪不重建 exe):轉檔例外時輸出為「參數回顯行＋錯誤字典單行＋`success`」(無 `error:`),外層失敗才印 `error:`;`WDocx2pdf.mjs` 已依此判定(R-CONVERT-RESULT-02).下次重建 exe 時宜讓 `cv()` 失敗拋出(回饋 #5),判定函數相容.

## 已知缺口與待辦

- `fpOut`≠`fpIn` 之判定:路徑字串(`fpOut` 不存在者)＋檔案身分(`fpOut` 已存在者,跟隨連結之 `dev:ino`,已防 UNC 管理分享、8.3 短名、junction、硬連結);限制為 `fpOut` 不存在時無身分可比、檔案系統不提供 `ino` 時不判、檢查與寫出間之競爭(R-INPUT-02 已知限制;`getFileId` 自寫,待 wsemi 公開同一檔判定,回饋 #10).
- `fpOut` 檔名超過約 225 字元者寫出失敗;唯讀或被開著之 `fpOut` 回報失敗而不覆蓋(R-CONVERT-WRITE 已知限制;回饋 #9).
- 真 Word 隔離案④(`WDocx2pdf Word instance isolation`〈④本行程之Word被他行程(舊寫法Dispatch)連上並開文件時〉)之間歇失敗(`0x800706BE`、`Open.SaveAs`、`OPENFAIL`)**已於 2026-12-07 解除**(排程第 955 項,R-WORD-07):根因為測試之可見視窗看門狗「見到即結束實例」,誤殺 Word 閃現後自行消失之訊息框所在實例;產品(`src/`、`cv.exe`)無缺陷.看門狗改為連續可見逾 5 秒才判卡住並結束,`assertNoVisible` 只認主視窗與卡住之視窗.限制:閃現後自行消失之訊息框不被判定(刻意).兄弟套件(w-docx-split、w-docx2html)共用同一支「見到即結束」之看門狗而④無閃現觸發,現穩定,屬潛在風險,已列建議(回饋 #17).
- 下游盤查之 DP6(`console.log`)、DP9～DP11 不改;DP8(`fsIsFile` 之 `followLink`)待 wsemi 擴充(排程第 917 項).
- 同形套件 w-docx-split、w-docx2html 之入口檢測尚未對齊本套件(另輪辦理).
- 取不到 `cv.exe` 時 `WDocx2pdf()` reject 字串 `[code] message`(2026-11-11 主控裁示統一,同 w-docx-split、w-html2docx、w-docx2html;舊版為 Error 物件).
- LibreOffice 模式本機未裝,其失敗路徑之暫存清除以假啟動檔驗證(非真 LibreOffice);其 `execProcess` 未加 `codeCmd: 'auto'`.
- `srcPython/test.py`(`from docx2pdf import convert`)為舊測試版腳本,本機未裝該套件即不可執行,未動.
- 追蹤中之 `dist/`、`docs/` 尚為改造前建置(內含舊的下載邏輯),待發布流程重建.
- `src/cv.exe` 為舊版相容保留,至舊版淘汰後另案移除(R-BIN-07).
- 發布時須確認:`npm pack --dry-run` 只含 `bin/manifest.json`、`dist/` 已重建.
- Word 實例隔離之已知限制:盤點與 Quit 之間他人仍可連入;他人取用本行程已開之同一文件物件時本行程之 Close 仍會關掉它;不含資料夾批次轉檔(R-WORD-06).

## 最近一次驗證

- 2026-12-07(排程第 955 項,只改測試,`src/` 未動):案④單案連跑(經 Word 鎖)終版看門狗 40 回合 0 失敗(其中 30 回合為其後僅改註解與斷言訊息之前一版);放大閃現情境(夾具回有效範本,tmp 內實驗)原看門狗 4/20 失敗(皆 `VISIBLE NUIDialog`＋`KILLED`)、終版 0/20;全套 `npm test` 兩次皆 87 passing／1 pending／0 failing(pending 為檔案符號連結案,同改前基準);eslint 0;`src/` 未動故機械變異檢查不適用.兄弟套件 w-docx-split、w-docx2html 之④各連跑 20 回合 0 失敗(只讀).
- 2026-12-06(排程第 916 項續輪,`fpOut` 以檔案身分比對 `fpIn`):全套 `npm test`(經測試鎖,含真 Word)87 passing／1 pending／0 failing(前輪 81;新增 7 案:6 過、1 pending=檔案符號連結需權限);首次全套另見 1 紅,為既有不穩定之真 Word 隔離案④(HEAD 原碼、前輪版、現行皆約 25～35% 失敗率,見下〈已知缺口〉);修前紅(前輪版)29 案中 5 紅;變異 51 式殺 50,存活 1 式(`includeSelf`)為互為備援,於停用身分比對之配置被殺.
- 2026-12-06(排程第 916 項):全套 `npm test`(經測試鎖,含真 Word)81 passing／0 failing／0 pending(改前基準 59);新增 22 案(改前碼 16 紅、6 綠);變異 34 式全殺;L3:改前改後以真 Word 轉 2 份 docx(1 頁、3 頁)之 pdf 遮蔽建立時間與文件識別後逐位相同;UMD 於 tmp 建置冒煙通過(未重建追蹤中之 `dist/`).
- 2026-11-18(跟跑 wsemi 1.9.64,V20):離線缺檔(`E_OFFLINE_MISSING`)之訊息不再含 sha256、大小與路徑,測試改驗 `err.missing[]` 欄位(含有鏡像時之 `mirrorPath`),`WDocx2pdf()`(`mode='MicrosoftOffice'`)之字串改為只含檔名與「呼叫 `ensureBins()` 讀 `err.missing[]`」之固定說明,README〈外部執行檔〉已補放置位置之讀法;全套 `npm test` 59 passing／0 failing(修前 58 passing + 1 failing);包裝之 2 式變異(字串夾帶快取路徑、改回透傳)皆被 `unit-WDocx2pdfTemp` 之字串案殺.

- 2026-11-11(排程第 410 項):全套 `npm test`(經測試鎖)59 passing／0 failing(5 檔:`unit-binManifest`、`unit-ensureBins`、`unit-judgeConvertOutput`、`unit-WDocx2pdfTemp`、`WDocx2pdf`);新增 33 案(修前:不需 Word 之 4 案與真 Word 之 3 案紅,見 `sgud/exp/experience.md`);變異 24 式中 22 式被殺,存活 2 式皆為等價變異(`judgeConvertFile` 去 `isFile()`、複製置於 `try` 前).
- 現況(2026-12-15,wsemi 1.9.114;未發布): `src/ensureBins.mjs` 只把使用端之 `opt` 以 `callerOpt` 交給 wsemi `fsEnsureBins`,由 wsemi 一處檢測(非一般物件或不可讀即以 `E_ARG` 拒收,只取自有屬性、每鍵讀一次,不收 `pkgRoot`、`floatingManifestUrl`),本套件不自行解構.測試 `test/unit-ensureBinsOpt.test.mjs`(4 案).
- 2026-11-11(排程第 408 項):模擬夾(新 `cv.exe`＋清單改為其 sha256／大小)全套 26 passing／0 failing(isolation 6 案另重複 3 次皆綠);修前 exe 之 isolation 6 案全紅;L3:新舊 exe 轉 4 份 docx(`ztmp`、含表格圖片頁碼之 4 頁、3 頁、7 頁)之 PDF 頁數、頁尺寸、各頁文字、字型皆相同.repo 內 `npm test`(清單未重產)10 passing／11 failing(預期,見上).
