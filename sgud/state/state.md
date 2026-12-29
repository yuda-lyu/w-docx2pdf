# w-docx2pdf 現況

(只記現況,不寫過程;過程見 `sgud/exp/experience.md`.最後更新:2026-12-29)

## 功能

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| `WDocx2pdf(fpIn, fpOut, opt)`:`mode='MicrosoftOffice'` 經 `cv.exe`(Word)轉檔 | 可用;`cv.exe` 經 `ensureBins({ names: 'cv.exe' })` 取得 | R-BIN-03 | `test/WDocx2pdf.test.mjs`(需 Windows＋Word,以本地鏡像供檔) |
| **轉檔失敗之回報與暫存清除**(排程第 410 項,2026-11-11):`cv.exe` 不論成敗離開碼皆 0,`WDocx2pdf()` 依其輸出判定(`src/judgeConvertOutput.mjs`:`error:` 行或 `cv.py` 之錯誤字典行任一為失敗、須有整行 `success` 才成功),判成功後另驗輸出暫存檔存在且大小 > 0(兩模式共用);失敗 reject `[E_CONVERT_FAILED] 原因`(原因為 Word 之診斷,不回顯路徑;輸出以 `codeCmd: 'auto'` 解碼);所有返回路徑(成功、取不到 `cv.exe`、各 reject)皆於 `finally` 清除本次之 `fdTemp` 內輸入複本、輸出暫存與 LibreOffice 設定檔資料夾(被占用者有上限重試,仍刪不掉者留下而不改變結果),不刪 `fdTemp` 資料夾、不動他次暫存檔.成功時 resolve `'ok'` 與輸出內容不變;對外行為變化(固定字串 `can not convert` 不再出現)見 README〈Breaking changes〉.exe 未重建 | 已完成 | R-CONVERT-RESULT-01～04、R-CONVERT-TEMP-01 | `test/unit-judgeConvertOutput.test.mjs`(純函數)、`test/unit-WDocx2pdfTemp.test.mjs`(不需 Word 之清除)、`test/WDocx2pdf.test.mjs`〈when cv.exe fails internally〉(真 Word 5 案) |
| **入口檢測與寫出**(1.0.85 起;每一段名稱、分享根、遠端具名管道、`fdTemp` 名稱之檢查為晚於 1.0.102):全部參數檢測先於任何副作用(`src/chkInput.mjs`);`fpOut` 與 `fpIn` 同一檔即拒(原會刪掉原 docx):路徑字串層含大小寫、分隔字元、`\\?\` 寫法,`fpOut` 已存在者另比檔案身分,別名(UNC 管理分享、8.3 短名、junction、硬連結)亦拒;`fpOut` 之形式與每一段名稱由 `chkPath`(`file`、`winName`)判定,裝置命名空間寫法拒收;`fdTemp`(名稱規則同)、`fpExeLibreOffice`(可為指向檔案之連結)給了而無效即拒;路徑於呼叫當下固定;建暫存夾、複製、寫出之失敗回固定訊息之 `Error`(沒有錯誤碼者附原因);寫出改 `fsCopyFileSafe`(原子取代);`judgeConvertOutput` 改用 `sep`;錯誤訊息不回顯傳入值.全部字樣見 README〈入口檢測之訊息〉(由測試逐一比對),破壞性變更見〈Breaking changes〉.成功時回傳與輸出內容不變 | 已完成 | R-INPUT-01～06、R-CONVERT-WRITE-01～02 | `test/unit-WDocx2pdfInput.test.mjs`(不需 Word,替身轉檔器 `test/tools/fakeSoffice.mjs`)、`test/WDocx2pdf.test.mjs`〈read-only fpOut〉(真 Word) |
| 轉檔器 `cv.exe` 之 Word 取得與收尾:`DispatchEx` 每次另起實例、輸入唯讀開啟、只結束自己之實例(實例內有他人文件或無法判定時不 Quit),不再依賴第三方 `docx2pdf` | 完成;原始碼、`bin/cv.exe`、`src/cv.exe`、清單 `bin/manifest.json` 皆已換新(見下) | R-WORD-01～07 | `test/WDocx2pdf.test.mjs`〈Word instance isolation〉6 案(①③②交錯②同時②同檔④) |
| `WDocx2pdf`:`mode='LibreOffice'`:每次呼叫用專屬之使用者設定檔資料夾(晚於 1.0.102),結束後清除 | 可用;本機未裝 LibreOffice,以替身啟動檔測本套件之流程,**未於真機驗證** | R-CONVERT-PROFILE-01 | `test/unit-WDocx2pdfTemp.test.mjs`、`test/unit-WDocx2pdfInput.test.mjs` |
| 文件範例(README、JSDoc、`g.mjs`)可原樣執行 | 完成 | R-DOC-01 | `test/unit-docExamples.test.mjs` |
| 外部執行檔 `cv.exe`:釘選模式,清單 `bin/manifest.json`(釘選提交 `ba266e1d88ddf4ba2652c5a5ba3e7a68e6353525`,sha256／大小為新 `cv.exe`),首次使用才下載,快取 `bin-cache/`,支援 `W_BIN_CACHE`／`W_BIN_MIRROR`／`W_BIN_OFFLINE` | 完成 | R-BIN-01～09 | `test/unit-binManifest.test.mjs`(T1、T2)、`test/unit-ensureBins.test.mjs`(T3～T7);T8 不適用 |
| `ensureBins()` 匯出:`w-docx2pdf/src/ensureBins.mjs`、`WDocx2pdf.ensureBins` | 完成 | R-BIN-05 | `test/unit-ensureBins.test.mjs` |
| `autoDownloadFiles()`(舊公開子路徑) | 保留為相容轉接,回傳 `{ fpExe }` | R-BIN-06 | `test/unit-ensureBins.test.mjs` |

## 執行檔換版(兩段皆已完成)

- 第一段(排程第 408 項,2026-11-11):`srcPython/cv.py` 改自寫 Word COM,重建 `bin/cv.exe` 並同步 `src/cv.exe`(兩者位元相同).新 `cv.exe`:sha256 `e7542543890f423a6e23baaa25372328a8ae8334ad0f01dc4a531de4e6d827bd`,9517102 位元組(前版 `cd1d36ac…`/12601507).
- 第二段(主控提交 `e7e65e0`):`bin/manifest.json` 已依新提交 `ba266e1d…` 重產(`commit`、`sha256`、`size`);排程第 410 項實測全套含 `unit-binManifest`、`unit-ensureBins` 皆綠.
- **`cv.exe` 之成敗信號形態**(排程第 410 項實測,本輪不重建 exe):轉檔例外時輸出為「參數回顯行＋錯誤字典單行＋`success`」(無 `error:`),外層失敗才印 `error:`;`WDocx2pdf.mjs` 已依此判定(R-CONVERT-RESULT-02).下次重建 exe 時宜讓 `cv()` 失敗拋出(回饋 #5),判定函數相容.

## 已知缺口與待辦

- **待辦:LibreOffice 真機驗證**——專屬設定檔(`-env:UserInstallation`)之首次建立耗時、結束後能否於重試時限內刪除、已開啟 LibreOffice 時之行為,皆只以替身驗過.
- **待辦:`cv.exe` 之輸出改為 UTF-8**(主控排程第 1792 項,四套件一起改)——現況:`fdTemp` 之絕對路徑含系統字碼頁無法表示之字元時 Word 未啟動即失敗;部分語系之 Word 診斷無法還原.兩者已載於 README.改後須同改 `test/WDocx2pdf.test.mjs`〈characters outside the system code page〉與 README〈已知限制〉.
- **待辦:`getFileId` 改用 wsemi 之 `fsIsSameFile`**(已公開;待主控安排,同 w-docx-split).
- 沒有時限:轉檔程式不結束時 `WDocx2pdf()` 不落定(強制終止會留下 Word 實例;主控另立項).
- `fpOut`≠`fpIn` 之判定:路徑字串(`fpOut` 不存在者)＋檔案身分(`fpOut` 已存在者,跟隨連結之 `dev:ino`,已防 UNC 管理分享、8.3 短名、junction、硬連結);限制見 R-INPUT-02.
- `fpOut` 檔名超過約 225 字元、或上層資料夾名稱含 `<>:"|?*` 者,入口不擋而於寫出時失敗;唯讀或被開著之 `fpOut` 回報失敗而不覆蓋(R-CONVERT-WRITE、R-INPUT-03 已知限制;回饋 #9、#19).
- 真 Word 隔離案④(`WDocx2pdf Word instance isolation`〈④本行程之Word被他行程(舊寫法Dispatch)連上並開文件時〉)之間歇失敗(`0x800706BE`、`Open.SaveAs`、`OPENFAIL`)**已於 2026-12-07 解除**(排程第 955 項,R-WORD-07):根因為測試之可見視窗看門狗「見到即結束實例」,誤殺 Word 閃現後自行消失之訊息框所在實例;產品(`src/`、`cv.exe`)無缺陷.看門狗改為連續可見逾 5 秒才判卡住並結束,`assertNoVisible` 只認主視窗與卡住之視窗.限制:閃現後自行消失之訊息框不被判定(刻意).兄弟套件(w-docx-split、w-docx2html)共用同一支「見到即結束」之看門狗而④無閃現觸發,現穩定,屬潛在風險,已列建議(回饋 #17).
- 下游盤查之 DP6(`console.log`)、DP9～DP11 不改.
- 取不到 `cv.exe` 時 `WDocx2pdf()` reject 字串 `[code] message`(2026-11-11 主控裁示統一,同 w-docx-split、w-html2docx、w-docx2html;舊版為 Error 物件).
- LibreOffice 模式本機未裝,其失敗路徑之暫存清除以假啟動檔驗證(非真 LibreOffice);其 `execProcess` 未加 `codeCmd: 'auto'`.
- `srcPython/test.py`(`from docx2pdf import convert`)為舊測試版腳本,本機未裝該套件即不可執行,未動.
- `src/cv.exe` 為舊版相容保留,至舊版淘汰後另案移除(R-BIN-07).
- 發布時須確認:`npm pack --dry-run` 只含 `bin/manifest.json`、`dist/` 已重建.
- Word 實例隔離之已知限制:盤點與 Quit 之間他人仍可連入;他人取用本行程已開之同一文件物件時本行程之 Close 仍會關掉它;不含資料夾批次轉檔(R-WORD-06).

## 最近一次驗證

- **dq1791(2026-12-29,基準 1.0.102)**
  - 全套 `npm test`(經測試鎖,含真 Word 12 案):116 passing／0 failing／1 pending(pending 為檔案符號連結案,本機沒有建立權限).
  - 有效輸入新舊對拍(替身轉檔器,兩種模式):112 筆之回傳值、輸出檔雜湊、檔案清單 0 不同.入口判定 129 列中 18 列由接受改為拒收,皆為刻意修正,見 README〈Breaking changes〉;正常名稱 0 不同.輸出判定 200,012 筆 0 不同.
  - 機械變異 83 式殺 80,存活 3 式皆為等價;逐項改回 16 項皆轉紅.
  - LibreOffice 模式只以替身驗過.
