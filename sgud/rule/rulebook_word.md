# w-docx2pdf 規則帳本:Word 實例

本檔為 `rulebook.md` 之分冊(2026-12-29 依類型拆出,節號與條號不變).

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
