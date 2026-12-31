# w-docx2pdf 規則帳本:入口檢測

本檔為 `rulebook.md` 之分冊(2026-12-29 依類型拆出,節號與條號不變).

## 5. R-INPUT 入口檢測(2026-12-06 導入)

來源:主控排程第 916 項(下游盤查 H2、DP1、DP2;跨套件規格〈輸入參數之檢測機制〉).H2:原 `fpOut` 與 `fpIn` 為同一檔時,轉暫存複本成功後 `fsDeleteFile(fpOut)` 刪掉原 docx 再以 pdf 覆蓋並回 `'ok'`(不可回復).R-WORD-04 之「兩者不可能同路徑」只及 `cv.py` 收到之暫存檔,不及 JS 層之最後寫出.

單一實作:`src/chkInput.mjs`(內部);`src/WDocx2pdf.mjs` 於任何副作用前呼叫,失敗即 `Promise.reject(字串)`.

| 編號 | 規則 | 訊息 | 測試(`test/unit-WDocx2pdfInput.test.mjs`) |
|---|---|---|---|
| R-INPUT-01 | 全部入口檢測先於任何副作用(建資料夾、複製、`ensureBins`、起轉檔程式);失敗通道為 reject 字串,只含參數名與規則,不含傳入之值.`fpIn` 先過 `chkPath(…, { nonBlank: true })` 再 `fsIsFile`(只認實體檔案) | `chkPath` 之訊息;`invalid fpIn: must be an existing file` | 〈rejects an invalid fpIn …〉;各案以「`fdTemp` 未建、替身執行 0 次、`fpIn` 雜湊不變」佐證 |
| R-INPUT-02 | `fpOut` 不得為 `fpIn`(同一檔)或位於其下,分兩層(兩層皆須在,互為備援,各有只有它抓得到之案):①路徑字串:兩者絕對化後經 `path.toNamespacedPath`,以 `isPathInside(fpIn, fpOut, { includeSelf: true, path })` 判定,不得改為字串 `===`;`fpOut` 不存在時(如 `fpIn` 之下之路徑)只有它可判.②檔案身分(2026-12-06,第 916 項續輪):`fpOut` 已存在者以 `getFileId`(跟隨連結之 `dev:ino`,bigint;取不到或 `ino` 為 0 回 `''`,不判)與 `fpIn` 比對,同一檔即拒——UNC 管理分享、8.3 短名、經 junction 之資料夾、硬連結、符號連結皆是同一檔之別名,路徑字串比對無從得知.不得改為路徑字串、`realpath`、`lstat`;檔案身分以 `statSync(fp, { bigint: true })` 取 | `invalid fpOut: must not be fpIn or a path under it`(兩層同一訊息) | 〈fpOut must not be fpIn〉(12 種寫法 × 兩模式;`fpIn` 之下 5 種寫法);〈fpOut that already exists as another name of fpIn〉(UNC 名稱與位址、8.3、junction 兩向、硬連結兩向、符號連結〔需權限,本機 pending〕、對照案、`getFileId` 單元) |
| R-INPUT-03 | `fpOut` 須為可寫入之檔案路徑,與寫出用之 `fsCopyFileSafe` 拒收範圍對齊,免轉完才失敗.三道:①`chkPath(fpOut, 'fpOut', { nonBlank: true, file: true })`(不以分隔字元結尾、最末段為合法檔名、非分享根、具名管道、磁碟區 GUID 等);②固定為絕對路徑後以 `\\.\` 起首者續拒(`file` 依其內之磁碟路徑放行);③`chkPath(絕對路徑, 'fpOut', { winName: true })`(**每一段**含上層資料夾皆不為保留裝置名、不以點或空白結尾).不自寫路徑形式之判定,不用 `fsChkFileTarget`;已存在者須為一般檔案(`fsExists` 而非 `fsIsFile` 即拒) | `chkPath` 之空值訊息;`invalid fpOut: must be a file path`;`invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space`;`invalid fpOut: must be a file or not exist` | 〈rejects an fpOut that is not a writable file path〉、〈rejects an fpOut with a folder name that Windows reserves …〉、〈still accepts folder names that only look like the rejected ones〉、〈existing folder or folder junction〉 |
| R-INPUT-04 | opt 經 `getOptReader`:`mode` 以 `rd`(非預期視為未給);`fdTemp`、`fpExeLibreOffice`(決定寫入位置與執行檔)以 `rd.strict` 讀,給了而非可用路徑即拒,`opt` 非一般物件即拒;`fdTemp` 之絕對路徑另過 `chkPath(…, { winName: true, wellFormed: true })`(同 R-INPUT-03 之③;`wellFormed` 拒收孤立代理碼元:此類路徑無法原樣交給轉檔程式.其餘字元皆可用,2026-12-31 以真 Word 實測擴充漢字、各國文字、組合字元、表情符號、不換行與零寬空格、私用區);`fpExeLibreOffice` 僅 `mode='LibreOffice'` 時讀並須為既存之檔案(`fsIsFile(…, { followLink: true })`,指向檔案之連結亦可;`fpIn` 則只收檔案本身) | `invalid opt: must be a readable object`;`invalid opt.<鍵>: must be a non-blank string`(或 `chkPath` 之訊息);`invalid opt.fpExeLibreOffice: must be an existing file` | 〈opt (R-INPUT-04)〉 |
| R-INPUT-07 | `opt.timeout`:一次轉檔之時限毫秒,以 `rd.num` 讀,0 至 2147483647 之數字或數字字串,0 為不限時;其他值(含 `null`、超出範圍)視為未給,用預設 1800000.不影響寫入位置與執行檔,故屬寬鬆讀取,不拒收.讀法、預設與範圍同 w-html2docx | — | `test/unit-WDocx2pdfCv.test.mjs`(送入 `cv.exe` 之值與後備時限);`test/unit-WDocx2pdfInput.test.mjs`〈opt (R-INPUT-04)〉 |
| R-INPUT-06 | README〈入口檢測之訊息〉載全部字樣,與實際 reject 之值一一相符;增刪檢查或 `chkPath` 之訊息改變時同步改 README | — | 〈README message table〉 |
| R-INPUT-05 | 通過檢測之 `fpIn`、`fpOut`、`fdTemp`、`fpExeLibreOffice` 於呼叫當下固定為絕對路徑,其後只用固定後之值 | — | 〈relative paths are fixed at call time〉 |

檢測順序:平台 → ①`fpIn` → ②`fpOut` 形式 → ③`fpOut`≠`fpIn` → ④`fpOut` 既存者種類 → ⑤`opt`(`mode`、`timeout` → `fdTemp` → `fpExeLibreOffice`).

盤點指令:`git grep -n "chkInput(\|get(opt\|fsIsFile(\|isPathInside(\|getOptReader(\|getFileId(\|statSync(" -- src`.判準:`chkInput(` 之呼叫只在 `src/WDocx2pdf.mjs` 一處且位於第一個副作用之前;`src/` 無 `get(opt` 讀取;`isPathInside(`、`getOptReader(`、`getFileId(` 只在 `src/chkInput.mjs`(`getFileId(` 兩處:對 `fpOut` 與 `fpIn`);`statSync(` 只在 `getFileId`、`judgeConvertFile`.另 `git grep -n "chkPath(" -- src` 共 5 處,皆在 `src/chkInput.mjs`(`fpIn` 1、`fpOut` 2、`fdTemp` 1、兩個路徑類 opt 共用 1).新增 opt 鍵或位置參數時於 `chkInput` 宣告並補測試.

修前實測(前輪版,替身轉檔器,2026-12-06):UNC 管理分享(`localhost` 與 `127.0.0.1`,`fpOut` 與 `fpIn` 兩向)、8.3 短名、經 junction 之資料夾(兩向)皆使 `fpIn` 被 pdf 取代(8.3 短名者原檔名消失)並回 `'ok'`;硬連結寫出只取代該名稱,`fpIn` 不變而仍回 `'ok'`;檔案符號連結本機無權限建立,未實測.

已知限制(R-INPUT-02):①`fpOut` 不存在時只有路徑字串可判(不存在之名稱不可能是既存 `fpIn` 之別名);②檔案系統不提供 `ino`(為 0)或 `stat` 失敗時第②層不判;③磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能 `dev:ino` 相同而內容不同,此時視為同一檔而拒;④檢查與寫出之間 `fpOut` 被換成別名(競爭)不在防護內;⑤`getFileId` 為本套件自寫(同 w-docx-split 之 `getFileId`);wsemi 已公開 `fsIsSameFile`,待主控安排改用.`fsIsFile` 不跟隨連結,故符號連結之 `fpIn` 視為不存在(原即如此).

已知限制(R-INPUT-03):最末段超過約 225 字元者入口仍放行,寫出時得 `failed to write fpOut`.上層資料夾名稱含 `<>:"|?*` 或控制字元者,由 wsemi 1.9.132 之 `chkPath`(`file`、`winName`)於入口拒收(承回饋 #19),孤立代理碼元亦由 `file` 拒收.
