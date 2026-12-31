# w-docx2pdf 規則帳本:Word 實例

本檔為 `rulebook.md` 之分冊(2026-12-29 依類型拆出,節號與條號不變).

## 2. R-WORD Word 實例須自行建立、只結束自己者(2026-11-11 導入)

來源:主控排程第 408 項(dp408,2026-11-11;範本為 w-html2docx 之 hd408,其 `sgud/rule/rulebook.md`〈R-WORD〉).原轉檔器借用第三方 `docx2pdf` 0.1.8 之 `convert`:其 `windows()` 以 `win32com.client.Dispatch("Word.Application")` 取得 Word、轉完 `word.Quit()`,`Dispatch` 先以 GetActiveObject 連上已登錄於 ROT 之 Word,故會借用他行程(轉檔或使用者互動中)之 Word 並於轉完將其關閉(含未存文件);兩行程同時轉檔亦互相破壞.本節規則之編號與內容同範本,三件成套(R-WORD-01、02、04):缺一即無法同時並行轉檔且不傷他人.

| 規則 | 內容 | 站點 | 測試 |
| --- | --- | --- | --- |
| R-WORD-01 | 取得 Word 一律 `win32com.client.DispatchEx('Word.Application')`(CoCreateInstanceEx,每次另起 WINWORD).**不得**用 `Dispatch`(含經第三方套件之 `Dispatch`) | `srcPython/cv.py` 之 `docxToPdf` | 〈Word instance isolation〉①②④ |
| R-WORD-02 | 只結束自己之實例,且收尾後不留下它:收尾一律經 `closeOwnWord(app, docs, guard)`,次序與判準見下節〈收尾〉.why:`DispatchEx` 所建之實例仍登錄於 ROT,他行程之 `Dispatch` 可連上並於其中開文件(實測),此時 `Quit` 會不儲存而關掉對方之文件;寧可留下實例,不關他人之文件.限制:盤點與 Quit 之間他人仍可連入;他人取用本行程已開之同一文件物件時,本行程之 Close 仍會關掉它(須對方改用 `DispatchEx`) | `closeOwnWord`,`countOtherDocs`;`WordGuard.recover`、`conclude`、`_watch`、`_recoverSafely` | ④⑪;`unit-wordGuard`、`unit-cv`〈R-WORD-02〉各案 |
| R-WORD-03 | 例外路徑不殘留:隱藏等設定(`guard.attach`)、開檔、另存同在 `docxToPdf` 之 `try` 內;任何例外(含開檔失敗、另存失敗)先取為單行之結果文字(`getErrorState`,不留例外物件),再經 `closeOwnWord` 收尾;收尾之情形不改變結果文字.逾時者另由監看回收(R-WORD-08～11) | `docxToPdf`,`getErrorState` | ③(a)(b)(c)⑪;`unit-cv` |
| R-WORD-04 | 輸入檔以唯讀開啟:`guard.openDoc(app, fpIn, True)`,即 `Documents.Open(fpIn, False, True, False)`(位置參數依序為 FileName,ConfirmConversions,ReadOnly,AddToRecentFiles);轉檔器只另存為 pdf,不存回輸入檔.why:各轉檔各一個實例,兩轉檔以可寫方式同開同一檔時,後開者跳出「檔案使用中」對話框(可見)而停住(範本實測).範本之「輸出即輸入須可寫」例外**本套件不適用**:輸出為 `.pdf`、輸入為 `.docx`,`resolvePaths` 已驗副檔名,兩者不可能同路徑,故無 `isSamePath`(此指 `cv.exe` 收到之暫存檔;使用者之 `fpOut` 與 `fpIn` 同檔由 R-INPUT-02 拒收).限制:唯讀只解鎖檔情境,密碼、修復、安全警告等互動仍可能出現,此時由時限結束(R-WORD-08) | `docxToPdfCore`;`WordGuard.openDoc` | ②(同一輸入檔同時被兩個轉檔器開啟,無可見視窗、輸入檔位元不變、無 `~$` 擁有者檔) |
| R-WORD-05 | 不開可見視窗:起實例後隨即隱藏且不詢問(由 `WordGuard.attach` 設定,見 R-WORD-14);測試中扮演他行程之 Word 亦一律隱藏 | `docxToPdf`,`WordGuard.attach`,`test/tools/wordInstance.mjs` | 全組(`assertNoVisible`) |
| R-WORD-06 | 轉出內容與 `docx2pdf` 0.1.8 單檔模式等價:開檔後以 `saveDocAs`(`SaveAs2`,格式 17 即 wdFormatPDF)另存,`doc.Close(0)`;不改 `ExportAsFixedFormat`(書籤、範圍等預設不同).2026-12-31 由 `SaveAs` 改 `SaveAs2`(為不列入最近使用清單,R-WORD-12),8 份樣本逐頁像素差 0,頁數、文字、書籤與連結數、檔案大小皆同.`resolvePaths` 沿用其規則(輸入須 `.docx`,輸出為資料夾則存 `<輸入檔名>.pdf`、否則須 `.pdf`、為空則存輸入檔旁);**不含**其資料夾批次轉檔(本套件呼叫端恆給單一檔案,輸入為資料夾即例外).輸出約定:成功印 `success` 且離開碼 0,失敗印單行 `error: <原因>` 且離開碼 1(R-CONVERT-RESULT-02) | `resolvePaths`,`docxToPdfCore`,`run` | `unit-cv`;③;`WDocx2pdf.test`〈when cv.exe fails internally〉 |
| R-WORD-07 | 〈不開可見視窗〉之測試判準(2026-12-07,排程第 955 項;屬測試規則,產品不變):**可見視窗看門狗不得在「首次見到」即結束自動化實例,`assertNoVisible` 不得以「曾閃現」為依據**.①看門狗(`startVisibleWordWatch`)首次見到視窗只記 `VISIBLE`;同一視窗連續可見達 `killAfterMs`(預設 5 秒)才記 `STUCK`,屬自動化實例(命令列含 `/Automation`;單獨之 `-Embedding` 為使用者嵌於他程式內開啟者,不算)者此時才結束並記 `KILLED`;②`visibleSince` 只回報「Word 主視窗(類別 `OpusApp`)一出現即算」與「`STUCK`/`KILLED`」,先等到無待判視窗之一輪(`TICK <n> 0`)才回,使閃現與卡住皆已定案;③〈Word instance isolation〉各案之轉檔結果或他行程連上之失敗訊息皆帶看門狗之 `VISIBLE`/`STUCK`/`KILLED` 行(`watchNote`、`whyFailed`),使失敗可歸因.why:Word 轉檔時偶發閃出可見之「Microsoft Word」訊息框(類別 `NUIDialog`、約 350×130,實測 13～223 毫秒後自行消失,轉檔照常完成);原看門狗輪詢相位恰看見它時即結束正在轉檔之實例,表現為 `0x800706BE`/`Open.SaveAs` 失敗(轉檔器)與 `0x800706BA`/`OPENFAIL`(他行程),與可見視窗無表面關聯.閃現是否被看見取決於輪詢相位與負載,不可作斷言依據.限制:短於 `killAfterMs` 且自行消失之訊息框不被判定(刻意;卡住等人按之對話框與主視窗誤顯示仍擋);閃現之成因為 Word 自身(附加範本取不到時之提示),本套件無從消除;「連續可見」以相鄰兩輪皆見到近似,輪詢卡頓時為近似;看門狗自行結束(`STUCK`)之實例不計入收尾之 `killNewAutomationWords`,其可能留下之 Word 停用項目由下次 `before` 之 `clearDisabledItems` 清除(失敗路徑之同組後續案仍可能跳訊息框,改前即如此) | `test/tools/wordInstance.mjs` 之 `startVisibleWordWatch`;`test/WDocx2pdf.test.mjs` 之 `whyFailed`、各案 `assertNoVisible` | 〈Word instance isolation〉全組(①～④)、〈when cv.exe fails internally〉開檔失敗案(皆經看門狗) |

### 收尾(R-WORD-02;共通規則,四個以 COM 驅動 Word 之轉檔器同號)

轉換之成敗已定(`guard.conclude(state)`)之後依序:

1. **關閉本行程之文件**:逐一 `Close(0)`,含開檔拋錯或回傳空值而其實已開啟者(由 `guard.getRaisedDocs(app)` 取得,見 R-WORD-16;沒有這種情形者不作此盤點).關閉失敗者仍屬本行程,以 COM 物件身分比對,不以路徑(他人可能重開同一路徑).
2. **盤點他人之文件**:`countOtherDocs`,含不在 `Documents` 內之受保護檢視視窗(`ProtectedViewWindows`).有他人之文件者到此為止:**不 Quit 亦不結束**,stderr 印 `Word instance is kept since <n> document(s) opened by another client`.
3. **`Quit(0)`**:只在盤點成功且沒有他人之文件時呼叫.讀不到文件(有界重試 10×0.5 秒後;`getRaisedDocs` 讀不到者亦屬之,此時所得之他人文件數可能含本行程者)或實例已失聯(RPC 斷線類錯誤)者不呼叫.
4. **確認會自行結束,否則結束它**:文件皆已關閉且 `Quit` 未拋錯者到此為止,**不另等 Word 之行程消失**(正常之轉檔不因此變慢);其餘(文件關不掉、`Quit` 拋錯、讀不到文件、實例失聯)一律呼叫 `guard.recover(isQuit)`.`isQuit` 為 Word 是否已接受結束(`Quit` 未拋錯,或實例已失聯):是者先等其自行結束,至多 10 秒(`QUIT_GRACE`),否者立即處理.處理之判準與清理同到時之回收(`_recover`,R-WORD-09～11):確認為本行程所起且視窗中沒有他人之文件者結束並清登錄紀錄與 `~$` 檔;他人之文件仍在,或行程未認定者保留並於 stderr 寫明(行程未認定而 Word 已接受結束者不處理亦不印).
5. **收尾停住者有上限**:自結果已定起 30 秒(`CLOSE_LIMIT`,與有無時限無關)仍未結束者,由監看同樣回收並照原結果輸出.涵蓋 `Close`、盤點(含 `getRaisedDocs`)、`Quit` 與其後之釋放 COM 物件.30 秒加上回收(強制結束至多等 10 秒)小於呼叫端後備時限之緩衝 60 秒(R-WORD-08),使後備不致先到.
6. **結果文字不因收尾而變**:轉換成功者仍為 `success`,失敗者仍為原來之原因;收尾之說明只在 stderr.回收至多執行一次(`_recoverSafely`),正在清理時主執行緒先走到結束者,等它做完(`exit`).

why:轉換失敗而 Word 停在訊息視窗或沒有回應時,`Close`、`Quit` 會拋錯或不返回;改前略過其錯誤即結束,Word、文件與訊息視窗永久留下,`DocumentRecovery` 另留一筆.各步驟之耗時實測與兩個上限之取值理由見同族 w-docx2html 之 `sgud/rule/rulebook_word.md`〈收尾〉.

盤點指令:

```
git grep -n --untracked -e "guard.recover(" -e "getRaisedDocs(" -- srcPython
```

判準:命中 3 處.`guard.recover(` 1 處,為 `closeOwnWord` 之最後一步;`getRaisedDocs(` 2 處,為 `wordGuard.py` 之定義與 `closeOwnWord` 內關閉文件之前.

盤點指令:

```
git grep -n --untracked "Dispatch(\|DispatchEx(\|GetActiveObject\|\.Quit(" -- srcPython
git grep -n --untracked "guard.openDoc(" -- srcPython
git grep -n --untracked "docx2pdf" -- srcPython/cv.py
```

判準(命中之註解行除外):取得 Word 只有 `srcPython/cv.py` 之 `wc.DispatchEx('Word.Application')` 一處,無 `Dispatch(`;`.Quit(` 只在 `closeOwnWord`;`guard.openDoc(` 一處且第三個引數為 `True`(唯讀),`cv.py` 內無 `Documents.Open(`;不 `import docx2pdf`(僅註解提及).

驗證法:`test/tools/wordInstance.mjs`(複製自 w-html2docx 之同名檔,本套件增 `startOpenBorrower`,並改 `startVisibleWordWatch` 之判準,見 R-WORD-07)提供他行程 Word、可見視窗監看、停用項目清除等;`test/tools/docxFixture.mjs` 產生夾具 docx(自寫「僅儲存」zip,不加依賴)並提供兩種扣住點:**連結圖**(Word `Open` 後即向伺服器取圖,伺服器扣住則 `SaveAs`(匯出 PDF)卡住,此時 Word **不受理**他行程之 COM)與**附加範本**(`Open` 期間向伺服器取範本,只扣住 GET 時 Word 仍受理他行程之 COM,用於④).〈WDocx2pdf Word instance isolation〉13 案(①③②交錯②同時②同檔④,2026-12-31 增⑤～⑩,2027-01-01 增⑪)見 `test/WDocx2pdf.test.mjs`,與經驗見 `sgud/exp/experience.md`〈Word 實例隔離〉.

## 2.1 時限、回收與結束(共通檔 `srcPython/wordGuard.py`;R-WORD-08～14、16)與另存重試(R-WORD-15)

來源:主控排程第 174 項之推展(2026-12-31),R-WORD-08～14、16 之條號與內容同範本 w-html2docx(範本不用 15 號).`wordGuard.py` 不含個別轉檔器之內容,四個以 COM 驅動 Word 之轉檔器(w-html2docx、w-docx2html、w-docx-split、本套件)所存者**須位元相同,不得只於本套件改寫**,改動時一起換;現行版(2027-01-01)之 sha256 為 `61fdfbec0c27ab4994bffc9a72407f913a67bd98070c84a550a0d40fa0c56215`.呼叫次序寫於其檔頭.`test/unit-wordGuard.test.mjs`、`test/tools/wordGuardProbe.py` 同樣自範本搬入,只改套件名與路徑.⑤～⑪ 為 `test/WDocx2pdf.test.mjs`〈Word instance isolation〉之案.

| 規則 | 內容 | 站點 | 測試 |
| --- | --- | --- | --- |
| R-WORD-08 | 時限由轉檔器執行:呼叫端送 `timeLimit`(毫秒,自轉檔器行程開始起算),大於 0 且至多 2147483647 之數才採用,其餘(省略、0)為不限時.監看在另一執行緒,全程不經 COM(此時 COM 可能無回應).到時回收 Word(R-WORD-09～11),stdout 印 `error: TimeoutError: conversion exceeded <n> ms`,離開碼 1.轉檔完成而仍在關閉 Word 時到時者亦為逾時;到時與正常結束只有先到者算數.JS 端:`opt.timeout`(R-INPUT-07)原樣送出;`execProcess` 之時限為該值加 60000(至多 2147483647),只作後備——Word 不在轉檔器之程序樹內,由 JS 端結束轉檔器時會留下 Word | `WordGuard.begin`、`_watch`、`_claim`、`finish`;`cv.py` 之 `core`;`src/WDocx2pdf.mjs` | `unit-wordGuard`;`unit-cv`;`unit-WDocx2pdfCv`;⑤⑥⑧ |
| R-WORD-09 | 只結束能確認為自己所起之行程:起實例後隨即以唯一之標題列名稱認出其視窗而得行程代號,並持有該行程至結束(不受代號重用影響);結束前再核對映像名為 `WINWORD.EXE`、命令列含 `/Automation`、建立時刻晚於本轉檔器.任一項不符或取不到即不結束,stderr 印 `Word instance is kept since <理由>`.**不得**以前後行程清單之差認定(他行程同時起 Word 時會認錯),不得以映像名結束全部 | `WordGuard.attach`、`_identify`、`_recover`,`judgeWordProcess` | `unit-wordGuard`;⑤⑥(他行程之隱藏 Word 不受影響) |
| R-WORD-10 | 實例內有他人之文件者不結束:以視窗判定(類別 `OpusApp`,含隱藏者;每份文件一個標題含檔名之視窗),扣除本行程所開文件之視窗與無文件之視窗後仍有者即是.正在開啟中而尚未登記之檔以標題之檔名認定,至多 1 個(開檔前已有同名視窗者不開檔,見 R-WORD-16).開檔拋錯至盤點完成之間到時者同一判準:本次之文件於拋錯當下即以視窗登記,不會被當成他人者;拋錯後才出現之同名文件未登記,不會被當成本行程者;開檔期間新出現之同名視窗逾 1 個者無從分辨,皆不登記而保留 Word.登記視窗與取消「正在開啟」為同一把鎖(`_lockDocs`)內之一步,判定等它完成.限制:開檔進行中而本行程之視窗尚未出現時,他人恰新開同名文件者無從分辨.JS 端把 stderr 之 `Word instance …` 附於逾時訊息之括號內 | `countForeignWindows`,`WordGuard.openDoc`;`judgeProcessError` | `unit-wordGuard`;`unit-judgeConvertOutput`;⑦ |
| R-WORD-11 | 強制結束後只清自己造成者:登錄 `Word\Resiliency` 之 `StartupItems`(行程代號與路徑皆符合者)與 `DisabledItems`(本次開始後才有且路徑符合者),以及 `DocumentRecovery`(行程代號與路徑皆符合,且其子機碼於認定行程當下尚不存在者;形式不符者不動),刪後回讀,至多 5 次;`DocumentRecovery` 之子機碼於刪去本次之值後已空者一併移除,尚有他人之值者保留,`DocumentRecovery` 本身不移除;清不掉者(值或子機碼)計入 `resiliency item(s) can not be removed`;`~$` 檔只刪另存前不存在者;Word 於輸出檔同夾自行命名之暫存檔(匯出 pdf 者 `mso<16 進位>.tmp`,另存 docx 者 `~WR*.tmp`,名稱由 `isSaveTempName` 認定)只刪結束前使用中而結束後不再使用者;他行程仍使用中者與本來就無人使用之同樣式舊檔不刪.其他值與檔不動.why:開檔中被強制結束者先留於 `StartupItems`,下一個 Word 啟動時才轉為 `DisabledItems`(範本實測),只清後者會漏;已開啟之每份文件於 `DocumentRecovery` 各留一筆,使用者下次開啟 Word 時據以列出可復原之文件;新起之 Word 會接手行程已不在者並把行程代號改為自己(實測),故另須排除認定行程當下已有之子機碼.各值之結構見 `srcPython/說明.txt` 第 10 條.轉檔器自己被外部強制結束時無從清除,經 `WDocx2pdf()` 者由 R-CONVERT-TEMP-02 處理 | `class Resiliency`,`parseRecoveryItem`,`WordGuard._identify`,`getOwnerFiles`,`isSaveTempName`,`listSaveTemps`,`WordGuard._recover` | `unit-wordGuard`(以假登錄);⑤⑥⑧(⑧含他行程之 Word 開啟同一輸入檔者之紀錄不動) |
| R-WORD-12 | 不列入 Word 之最近使用清單:`Documents.Open` 之第 4 位置引數與 `SaveAs2` 之第 5 位置引數(AddToRecentFiles)皆為 `False`.why:清單共 100 筆,預設每次列入會擠掉使用者自己之項目.本套件改前之寫法實測亦未列入(清單於轉檔前後無增減),仍依共通寫法明給 | `WordGuard.openDoc`,`saveDocAs` | `unit-wordGuard`,`unit-cv`;⑩ |
| R-WORD-13 | 結束方式:結果已定後先放掉全部 COM 參照(不保存例外物件,`gc.collect()`),印結果並沖出,再以 `os._exit(離開碼)` 結束,不經直譯器之終止程序;另由監看把關:結果已定且 Word 已不在而行程仍在者,10 秒後由監看代為輸出並結束.單檔 exe 之解壓夾由其外層行程清除,`os._exit` 不影響(範本實測).why:範本曾見輸出已寫好、Word 已結束而轉檔器仍在,成因未明 | `run`,`getErrorState`,`WordGuard.exit`、`conclude` | `unit-wordGuard` |
| R-WORD-14 | 起實例後、開檔前設 `Visible=False`、`DisplayAlerts=False`、`AutomationSecurity=3`(一律停用巨集).why:自動化起之 Word 預設允許巨集 | `WordGuard.attach` | `unit-wordGuard`,`unit-cv` |
| R-WORD-15 | 另存之暫時性衝突有界重試:只對 scode `-2146823132`、`-2146822828` 重試,至多 5 次,每次等待 300 毫秒乘以 [1,2) 之隨機倍率,每次於 stderr 印一行 `save retry …`;用盡或其他錯誤即拋出原例外(不回成功).次數與間隔不開放為選項.why:兩個 Word 實例同刻另存至同一資料夾時其一可能失敗,稍候重存即成功(範本於另存 docx 實測;範本之條號為 R-WORD-07,本套件該號已用於看門狗判準).本套件匯出 pdf 之自然衝突率實測為 0(`test/tools/saveRaceProbe.py`:兩份樣本各 40 輪、每輪兩個實例同刻匯出至同一資料夾,160 次無一衝突),重試仍照加;JS 端每次呼叫各有專屬輸出夾(R-CONVERT-TEMP-02),同夾之情形只在直接執行 `cv.exe` 時發生 | `isSaveConflict`,`saveAs2WithRetry` | `unit-cv`(假物件、假時鐘);⑨(真 Word 同刻另存 10 輪,只驗結果,不能證明重試有效) |
| R-WORD-16 | 開檔拋錯或回傳空值者.①訊息:回傳空值(`None`)者拋出 `WordOpenError`,為固定之單行英文,寫明完整路徑過長為常見原因,**不含路徑**;Word 拋錯者原樣拋出.why:完整路徑 261 字元以上時 Word 不拋錯而回傳空值(259 可開,260 拋「找不到您的檔案」,實測),不檢查即於其後以 `'NoneType' object has no attribute …` 失敗,看不出原因.②**拋錯不等於沒有開成**:實測字級 1638 點之輸入,Word 拋「Word 無法開始事件」(scode `-2146822286`)而該檔已在實例內並有視窗,不關閉即被當成他人之文件而留下 Word;路徑過長者則實例內沒有該檔.故拋錯或回傳空值之當下,以視窗清單找出開檔期間新出現之同名視窗,恰 1 個者登記為本行程之視窗,全部記入 `raised`;結果已定之後由 `closeOwnWord` 經 `getRaisedDocs` 盤點,路徑與視窗代號皆符者由本行程關閉,原錯誤不變.③**拋錯當下不得以 COM 盤點**(列舉文件、取視窗代號):Word 無回應時不返回,而此時結果尚未定,不在收尾之上限(30 秒)內;視窗清單只讀視窗結構,不經 COM 亦不送訊息,不會停住.④返回時一律取消「正在開啟」之登記(`fpOpening`):本行程之視窗此時已登記其代號,登記留著者其後到時會把他人同名之文件當成本行程正在開啟者而結束該 Word(R-WORD-10).⑤**他人於同一實例先前已開同名文件者,不呼叫 `Open`**,拋出 `WordOpenError`(`a document with the same file name has already been opened in this Word instance by another client`),該文件不動.why(實測):已開同一檔者,再開會把該文件由可寫改為唯讀並回傳它,其後即改動並關閉他人之文件;已開同名之他檔者,Word 跳出可見視窗而不返回.以開檔前之視窗清單判定,只在行程已認定時成立;行程未認定者所列含使用者自己之 Word,照常開檔,所得文件之視窗於開檔前已有者同樣拋錯而不登記 | `WordGuard.openDoc`、`_listWindowsOf`、`_findRaised`、`getRaisedDocs`,`class WordOpenError`;`closeOwnWord` | `unit-wordGuard`〈R-WORD-16〉〈R-WORD-02, 16〉〈R-WORD-10, 16〉,`unit-cv`〈R-WORD-02, 16〉;③(c)⑪ |

盤點指令:

```
git grep -n --untracked -e "TerminateProcess(" -e "os._exit(" -e "DeleteValue(" -e "os.remove(" -- srcPython
git grep -n --untracked -e "AutomationSecurity" -e "Documents.Open(" -e "SaveAs2(" -- srcPython
git grep -n --untracked "saveDocAs(" -- srcPython
```

判準:第一列命中 4 處(結束行程、`os._exit`、刪除登錄值、刪除檔案各一),皆在 `wordGuard.py`;第二列命中 4 處(含常數宣告 1 處),亦皆在 `wordGuard.py`;第三列 2 處(`wordGuard.py` 之定義,`cv.py` 之 `saveAs2WithRetry` 內).
