# w-docx2pdf 規則帳本:轉檔成敗、暫存清除與寫出

本檔為 `rulebook.md` 之分冊(2026-12-29 依類型拆出,節號與條號不變).

## 3. R-CONVERT 轉檔成敗之判定與暫存清除(2026-11-11 導入)

來源:主控排程第 410 項(dp410,同形盤查;範本為 w-docx-split 之 R-SPLIT-RESULT-01 與 w-docx2html 之 R-CONVERT-RESULT-01).原 `WDocx2pdf.mjs` 不取 `cv.exe` 之輸出,僅靠 `fsIsFile(fpOutTemp)` 兜住失敗,reject 只有固定字串 `can not convert`,Word 之錯誤原因遺失;且失敗路徑(含取不到 `cv.exe` 而拋出)皆不清暫存,每次失敗都在 `fdTemp` 留下使用者文件之複本.

| 規則 | 內容 | 站點 | 測試 |
| --- | --- | --- | --- |
| R-CONVERT-RESULT-01 | 單一擁有者:轉檔成敗之判定只在 `src/judgeConvertOutput.mjs`(`judgeProcessError` 將執行 `cv.exe` 之 reject 轉為本套件之訊息、`judgeTimeoutError` 判逾時、`judgeConvertOutput` 判離開碼 0 之輸出、`judgeConvertFile` 判輸出檔);失敗碼 `E_CONVERT_FAILED` 與格式 `[E_CONVERT_FAILED] 原因` 僅其 `failMsg` 一處;他處不得另寫判定或失敗字串 | `src/judgeConvertOutput.mjs`;使用處 `src/WDocx2pdf.mjs` | `test/unit-judgeConvertOutput.test.mjs` |
| R-CONVERT-RESULT-02 | 失敗通道(MicrosoftOffice):`cv.exe` 成功印 `success` 且離開碼 0,失敗印單行 `error: <原因>` 且離開碼 1(`WordGuard.exit`;原因為例外之文字,換行與 tab 折為空白,**不加例外類別名**,使對外訊息同改前);stdout 與 stderr 皆為 utf-8,不印輸入參數.離開碼非 0 者 `execProcess` 以 `code[N]:\n<輸出>` reject,`judgeProcessError` 取第一個 `error:` 行之原因組成 `[E_CONVERT_FAILED] 原因`;`error:` 後沒有文字者為 `cv.exe reported an error`,沒有 `error:` 行者為 `cv.exe ended abnormally (exit code N)`;`spawn[…]`(未能啟動)原樣回傳.離開碼 0 者 `judgeConvertOutput` 仍 fail-closed:有 `error:` 行即失敗,須有整行為 `success` 才成功,空輸出、未知輸出、非字串一律失敗.皆不回顯其餘輸出.`codeCmd` 用 `'auto'`:先以 utf-8 嚴格解碼,不成才用系統字碼頁,故 `cv.exe` 改 utf-8 後不需改為 `'ansi'`.stderr 之 `Word instance …`、`save retry …` 不影響判定 | `judgeProcessError`、`judgeConvertOutput`;`src/WDocx2pdf.mjs` 之 `execProcess(prog, b64Input, { codeCmd: 'auto', timeout })`;`cv.py` 之 `getErrorState`、`run` | `unit-judgeConvertOutput`;`unit-WDocx2pdfCv`;`unit-cv`;〈when cv.exe fails internally〉非 docx、損毀 docx(真 Word:訊息含 Word 診斷、無 U+FFFD、不含路徑) |
| R-CONVERT-RESULT-03 | 判成功後仍驗輸出暫存檔(存在、為檔案、大小 > 0),否則 `[E_CONVERT_FAILED] output file was not generated or is empty`(固定說明,不回顯路徑);MicrosoftOffice 與 LibreOffice 兩模式共用 | `judgeConvertFile`;`src/WDocx2pdf.mjs` | 單元 `judgeConvertFile`;`unit-WDocx2pdfTemp`(LibreOffice 假啟動檔離開碼 0 且無輸出) |
| R-CONVERT-RESULT-04 | reject 型態:取不到 `cv.exe` 為字串 `[code] message`(`ensureBins` 帶 `code` 之 Error 轉成;同 w-docx-split、w-html2docx、w-docx2html;主控 2026-11-11 裁示,回饋 #4、#7);轉檔失敗見 R-CONVERT-RESULT-02、05;轉檔程式無法啟動與 LibreOffice 之離開碼非 0 為 `execProcess` 之 `spawn[…]:…`、`code[N]:…` 原樣;暫存夾、輸入複本、輸出寫出之檔案操作失敗為 `<訊息> (code <錯誤碼>)`(R-CONVERT-WRITE-01);參數檢測為說明字串(R-INPUT).**各種 reject 皆為字串**(2026-12-31 起;原檔案操作失敗為 `Error` 物件).JSDoc `@returns` 與 README〈轉檔失敗之回報〉須同步.**離線缺檔之字串不帶路徑與 sha256**(V20,2026-11-18):wsemi 之訊息指向錯誤物件之 `missing` 欄位而字串無此欄位,故 `E_OFFLINE_MISSING` 之字串由包裝自組為 `[E_OFFLINE_MISSING] offline: cv.exe is not in the cache or the mirror; …call ensureBins() … read the err.missing[]…`,其他錯誤碼沿用 wsemi 之訊息 | `src/WDocx2pdf.mjs` | 〈when cv.exe fails internally〉(`fpOut` 為資料夾);`unit-WDocx2pdfTemp`(`E_OFFLINE_MISSING` 字串:含檔名與說明、不含 sha256 與路徑,並以 `WDocx2pdf.ensureBins()` 之 `err.missing[]` 驗放置位置) |
| R-CONVERT-RESULT-05 | 逾時:兩種模式同受 `opt.timeout` 管制,reject 皆以 `[E_CONVERT_FAILED] TimeoutError: conversion exceeded <毫秒> ms` 起首.MicrosoftOffice:由 `cv.exe` 自行到時(R-WORD-08),其對 Word 之處置(`Word instance …` 各行)附於括號內;`cv.exe` 逾後備時限者由 `execProcess` 結束,括號內為 `cv.exe did not end by itself and is terminated, its Word instance may be left`.LibreOffice:由 `execProcess` 到時結束整個程序樹(`soffice.exe` 所起之 `soffice.bin` 在其內),沒有括號;訊息之毫秒一律為 `opt.timeout` 之值,不是後備時限 | `judgeTimeoutError`、`judgeProcessError`;`src/WDocx2pdf.mjs` 之兩處 `execProcess` | `unit-judgeConvertOutput`;`unit-WDocx2pdfCv`(替身 `soffice` 另起子行程,到時兩者皆結束,專屬設定檔夾與暫存檔清除) |
| R-CONVERT-RESULT-06 | 套件不自行輸出至主控台:`src/` 內沒有 `console` 之呼叫(範例與註解除外),失敗原因只在 reject 之字串 | `src/` 各檔 | `unit-WDocx2pdfCv` |
| R-CONVERT-PROFILE-01 | LibreOffice 每次呼叫用專屬之使用者設定檔:第一個引數為 `-env:UserInstallation=<file URL>`,資料夾為 `fdTemp` 下之 `docx2pdf_<id>_profile`(id 同本次暫存檔),由 LibreOffice 自行建立;網址一律以 `pathToFileURL` 產生,不自行串接(空白、非 ASCII、`#`、`%` 須跳脫).why:共用預設設定檔時,已開啟之 LibreOffice 或同時之呼叫會接手本次之工作或互搶設定檔.**未於真機驗證**(本機未裝 LibreOffice) | `src/WDocx2pdf.mjs` 之 LibreOffice 分支 | `unit-WDocx2pdfTemp`〈LibreOffice profile folder and cleanup〉(網址可還原、同時兩次用不同夾) |
| R-CONVERT-TEMP-01 | 暫存清除:輸入複本 `fpInTemp`(`docx2pdf_<id>.docx`)、輸出暫存 `fpOutTemp`、Office 模式之專屬輸出夾 `fdOutTemp`(R-CONVERT-TEMP-02)與設定檔資料夾 `fdProfile`(`docx2pdf_<id>_profile`)僅本次呼叫擁有(名稱含亂數),任何返回路徑(成功、取不到 `cv.exe` 而拋出、各 reject,含逾時)皆於 `finally` 清除;**不刪 `fdTemp` 資料夾本身**(可能為呼叫端共用),**不動他次呼叫之暫存檔**(不得以前綴掃刪);以 `fsDeleteFileSafe`、`fsDeleteFolderSafe` 刪除(被占用者有上限重試,不拋錯,不存在視為成功),仍刪不掉者留下而**不改變本次之結果**,README 據實寫明.唯讀之 `fpIn` 其複本亦為唯讀,現用之 Node 可直接刪除,不另改權限 | `src/WDocx2pdf.mjs` 之 `try … finally` | 〈when cv.exe fails internally〉(失敗後 `fdTemp` 只剩他次暫存檔;`fpOut` 為資料夾時輸出暫存亦清除;其後正常 docx 無殘留);`unit-WDocx2pdfTemp`(取不到 `cv.exe`、LibreOffice 兩失敗路徑、他次暫存檔與資料夾保留、短暫占用與持續占用、唯讀輸入);`unit-WDocx2pdfCv`(逾時) |
| R-CONVERT-TEMP-02 | Office 模式之輸出暫存放於本次專屬之資料夾 `<fdTemp>/docx2pdf_<10 碼亂數>/o.pdf`,起轉檔器前才建立,結束後整夾刪除.why:匯出 pdf 期間被結束之 Word 會於輸出檔之資料夾留下自行命名之 `mso*.tmp`(實測).逾時者由 `cv.exe` 清除(R-WORD-11),但 `cv.exe` 自己被外部強制結束時無從清除;直接放在共用之 `fdTemp`(可能為使用者之資料夾)時分不出是哪一次呼叫者,不得以樣式掃刪,放在專屬資料夾者才能整夾刪除.名稱取短:Word 所收之輸出路徑至多 255 字元,而輸入複本之完整路徑至多 259 字元,兩者合計使 `fdTemp` 之絕對路徑至多 223 字元(實測 223 成功、224 失敗;原為 220,由輸出暫存之檔名所限) | `src/WDocx2pdf.mjs` 之 `fdOutTemp` | `unit-WDocx2pdfCv`(替身於輸出夾另寫一檔;兩次呼叫用不同之夾);⑤⑥⑧ |

盤點指令:

```
git grep -n -e "execProcess(" -e "console\." -- src
git grep -n "E_CONVERT_FAILED\|can not convert" -- src README.md
git grep -n "fsDeleteFileSafe(\|fsDeleteFolderSafe(\|fsDeleteFile(" -- src
git grep -n "UserInstallation=" -- src
```

判準:`execProcess(` 之站點全集為 `src/WDocx2pdf.mjs` 兩處——MicrosoftOffice(reject 經 `judgeProcessError`,輸出經 `judgeConvertOutput`)與 LibreOffice(reject 經 `judgeTimeoutError`),兩者皆給 `timeout`,其後皆經 `judgeConvertFile`;`console.` 只出現於 JSDoc 範例與註解列(R-CONVERT-RESULT-06);`E_CONVERT_FAILED` 在程式碼中只在 `src/judgeConvertOutput.mjs`(`src/WDocx2pdf.mjs` 之 JSDoc `@returns` 說明文字除外);`can not convert` 在 `src/` 無命中(README 之 Breaking changes 說明除外);刪除共 4 處(`fpInTemp`、`fpOutTemp`、`fdOutTemp`、`fdProfile`)且只在 `finally`,無 `fsDeleteFile(` 之呼叫(JSDoc 範例之 `w.fsDeleteFile(fpOut)` 除外);`UserInstallation=` 1 處.新增任何起轉檔程式之站點,須同步補時限、判定與清除.

已知限制:①原因取自 Word,Word 之診斷可能自行含檔名(輸入暫存檔名 `docx2pdf_<id>.docx`,不含使用者原路徑);②LibreOffice 本機未裝,其失敗路徑與時限以假啟動檔(`node.exe` 離開碼非 0、Git 附 `true.exe` 離開碼 0 無輸出,後者本機無則略過)與替身轉檔器(`test/tools/fakeSoffice.mjs`)驗證,非真 LibreOffice;③LibreOffice 之 `execProcess` 未加 `codeCmd: 'auto'`(其輸出編碼未於真機查證);④`cv.exe` 被外部強制結束時,其所起之 Word 留在背景(R-WORD-08);⑤同一 `fpOut` 同時呼叫多次者後完成者為準,內容必為其中一份之完整檔(原子取代),不排隊、不拒收(主控 2026-12-29 裁定).

### 3.1 R-CONVERT-WRITE 寫出與檔案操作之成敗(2026-12-06 導入)

來源:主控排程第 916 項(下游盤查 DP3～DP5、DP7).原 `fsCreateFolder`、`fsCopyFile` 之結果不檢查(失敗後仍起轉檔程式,以誤導之 `E_CONVERT_FAILED` 收場);寫出為「`fsDeleteFile(fpOut)` 再 `fsCopyFile`」,複製失敗時舊輸出已失.

| 編號 | 規則 | 站點 | 測試 |
|---|---|---|---|
| R-CONVERT-WRITE-01 | wsemi 檔案函數之結果一律檢查:建 `fdTemp`、複製輸入至暫存、寫出至 `fpOut` 與建 Office 模式之專屬輸出夾,共四站經 `chkFs`(包 `chkFsResult`),失敗 reject 字串 `<訊息> (code <錯誤碼>)`(形式同 w-docx2html;訊息固定為 `failed to create the temp folder`、`failed to copy the input file to the temp folder`、`failed to write fpOut`,不帶路徑;原錯誤為說明字串而無錯誤碼者,該字串附於訊息之後,錯誤碼為 `UNKNOWN`).例外:`finally` 之清除失敗不覆蓋原結果.`fdTemp` 已是資料夾(含 junction 等連結資料夾,`fsIsFolder(fdTemp, { followLink: true })`)者不呼叫 `fsCreateFolder`(其對連結資料夾回 error) | `src/WDocx2pdf.mjs` | `test/unit-WDocx2pdfInput.test.mjs`〈temp folder, input copy and output write〉 |
| R-CONVERT-WRITE-02 | 寫出至 `fpOut` 只用 `fsCopyFileSafe`(原子取代:同資料夾暫存檔後改名;任何失敗 `fpOut` 維持原內容;目標為資料夾、連結、特殊項目拒收;上層不存在自動建立).不得先刪 `fpOut`,不得以 `fsCopyFile` 直接覆寫 | `src/WDocx2pdf.mjs` | 同上(唯讀 `fpOut`、輸出暫存讀不到);`test/WDocx2pdf.test.mjs`〈read-only fpOut〉(真 Word) |

盤點指令:`git grep -n "fsCreateFolder(\|fsCopyFile(\|fsCopyFileSafe(\|chkFs(\|chkFsResult(" -- src`.判準:`fsCreateFolder` 兩站(`fdTemp`、`fdOutTemp`),`fsCopyFile`、`fsCopyFileSafe` 各一站,皆包在 `chkFs` 內;`chkFsResult(` 只在 `chkFs`;不得先刪 `fpOut`(JSDoc 範例除外).

已知限制:①`fpOut` 為唯讀或正被其他行程開著(即使只讀、含 share delete)時改名失敗,回 `failed to write fpOut`(唯讀檔原本會被覆蓋);②暫存檔名為 `<fpOut>.<pid>-<時間>-<亂數>.tmp`,`fpOut` 之檔名超過約 225 字元者寫出失敗(原 `fsCopyFile` 可寫;屬 wsemi `fsCopyFileSafe` 之行為,見回饋);③`fpOut` 原為他檔之硬連結者,改名只取代該名稱,他連結維持舊內容(同原寫法之結果).
