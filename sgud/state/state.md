# w-docx2pdf 現況

(只記現況,不寫過程;過程見 `sgud/exp/experience.md`.最後更新:2027-01-01)

## 功能

| 功能 | 狀態 | 規則帳本 | 測試 |
|---|---|---|---|
| `WDocx2pdf(fpIn, fpOut, opt)`:`mode='MicrosoftOffice'` 經 `cv.exe`(Word)轉檔 | 可用;`cv.exe` 經 `ensureBins({ names: 'cv.exe' })` 取得 | R-BIN-03 | `test/WDocx2pdf.test.mjs`(需 Windows＋Word,以本地鏡像供檔) |
| **轉檔失敗之回報與暫存清除**:`cv.exe` 成功印 `success` 而離開碼 0,失敗印單行 `error: <原因>` 而離開碼 1(晚於 1.0.103;輸出皆 utf-8,不印輸入參數);`src/judgeConvertOutput.mjs` 為判定之單一擁有者,失敗 reject `[E_CONVERT_FAILED] 原因`(原因為 Word 之診斷,不回顯路徑),判成功後另驗輸出暫存檔存在且大小 > 0(兩模式共用);各種 reject 皆為字串;套件不自行輸出至主控台;所有返回路徑(含逾時)皆於 `finally` 清除本次之暫存項目,Office 模式之輸出暫存放於本次專屬之資料夾 | 已完成 | R-CONVERT-RESULT-01～06、R-CONVERT-TEMP-01～02 | `test/unit-judgeConvertOutput.test.mjs`(純函數)、`test/unit-WDocx2pdfCv.test.mjs`(替身 `cv.exe` 與 `soffice.exe`)、`test/unit-WDocx2pdfTemp.test.mjs`、`test/WDocx2pdf.test.mjs`〈when cv.exe fails internally〉(真 Word) |
| **時限 `opt.timeout`**(晚於 1.0.103):預設 1800000 毫秒,0 為不限時,兩種模式皆適用.Office 模式由 `cv.exe` 自行到時並結束所起之 Word(只結束能確認為自己所起且沒有他人文件者),JS 端之時限(加 60000)只作後備;LibreOffice 模式由 `execProcess` 結束整個程序樹 | 已完成;LibreOffice 模式只以替身驗過 | R-INPUT-07、R-WORD-08～11、R-CONVERT-RESULT-05 | `test/unit-wordGuard.test.mjs`、`test/unit-cv.test.mjs`、`test/unit-WDocx2pdfCv.test.mjs`、`test/WDocx2pdf.test.mjs`⑤～⑧ |
| **入口檢測與寫出**(1.0.85 起;每一段名稱、分享根、遠端具名管道、`fdTemp` 名稱之檢查為晚於 1.0.102):全部參數檢測先於任何副作用(`src/chkInput.mjs`);`fpOut` 與 `fpIn` 同一檔即拒(原會刪掉原 docx):路徑字串層含大小寫、分隔字元、`\\?\` 寫法,`fpOut` 已存在者另比檔案身分,別名(UNC 管理分享、8.3 短名、junction、硬連結)亦拒;`fpOut` 之形式與每一段名稱由 `chkPath`(`file`、`winName`)判定,裝置命名空間寫法拒收;`fdTemp`(名稱規則同)、`fpExeLibreOffice`(可為指向檔案之連結)給了而無效即拒;路徑於呼叫當下固定;建暫存夾、複製、寫出之失敗回字串 `<固定訊息> (code <錯誤碼>)`(沒有錯誤碼者附原因;1.0.103 以前為 `Error` 物件);寫出改 `fsCopyFileSafe`(原子取代);`judgeConvertOutput` 改用 `sep`;錯誤訊息不回顯傳入值.全部字樣見 README〈入口檢測之訊息〉(由測試逐一比對),破壞性變更見〈Breaking changes〉.成功時回傳與輸出內容不變 | 已完成 | R-INPUT-01～07、R-CONVERT-WRITE-01～02 | `test/unit-WDocx2pdfInput.test.mjs`(不需 Word,替身轉檔器 `test/tools/fakeSoffice.mjs`)、`test/WDocx2pdf.test.mjs`〈read-only fpOut〉(真 Word) |
| 轉檔器 `cv.exe` 之 Word 取得與收尾:`DispatchEx` 每次另起實例、輸入唯讀開啟、只結束自己之實例(實例內有他人文件時不 Quit 亦不結束);文件關不掉、Quit 拋錯或讀不到文件者,由轉檔器確認 Word 結束,至多約 30 秒;開檔拋錯而文件其實已開啟者亦關閉(晚於 1.0.104);晚於 1.0.103 另有:一律停用巨集、不列入最近使用清單、另存衝突有界重試、以 `os._exit` 結束、到時結束 Word 後清掉輸出夾內之 `mso<16 進位>.tmp`,與登錄 `Word\Resiliency` 之 `StartupItems`、`DisabledItems`、`DocumentRecovery` 內本次所造成之項、輸入路徑過長時之明確訊息.共通部分為 `srcPython/wordGuard.py`(四個以 COM 驅動 Word 之轉檔器位元相同,不得只於本套件改寫) | 完成;`bin/cv.exe` 與清單已換新(見下) | R-WORD-01～16 | `test/WDocx2pdf.test.mjs`〈Word instance isolation〉13 案、`test/unit-cv.test.mjs`、`test/unit-wordGuard.test.mjs` |
| `WDocx2pdf`:`mode='LibreOffice'`:每次呼叫用專屬之使用者設定檔資料夾(晚於 1.0.102),結束後清除 | 可用;本機未裝 LibreOffice,以替身啟動檔測本套件之流程,**未於真機驗證** | R-CONVERT-PROFILE-01 | `test/unit-WDocx2pdfTemp.test.mjs`、`test/unit-WDocx2pdfInput.test.mjs` |
| 文件範例(README、JSDoc、`g.mjs`)可原樣執行 | 完成 | R-DOC-01 | `test/unit-docExamples.test.mjs` |
| 外部執行檔 `cv.exe`:釘選模式,清單 `bin/manifest.json`(`sha256`、`size` 為現行 `bin/cv.exe`;`commit` 為含該檔之提交),首次使用才下載,快取 `bin-cache/`,支援 `W_BIN_CACHE`／`W_BIN_MIRROR`／`W_BIN_OFFLINE` | 完成 | R-BIN-01～09 | `test/unit-binManifest.test.mjs`(T1、T2)、`test/unit-ensureBins.test.mjs`(T3～T7);T8 不適用 |
| `ensureBins()` 匯出:`w-docx2pdf/src/ensureBins.mjs`、`WDocx2pdf.ensureBins` | 完成 | R-BIN-05 | `test/unit-ensureBins.test.mjs` |
| `autoDownloadFiles()`(舊公開子路徑) | 保留為相容轉接,回傳 `{ fpExe }` | R-BIN-06 | `test/unit-ensureBins.test.mjs` |

## 執行檔換版

- 現行 `bin/cv.exe`(2027-01-01 重建;Python 3.14.3、PyInstaller 6.22.3、pywin32 312):sha256 `7909f568ebcd0e7155b54ffe68397f0b34379c092e7074c3288022ecadca93de`,9743960 位元組.
- `bin/manifest.json` 之 `commit` 為含現行 `bin/cv.exe` 之提交,自 GitHub 取得之內容與清單相符.換版次序:先提交並推出執行檔,再以 `toolg/genBinManifest.mjs` 重產清單,重跑全套後發布.
- `src/cv.exe` 固定為 1.0.103 之執行檔(sha256 `e7542543890f423a6e23baaa25372328a8ae8334ad0f01dc4a531de4e6d827bd`,9517102 位元組),供舊版下載,不再與 `bin/cv.exe` 相同(R-BIN-07).

## 已知缺口與待辦

- JS 端後備時限結束轉檔器時,系統暫存夾內留下一個 `_MEI*`(README〈已知限制〉);`execProcess` 之 `useTmpFolder` 不採用(2027-01-01 裁定),因 Word 繼承轉檔器之 `TEMP`,其自身之暫存檔會落入該專用夾並隨之被刪(w-html2docx 回饋 #32).
- **待辦:LibreOffice 真機驗證**——專屬設定檔(`-env:UserInstallation`)之首次建立耗時、結束後能否於重試時限內刪除、已開啟 LibreOffice 時之行為,皆只以替身驗過.
- `getFileId` 維持自寫,不改用 wsemi 之 `fsIsSameFile`(2026-12-31 裁定,同 w-docx-split):後者對「無法判定」只有一個回傳值,而本套件對「檔案系統不提供檔案識別碼」放行、對「狀態讀不到」拒收.
- `cv.exe` 被外部強制結束,或 `cv.exe` 逾後備時限而由 JS 端結束時,所起之 Word 會留在背景;呼叫端之 node 行程被強制結束時 `cv.exe` 仍依其時限結束 Word,但 `fdTemp` 內之暫存項目留下(README〈逾時〉).
- `fpOut`≠`fpIn` 之判定:路徑字串(`fpOut` 不存在者)＋檔案身分(`fpOut` 已存在者,跟隨連結之 `dev:ino`,已防 UNC 管理分享、8.3 短名、junction、硬連結);限制見 R-INPUT-02.
- `fpOut` 檔名超過約 225 字元者,入口不擋而於寫出時失敗;Office 模式之 `fdTemp` 絕對路徑至多 223 字元(R-CONVERT-TEMP-02),入口不擋而由轉檔器回報(輸出路徑過長者「字串超過 255 個字元」,輸入路徑亦過長者 `Word returned no document and no reason, …`);唯讀或被開著之 `fpOut` 回報失敗而不覆蓋(R-CONVERT-WRITE、R-INPUT-03 已知限制;回饋 #9、#19).
- 真 Word 隔離案④(`WDocx2pdf Word instance isolation`〈④本行程之Word被他行程(舊寫法Dispatch)連上並開文件時〉)之間歇失敗(`0x800706BE`、`Open.SaveAs`、`OPENFAIL`)**已於 2026-12-07 解除**(排程第 955 項,R-WORD-07):根因為測試之可見視窗看門狗「見到即結束實例」,誤殺 Word 閃現後自行消失之訊息框所在實例;產品(`src/`、`cv.exe`)無缺陷.看門狗改為連續可見逾 5 秒才判卡住並結束,`assertNoVisible` 只認主視窗與卡住之視窗.限制:閃現後自行消失之訊息框不被判定(刻意).兄弟套件(w-docx-split、w-docx2html)共用同一支「見到即結束」之看門狗而④無閃現觸發,現穩定,屬潛在風險,已列建議(回饋 #17).
- 下游盤查之 DP9～DP11 不改(DP6 `console.log` 已移除,R-CONVERT-RESULT-06).
- 取不到 `cv.exe` 時 `WDocx2pdf()` reject 字串 `[code] message`(2026-11-11 主控裁示統一,同 w-docx-split、w-html2docx、w-docx2html;舊版為 Error 物件).
- LibreOffice 模式本機未裝,其失敗路徑之暫存清除與時限以替身驗證(非真 LibreOffice);其 `execProcess` 未加 `codeCmd: 'auto'`.
- 登錄 `Word\Resiliency\DocumentRecovery`:`cv.exe` 自行到時結束 Word 者已一併清除本次所造成者(R-WORD-11;回饋 #35);`cv.exe` 自己被外部強制結束者,沒有機會清除.
- 任一 Word 啟動時會接手 `DocumentRecovery` 內行程已不在之項,隱藏之自動化實例隨即將其移除(Word 自身之行為,以沒有自動復原檔之項目實測).故使用者之 Word 曾異常結束而尚未重開時,其間若有轉檔,那些項目會先被移除;有自動復原檔(`*.asd`)者是否亦然未驗.
- 到時結束後未見自動復原檔:6 種時點與 2 種「他行程之 Word 亦在」之情境,`%APPDATA%\Microsoft\Word` 皆沒有新增 `*.asd`(每次開檔至結束約數秒,短於 Word 預設之自動儲存間隔 10 分鐘).時限設得較長而 Word 已自動儲存過者未驗;若有留下,本套件不刪除.
- `srcPython/ztmp.docx` 為 `run.bat` 之輸入,`ztmp.pdf` 為其產物,兩者保留(2026-12-31 裁示).
- 發布時須確認:`npm pack --dry-run` 只含 `bin/manifest.json`、`dist/` 已重建.
- Word 實例隔離之已知限制:盤點與 Quit 之間他人仍可連入;他人取用本行程已開之同一文件物件時本行程之 Close 仍會關掉它;不含資料夾批次轉檔(R-WORD-06).

## 最近一次驗證

- **2027-01-01(晚於 1.0.104;轉檔失敗後不再留下 Word,重建 `bin/cv.exe`)**:`npm test` 為 191 passing、1 pending、0 failing(略過者為檔案符號連結之案,本機無建立權限).重建前後之 `cv.exe` 對拍,pdf 去除時間與檔案識別碼後逐位元相同,耗時沒有變慢.
- **dp2039c(2026-12-31,接續 dp2039b;共通檔一併清除 `DocumentRecovery`、重建 `bin/cv.exe`)**
  - 全套 `npm test`(經測試鎖,含真 Word 之案):165 passing／0 failing／1 pending(同下).
  - 共通檔逐項改回 15 式,皆轉紅.改前之程式跑新案:`unit-wordGuard` 新增之 6 案、真 Word 之⑤⑧ 紅(⑥ 為開檔期間到時,本來就沒有這類項目,改前亦綠).
  - 重建前後之 `cv.exe` 對拍 8 份樣本(同下):pdf 去除時間與檔案識別碼後逐位元相同.
- **dp2039b(2026-12-31,接續 dp2039;共通檔兩項、刪舊檔、重建 `bin/cv.exe`)**
  - 全套 `npm test`(經測試鎖,含真 Word 之案):159 passing／0 failing／1 pending(同下).
  - 共通檔逐項改回 18 式,17 式轉紅,其餘 1 式等價(結束後不再核對是否仍使用中:仍使用中者本來就刪不掉).
  - 直接執行轉檔器於匯出 pdf 期間到時:改前輸出夾留下 `mso*.tmp`,改後全空(真 Word).
  - 重建前後之 `cv.exe` 對拍 8 份樣本(一般、連結圖、格線、浮動圖、裝訂邊、兩段、鎖定內容、字型):pdf 去除時間與檔案識別碼後逐位元相同.
  - `fdTemp` 長度(當時所建之 `bin/cv.exe`):223 成功,224 為 Word 之「找不到您的檔案」,225 以上為新訊息,皆無殘留.
- **dp2039(2026-12-31,基準 1.0.103;以當時所建之 `cv.exe` 執行,其後只改共通檔)**
  - 全套 `npm test`(經測試鎖,含真 Word 之案):155 passing／0 failing／1 pending(pending 為檔案符號連結案,本機沒有建立權限).
  - 新舊 `cv.exe` 對拍 8 份樣本(段落、清單、表格、圖片、頁首頁尾、目錄與連結、分節、混排):逐頁像素差 0,頁數、文字、書籤與連結數、檔案大小皆同.
  - 新 `cv.exe` 連續轉檔 30 次:未結束 0、失敗 0(2.1～6.2 秒);三個行程同時轉檔、共用同一 `fdTemp` 與輸出夾,各 5 輪:15 份皆成功,無殘留.
  - `fdTemp` 與 `fpOut` 含擴充漢字、各國文字、組合字元、表情符號、特殊空白、私用區:16 類皆成功(真 Word).
  - 機械變異(`src/` 之改動行):189 項,被殺 187(其中 3 項為補案後),其餘 2 項等價(LibreOffice 模式之時限 0 送 0 或 `null`,`execProcess` 皆為不限時);`cv.py` 逐項改回 35 式,34 式轉紅(未轉紅者為 `gc.collect()`,假物件觀察不到).
  - LibreOffice 模式只以替身驗過.
