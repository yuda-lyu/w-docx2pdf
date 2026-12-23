# w-docx2pdf 規則帳本(藍圖)

## 1. 外部執行檔之存放、下載、校驗與離線(2026-10-28 導入)

- **正本規格**:主控之跨套件規格〈外部執行檔之存放下載校驗與離線〉(本節只摘要並指回,條號 S／M／D／O／E／T 皆依該規格;規格變動以其為準).
- **本套件類別**:主控帳本 G10 之 **B 類**(原自主幹 `src/cv.exe` 直連下載、無校驗)→ 改為**釘選模式**(`mode: "pinned"`).

### 1.1 規則

| 編號 | 規則 | 對應規格 | 落點 |
|---|---|---|---|
| R-BIN-01 | 外部執行檔僅 `cv.exe`(自有檔,`srcPython/cv.py` 之 PyInstaller 產物),存於 repo `bin/cv.exe`;npm 包只含 `bin/manifest.json`,不含任何執行檔 | S1、S2 | `.npmignore`:`/bin/*`、`!/bin/manifest.json`、`/bin-cache/`、`src/cv.exe` |
| R-BIN-02 | 清單 `bin/manifest.json` 由 `toolg/genBinManifest.mjs --commit <含 bin/ 實檔之 40 碼提交>` 產生,不手寫;釘選提交 `495f7eb9bff777dd400753ad494b75b975f0169e` | M1、M2、U1 | `toolg/genBinManifest.mjs`、`bin/manifest.json` |
| R-BIN-03 | 取得執行檔之唯一入口為 `src/ensureBins.mjs`(轉呼叫 wsemi `fsEnsureBins`,`pkgRoot` 固定為本套件根,不轉傳 `floatingManifestUrl`);本套件不得另寫下載、快取、鏡像、校驗 | E2 | `src/ensureBins.mjs`;使用處 `src/WDocx2pdf.mjs`(`ensureBins({ names: 'cv.exe' })`) |
| R-BIN-04 | 不在 `postinstall` 下載(首次使用時才取);`package.json` 無 `postinstall` | D1 | `package.json` scripts 僅 `test`、`deploy` |
| R-BIN-05 | 匯出 `ensureBins()`:子路徑 `w-docx2pdf/src/ensureBins.mjs`,及預設匯出之屬性 `WDocx2pdf.ensureBins`(預設匯出須仍為函數,UMD 之 `module.exports` 不變) | D1、E2③ | `src/WDocx2pdf.mjs` 檔尾 |
| R-BIN-06 | 舊公開子路徑 `w-docx2pdf/src/autoDownloadFiles.mjs` 保留為相容轉接(回傳 `{ fpExe }`),內部經 `ensureBins` | — | `src/autoDownloadFiles.mjs` |
| R-BIN-07 | **舊版相容**:舊版於執行時自主幹 `src/cv.exe` 下載,故 repo 之 `src/cv.exe` 須保留(不入 npm 包),內容須與 `bin/cv.exe` 位元相同,至舊版淘汰後另案移除 | S2 | `test/unit-binManifest.test.mjs`(S2 案) |
| R-BIN-08 | `.gitattributes` 設 `bin/** binary`;`.gitignore` 與 `.npmignore` 皆列 `/bin-cache/`;`.npmignore` 另列 `test/_tmp`、`sgud` | S5、M1 補充(F12) | `.gitattributes`、`.gitignore`、`.npmignore` |
| R-BIN-09 | UMD 建置(`toolg/gDistRollup.mjs`)須把 wsemi `fsEnsureBins` 所用之 Node 內建模組列為 external:`crypto`、`stream`、`stream/promises`、`url`(另 `path`、`fs`、`process`、`child_process`);`ensureBins.mjs` 之 `import.meta.url` 由 rollup 換成產物檔位置,`src/` 與 `dist/` 皆在套件根下一層,故 `pkgRoot=..` 兩者皆對 | E2 | `toolg/gDistRollup.mjs` |

### 1.2 站點全集與盤點

- 下載／取用執行檔之站點:改造前 `src/downloadFiles.mjs:18`(`fsDownloadFile` 直連)、`scripts/install.mjs:21`(postinstall)、`src/autoDownloadFiles.mjs:68`(併發共用 Promise)、`src/WDocx2pdf.mjs:120`(取路徑);改造後僅 `src/ensureBins.mjs`(唯一轉呼叫點)與其使用處 `src/WDocx2pdf.mjs`、`src/autoDownloadFiles.mjs`.
- 盤點指令:主控之 `scan-bins` 盤點工具,以 `--only w-docx2pdf` 執行(應為 `OK`);`Grep` 搜 `src/` 之 `fsDownloadFile\b|postinstall|raw/refs/heads` 應無命中(註解除外).

### 1.3 測試對照(規格 §8)

| 編號 | 測試 |
|---|---|
| T1 | `test/unit-binManifest.test.mjs`:`npm pack --dry-run` 只含 `bin/manifest.json`,無 `.exe` 等,且無 `src/cv.exe` |
| T2 | 同上:`bin/` 實檔與清單之 sha256／大小一致;`src/cv.exe` 與 `bin/cv.exe` 位元相同 |
| T3 | `test/unit-ensureBins.test.mjs`:本機 HTTP 伺服器扮 GitHub(注入 `fetch` 改寫主機),首次下載、校驗、快取;第二次 `fetch` 不得被呼叫;網址為釘選提交之 raw 路徑;並發呼叫共用一次下載 |
| T4 | 同上:同大小異內容 `E_HASH_MISMATCH`、截短／多一位元組 `E_SIZE_MISMATCH`、404 `E_HTTP`,皆不留檔 |
| T5 | 同上:`W_BIN_MIRROR`(本地資料夾)自鏡像取得且不連網;鏡像檔被改→離線 `E_OFFLINE_MISSING`、線上退回 GitHub |
| T6 | 同上:`W_BIN_OFFLINE=1` 無快取無鏡像→`E_OFFLINE_MISSING`;**斷言 `err.code` 與 `err.missing[]` 之欄位**(`name`、`sha256`、`size`、`cachePath`;有鏡像時 `mirrorPath`),訊息只斷言含檔名(與準備方法之 `W_BIN_MIRROR` 說明)、**不含** sha256、大小與路徑(輸入參數檢測 V20,2026-11-18 改;原載:訊息含檔名、sha256、大小、應放之完整快取路徑) |
| T7 | 同上:快取檔被改(同大小與不同大小)→重新取得;離線時改檔→`E_OFFLINE_MISSING` |
| T8 | 不適用(釘選模式);`unit-binManifest` 斷言 `mode==='pinned'`,改主幹模式時須補此項 |
| 功能 | `test/WDocx2pdf.test.mjs`:以本地資料夾鏡像供 `bin/cv.exe`、快取放 `test/_tmp`,實際跑 Word 轉檔(需 Windows 與 Microsoft Word);另含〈Word instance isolation〉6 案(R-WORD,見第 2 節) |

### 1.4 更新流程(U1)

替換 `bin/cv.exe` → **同步複製到 `src/cv.exe`**(舊版相容,R-BIN-07)→ 提交並推 GitHub(得提交雜湊)→ `node toolg/genBinManifest.mjs --commit <該提交>` → `npm test` → 發布新版套件(兩步提交:執行檔之提交在前,清單引用它).

建置:`srcPython/build.bat`(依 `cv.spec`,`python -m PyInstaller cv.spec --noconfirm --clean --distpath ..\bin`)直接輸出 `bin/cv.exe`;需 `pip install pyinstaller pywin32`,轉檔不再依賴第三方 `docx2pdf` 套件(2026-11-11 起,見 R-WORD-06).

## 2. R-WORD Word 實例須自行建立、只結束自己者(2026-11-11 導入)

來源:主控排程第 408 項(dp408,2026-11-11;範本為 w-html2docx 之 hd408,其 `sgud/rule/rulebook.md`〈R-WORD〉).原轉檔器借用第三方 `docx2pdf` 0.1.8 之 `convert`:其 `windows()` 以 `win32com.client.Dispatch("Word.Application")` 取得 Word、轉完 `word.Quit()`,`Dispatch` 先以 GetActiveObject 連上已登錄於 ROT 之 Word,故會借用他行程(轉檔或使用者互動中)之 Word 並於轉完將其關閉(含未存文件);兩行程同時轉檔亦互相破壞.本節規則之編號與內容同範本,三件成套(R-WORD-01、02、04):缺一即無法同時並行轉檔且不傷他人.

| 規則 | 內容 | 站點 | 測試 |
| --- | --- | --- | --- |
| R-WORD-01 | 取得 Word 一律 `win32com.client.DispatchEx('Word.Application')`(CoCreateInstanceEx,每次另起 WINWORD).**不得**用 `Dispatch`(含經第三方套件之 `Dispatch`) | `srcPython/cv.py` 之 `docxToPdf` | 〈Word instance isolation〉①②④ |
| R-WORD-02 | 只結束自己之實例:收尾一律經 `closeOwnWord`——關閉本行程之文件(關閉失敗者仍屬本行程,以 COM 物件身分比對,不以路徑),再以 `countOtherDocs` 盤點實例內非本行程之文件(含受保護檢視之 `ProtectedViewWindows`);有他人文件**或無法判定**(有界重試 10×0.5 秒後)時**不 Quit**(stderr 印 `Word instance is kept since …`),實例已不存在(RPC 斷線類錯誤)則不再動作,否則 `Quit(0)`.why:`DispatchEx` 所建之實例仍登錄於 ROT,他行程之 `Dispatch` 可連上並於其中開文件(範本實測);寧可留下實例,不關他人之文件.限制:盤點與 Quit 之間他人仍可連入;他人取用本行程已開之同一文件物件時,本行程之 Close 仍會關掉它 | `closeOwnWord`,`countOtherDocs` | ④ |
| R-WORD-03 | 例外路徑不殘留:`Visible`/`DisplayAlerts` 之設定與轉檔同在 `try` 內,任何例外(含開檔失敗、另存失敗)皆經 `finally` 之 `closeOwnWord`(原寫法例外時不關文件亦不 Quit,殘留 WINWORD) | `docxToPdf` | ③(a)(b) |
| R-WORD-04 | 輸入檔以唯讀開啟 `Documents.Open(fpIn, False, True)`(位置參數依序為 FileName,ConfirmConversions,ReadOnly);轉檔器只 `SaveAs` 至 pdf.why:各轉檔各一個實例,兩轉檔以可寫方式同開同一檔時,後開者跳出「檔案使用中」對話框(可見)而停住(範本實測).範本之「輸出即輸入須可寫」例外**本套件不適用**:輸出為 `.pdf`、輸入為 `.docx`,`resolvePaths` 已驗副檔名,兩者不可能同路徑,故無 `isSamePath`(此指 `cv.exe` 收到之暫存檔;使用者之 `fpOut` 與 `fpIn` 同檔由 R-INPUT-02 拒收).限制:唯讀只解鎖檔情境,密碼、修復、安全警告等互動仍可能出現(改前即有) | `docxToPdf` | ②(同一輸入檔同時被兩個轉檔器開啟,無可見視窗、輸入檔位元不變、無 `~$` 擁有者檔) |
| R-WORD-05 | 不開可見視窗:`app.Visible = False`,`app.DisplayAlerts = False`(原寫法未設,密碼等提示會卡在隱藏之 Word);測試中扮演他行程之 Word 亦一律隱藏 | `docxToPdf`,`test/tools/wordInstance.mjs` | 全組(`assertNoVisible`) |
| R-WORD-06 | 轉出內容與 `docx2pdf` 0.1.8 單檔模式等價:`Documents.Open` 後 `doc.SaveAs(fpOut, FileFormat=17)`(wdFormatPDF,仍用 `SaveAs`,不改 `SaveAs2`/`ExportAsFixedFormat`),`doc.Close(0)`;`resolvePaths` 沿用其規則(輸入須 `.docx`,輸出為資料夾則存 `<輸入檔名>.pdf`、否則須 `.pdf`、為空則存輸入檔旁);**不含**其資料夾批次轉檔(本套件呼叫端恆給單一檔案,輸入為資料夾即例外).轉檔例外時印出錯誤字典(含 `traceback` 鍵)、其後仍印 `success` 並以離開碼 0 結束(此行為不變),由 `WDocx2pdf.mjs` 依輸出判定為轉檔失敗(R-CONVERT-RESULT-02,2026-11-11 起;原僅以輸出檔是否存在判定並 reject 固定字串 `can not convert`) | `resolvePaths`,`docxToPdf`,`cv` | L3 輸出等價(頁數、頁尺寸、各頁文字、字型);③ |
| R-WORD-07 | 〈不開可見視窗〉之測試判準(2026-12-07,排程第 955 項;屬測試規則,產品不變):**可見視窗看門狗不得在「首次見到」即結束自動化實例,`assertNoVisible` 不得以「曾閃現」為依據**.①看門狗(`startVisibleWordWatch`)首次見到視窗只記 `VISIBLE`;同一視窗連續可見達 `killAfterMs`(預設 5 秒)才記 `STUCK`,屬自動化實例(命令列含 `/Automation`;單獨之 `-Embedding` 為使用者嵌於他程式內開啟者,不算)者此時才結束並記 `KILLED`;②`visibleSince` 只回報「Word 主視窗(類別 `OpusApp`)一出現即算」與「`STUCK`/`KILLED`」,先等到無待判視窗之一輪(`TICK <n> 0`)才回,使閃現與卡住皆已定案;③〈Word instance isolation〉各案之轉檔結果或他行程連上之失敗訊息皆帶看門狗之 `VISIBLE`/`STUCK`/`KILLED` 行(`watchNote`、`whyFailed`),使失敗可歸因.why:Word 轉檔時偶發閃出可見之「Microsoft Word」訊息框(類別 `NUIDialog`、約 350×130,實測 13～223 毫秒後自行消失,轉檔照常完成);原看門狗輪詢相位恰看見它時即結束正在轉檔之實例,表現為 `0x800706BE`/`Open.SaveAs` 失敗(轉檔器)與 `0x800706BA`/`OPENFAIL`(他行程),與可見視窗無表面關聯.閃現是否被看見取決於輪詢相位與負載,不可作斷言依據.限制:短於 `killAfterMs` 且自行消失之訊息框不被判定(刻意;卡住等人按之對話框與主視窗誤顯示仍擋);閃現之成因為 Word 自身(附加範本取不到時之提示),本套件無從消除;「連續可見」以相鄰兩輪皆見到近似,輪詢卡頓時為近似;看門狗自行結束(`STUCK`)之實例不計入收尾之 `killNewAutomationWords`,其可能留下之 Word 停用項目由下次 `before` 之 `clearDisabledItems` 清除(失敗路徑之同組後續案仍可能跳訊息框,改前即如此) | `test/tools/wordInstance.mjs` 之 `startVisibleWordWatch`;`test/WDocx2pdf.test.mjs` 之 `whyFailed`、各案 `assertNoVisible` | 〈Word instance isolation〉全組(①～④)、〈when cv.exe fails internally〉開檔失敗案(皆經看門狗) |

盤點指令:

```
git grep -n "Dispatch(\|DispatchEx(\|GetActiveObject\|\.Quit(" -- srcPython/cv.py
git grep -n "Documents.Open(" -- srcPython/cv.py
git grep -n "docx2pdf" -- srcPython/cv.py
```

判準(命中之註解行除外):`srcPython/cv.py` 取得 Word 只有 `wc.DispatchEx('Word.Application')` 一處,無 `Dispatch(`;`.Quit(` 只在 `closeOwnWord`;`Documents.Open(` 以第三個位置參數 `True`(唯讀)開啟;不再 `import docx2pdf`(僅註解提及).

驗證法:`test/tools/wordInstance.mjs`(複製自 w-html2docx 之同名檔,本套件增 `startOpenBorrower`,並改 `startVisibleWordWatch` 之判準,見 R-WORD-07)提供他行程 Word、可見視窗監看、停用項目清除等;`test/tools/docxFixture.mjs` 產生夾具 docx(自寫「僅儲存」zip,不加依賴)並提供兩種扣住點:**連結圖**(Word `Open` 後即向伺服器取圖,伺服器扣住則 `SaveAs`(匯出 PDF)卡住,此時 Word **不受理**他行程之 COM)與**附加範本**(`Open` 期間向伺服器取範本,只扣住 GET 時 Word 仍受理他行程之 COM,用於④).〈WDocx2pdf Word instance isolation〉6 案(①③②交錯②同時②同檔④)見 `test/WDocx2pdf.test.mjs`,與經驗見 `sgud/exp/experience.md`〈Word 實例隔離〉.

## 3. R-CONVERT 轉檔成敗之判定與暫存清除(2026-11-11 導入)

來源:主控排程第 410 項(dp410,同形盤查;範本為 w-docx-split 之 R-SPLIT-RESULT-01 與 w-docx2html 之 R-CONVERT-RESULT-01).原 `WDocx2pdf.mjs` 不取 `cv.exe` 之輸出,僅靠 `fsIsFile(fpOutTemp)` 兜住失敗,reject 只有固定字串 `can not convert`,Word 之錯誤原因遺失;且失敗路徑(含取不到 `cv.exe` 而拋出)皆不清暫存,每次失敗都在 `fdTemp` 留下使用者文件之複本.

| 規則 | 內容 | 站點 | 測試 |
| --- | --- | --- | --- |
| R-CONVERT-RESULT-01 | 單一擁有者:轉檔成敗之判定只在 `src/judgeConvertOutput.mjs`(`judgeConvertOutput` 判輸出、`judgeConvertFile` 判輸出檔);失敗碼 `E_CONVERT_FAILED` 與格式 `[E_CONVERT_FAILED] 原因` 僅其 `failMsg` 一處;他處不得另寫判定或失敗字串 | `src/judgeConvertOutput.mjs`;使用處 `src/WDocx2pdf.mjs` | `test/unit-judgeConvertOutput.test.mjs` |
| R-CONVERT-RESULT-02 | 失敗通道(MicrosoftOffice):`cv.exe` 不論成敗離開碼皆 0,`execProcess` 不 reject,成敗只能依輸出判定.輸出(stdout 與 stderr 合併,`codeCmd: 'auto'` 解碼)之形態(實測自真 Word):首行為輸入參數字典之回顯(含輸入路徑,不得回顯);成功再印 `success`;**轉檔例外**(輸入非 docx、損毀 docx)由 `cv.py` 之 `cv()` 吞掉,印錯誤字典單行 `{'type': ..., 'message': '...', 'traceback': [...]}` 且**其後仍印 `success`**(無 `error:` 行);外層失敗(argv、base64、JSON、編碼)印 `error: <原因>`.判準 fail-closed:依輸出順序取第一個失敗標記(`error:` 行或錯誤字典行)為失敗,原因為 `error:` 後文字或字典之 `message`(Python repr 還原);無失敗標記時須有整行為 `success` 才成功;空輸出、未知輸出、非字串一律失敗;失敗訊息不回顯其餘輸出(含路徑).stderr 之 `Word instance is kept since …`(R-WORD-02)不影響判定 | `judgeConvertOutput`;`src/WDocx2pdf.mjs` 之 `execProcess(prog, b64Input, { codeCmd: 'auto' })` | 單元(錯誤字典、`error:`、fail-closed、repr 還原);〈when cv.exe fails internally〉非 docx、損毀 docx(真 Word:訊息含 Word 診斷、無 U+FFFD、不含路徑) |
| R-CONVERT-RESULT-03 | 判成功後仍驗輸出暫存檔(存在、為檔案、大小 > 0),否則 `[E_CONVERT_FAILED] output file was not generated or is empty`(固定說明,不回顯路徑);MicrosoftOffice 與 LibreOffice 兩模式共用 | `judgeConvertFile`;`src/WDocx2pdf.mjs` | 單元 `judgeConvertFile`;`unit-WDocx2pdfTemp`(LibreOffice 假啟動檔離開碼 0 且無輸出) |
| R-CONVERT-RESULT-04 | reject 型態:取不到 `cv.exe` 為字串 `[code] message`(`ensureBins` 帶 `code` 之 Error 轉成;同 w-docx-split、w-html2docx、w-docx2html;主控 2026-11-11 裁示,回饋 #4、#7);轉檔程式離開碼非 0 為 `execProcess` 之 `code[N]:…`;暫存夾、輸入複本、輸出寫出之檔案操作失敗為固定訊息之 `Error`(R-CONVERT-WRITE-01);參數檢測為說明字串(R-INPUT).JSDoc `@returns` 與 README〈轉檔失敗之回報〉須同步.**離線缺檔之字串不帶路徑與 sha256**(V20,2026-11-18):wsemi 之訊息指向錯誤物件之 `missing` 欄位而字串無此欄位,故 `E_OFFLINE_MISSING` 之字串由包裝自組為 `[E_OFFLINE_MISSING] offline: cv.exe is not in the cache or the mirror; …call ensureBins() … read the err.missing[]…`,其他錯誤碼沿用 wsemi 之訊息 | `src/WDocx2pdf.mjs` | 〈when cv.exe fails internally〉(`fpOut` 為資料夾);`unit-WDocx2pdfTemp`(`E_OFFLINE_MISSING` 字串:含檔名與說明、不含 sha256 與路徑,並以 `WDocx2pdf.ensureBins()` 之 `err.missing[]` 驗放置位置) |
| R-CONVERT-TEMP-01 | 暫存清除:輸入複本 `fpInTemp`(`docx2pdf_<id>.docx`)與輸出暫存 `fpOutTemp`(`docx2pdf_<id>.pdf`)僅本次呼叫擁有(檔名含 id),任何返回路徑(成功、取不到 `cv.exe` 而拋出、各 reject)皆於 `finally` 清除;**不刪 `fdTemp` 資料夾本身**(可能為呼叫端共用),**不動他次呼叫之暫存檔**(不得以前綴掃刪);`fsDeleteFile` 不拋錯、檔不存在視為成功 | `src/WDocx2pdf.mjs` 之 `try … finally` | 〈when cv.exe fails internally〉(失敗後 `fdTemp` 只剩他次暫存檔;`fpOut` 為資料夾時輸出暫存亦清除;其後正常 docx 無殘留);`unit-WDocx2pdfTemp`(取不到 `cv.exe`、LibreOffice 兩失敗路徑、他次暫存檔與資料夾保留) |

盤點指令:

```
git grep -n "execProcess(" -- src
git grep -n "E_CONVERT_FAILED\|can not convert" -- src README.md
git grep -n "fsDeleteFile(fpInTemp)\|fsDeleteFile(fpOutTemp)" -- src
```

判準:`execProcess(` 之站點全集為 `src/WDocx2pdf.mjs` 兩處——MicrosoftOffice(取輸出並經 `judgeConvertOutput` 判定)與 LibreOffice(離開碼判定),兩者其後皆經 `judgeConvertFile`;`E_CONVERT_FAILED` 在程式碼中只在 `src/judgeConvertOutput.mjs`(`src/WDocx2pdf.mjs` 之 JSDoc `@returns` 說明文字除外);`can not convert` 在 `src/` 無命中(README 之 Breaking changes 說明除外);暫存檔刪除只在 `finally`.新增任何起轉檔程式之站點,須同步補判定與清除.

已知限制:①錯誤字典之 `message` 取自 Word,Word 之診斷可能自行含檔名(輸入暫存檔名 `docx2pdf_<id>.docx`,不含使用者原路徑);②LibreOffice 本機未裝,其失敗路徑以假啟動檔(`node.exe` 離開碼非 0、Git 附 `true.exe` 離開碼 0 無輸出,後者本機無則略過)與替身轉檔器(`test/tools/fakeSoffice.mjs`)驗證,非真 LibreOffice;③LibreOffice 之 `execProcess` 未加 `codeCmd: 'auto'`(本規則範圍為 MicrosoftOffice);④(2026-12-06 已解除)原「轉檔成功後先刪既有 `fpOut` 再複製,複製失敗時舊檔已失」改由 R-CONVERT-WRITE-01 之原子取代;⑤`cv.exe` 之成敗信號有兩種形態(錯誤字典＋`success`、`error:`)係轉檔器現況(本輪不重建 exe),見回饋 #5.

### 3.1 R-CONVERT-WRITE 寫出與檔案操作之成敗(2026-12-06 導入)

來源:主控排程第 916 項(下游盤查 DP3～DP5、DP7).原 `fsCreateFolder`、`fsCopyFile` 之結果不檢查(失敗後仍起轉檔程式,以誤導之 `E_CONVERT_FAILED` 收場);寫出為「`fsDeleteFile(fpOut)` 再 `fsCopyFile`」,複製失敗時舊輸出已失.

| 編號 | 規則 | 站點 | 測試 |
|---|---|---|---|
| R-CONVERT-WRITE-01 | wsemi 檔案函數之結果一律檢查:建 `fdTemp`、複製輸入至暫存、寫出至 `fpOut` 三站經 `chkFsResult`,失敗 reject `Error`(固定訊息 `failed to create the temp folder`、`failed to copy the input file to the temp folder`、`failed to write fpOut`,系統錯誤碼在 `code`;不帶路徑).例外:`finally` 之 `fsDeleteFile`(清除本次暫存)失敗不覆蓋原結果.`fdTemp` 已是資料夾(含 junction 等連結資料夾,`isDirFollow`)者不呼叫 `fsCreateFolder`(其對連結資料夾回 error) | `src/WDocx2pdf.mjs` | `test/unit-WDocx2pdfInput.test.mjs`〈temp folder, input copy and output write〉 |
| R-CONVERT-WRITE-02 | 寫出至 `fpOut` 只用 `fsCopyFileSafe`(原子取代:同資料夾暫存檔後改名;任何失敗 `fpOut` 維持原內容;目標為資料夾、連結、特殊項目拒收;上層不存在自動建立).不得先刪 `fpOut`,不得以 `fsCopyFile` 直接覆寫 | `src/WDocx2pdf.mjs` | 同上(唯讀 `fpOut`、輸出暫存讀不到);`test/WDocx2pdf.test.mjs`〈read-only fpOut〉(真 Word) |

盤點指令:`git grep -n "fsCreateFolder(\|fsCopyFile(\|fsCopyFileSafe(\|fsDeleteFile(" -- src/WDocx2pdf.mjs`.判準:`fsCreateFolder`、`fsCopyFile`、`fsCopyFileSafe` 各一站且皆包在 `chkFsResult` 內;`fsDeleteFile` 只在 `finally` 對本次之兩個暫存檔;無 `fsDeleteFile(fpOut)`.

已知限制:①`fpOut` 為唯讀或正被其他行程開著(即使只讀、含 share delete)時改名失敗,回 `failed to write fpOut`(唯讀檔原本會被覆蓋);②暫存檔名為 `<fpOut>.<pid>-<時間>-<亂數>.tmp`,`fpOut` 之檔名超過約 225 字元者寫出失敗(原 `fsCopyFile` 可寫;屬 wsemi `fsCopyFileSafe` 之行為,見回饋);③`fpOut` 原為他檔之硬連結者,改名只取代該名稱,他連結維持舊內容(同原寫法之結果).

## 4. 測試補充

- 〈Word instance isolation〉須在**無其他 WINWORD** 時執行(有則整組略過並印原因:修前之轉檔器會借用並結束之,且④無法確定連上本行程之實例);略過或初始化前失敗時 `after` 不結束任何 WINWORD.放於 `WDocx2pdf.test.mjs` 同檔(mocha `--parallel` 下不同檔會同時用 Word).
- 該組以 `test/tools/binEnv.mjs` 之 `setBinEnv(tag)` 取得 `cv.exe`(`bin/` 實檔放入 `test/_tmp/<tag>/mirror/`,設 `W_BIN_*`,不連外網);暫存 docx 與輸出放 `test/_tmp/WDocx2pdf-word/`,測完由 `after` 刪除.
- 〈WDocx2pdf when cv.exe fails internally〉(真 Word 4 案,R-CONVERT-RESULT/TEMP)同樣須在**無其他 WINWORD** 時執行(有則整組略過並印出原因);開檔失敗案先起可見視窗看門狗(`startVisibleWordWatch`),`after` 同〈Word instance isolation〉收尾(只結束本組新出現之自動化 Word,並一律清除指向 repo 內檔案之 Word 停用項目後記錄).暫存與輸出放 `test/_tmp/WDocx2pdf-fail/`,測完由 `after` 刪除;模擬「他次呼叫之暫存檔」的 decoy 檔由 `afterEach` 移除,免前案失敗連帶影響後案.不需 Word 之清除測試與判定函數測試為 `test/unit-WDocx2pdfTemp.test.mjs`、`test/unit-judgeConvertOutput.test.mjs`(可與他檔並行);假啟動檔不可用 `cmd.exe`(其對未知引數進入互動模式等 stdin 而懸置,逾時後孤兒行程使 mocha 不結束),失敗用 `process.execPath`(對 `--headless` 以離開碼 9 結束).
- 收尾以 `killNewAutomationWords` 只結束本組新出現之自動化 Word;以 `clearDisabledItems` 清除指向 repo 內檔案之 Word 停用項目(before 於略過判定之後一次;after 只在有強制結束時)——強制結束開著文件之 Word 後,Word 將該文件列入 `HKCU\Software\Microsoft\Office\16.0\Word\Resiliency\DisabledItems`,之後開該檔即跳出可見訊息框(範本實測).測試是否可自動刪除使用者登錄中指向 repo 之停用項目,沿範本待主控裁示.
- 可見視窗看門狗之判準見 R-WORD-07:首次見到只記 `VISIBLE`,連續可見逾 5 秒才 `STUCK` 並結束自動化實例;**不得改回「見到即結束」**(誤殺閃現之訊息框,④約 25～35% 隨機失敗之根因).各案之失敗斷言須帶看門狗行(`whyFailed`),使紅燈可歸因於「被看門狗結束」或「轉檔本身失敗」.
- 〈Word instance isolation〉④含 Word 自身之訊息框閃現(附加範本取不到時),此為預期行為,不是缺陷;驗收時於失敗訊息之 `watch:` 欄看到 `VISIBLE …NUIDialog` 而無 `STUCK`/`KILLED` 者屬閃現.

## 5. R-INPUT 入口檢測(2026-12-06 導入)

來源:主控排程第 916 項(下游盤查 H2、DP1、DP2;跨套件規格〈輸入參數之檢測機制〉).H2:原 `fpOut` 與 `fpIn` 為同一檔時,轉暫存複本成功後 `fsDeleteFile(fpOut)` 刪掉原 docx 再以 pdf 覆蓋並回 `'ok'`(不可回復).R-WORD-04 之「兩者不可能同路徑」只及 `cv.py` 收到之暫存檔,不及 JS 層之最後寫出.

單一實作:`src/chkInput.mjs`(內部);`src/WDocx2pdf.mjs` 於任何副作用前呼叫,失敗即 `Promise.reject(字串)`.

| 編號 | 規則 | 訊息 | 測試(`test/unit-WDocx2pdfInput.test.mjs`) |
|---|---|---|---|
| R-INPUT-01 | 全部入口檢測先於任何副作用(建資料夾、複製、`ensureBins`、起轉檔程式);失敗通道為 reject 字串,只含參數名與規則,不含傳入之值.`fpIn` 先過 `chkPath(…, { nonBlank: true })` 再 `fsIsFile`(只認實體檔案) | `chkPath` 之訊息;`invalid fpIn: must be an existing file` | 〈rejects an invalid fpIn …〉;各案以「`fdTemp` 未建、替身執行 0 次、`fpIn` 雜湊不變」佐證 |
| R-INPUT-02 | `fpOut` 不得為 `fpIn`(同一檔)或位於其下,分兩層(兩層皆須在,互為備援,各有只有它抓得到之案):①路徑字串:兩者絕對化後經 `path.toNamespacedPath`,以 `isPathInside(fpIn, fpOut, { includeSelf: true, path })` 判定,不得改為字串 `===`;`fpOut` 不存在時(如 `fpIn` 之下之路徑)只有它可判.②檔案身分(2026-12-06,第 916 項續輪):`fpOut` 已存在者以 `getFileId`(跟隨連結之 `dev:ino`,bigint;取不到或 `ino` 為 0 回 `''`,不判)與 `fpIn` 比對,同一檔即拒——UNC 管理分享、8.3 短名、經 junction 之資料夾、硬連結、符號連結皆是同一檔之別名,路徑字串比對無從得知.不得改為路徑字串、`realpath`、`lstat`;檔案身分以 `statSync(fp, { bigint: true })` 取 | `invalid fpOut: must not be fpIn or a path under it`(兩層同一訊息) | 〈fpOut must not be fpIn〉(12 種寫法 × 兩模式;`fpIn` 之下 5 種寫法);〈fpOut that already exists as another name of fpIn〉(UNC 名稱與位址、8.3、junction 兩向、硬連結兩向、符號連結〔需權限,本機 pending〕、對照案、`getFileId` 單元) |
| R-INPUT-03 | `fpOut` 須為可寫入之檔案路徑:`chkPath(…, { nonBlank: true })`;不以 `/`、`\` 結尾且最末段通過 `chkPath(basename, 'fpOut', { segment: true })`(拒 `.`、`..`、尾端點或空白、保留裝置名、冒號〔資料流寫法〕等);解析後非裝置命名空間寫法(`reDevicePath`:`\\.\` 起首,或 `\\?\` 起首而非磁碟、非 `UNC\`;與寫出用之 `fsCopyFileSafe` 拒收範圍對齊,免轉完才失敗);已存在者須為一般檔案(`fsExists` 而非 `fsIsFile` 即拒) | `chkPath` 之空值訊息;`invalid fpOut: must be a file path`;`invalid fpOut: must be a file or not exist` | 〈rejects an fpOut that is not a writable file path〉、〈existing folder or folder junction〉 |
| R-INPUT-04 | opt 經 `getOptReader`:`mode` 以 `rd`(非預期視為未給);`fdTemp`、`fpExeLibreOffice`(決定寫入位置與執行檔)以 `rd.strict` 讀,給了而非可用路徑即拒,`opt` 非一般物件即拒;`fpExeLibreOffice` 僅 `mode='LibreOffice'` 時讀並須為既存之檔案 | `invalid opt: must be a readable object`;`invalid opt.<鍵>: must be a non-blank string`(或 `chkPath` 之訊息);`invalid opt.fpExeLibreOffice: must be an existing file` | 〈opt (R-INPUT-04)〉 |
| R-INPUT-05 | 通過檢測之 `fpIn`、`fpOut`、`fdTemp`、`fpExeLibreOffice` 於呼叫當下固定為絕對路徑,其後只用固定後之值 | — | 〈relative paths are fixed at call time〉 |

檢測順序:平台 → ①`fpIn` → ②`fpOut` 形式 → ③`fpOut`≠`fpIn` → ④`fpOut` 既存者種類 → ⑤`opt`(`mode` → `fdTemp` → `fpExeLibreOffice`).

盤點指令:`git grep -n "chkInput(\|get(opt\|fsIsFile(\|isPathInside(\|getOptReader(\|getFileId(\|statSync(" -- src`.判準:`chkInput(` 之呼叫只在 `src/WDocx2pdf.mjs` 一處且位於第一個副作用之前;`src/` 無 `get(opt` 讀取;`isPathInside(`、`getOptReader(`、`getFileId(` 只在 `src/chkInput.mjs`(`getFileId(` 兩處:對 `fpOut` 與 `fpIn`);`statSync(` 只在 `getFileId`、`isDirFollow`、`judgeConvertFile`.新增 opt 鍵或位置參數時於 `chkInput` 宣告並補測試.

修前實測(前輪版,替身轉檔器,2026-12-06):UNC 管理分享(`localhost` 與 `127.0.0.1`,`fpOut` 與 `fpIn` 兩向)、8.3 短名、經 junction 之資料夾(兩向)皆使 `fpIn` 被 pdf 取代(8.3 短名者原檔名消失)並回 `'ok'`;硬連結寫出只取代該名稱,`fpIn` 不變而仍回 `'ok'`;檔案符號連結本機無權限建立,未實測.

已知限制(R-INPUT-02):①`fpOut` 不存在時只有路徑字串可判(不存在之名稱不可能是既存 `fpIn` 之別名);②檔案系統不提供 `ino`(為 0)或 `stat` 失敗時第②層不判;③磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能 `dev:ino` 相同而內容不同,此時視為同一檔而拒;④檢查與寫出之間 `fpOut` 被換成別名(競爭)不在防護內;⑤wsemi 無公開之同一檔判定函數,`getFileId` 為本套件自寫(同 w-docx-split 之 `getFileId`;已列 wsemi 回饋).`fsIsFile` 不跟隨連結,故符號連結之 `fpIn` 視為不存在(原即如此).

## 6. 改動範圍 → 測試檔

| 改動 | 須跑 |
|---|---|
| `src/chkInput.mjs`、`src/WDocx2pdf.mjs`、`src/judgeConvertOutput.mjs`、`test/tools/` | 全套 `npm test`(含真 Word;約 1～2 分,經測試鎖) |
| `src/ensureBins.mjs`、`bin/manifest.json` | `test/unit-ensureBins.test.mjs`、`test/unit-binManifest.test.mjs`、`test/WDocx2pdf.test.mjs` |

不需 Word 者:`test/unit-WDocx2pdfInput.test.mjs`(以 `test/tools/fakeSoffice.mjs` 用 Windows 內建 C# 編譯器產生替身 `soffice.exe`)、`test/unit-WDocx2pdfTemp.test.mjs`、`test/unit-judgeConvertOutput.test.mjs`.
