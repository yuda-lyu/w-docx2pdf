# w-docx2pdf 執行經驗

## 2026-12-31 文件復原之登錄紀錄(dp2039c)

- **只看行程代號與路徑會誤刪他人之項**:新起之 Word 一啟動就接手 `DocumentRecovery` 內行程已不在之項,把行程代號改為自己,約 1 秒內移除.他人先前異常結束而恰為同一檔者,在那 1 秒內看來就是本次所造成,故共通檔另記下認定行程當下(尚未開檔)已有之子機碼,一律不動(R-WORD-11).結構與出現之時點見 `srcPython/說明.txt` 第 10 條.
- **改前不紅之時限案是合理的**:開檔期間到時者本來就沒有這類項目(只有 `StartupItems`),⑥ 於改前亦綠;要見紅須用文件已開成之案(⑤⑧).
- **要驗「他人之項不動」,他行程之 Word 須開著既有檔**:未命名之新文件(含未存文字者)全程沒有任何項目,只以它作對照等於沒驗.`startHeldWord` 之 `fpRead` 即供此用,以唯讀開啟同一輸入檔,其項目與本次者路徑相同而行程代號不同.
- **不可以「位元組數為奇數」判為形式不符**:真實之值總長皆為奇數(1547～1587).假登錄之形式不符案改用「路徑斷在半個字」.
- **逐項改回後不轉紅之檢查即刪除**:原另擋路徑含空字元者,拿掉後無案轉紅;含空字元之路徑本來就不會等於本次之檔,該檢查多餘.
- **python 之改前紅以改前之原始碼跑**:⑧ 直接執行 `srcPython/` 之原始碼而非 `cv.exe`,只換回舊 `cv.exe` 仍會綠;改前版須連 `srcPython/` 一併換回.

## 2026-12-31 時限、共通檔 wordGuard 與執行檔重建(dp2039)

- **匯出 PDF 期間被結束之 Word 留下 `mso<16 進位>.tmp`**:落在輸出檔之資料夾(不是輸入之資料夾),Word 結束後未被占用;另存 docx 者留的是 `~WR*.tmp`.共通檔 `wordGuard.py` 起初只清後者,同日改為兩者皆清(R-WORD-11).`WDocx2pdf()` 每次呼叫各有專屬之輸出夾、整夾刪除之作法照留(R-CONVERT-TEMP-02):轉檔器被外部強制結束時,共通檔沒有機會清除.
- **附加範本扣住逾約 5 秒,Word 會顯示可見之訊息框**(`NUIDialog`),被看門狗結束而使案失敗(`0x800706BE`).開檔期間之時限案只能用 5 秒;需要「他行程先連上、再等到時」者:先扣範本,他行程連上後立即放行,再以連結圖扣住匯出(⑦).為探測而放寬看門狗會使訊息框停在使用者桌面,不可.
- **pdf 像素對拍須交錯執行**:同一支舊 `cv.exe` 對同一輸入,相隔約 25 分鐘之兩次輸出有數千至兩萬餘像素之次像素位移(文字、頁數不變,肉眼看不出),期間本機為遠端桌面工作階段;成因推測為顯示環境改變,未查證.新舊版於同一時段各跑一次即為 0.看到新舊差異時,先以舊版再跑一次,不可直接歸因於改動.
- **改前版跑時限案會真的停住**:舊 `cv.exe` 不認得 `timeLimit`,連測試之收尾也等不到;外層工具到時結束 mocha 後留下 Word 與 `cv.exe`.要取「改前紅」時只跑一案,並於結束後以 PID 核對命令列與建立時刻再清.
- **單檔 exe 之外層被結束時,內層仍在執行**:強制結束呼叫端之 node 後,外層 `cv.exe` 隨之結束而內層繼續,到時照樣結束 Word;但解壓夾 `_MEI*` 與 `fdTemp` 之暫存項目留下.
- **Word 之路徑長度**:輸出路徑至多 255 字元(逾者「字串超過 255 個字元」),輸入路徑至多 259 字元:260 字元者拋「找不到您的檔案」,261 字元以上者 `Documents.Open` 不拋錯而回傳空值(逐一字元實測 258～262、300).改前於其後以 `'NoneType' object has no attribute …` 失敗,改後由共通檔拋出寫明原因之錯誤(R-WORD-16).
- **另存衝突於匯出 pdf 未重現**:兩個實例同刻匯出至同一資料夾 160 次皆成功;以拒絕建檔之資料夾造衝突亦不可行(所得之錯誤碼不是衝突之二碼),故重試之邏輯只以假物件驗.
- **套件升版會使 README 之訊息表過時而測試不紅**:wsemi 之 `chkPath` 新增兩種拒收(孤立代理碼元、上層資料夾含不允許之字元),訊息表之測試只比對它自己列出之輸入,故照樣全綠.升版後須看該函數之 JSDoc 有無新訊息,補輸入後再比對.
- **「輸出夾沒有殘留」之案須先證明殘留本來會發生**:匯出未走到建暫存檔即到時者,輸出夾本來就是空的,有沒有清除都會過.故 `saveTimeoutProbe.py` 於到時當下把使用中之暫存檔名印到 stderr,案內先斷言有 `mso<16 進位>.tmp` 再斷言清空(⑧).
- **自範本複製測試檔會蓋掉本套件之檔頭說明**:`unit-wordGuard.test.mjs` 之第 7、8 行指向本套件之帳本與真 Word 測試檔,複製後須改回;`wordGuard.py` 與 `wordGuardProbe.py` 則須與範本位元相同.

## 2026-12-29 外審發現之修正輪(dq1791)

- **真 `cv.exe` 之不啟動 Word 之探測法**:給不存在之輸入檔**仍會**啟動 Word(`cv.py` 之 `resolvePaths` 不查存在,`.docx` 即走到 `DispatchEx`).要只測到參數回顯,payload 不給 `opt` 鍵:印出回顯後以 `error: 'opt'` 結束.實測(字碼頁 950):簡體、韓文、表情符號、`é` 於回顯即失敗(離開碼 0,`error: 'cp950' codec can't encode …`);繁體、日文假名、`€` 可過.`PYTHONIOENCODING` 對打包後之 exe 無效.
- **唯讀檔之複本**:複本確為唯讀,但 Node 26 之 `unlinkSync` 可直接刪除唯讀檔,`finally` 之清除不會因此失敗.外審所稱之殘留以現用之 Node 重現不出來,不加改權限之步驟,只加測試釘住.
- **`chkPath` 之 `file` 與 `winName` 各管一段**:`file` 只看最末段與整體形式,`winName` 看每一段但不看分享根與管道;`\\.\C:\…` 兩者皆放行.三者併用才等於寫出函數之拒收範圍.`winName` 須對**絕對路徑**判,相對路徑看不到工作目錄之名稱.
- **固定訊息會吃掉原因**:wsemi 檔案函數之輸入檢測失敗以說明字串(不是 Error)回報,經 `chkFsResult` 後沒有 `code`,使用端只看到 `failed to …`.入口對齊後三站仍有走得到者(`fpIn` 為磁碟區 GUID 寫法),故把說明字串附於訊息之後.
- **替身加了必要條件後,修前紅會失真**:替身改為「沒有專屬設定檔即失敗」,改前之 `src` 使 25 案紅,其中 14 案只是連帶失敗.另以不要求設定檔之替身再跑一次,11 案紅,才是各案自身之原因.
- **長行解析之平方時間**:原寫法 `/^\{'type': .*?, 'message': (.*), 'traceback': \[.*\]\}$/` 對重複 `, 'message': ` 而無結尾之單行,64 KB 0.25 秒、128 KB 1.0 秒、256 KB 3.7 秒;改字串搜尋後 1 MB 0.3 毫秒.測試以本行程之 CPU 時間設上限,不受他行程占用影響.

## 2026-12-07 真 Word 隔離案④之隨機失敗:根因為測試之看門狗(排程第 955 項,R-WORD-07)

- **現象**:〈④本行程之Word被他行程(舊寫法Dispatch)連上並開文件時…〉單案連跑間歇失敗(前輪紀錄 5/20～7/29,約 25～35%;本輪對原碼連跑 base-a 為 2/10,其餘 30 回合之診斷複本 0 失敗——失敗率隨閃現頻率、輪詢相位與機器負載而變),訊息為 `[E_CONVERT_FAILED] (-2147023170, '遠端程序呼叫失敗。')`(`0x800706BE`)、`Open.SaveAs` 之 `AttributeError`,或他行程端之 `ATTACHED / OPENFAIL`(`0x800706BA`).前兩輪誤判為「R-WORD-02 已知限制(他行程連上之瞬間競爭)」,實測不成立.
- **根因(測試缺陷,產品無涉)**:`startVisibleWordWatch` 每 200 毫秒輪詢,**首次見到任何可見視窗即結束該自動化實例**.④之附加範本取不到時,Word 會閃出一個可見之「Microsoft Word」訊息框(類別 `NUIDialog`,約 350×130,**實測 13～223 毫秒後自行消失**,轉檔照常完成);輪詢相位恰看見它時,正在轉檔之實例被 `taskkill`,表現為上列 RPC 失敗,與可見視窗無表面關聯.
- **證據鏈**(去識別之回合數):①以「不結束實例、只記 `VISIBLE`」之看門狗連跑,112 回合 0 失敗;②結束型看門狗重現 30 回合 2 失敗,**失敗之 2 回合皆有 `VISIBLE NUIDialog`＋`KILLED`,看門狗未見到視窗之回合 0 失敗**;③以「附加範本改回應有效範本」放大閃現(70 回合 49 回合閃現),原看門狗 4/20 失敗(4 次皆 `VISIBLE`＋`KILLED`,看見閃現之回合全敗、未看見者全過),終版看門狗 0/20(其中 10 回合閃現,皆只記 `VISIBLE`,無 `STUCK`、`KILLED`);修後於真測試檔連跑 40 回合 0 失敗,全套兩次 87 passing／1 pending／0 failing;④確定性對照:原看門狗結束一個只可見 0.3 秒之實例、新看門狗不結束,且同一實例可見逾 5 秒時新看門狗仍結束(保護桌面之功能保留).
- **被否決之假設**:「夾具之範本應回有效 dotx,以免 Word 彈框」——反使閃現頻率升高(49/70 對 約 3/72),不是消除;已還原,僅作放大器於 `tmp` 內實驗.「他行程連上之競爭」——去掉看門狗之結束動作後 112 回合 0 失敗,且 `cv.exe` 之收尾路徑未被走到失敗.
- **處置**:看門狗改「首次見到只記 `VISIBLE`,連續可見逾 5 秒才 `STUCK` 並結束自動化實例」;`visibleSince` 只認 Word 主視窗(`OpusApp`)與 `STUCK`/`KILLED`,並等到無待判視窗之一輪(`TICK <n> 0`)才回;失敗訊息帶看門狗行(`whyFailed`).**未用重試或放寬之斷言**:被擋之缺陷(主視窗誤顯示、卡住之對話框)仍擋,只是不再把「閃現」當缺陷.
- **兄弟套件**:w-docx-split、w-docx2html 之④以 `startBorrower`(非附加範本扣住)製造「轉檔進行中」,無此閃現,實測各 20 回合 0 失敗;但共用同一支「見到即結束」之看門狗,屬潛在風險(列建議,不改).
- **方法教訓**:①「隨機失敗」先確認**每個失敗回合共通之旁證**(此例為看門狗之 `VISIBLE` 行),再談 Word 內部競爭;②判斷看門狗類工具之副作用:凡「見到即採取動作」之監視者,須確認被它動作之對象在正常路徑下是否會短暫觸發它;③為重現而放大觸發條件(此例以有效範本放大閃現)時,放大器本身要先驗(對照組比例),不可當成修法;④驗證修法須「舊新看門狗各跑放大情境」之前後對照,不能只看修後 0 失敗(失敗率 25～35% 時 10 回合全過之機率仍約 1～6%;失敗率若只有 5%,30 回合全過之機率亦約 21%——故以放大情境與確定性對照補強,並累積回合數).

## 2026-12-06 續輪:`fpOut` 以檔案身分比對 `fpIn`(排程第 916 項,R-INPUT-02 第②層)

- **前輪列為限制之別名,實測皆會毀 `fpIn`**(前輪版＋替身轉檔器,`fpIn` 之 sha256 變、首行成 `%PDF-1.4`):UNC 管理分享(`\\localhost\C$\…`、`\\127.0.0.1\C$\…`,`fpOut`、`fpIn` 兩向)、8.3 短名(原檔名消失,只剩短名)、經 junction 之資料夾(兩向);硬連結只取代 `fpOut` 之名稱,`fpIn` 不變但仍回 `'ok'`.本機環回之管理分享可達(`fs.existsSync` 為真).
- **做法**:`getFileId`(`statSync(fp, { bigint: true })` 之 `dev:ino`,跟隨連結;`ino` 為 0 或失敗回 `''` 不判),`fpOut` 已存在才有身分可比.依 `fs` 注入(第 2 參數,預設內建)才測得到「`ino` 為 0」「拋錯」「`ino` 超過安全整數」三種,真檔案系統產不出.
- **兩層互為備援之測法**:身分比對上線後,「`fpOut` 為已存在之別名」皆被它擋下,字串比對層之變異(拿掉、改原字串、不正規化 `\\?\`、不含 `includeSelf`)在一般配置多數存活——補「只有字串比對抓得到」之案(`fpOut` 不存在而位於 `fpIn` 之下,5 種寫法),並以**停用身分比對之配置**(把 `idOut` 固定為 `''`)加 `--grep` 只跑字串比對所屬之案各跑一次變異;`includeSelf` 一項於一般配置仍存活(同一路徑必存在,身分層必擋),於停用配置被殺,是備援關係而非測試缺口.
- **取 8.3 短名勿經 `cmd` 傳整條中文路徑**:以 `dir /x` 於該夾列出(`cwd` 設該夾),取最末段之 ASCII 短名,再與夾路徑相接.
- 檔案符號連結需權限(本機無),該案 `this.skip()` 而 pending;`fpOut` 為符號連結時,第②層因跟隨連結而判同一檔,未跟隨者(`fpIn` 之連結)仍由 `fsIsFile` 拒收.

## 2026-12-06 入口檢測與寫出(排程第 916 項,R-INPUT、R-CONVERT-WRITE)

- **指向同一檔之寫法,實測**(夾具上以 `fsCopyFileSafe` 寫入該寫法,看原檔是否被取代):大小寫不同、`\\?\` 前綴、junction、8.3 短名**皆會取代原檔**;尾端加點或空白不會(Node 以 `\\?\` 形式呼叫系統,成為另一個字面檔名),`::$DATA` 寫入失敗.`isPathInside` 對 `\\?\C:\…` 與 `C:\…` 判為不同根而回 false,故兩邊先過 `path.toNamespacedPath`;junction 與 8.3 短名不在其能力內(列限制).
- **探測 8.3 短名勿經 `cmd` 取得整條短路徑**:中文系統之 `cmd` 輸出為 Big5,以 utf8 讀回即成亂碼路徑,交給會自動建上層資料夾之寫入函數(`fsCopyFileSafe`)就在夾具外建出雜訊資料夾(本輪發生一次,即時刪除).只把**最末段**換成短名(上層沿用長名),寫入前先確認目標存在.
- **`fsCreateFolder` 對已存在之 junction 資料夾回 error**(`fsIsFolder` 不認連結資料夾):加 `chkFsResult` 前須先以跟隨連結之判定略過,否則把原本可用之 `fdTemp` 設定改壞.
- **`fsCopyFileSafe` 與就地覆寫之差異**:目標被任何行程開著(含 share delete 之一般開啟)即改名失敗;唯讀目標失敗;檔名超過約 229 字元失敗(暫存名＝完整檔名＋約 25 字元).「就地覆寫」之變異只有「目標被開著時」那一案殺得掉——唯讀與來源讀不到兩案對就地覆寫同樣失敗.
- **不裝 LibreOffice 而走完整成功路徑**:`test/tools/fakeSoffice.mjs` 以 Windows 內建 `csc.exe` 編出替身 `soffice.exe`(`execProcess` 不經 shell,`.cmd` 起不來);輸入內容以 `DENY-READ` 起首時對輸出加拒讀 ACL,得到「轉檔成功但寫出失敗」之確定情境.
- **「來源讀不到」之確定製法**:`fs.openSync(fp, fs.constants.O_RDONLY | 0x10000000)` 持檔,`fsIsFile`(lstat)仍為 true 而複製得 `EBUSY`.

## 轉換失敗判定與暫存清除(2026-11-11,dp410,規則 R-CONVERT-RESULT / R-CONVERT-TEMP)

- **派工描述與實況不符,實測為準**:派工寫「轉換失敗是於 stdout 印 `error: <原因>`」.真 `cv.exe` 對非 docx 與損毀 docx 之實際輸出為三段——①輸入參數字典回顯(含輸入路徑)②錯誤字典單行 `{'type': <class 'pywintypes.com_error'>, 'message': "(-2147352567, '發生例外狀況。', (0, 'Microsoft Word', '檔案似乎已毀損。', 'wdmain11.chm', 25272, -2146822496), None)", 'traceback': [...]}` ③`success`;**無 `error:` 行**(離開碼 0).原因:`cv.py` 之 `cv()` 吞掉例外,`core()` 無從得知而仍印 `success`;`error:` 只出現在外層失敗(argv、base64、JSON、編碼).照範本只比對 `error:` 會判成功(仍靠輸出檔不存在兜住,但拿不到 Word 診斷).故 `judgeConvertOutput` 除 `error:` 行外,另辨識錯誤字典行並取其 `message`(Python repr 還原)為原因.修後 reject 值與 w-docx2html 之 `[E_CONVERT_FAILED] (-2147352567, '發生例外狀況。', (0, 'Microsoft Word', '檔案似乎已毀損。', …), None)` 相同.
- **輸出為 ANSI 字碼頁**(中文系統 big5):`execProcess` 須 `codeCmd: 'auto'`,否則 Word 診斷變 `�`(變異 W4 實測被殺).回顯行亦含輸入路徑,故判定結果不得回顯其餘輸出.
- **暫存殘留的真正範圍**:不只轉檔失敗——`ensureBins` 拋出(離線無快取)時,輸入複本也已複製而不清;改 `try … finally`,複製放在 `try` 內第一句.`fsCopyFile`／`fsDeleteFile` 皆不拋錯(回 `{ error }`),故複製置於 `try` 前後在行為上等價(變異 W7 存活,屬等價變異).
- **輸出暫存檔存在而 reject 之真實路徑**:`fpOut` 為既有資料夾時,Word 轉檔成功、`fsDeleteFile(fpOut)` 回 `{ error }`(不處理)、`fsCopyFile` 回 EPERM 而 reject——此時輸出暫存檔存在,用於驗證 `fpOutTemp` 之清除(變異 W3 被殺);真 Word 無法使 `fpOutTemp` 在轉檔失敗時存在.
- **假啟動檔(LibreOffice 模式未裝)**:`opt.fpExeLibreOffice` 可指任一執行檔.離開碼非 0 用 `process.execPath`(`node --headless …` 以 9 結束);**不可用 `cmd.exe`**(其進入互動模式等 stdin,spawn 永不結束,逾時後孤兒行程使 mocha 與 `quiet-run` 不退出,需手動結束該 `cmd.exe`);離開碼 0 且無輸出用 Git 附之 `true.exe`(無則略過該案).
- **等價變異**:`judgeConvertFile` 去掉 `isFile()` 存活——NTFS 資料夾 `size` 為 0,已被 `size > 0` 擋下;保留 `isFile()` 作語意明示.
- `quiet-run --lock` 對含真 Word 之 mocha 自動歸類為 Word 鎖(取得時印 `lock(Word)`);變異腳本於 `tmp/dp410/mutate.mjs`(副本置 `tmp/dp410/mut/<名>/`,以 `node <repo>/node_modules/mocha/bin/mocha.js` 於副本執行,Word 類變異需複製 `bin/cv.exe`).

## 2026-11-11 Word 實例隔離(排程第 408 項,範本 w-html2docx 之 hd408)

- **根因**:原 `cv.py` 呼叫第三方 `docx2pdf` 0.1.8 之 `convert`,其 `windows()` 為 `win32com.client.Dispatch("Word.Application")`＋轉完 `word.Quit()`(`keep_active` 預設 False).`Dispatch` 先 GetActiveObject 連上已登錄於 ROT 之 Word,故借用他行程/使用者之 Word,並於轉完 `Quit()` 關掉它(修前 exe 之④紅測:對方持有之文件隨實例消失,讀取得 RPC 伺服器無法使用 0x800706BA;③紅測:例外後他行程之 Word 文件數由 1 變 2,即修前於借用之實例內開了文件而不關閉).該套件另有:例外時不關文件亦不 Quit(讀碼:殘留 WINWORD)、不設 `DisplayAlerts`(讀碼).已改為本套件自寫(`DispatchEx`、唯讀開啟、`closeOwnWord`),轉出方式(`SaveAs`,`FileFormat=17`)不變.
- **docx 輸入之「轉檔進行中」確定時點有兩種,性質相反**:①*連結圖*(`a:blip r:link` 指向 http):Word 在 `Open` 後約 0.1 秒向伺服器取圖,`Open` 先返回,伺服器扣住則 `SaveAs`(匯出 PDF)卡住,此時他行程之 `GetActiveObject` 亦被擋住(連 ATTACHED 都印不出),要等匯出結束;用於「轉檔中另有別的行程/Word」之案(①②③).②*附加範本*(`settings.xml` 之 `w:attachedTemplate` 指向 http):`Open` 期間 Word 依序發 `OPTIONS /`、`OPTIONS /`、`HEAD`、`GET`,只扣住 GET 時 Word 仍受理他行程之 COM(Add/Open 可行);**扣住 HEAD 或所有請求則不受理**(`wordInstance.mjs` 之 `startHoldServer` 會扣住 `/hold.png` 之任何方法,故④另寫只扣第一個 GET 之 `startGetHoldServer`).
- **④他行程連上轉檔器之 Word 並持有文件**:不能用 `startBorrower`(Documents.Add 後寫文字):Word 忙於 `Open` 時寫入文字持續被拒,而轉檔器 `Open` 完成時 Word 會關閉未更動之空白新文件(實測 `words []`、轉檔器照常 Quit,看起來像「保留失敗」);改用新增之 `startOpenBorrower`(開啟一份既有檔並持有,結束時讀 `DOCS <實例文件數> <檔名>`).忙碌中 PowerShell 屬性語法讀不到型別資訊(`$d.Name` 得空值),故開啟時不讀屬性、結束時才以 `InvokeMember` 讀.
- **同形陷阱**:Word 忙於他人之 `Open` 時,以 `InvokeMember` 取 `Documents` 再呼叫 `Open` 實測失敗(OPENFAIL「無法在值為 Null 的運算式上呼叫方法」),直接 `$w.Documents.Open(...)` 則可行;兩種寫法之可行性以實測為準,勿憑印象.
- **測試腳手架**:`test/tools/docxFixture.mjs` 以自寫「僅儲存」zip 產生夾具(不加依賴);各案以不同頁數(1、2、3 頁)區分輸出出自哪個來源(`pdfInfo` 之 `/Count`).修前 exe 之紅測:②交錯與④因 `Quit()` 等待而逾時(180 秒/案),整組約 12 分鐘;修後約 35 秒.
- **模擬夾**(第二段前驗證全套):`tmp/` 下複製套件(不含 `node_modules`、`.git`、`tmp`、`dist`、`docs`)並將清單改為新 exe 之 sha256／大小;不需連結——模擬夾位於 repo 之 `tmp/` 內,Node 自上層 repo 根解析 `node_modules`;以 `node <repo>/node_modules/mocha/bin/mocha.js` 於模擬夾執行(`npx mocha` 在模擬夾會把它當專案根而找不到本機 mocha).
- **Git Bash 把以 `/` 開頭之引數轉成路徑**(如 `/c`、`/hold.png` 變成 `C:/Program Files/Git/...`):經 node/cmd 傳這類引數時加環境變數 `MSYS_NO_PATHCONV=1`.

## 2026-10-28 外部執行檔改造(制式規格,B 類)

- **原有 `test/WDocx2pdf.test.mjs` 之 `convert` 在本機修前即紅**:轉出 PDF 為 135319 位元組,`test/ztmpTrue.pdf` 為 90895(兩者皆為 Microsoft Word 2021 產生之 1 頁 `%PDF-1.7`,頁數與檔頭相同,差在字型內嵌等機器差異).該案以「檔案大小相等」為斷言,屬現狀指紋且隨機器而異,與外部執行檔改造無關(改造前後轉出同為 135319).斷言未動,待裁示.
- **含外部執行檔之功能測試不連外網**:`WDocx2pdf.test.mjs` 於 `before` 把 `bin/cv.exe` 複製到 `test/_tmp/WDocx2pdf/mirror/<pkg>/<sha256>/cv.exe`,並設 `W_BIN_MIRROR`、`W_BIN_CACHE`(指 `test/_tmp`)、`W_BIN_OFFLINE=1`,`after` 還原環境變數並刪資料夾.mocha `--parallel` 為每檔一個 worker,環境變數只影響該 worker,但仍須還原.
- **`npm pack --dry-run` 會把 `test/_tmp` 內之檔算進包**(`.npmignore` 存在時 `.gitignore` 不生效):測試並行時 `unit-binManifest` 的 T1 可能撞上 `unit-ensureBins` 在 `test/_tmp` 內的快取執行檔而偶發紅,故 `.npmignore` 須列 `test/_tmp`.
- **UMD 的 `pkgRoot`**:`src/ensureBins.mjs` 以 `import.meta.url` 推套件根(`..`);w-package-tools 建 UMD 時把 `import.meta.url` 換成產物檔位置,`dist/` 與 `src/` 同在套件根下一層,兩者皆對.已以 `toolg/gDistRollup.mjs` 相同設定建置至 `./tmp` 驗證(`module.exports` 仍為函數、帶 `ensureBins`、`pkgRoot` 正確).wsemi 的 `fsEnsureBins` 引入 `crypto`、`stream`、`stream/promises`、`url`,須列為 rollup external/globals,否則 UMD 全域名猜錯.
- **預設匯出須仍為函數**:UMD 的 `module.exports` 現為 `WDocx2pdf` 函數;若改成具名匯出會變成 `{ default, ensureBins }` 而弄壞既有 `require`／`import` 用法,故 `ensureBins` 以屬性掛在函數上.
- **`quiet-run --lock` 等鎖時間不定**(實測 1～11 分):依需要把驗證合併成少數幾次執行;紅燈證據中,單一 mocha 指令字串內的 `;` 不會被當作 shell 分隔(quiet-run 將其視為參數),需分開執行.
- **`git rm --cached` 會動到索引**:要刪工作樹檔案直接 `rm`,不要為了「確認」而先 `git rm --cached`(本輪誤用一次,以 `git restore --staged` 還原,未提交).
- `toolg/gDistRollup.mjs` 第 2 行 `getFiles` 為既有未使用之 import(eslint `no-unused-vars`),非本輪造成,未動.
- wsemi 1.9.64 起 `E_OFFLINE_MISSING` 之訊息只列檔名並指向「this error 之 `missing` 欄位」,但 `WDocx2pdf()` 以字串 reject、無此欄位,透傳會誤導,故該碼之字串由包裝自組(只含檔名與「呼叫 `ensureBins()` 讀 `err.missing[]`」);測試改驗 `err.missing[]` 欄位與「訊息不含 sha256、路徑」,字串案另於同環境呼叫 `WDocx2pdf.ensureBins()` 驗其 `err.missing[0].cachePath`;包裝之 2 式變異(字串夾帶快取路徑、改回透傳)皆被字串案殺.

## 歷次驗證紀錄(2026-12-29 自 `state.md` 逐字移入)

- 2026-12-07(排程第 955 項,只改測試,`src/` 未動):案④單案連跑(經 Word 鎖)終版看門狗 40 回合 0 失敗(其中 30 回合為其後僅改註解與斷言訊息之前一版);放大閃現情境(夾具回有效範本,tmp 內實驗)原看門狗 4/20 失敗(皆 `VISIBLE NUIDialog`＋`KILLED`)、終版 0/20;全套 `npm test` 兩次皆 87 passing／1 pending／0 failing(pending 為檔案符號連結案,同改前基準);eslint 0;`src/` 未動故機械變異檢查不適用.兄弟套件 w-docx-split、w-docx2html 之④各連跑 20 回合 0 失敗(只讀).
- 2026-12-06(排程第 916 項續輪,`fpOut` 以檔案身分比對 `fpIn`):全套 `npm test`(經測試鎖,含真 Word)87 passing／1 pending／0 failing(前輪 81;新增 7 案:6 過、1 pending=檔案符號連結需權限);首次全套另見 1 紅,為既有不穩定之真 Word 隔離案④(HEAD 原碼、前輪版、現行皆約 25～35% 失敗率,見下〈已知缺口〉);修前紅(前輪版)29 案中 5 紅;變異 51 式殺 50,存活 1 式(`includeSelf`)為互為備援,於停用身分比對之配置被殺.
- 2026-12-06(排程第 916 項):全套 `npm test`(經測試鎖,含真 Word)81 passing／0 failing／0 pending(改前基準 59);新增 22 案(改前碼 16 紅、6 綠);變異 34 式全殺;L3:改前改後以真 Word 轉 2 份 docx(1 頁、3 頁)之 pdf 遮蔽建立時間與文件識別後逐位相同;UMD 於 tmp 建置冒煙通過(未重建追蹤中之 `dist/`).
- 2026-11-18(跟跑 wsemi 1.9.64,V20):離線缺檔(`E_OFFLINE_MISSING`)之訊息不再含 sha256、大小與路徑,測試改驗 `err.missing[]` 欄位(含有鏡像時之 `mirrorPath`),`WDocx2pdf()`(`mode='MicrosoftOffice'`)之字串改為只含檔名與「呼叫 `ensureBins()` 讀 `err.missing[]`」之固定說明,README〈外部執行檔〉已補放置位置之讀法;全套 `npm test` 59 passing／0 failing(修前 58 passing + 1 failing);包裝之 2 式變異(字串夾帶快取路徑、改回透傳)皆被 `unit-WDocx2pdfTemp` 之字串案殺.

- 2026-11-11(排程第 410 項):全套 `npm test`(經測試鎖)59 passing／0 failing(5 檔:`unit-binManifest`、`unit-ensureBins`、`unit-judgeConvertOutput`、`unit-WDocx2pdfTemp`、`WDocx2pdf`);新增 33 案(修前:不需 Word 之 4 案與真 Word 之 3 案紅,見 `sgud/exp/experience.md`);變異 24 式中 22 式被殺,存活 2 式皆為等價變異(`judgeConvertFile` 去 `isFile()`、複製置於 `try` 前).
- 現況(2026-12-15,wsemi 1.9.114;未發布): `src/ensureBins.mjs` 只把使用端之 `opt` 以 `callerOpt` 交給 wsemi `fsEnsureBins`,由 wsemi 一處檢測(非一般物件或不可讀即以 `E_ARG` 拒收,只取自有屬性、每鍵讀一次,不收 `pkgRoot`、`floatingManifestUrl`),本套件不自行解構.測試 `test/unit-ensureBinsOpt.test.mjs`(4 案).
- 2026-11-11(排程第 408 項):模擬夾(新 `cv.exe`＋清單改為其 sha256／大小)全套 26 passing／0 failing(isolation 6 案另重複 3 次皆綠);修前 exe 之 isolation 6 案全紅;L3:新舊 exe 轉 4 份 docx(`ztmp`、含表格圖片頁碼之 4 頁、3 頁、7 頁)之 PDF 頁數、頁尺寸、各頁文字、字型皆相同.repo 內 `npm test`(清單未重產)10 passing／11 failing(預期,見上).
