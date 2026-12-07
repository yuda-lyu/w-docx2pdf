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
前置條件:Windows 且已安裝 Microsoft Word(預設模式);`cv.exe` 於首次轉檔時自動下載,離線部署見〈外部執行檔〉.轉檔時於工作目錄下之 `./_convertTempPdf` 放暫存檔(可用 `opt.fdTemp` 改位置).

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

| 參數 | 接受 | 不通過時之字串 |
|---|---|---|
| `fpIn` | 非空白字串,指向既存之檔案(連結不算) | `invalid fpIn: must be a non-empty string`(或 `… non-blank string`、`must not contain a NUL character`);`invalid fpIn: must be an existing file` |
| `fpOut` | 非空白字串;不以 `/` 或 `\` 結尾,最末段為合法之 Windows 檔名(不為 `.`、`..`,尾端非點或空白,不含 `<>:"|?*` 與控制字元,非保留裝置名如 `nul.pdf`);不得為裝置命名空間寫法(`\\.\…`,含具名管道;`\\?\` 起首而非磁碟或 UNC 者,如磁碟區 GUID);不得為 `fpIn` 或位於 `fpIn` 之下,已存在者亦不得為 `fpIn` 之別名(同一檔);已存在時須為一般檔案(不可為資料夾或連結) | 同上之空值訊息;`invalid fpOut: must be a file path`;`invalid fpOut: must not be fpIn or a path under it`;`invalid fpOut: must be a file or not exist` |
| `opt` | `undefined`、`null` 或一般物件 | `invalid opt: must be a readable object` |
| `opt.mode` | `'MicrosoftOffice'`(預設)、`'LibreOffice'`;其他值視為未給 | — |
| `opt.fdTemp` | 非空白字串(預設 `'./_convertTempPdf'`);給了而無效即拒,不改用預設 | `invalid opt.fdTemp: must be a non-blank string` 等 |
| `opt.fpExeLibreOffice` | 僅 `mode='LibreOffice'` 時讀取;非空白字串且為既存之檔案;給了而無效即拒 | `invalid opt.fpExeLibreOffice: must be an existing file` 等 |

**`fpOut` 與 `fpIn` 同一檔之判定分兩層**(轉檔成功後之寫出會以 pdf 取代 `fpOut`,為同一檔即毀掉原 docx,故於入口、先於任何副作用拒收):

1. **路徑字串**:兩者絕對化後比對,大小寫、`/` 與 `\`、`.`／`..` 段、`\\?\` 寫法視為同一路徑;`fpOut` 位於 `fpIn` 之下者亦拒.
2. **檔案身分**:`fpOut` 已存在時,再比對兩者之檔案身分(跟隨連結之磁碟區序號與檔案索引).以 UNC 管理分享(`\\localhost\C$\…`、`\\127.0.0.1\C$\…`)、8.3 短名、經 junction 到達之路徑、硬連結等**任何別名**指向 `fpIn` 者(實測 UNC、8.3 短名、junction 於舊版皆使 `fpIn` 被取代),一律於入口拒收;符號連結依同一判定(本機因權限未能建立,未實測).

限制:`fpOut` 尚不存在時只有第 1 層可判(不存在之名稱不可能是既存 `fpIn` 之別名);檔案系統不提供檔案索引(索引為 0)或讀不到時第 2 層不判;磁碟區層級之複本(陰影複本、整顆複製之磁碟)可能識別碼相同而內容不同,此時視為同一檔;檢查與寫出之間 `fpOut` 才被換成別名(競爭)不在防護內.

## 轉檔失敗之回報

`WDocx2pdf()` 成功時 resolve `'ok'`;失敗時 reject,型態如下(判斷失敗原因請用字串前綴或 `code`,不要比對完整訊息):

| 情形 | reject 之值 |
|---|---|
| 非 Windows、參數檢測不通過(見〈輸入參數〉) | 說明字串 |
| `mode='MicrosoftOffice'` 取不到 `cv.exe` | 字串 `[code] 訊息`(code 取自 `ensureBins()`,如 `[E_OFFLINE_MISSING] …`,見〈外部執行檔〉;離線缺檔之字串只含檔名與固定說明,不含路徑與 sha256,放置位置自 `ensureBins()` 之 `err.missing[]` 取得;舊版為 Error 物件) |
| 轉檔程式無法執行或離開碼非 0 | `execProcess` 之訊息字串(如 `code[N]:\n...`) |
| 轉檔失敗(輸入非 docx、docx 損毀、Word 無法開啟等) | 字串 `[E_CONVERT_FAILED] 原因`;`mode='MicrosoftOffice'` 時原因為 Word 之診斷(已依系統字碼頁解碼,不回顯輸入或輸出路徑,但 Word 之診斷可能自行含檔名) |
| 轉檔程式報成功卻未產生輸出檔(或為空檔) | 字串 `[E_CONVERT_FAILED] output file was not generated or is empty` |
| 建立 `opt.fdTemp`、複製輸入至其內、寫出至 `fpOut` 失敗 | `Error` 物件,`message` 固定為 `failed to create the temp folder`、`failed to copy the input file to the temp folder`、`failed to write fpOut`;系統錯誤碼(如 `EPERM`、`EBUSY`、`ENOENT`)在 `code` |

- 任何失敗皆不產生或覆蓋 `fpOut`(寫出採「同資料夾暫存檔後改名」之原子取代,失敗時既有 `fpOut` 維持原內容);各情形(含失敗)皆清除本次於 `opt.fdTemp` 內之輸入複本與輸出暫存檔,不刪 `opt.fdTemp` 資料夾本身,不動他次呼叫之暫存檔.
- `fpOut` 之上層資料夾不存在時自動建立.`fpOut` 為唯讀,或正被其他程式開著(如 PDF 閱讀器)時回報 `failed to write fpOut` 而不覆蓋;`fpOut` 之檔名(含副檔名)超過約 225 字元者寫出會失敗(寫出時先於同資料夾建立 `<檔名>.<序號>.tmp`,檔名上限為 255 字元).
- **Breaking changes(下一版)**:①參數檢測之訊息改為固定詞彙(原 `fpIn[…] does not exist`、`opt.fpExeLibreOffice[…] does not exist` 帶有傳入之值);②`fpOut` 與 `fpIn` 同一檔(含以 UNC 管理分享、8.3 短名、junction、硬連結等別名到達 `fpIn` 之既有 `fpOut`)、`fpOut` 非可寫入之檔案路徑、為既有資料夾或既有之連結,改於呼叫當下即 reject 說明字串(原:同一檔時會刪除原 docx,UNC、8.3 短名、junction 之別名亦然;硬連結只取代該名稱而不毀 `fpIn`,現亦拒收;資料夾於轉完才回 fs 錯誤;檔案之符號連結會經連結寫入其指向);`fpOut` 為本機具名管道(`\\.\pipe\…`)者亦拒收(原可寫入);③`opt.fdTemp`、`opt.fpExeLibreOffice` 給了而無效(如 `''`、非字串)即 reject,不再改用預設;`opt` 非一般物件亦 reject;④寫出失敗之 reject 改為固定訊息之 `Error`(原為帶路徑之 fs 錯誤物件);唯讀之既有 `fpOut` 原本會被覆蓋,現回報失敗.成功時之回傳值與輸出內容不變.
- **Breaking changes(2026-11-11)**:`mode='MicrosoftOffice'` 轉檔失敗原本 reject 固定字串 `can not convert`(Word 之錯誤原因遺失),現改為 `[E_CONVERT_FAILED] 原因`;兩種模式「未產生輸出檔」之固定字串亦由 `can not convert` 改為 `[E_CONVERT_FAILED] output file was not generated or is empty`.以字串比對 `can not convert` 判斷失敗者,請改以前綴 `[E_CONVERT_FAILED]` 判斷.成功時之回傳值與輸出內容不變.
- 轉檔失敗原本會在 `fdTemp`(預設為工作目錄下之 `./_convertTempPdf`)留下一份輸入文件之複本,現已清除.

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
