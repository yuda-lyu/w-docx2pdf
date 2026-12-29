# w-docx2pdf 規則帳本(藍圖)

本檔為索引與測試通則;各類規則在分冊(2026-12-29 依類型拆出,節號與條號不變).

| 檔 | 內容 | 條號或節 |
|---|---|---|
| `rulebook_bin.md` | 外部執行檔之存放、下載、校驗與離線 | R-BIN-01～09(第 1 節) |
| `rulebook_word.md` | Word 實例須自行建立、只結束自己者 | R-WORD-01～07(第 2 節) |
| `rulebook_convert.md` | 轉檔成敗之判定、LibreOffice 設定檔、暫存清除、寫出 | R-CONVERT(第 3 節) |
| `rulebook_input.md` | 入口檢測 | R-INPUT(第 5 節) |
| 本檔 | 測試補充、改動範圍與須跑之測試檔 | 第 4、6 節 |

## 4. 測試補充

- 〈Word instance isolation〉須在**無其他 WINWORD** 時執行(有則整組略過並印原因:修前之轉檔器會借用並結束之,且④無法確定連上本行程之實例);略過或初始化前失敗時 `after` 不結束任何 WINWORD.放於 `WDocx2pdf.test.mjs` 同檔(mocha `--parallel` 下不同檔會同時用 Word).
- 該組以 `test/tools/binEnv.mjs` 之 `setBinEnv(tag)` 取得 `cv.exe`(`bin/` 實檔放入 `test/_tmp/<tag>/mirror/`,設 `W_BIN_*`,不連外網);暫存 docx 與輸出放 `test/_tmp/WDocx2pdf-word/`,測完由 `after` 刪除.
- 〈WDocx2pdf when cv.exe fails internally〉(真 Word 5 案,R-CONVERT-RESULT/TEMP)同樣須在**無其他 WINWORD** 時執行(有則整組略過並印出原因);開檔失敗案先起可見視窗看門狗(`startVisibleWordWatch`),`after` 同〈Word instance isolation〉收尾(只結束本組新出現之自動化 Word,並一律清除指向 repo 內檔案之 Word 停用項目後記錄).暫存與輸出放 `test/_tmp/WDocx2pdf-fail/`,測完由 `after` 刪除;模擬「他次呼叫之暫存檔」的 decoy 檔由 `afterEach` 移除,免前案失敗連帶影響後案.不需 Word 之清除測試與判定函數測試為 `test/unit-WDocx2pdfTemp.test.mjs`、`test/unit-judgeConvertOutput.test.mjs`(可與他檔並行);假啟動檔不可用 `cmd.exe`(其對未知引數進入互動模式等 stdin 而懸置,逾時後孤兒行程使 mocha 不結束),失敗用 `process.execPath`(對 `--headless` 以離開碼 9 結束).
- 收尾以 `killNewAutomationWords` 只結束本組新出現之自動化 Word;以 `clearDisabledItems` 清除指向 repo 內檔案之 Word 停用項目(before 於略過判定之後一次;after 只在有強制結束時)——強制結束開著文件之 Word 後,Word 將該文件列入 `HKCU\Software\Microsoft\Office\16.0\Word\Resiliency\DisabledItems`,之後開該檔即跳出可見訊息框(範本實測).測試是否可自動刪除使用者登錄中指向 repo 之停用項目,沿範本待主控裁示.
- 可見視窗看門狗之判準見 R-WORD-07:首次見到只記 `VISIBLE`,連續可見逾 5 秒才 `STUCK` 並結束自動化實例;**不得改回「見到即結束」**(誤殺閃現之訊息框,④約 25～35% 隨機失敗之根因).各案之失敗斷言須帶看門狗行(`whyFailed`),使紅燈可歸因於「被看門狗結束」或「轉檔本身失敗」.
- 〈Word instance isolation〉④含 Word 自身之訊息框閃現(附加範本取不到時),此為預期行為,不是缺陷;驗收時於失敗訊息之 `watch:` 欄看到 `VISIBLE …NUIDialog` 而無 `STUCK`/`KILLED` 者屬閃現.

- **R-DOC-01 文件範例須可原樣執行**(2026-12-29):README 之程式碼區塊、`src/` 各檔之 `@example`、`g.mjs` 由 `test/unit-docExamples.test.mjs` 取出全文,各以一個 node 行程執行並比對印出之結果;轉檔以 `test/tools/fakeCvHook.mjs` 換成替身,`w-docx2pdf` 指向 `src/`(不測 `dist/`).增減範例時同改該檔之 `expects`.盤點:`git grep -c "@example" -- src`(現 3 檔各 1).
- 替身轉檔器(`test/tools/fakeSoffice.mjs`)要求專屬設定檔:沒有 `-env:UserInstallation` 或該資料夾已存在即以非 0 離開碼結束,故任何成功路徑之案皆同時驗到 R-CONVERT-PROFILE-01.「暫存檔短暫被占用」以改寫 `fs.unlinkSync` 製造(次數確定),「一直被占用」以他行程實際占住(旗標檔同步,不靠延時).

## 6. 改動範圍 → 測試檔

| 改動 | 須跑 |
|---|---|
| `src/chkInput.mjs`、`src/WDocx2pdf.mjs`、`src/judgeConvertOutput.mjs`、`test/tools/` | 全套 `npm test`(含真 Word;約 1～2 分,經測試鎖) |
| `README.md`(範例、〈入口檢測之訊息〉)、`src/` 各檔之 `@example`、`g.mjs` | `test/unit-docExamples.test.mjs`、`test/unit-WDocx2pdfInput.test.mjs` |
| `src/ensureBins.mjs`、`bin/manifest.json` | `test/unit-ensureBins.test.mjs`、`test/unit-binManifest.test.mjs`、`test/WDocx2pdf.test.mjs` |

不需 Word 者:`test/unit-WDocx2pdfInput.test.mjs`、`test/unit-WDocx2pdfTemp.test.mjs`(兩者以 `test/tools/fakeSoffice.mjs` 用 Windows 內建 C# 編譯器產生替身 `soffice.exe`)、`test/unit-judgeConvertOutput.test.mjs`、`test/unit-docExamples.test.mjs`.
