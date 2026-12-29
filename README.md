# w-docx2pdf
A tool for docx2pdf.

![language](https://img.shields.io/badge/language-JavaScript-orange.svg) 
[![npm version](http://img.shields.io/npm/v/w-docx2pdf.svg?style=flat)](https://npmjs.org/package/w-docx2pdf) 
[![license](https://img.shields.io/npm/l/w-docx2pdf.svg?style=flat)](https://npmjs.org/package/w-docx2pdf) 
[![npm download](https://img.shields.io/npm/dt/w-docx2pdf.svg)](https://npmjs.org/package/w-docx2pdf) 
[![npm download](https://img.shields.io/npm/dm/w-docx2pdf.svg)](https://npmjs.org/package/w-docx2pdf) 
[![jsdelivr download](https://img.shields.io/jsdelivr/npm/hm/w-docx2pdf.svg)](https://www.jsdelivr.com/package/npm/w-docx2pdf)

## 定位
以Word或LibreOffice把docx轉為pdf之Windows工具

## 何時用 / 不適用
- 適用:要把 docx 轉為 pdf,本機已安裝 Microsoft Word(預設)或 LibreOffice(`opt.mode: 'LibreOffice'`)
- 適用:要求轉檔失敗時保留既有之 pdf(以同資料夾暫存檔後改名寫出,失敗時 `fpOut` 維持原內容)
- 不適用:非 Windows(兩種模式皆限 Windows)
- 不適用:docx 以外之文件格式;轉為 html 請用 w-docx2html

## API 一覽
<!-- wpt:api:start files=WDocx2pdf.mjs,ensureBins.mjs -->

| 名稱 | 參數 | 說明 |
| --- | --- | --- |
| WDocx2pdf | fpIn, fpOut, [opt], [opt.fdTemp], [opt.mode], [opt.fpExeLibreOffice] | docx2pdf docx檔轉pdf檔 |
| ensureBins | [opt] | 取得本套件之外部執行檔(cv.exe): 首次使用時下載(或自鏡像取得)並以bin/manifest.json之SHA-256與大小校驗, 之後自快取取得(亦校驗) |

<!-- wpt:api:end -->

## Core
> `w-docx2pdf` converts docx to pdf with `Microsoft Word` via COM (`pywin32`, in a bundled executable), and only run in `Windows`. It starts its own Word instance and only closes its own documents, so a Word opened by the user or by other processes is not borrowed or closed.

## Installation

### Using npm(ES6 module):
```alias
npm i w-docx2pdf
```

#### Example:
> **Link:** [[dev source code](https://github.com/yuda-lyu/w-docx2pdf/blob/master/g.mjs)]
```alias
import w from 'wsemi'
import WDocx2pdf from './src/WDocx2pdf.mjs'
//import WDocx2pdf from 'w-docx2pdf/src/WDocx2pdf.mjs'
//import WDocx2pdf from 'w-docx2pdf'

async function test() {

    let fpIn = `./test/ztmp.docx`
    let fpOut = `./test/ztmp.pdf`
    let opt = {}

    let r = await WDocx2pdf(fpIn, fpOut, opt)
    console.log(r)
    // => ok

    w.fsDeleteFile(fpOut)

}
test()
    .catch((err) => {
        console.log('catch', err)
    })
```

## 用法
前置條件:Windows 且已安裝 Microsoft Word(預設模式);`cv.exe` 於首次轉檔時自動下載,離線部署見〈外部執行檔〉.轉檔時於工作目錄下之 `./_convertTempPdf` 放暫存檔(可用 `opt.fdTemp` 改位置;其路徑所能含之字元有限制,見〈已知限制〉).

```js
import WDocx2pdf from 'w-docx2pdf'

async function test() {

    let r = await WDocx2pdf('./in.docx', './out.pdf')
    console.log(r)
    // => ok

}
test()
    .catch((err) => {
        console.log('catch', err)
    })
```

## 輸入參數

所有檢查於呼叫當下完成,先於建立資料夾、複製檔案、下載與起轉檔程式;不通過即 reject 說明字串(只含參數名與規則,不含傳入之值).相對路徑以呼叫當下之工作目錄固定為絕對路徑,轉檔期間工作目錄改變不影響落點.

| 參數 | 接受 |
|---|---|
| `fpIn` | 非空白字串,指向既存之檔案(連結不算) |
| `fpOut` | 非空白字串;不以 `/` 或 `\` 結尾,最末段為合法之 Windows 檔名(不為 `.`、`..`,不含 `<>:"\|?*` 與控制字元,非保留裝置名如 `nul.pdf`);固定為絕對路徑後之每一段(含上層資料夾)皆不以點或空白結尾,且不為保留裝置名(如 `nul`、`con`);不得為分享根(`\\主機\分享`)、具名管道(本機與遠端)、裝置命名空間寫法(`\\.\…`),或 `\\?\` 起首而非磁碟或 UNC 者(如磁碟區 GUID);不得為 `fpIn` 或位於 `fpIn` 之下,已存在者亦不得為 `fpIn` 之別名(同一檔);已存在時須為一般檔案(不可為資料夾或連結) |
| `opt` | `undefined`、`null` 或一般物件 |
| `opt.mode` | `'MicrosoftOffice'`(預設)、`'LibreOffice'`;其他值視為未給 |
| `opt.fdTemp` | 非空白字串(預設 `'./_convertTempPdf'`);每一段名稱之規則同 `fpOut`(不以點或空白結尾,不為保留裝置名);給了而無效即拒,不改用預設 |
| `opt.fpExeLibreOffice` | 僅 `mode='LibreOffice'` 時讀取;非空白字串且為既存之檔案(指向檔案之連結亦可);給了而無效即拒,不改用預設 |

**`fpOut` 與 `fpIn` 同一檔之判定分兩層**(轉檔成功後之寫出會以 pdf 取代 `fpOut`,為同一檔即毀掉原 docx,故於入口、先於任何副作用拒收):

1. **路徑字串**:兩者絕對化後比對,大小寫、`/` 與 `\`、`.`／`..` 段、`\\?\` 寫法視為同一路徑;`fpOut` 位於 `fpIn` 之下者亦拒.
2. **檔案身分**:`fpOut` 已存在時,再比對兩者之檔案身分(跟隨連結之磁碟區序號與檔案索引).以 UNC 管理分享(`\\localhost\C$\…`、`\\127.0.0.1\C$\…`)、8.3 短名、經 junction 到達之路徑、硬連結等**任何別名**指向 `fpIn` 者(實測 UNC、8.3 短名、junction 於舊版皆使 `fpIn` 被取代),一律於入口拒收;符號連結依同一判定(本機因權限未能建立,未實測).

限制:`fpOut` 尚不存在時只有第 1 層可判(不存在之名稱不可能是既存 `fpIn` 之別名);檔案系統不提供檔案索引(索引為 0)或讀不到時第 2 層不判;磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同,此時視為同一檔;檢查與寫出之間 `fpOut` 才被換成別名(競爭)不在防護內.

### 入口檢測之訊息

下列為全部字樣,一次只回報第一個不通過者:

| 訊息 | 情形 |
|---|---|
| `operating system is not windows` | 非 Windows |
| `invalid fpIn: must be a non-empty string` | `fpIn` 非字串或為空字串 |
| `invalid fpIn: must not contain a NUL character` | `fpIn` 含 NUL 字元 |
| `invalid fpIn: must be a non-blank string` | `fpIn` 為純空白 |
| `invalid fpIn: must not contain a blank path segment` | `fpIn` 之某一段為純空白(含全形空白),該資料夾存在時亦拒 |
| `invalid fpIn: must be an existing file` | `fpIn` 不存在、為資料夾或為連結 |
| `invalid fpOut: must be a non-empty string` | `fpOut` 非字串或為空字串 |
| `invalid fpOut: must not contain a NUL character` | `fpOut` 含 NUL 字元 |
| `invalid fpOut: must be a non-blank string` | `fpOut` 為純空白 |
| `invalid fpOut: must not contain a blank path segment` | `fpOut` 之某一段為純空白(含全形空白) |
| `invalid fpOut: must be a file path` | `fpOut` 不是可寫入之檔案路徑(以分隔字元結尾、最末段非合法檔名、分享根、具名管道、裝置命名空間、磁碟區 GUID 等) |
| `invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space` | `fpOut` 之上層資料夾名稱為保留裝置名,或以點或空白結尾 |
| `invalid fpOut: must not be fpIn or a path under it` | `fpOut` 為 `fpIn`(含其別名)或位於其下 |
| `invalid fpOut: must be a file or not exist` | `fpOut` 已存在而為資料夾或連結 |
| `invalid opt: must be a readable object` | `opt` 非一般物件或無法讀取 |
| `invalid opt.fdTemp: must be a non-empty string` | `opt.fdTemp` 為空字串 |
| `invalid opt.fdTemp: must not contain a NUL character` | `opt.fdTemp` 含 NUL 字元 |
| `invalid opt.fdTemp: must be a non-blank string` | `opt.fdTemp` 非字串或為純空白 |
| `invalid opt.fdTemp: must not contain a blank path segment` | `opt.fdTemp` 之某一段為純空白(含全形空白) |
| `invalid opt.fdTemp: must not contain a name that is reserved on Windows or ends with a dot or space` | `opt.fdTemp` 之任一段為保留裝置名,或以點或空白結尾 |
| `invalid opt.fpExeLibreOffice: must be a non-empty string` | `opt.fpExeLibreOffice` 為空字串 |
| `invalid opt.fpExeLibreOffice: must not contain a NUL character` | `opt.fpExeLibreOffice` 含 NUL 字元 |
| `invalid opt.fpExeLibreOffice: must be a non-blank string` | `opt.fpExeLibreOffice` 非字串或為純空白 |
| `invalid opt.fpExeLibreOffice: must not contain a blank path segment` | `opt.fpExeLibreOffice` 之某一段為純空白(含全形空白) |
| `invalid opt.fpExeLibreOffice: must be an existing file` | `opt.fpExeLibreOffice` 不存在或為資料夾 |

## 轉檔失敗之回報

`WDocx2pdf()` 成功時 resolve `'ok'`;失敗時 reject,型態如下(判斷失敗原因請用字串前綴或 `code`,不要比對完整訊息):

| 情形 | reject 之值 |
|---|---|
| 非 Windows、參數檢測不通過 | 說明字串(全部字樣見〈入口檢測之訊息〉) |
| `mode='MicrosoftOffice'` 取不到 `cv.exe` | 字串 `[code] 訊息`(code 取自 `ensureBins()`,如 `[E_OFFLINE_MISSING] …`,見〈外部執行檔〉;離線缺檔之字串只含檔名與固定說明,不含路徑與 sha256,放置位置自 `ensureBins()` 之 `err.missing[]` 取得) |
| 轉檔程式無法執行或離開碼非 0 | `execProcess` 之訊息字串(如 `code[N]:\n...`) |
| 轉檔失敗(輸入非 docx、docx 損毀、Word 無法開啟等) | 字串 `[E_CONVERT_FAILED] 原因`;`mode='MicrosoftOffice'` 時原因為 Word 之診斷(不回顯輸入或輸出路徑,但 Word 之診斷可能自行含檔名).診斷依系統字碼頁解碼,部分語系之系統可能無法還原而成亂碼;成敗之判定不受影響 |
| 轉檔程式報成功卻未產生輸出檔(或為空檔) | 字串 `[E_CONVERT_FAILED] output file was not generated or is empty` |
| 建立 `opt.fdTemp`、複製輸入至其內、寫出至 `fpOut` 失敗 | `Error` 物件,`message` 固定為 `failed to create the temp folder`、`failed to copy the input file to the temp folder`、`failed to write fpOut`;系統錯誤碼(如 `EPERM`、`EBUSY`、`ENOENT`)在 `code`.原因不是系統錯誤而沒有 `code` 者,`message` 於該字樣之後另附 `: ` 與固定之原因 |

- 任何失敗皆不產生或覆蓋 `fpOut`(寫出採「同資料夾暫存檔後改名」之原子取代,失敗時既有 `fpOut` 維持原內容);各情形(含失敗)結束前皆清除本次於 `opt.fdTemp` 內之輸入複本、輸出暫存檔與 LibreOffice 之專屬設定檔資料夾(名稱皆以 `docx2pdf_` 起首),不刪 `opt.fdTemp` 資料夾本身,不動他次呼叫之暫存檔.
- 清除時被其他程式(如防毒軟體)占用者重試數次,每項共約 0.3 秒;仍刪不掉者留在 `opt.fdTemp`,不改變本次之結果(成功仍為 `'ok'`),也不另行通知.輸入複本之內容即為原 docx,有保密需求者請自行管理該資料夾.
- 同時以同一個 `fpOut` 呼叫多次者各自回報成敗,`fpOut` 為最後完成者之完整內容,不會是兩者混合;要保留每一份者請給不同之 `fpOut`.
- `fpOut` 之上層資料夾不存在時自動建立.`fpOut` 為唯讀,或正被其他程式開著(如 PDF 閱讀器)時回報 `failed to write fpOut` 而不覆蓋.

## 已知限制

- **沒有時限**:轉檔程式不結束時(如 Word 停在等待使用者回應之處),`WDocx2pdf()` 之 Promise 亦不落定,本次之暫存檔也留著.需要時限者請自行以計時器判斷;不要直接強制結束 `cv.exe`,它所開之 Word 會留在背景.
- **`mode='MicrosoftOffice'` 時,`opt.fdTemp` 之絕對路徑只能含系統字碼頁可表示之字元**(未給 `opt.fdTemp` 時即為工作目錄之路徑).例:繁體中文 Windows(字碼頁 950)可用繁體中文、日文假名與 `€`,而簡體字、韓文、表情符號、`é` 會使轉檔失敗,Word 不會啟動,得 `[E_CONVERT_FAILED] '…' codec can't encode character …`.解法:給純英數之 `opt.fdTemp`,例如 `'C:/temp/docx2pdf'`.`fpIn` 與 `fpOut` 之路徑與檔名不受此限(轉檔程式只看得到 `opt.fdTemp` 內之暫存檔).
- **LibreOffice 模式使用本次專屬之設定檔**:每次呼叫於 `opt.fdTemp` 內另建一個使用者設定檔資料夾(`-env:UserInstallation`),結束後刪除,故不與已開啟之 LibreOffice 或同時進行之呼叫互相干擾.LibreOffice 之個人設定(如字型取代表)因此不套用,每次建立設定檔亦需時間.此作法以替身程式測試,**未於真機驗證**.
- **轉完才失敗之輸出路徑**:`fpOut` 之上層資料夾名稱含 `<>:"|?*` 等字元,或 `fpOut` 之檔名(含副檔名)超過約 225 字元時,入口不擋,於寫出時得 `failed to write fpOut`(寫出時先於同資料夾建立 `<檔名>.<序號>.tmp`,檔名上限為 255 字元).

## Breaking changes

### 晚於 1.0.102

| 情形 | 1.0.102 以前 | 晚於 1.0.102 | 使用端怎麼改 |
|---|---|---|---|
| `fpOut` 之上層資料夾為保留裝置名,或以點或空白結尾 | 照常轉檔,寫出時 reject `Error`(`failed to write fpOut`) | 呼叫當下即 reject 字串 `invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space`,不轉檔 | 改用一般之資料夾名稱 |
| `fpOut` 為分享根或遠端具名管道 | 同上 | 呼叫當下即 reject 字串 `invalid fpOut: must be a file path` | 改給檔案路徑 |
| `opt.fdTemp` 之任一段為保留裝置名,或以點或空白結尾 | reject `Error`(`failed to create the temp folder` 或 `failed to copy the input file to the temp folder`) | 呼叫當下即 reject 字串 `invalid opt.fdTemp: must not contain a name that is reserved on Windows or ends with a dot or space` | 改用一般之資料夾名稱 |
| 檔案操作失敗而原因不是系統錯誤(沒有 `code`) | `message` 為固定字樣 | `message` 於固定字樣之後附 `: ` 與原因 | 以完整訊息比對者改為比對起首 |
| `mode='LibreOffice'` | 用使用者之預設設定檔 | 用本次專屬之設定檔,個人設定不套用 | 需要之字型請安裝於系統,不依賴 LibreOffice 之個人設定 |
| `opt.fpExeLibreOffice` 為指向檔案之連結 | reject `invalid opt.fpExeLibreOffice: must be an existing file` | 可用 | 無須修改 |
| 暫存檔於清除時被短暫占用 | 留在 `opt.fdTemp` | 重試後刪除;仍刪不掉者才留下 | 無須修改 |

`mode='MicrosoftOffice'` 之有效輸入所得之 pdf 與回傳值 `'ok'` 不變.

### 1.0.85 起

- 參數檢測之訊息改為固定詞彙(原 `fpIn[…] does not exist`、`opt.fpExeLibreOffice[…] does not exist` 帶有傳入之值).
- `fpOut` 與 `fpIn` 同一檔(含以 UNC 管理分享、8.3 短名、junction、硬連結等別名到達 `fpIn` 之既有 `fpOut`)、`fpOut` 非可寫入之檔案路徑、為既有資料夾或既有之連結,改於呼叫當下即 reject 說明字串(原:同一檔時會刪除原 docx,UNC、8.3 短名、junction 之別名亦然;硬連結只取代該名稱而不毀 `fpIn`,現亦拒收;資料夾於轉完才回 fs 錯誤;檔案之符號連結會經連結寫入其指向);`fpOut` 為本機具名管道者亦拒收(原可寫入).
- `opt.fdTemp`、`opt.fpExeLibreOffice` 給了而無效(如 `''`、非字串)即 reject,不再改用預設;`opt` 非一般物件亦 reject.
- 寫出失敗之 reject 改為固定訊息之 `Error`(原為帶路徑之 fs 錯誤物件);唯讀之既有 `fpOut` 原本會被覆蓋,現回報失敗.
- 成功時之回傳值與輸出內容不變.

### 1.0.44 起

- `mode='MicrosoftOffice'` 轉檔失敗原本 reject 固定字串 `can not convert`(Word 之錯誤原因遺失),現改為 `[E_CONVERT_FAILED] 原因`;兩種模式「未產生輸出檔」之固定字串亦由 `can not convert` 改為 `[E_CONVERT_FAILED] output file was not generated or is empty`.以字串比對 `can not convert` 判斷失敗者,請改以前綴 `[E_CONVERT_FAILED]` 判斷.
- `mode='MicrosoftOffice'` 取不到 `cv.exe` 之 reject 由 `Error` 物件改為字串 `[code] 訊息`.
- 轉檔失敗原本會在 `fdTemp`(預設為工作目錄下之 `./_convertTempPdf`)留下一份輸入文件之複本,現已清除.
- 成功時之回傳值與輸出內容不變.

## 外部執行檔

本套件執行時需要下列外部執行檔(僅 `mode='MicrosoftOffice'` 使用),不含於 npm 包:

| 檔名 | 用途 | 來源 |
|---|---|---|
| cv.exe | 呼叫 Microsoft Office 將 docx 轉為 pdf | 本套件 GitHub repo 之 `bin/`(釘選提交,見 `bin/manifest.json`) |

- 首次使用到相關功能時自動下載(或預先呼叫本套件匯出之 `ensureBins()`),以 `bin/manifest.json` 所載之 SHA-256 與大小校驗後存於 `<套件根>/bin-cache/`;之後自快取取得(亦校驗).安裝時不下載(不使用 `postinstall`).
- 預先取得: `import ensureBins from 'w-docx2pdf/src/ensureBins.mjs'`(或 `WDocx2pdf.ensureBins`),`let bins = await ensureBins()` 回傳 `{ 'cv.exe': <絕對路徑> }`.
- 環境變數:
  - `W_BIN_CACHE=<資料夾>`:快取改放 `<資料夾>/w-docx2pdf/`(套件所在之 `node_modules` 唯讀時使用,多套件可共用同一資料夾).
  - `W_BIN_MIRROR=<資料夾或 http(s) 網址>`:內網鏡像,先找鏡像再連 GitHub;結構為 `<鏡像>/w-docx2pdf/<sha256>/cv.exe`.鏡像之檔同樣以清單校驗,不符即不用.
  - `W_BIN_OFFLINE=1`:不連網,只用快取與鏡像;缺檔時錯誤(`E_OFFLINE_MISSING`)之訊息只列缺哪些檔與準備方法(不含 sha256 與路徑);sha256、大小與應放之完整路徑(`cachePath`、有設鏡像時之 `mirrorPath`)見該錯誤之 `err.missing[]`.
- 離線部署:
  1. 在可連網之電腦設 `W_BIN_CACHE=<空資料夾>`,呼叫本套件之 `ensureBins()` 一次(或使用到相關功能一次).
  2. 把該資料夾整個帶到內網電腦,設 `W_BIN_MIRROR=<該資料夾>`(全離線時另設 `W_BIN_OFFLINE=1`).
- 離線缺檔時之放置位置:`ensureBins()` reject 帶 `code` 之 Error,`code` 為 `E_OFFLINE_MISSING` 時,`err.missing[]` 逐檔載明 `name`、`sha256`、`size`、`cachePath`(應放入快取之完整路徑)、`mirrorPath`(有設鏡像時應放入鏡像之完整路徑,否則為 `null`)、`url` 等,**請自 `cachePath`／`mirrorPath` 讀取**.`WDocx2pdf()`(`mode='MicrosoftOffice'`)之 reject 為字串,離線缺檔時之 `[E_OFFLINE_MISSING] …` 只含檔名與固定說明,**不含路徑與 sha256**;需要放置位置時,於同環境呼叫 `ensureBins()` 即得.

```alias
import ensureBins from 'w-docx2pdf/src/ensureBins.mjs'

async function test() {

    //W_BIN_OFFLINE=1 且快取與鏡像皆無 cv.exe 時
    try {
        await ensureBins()
    }
    catch (err) {
        if (err.code === 'E_OFFLINE_MISSING') {
            console.log(err.missing)
            // => [ { name: 'cv.exe', sha256: '…', size: …, cachePath: 'D:\\xxx\\…\\<sha256>\\cv.exe', mirrorPath: null, url: '…', … } ]
        }
    }

}
test()
    .catch((err) => {
        console.log('catch', err)
    })
```

## Documentation
To view documentation or get support, visit [docs](https://yuda-lyu.github.io/w-docx2pdf/global.html).
