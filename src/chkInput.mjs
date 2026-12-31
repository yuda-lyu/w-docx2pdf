import fs from 'fs'
import path from 'path'
import chkPath from 'wsemi/src/chkPath.mjs'
import getOptReader from 'wsemi/src/getOptReader.mjs'
import isPathInside from 'wsemi/src/isPathInside.mjs'
import fsExists from 'wsemi/src/fsExists.mjs'
import fsIsFile from 'wsemi/src/fsIsFile.mjs'


//chkInput, WDocx2pdf之入口檢測(R-INPUT), 內部函數(不入JSDoc): 全部檢查先於任何副作用(建資料夾, 複製, 起程式, 下載), 訊息只含參數名與規則, 不含傳入之值
//  失敗回傳{ err: 說明字串 }; 通過回傳{ err: '', fpIn, fpOut, mode, timeout, fpExeLibreOffice, fdTemp }, 路徑一律於呼叫當下依工作目錄固定為絕對路徑(其後之非同步步驟期間工作目錄改變不影響落點)
//  順序: ①fpIn ②fpOut之路徑形式 ③fpOut不得為fpIn(先比路徑字串, fpOut已存在者再比檔案身分) ④fpOut若已存在須為一般檔案 ⑤opt(mode與timeout寬鬆; fdTemp與fpExeLibreOffice嚴格, 給了而無效即拒)
let fdTempDef = './_convertTempPdf'
let fpExeLibreOfficeDef = 'C:\\Program Files\\LibreOffice\\program\\soffice.exe'


//TIMEOUT_DEFAULT, opt.timeout之預設毫秒(30分鐘); TIMEOUT_MAX, 計時毫秒之上限
let TIMEOUT_DEFAULT = 1800000
let TIMEOUT_MAX = 2147483647


//msgSame, fpOut為fpIn(同一檔)時之固定訊息
let msgSame = 'invalid fpOut: must not be fpIn or a path under it'


//getFileId, 檔案身分(跟隨連結之dev與ino), 取不到(不存在, 無權限)或檔案系統不提供ino(ino為0)者回'', 不判; 以bigint取值免ino超出安全整數而失真; fsx供測試注入
//  同一檔經不同路徑寫法到達, 路徑字串比對無從得知(UNC管理分享, 8.3短名, 經junction之資料夾, 硬連結, 符號連結, subst磁碟等), 其dev與ino則相同
//  限制: 磁碟區層級之複本(陰影複本, 整顆複製之磁碟)可能識別碼相同而內容不同, 此時視為同一檔
function getFileId(fp, fsx = fs) {
    try {
        let s = fsx.statSync(fp, { bigint: true })
        return s.ino ? `${s.dev}:${s.ino}` : ''
    }
    catch (err) {
        return ''
    }
}


//readPathOpt, 嚴格讀取路徑類opt(決定執行檔或寫入位置之鍵): 未給回傳def, 給了而非可用路徑回傳{ err }
//  opt非一般物件或不可讀時rd.strict拋錯('invalid opt: must be a readable object'), 由呼叫端接收
function readPathOpt(rd, key, def) {
    let v = rd.strict(key, def, (x) => typeof x === 'string', 'a non-blank string')
    let msg = chkPath(v, `opt.${key}`, { nonBlank: true })
    if (msg !== '') {
        return { err: msg, v: '' }
    }
    return { err: '', v }
}


function chkInput(fpIn, fpOut, opt) {

    //①fpIn: 非空路徑且為既存之檔案(fsIsFile只認實體檔案, 連結不算)
    let msg = chkPath(fpIn, 'fpIn', { nonBlank: true })
    if (msg !== '') {
        return { err: msg }
    }
    if (!fsIsFile(fpIn)) {
        return { err: 'invalid fpIn: must be an existing file' }
    }

    //②fpOut: 非空且為可寫入之檔案路徑形式, 與寫出用之fsCopyFileSafe之拒收範圍對齊, 免轉完才失敗
    //  file: 不以分隔字元結尾, 最末段為合法之Windows檔名(拒'.', '..', 尾端點或空白, 保留裝置名, 含冒號等字元者, 如資料流寫法'x.pdf::$DATA'), 非分享根, 具名管道(本機與遠端), 磁碟區GUID等寫法
    msg = chkPath(fpOut, 'fpOut', { nonBlank: true, file: true })
    if (msg !== '') {
        return { err: msg }
    }

    //固定為絕對路徑
    let fpInAbs = path.resolve(fpIn)
    let fpOutAbs = path.resolve(fpOut)

    //  '\\.\C:\...'(裝置命名空間寫法之磁碟路徑)chkPath依其內之磁碟路徑判定而放行, 原即不收, 續拒
    if (fpOutAbs.startsWith('\\\\.\\')) {
        return { err: 'invalid fpOut: must be a file path' }
    }

    //  winName: 絕對路徑之每一段(含上層資料夾)皆不得為保留裝置名或以點, 空白結尾
    msg = chkPath(fpOutAbs, 'fpOut', { winName: true })
    if (msg !== '') {
        return { err: msg }
    }

    //③fpOut不得為fpIn: 否則轉檔成功後寫出會以pdf取代原docx(不可回復). 以toNamespacedPath統一\\?\寫法後比對, 大小寫與分隔字元寫法依Windows語意視為同一檔
    //  路徑字串比對不解析連結, 亦不辨識另一種根或名稱(UNC管理分享\\localhost\C$\..., 8.3短名, 經junction之資料夾), fpOut不存在時只能靠它(不存在之名稱不可能是既存fpIn之別名, 其下之路徑亦只有字串可判)
    if (isPathInside(path.toNamespacedPath(fpInAbs), path.toNamespacedPath(fpOutAbs), { includeSelf: true, path })) {
        return { err: msgSame }
    }

    //  fpOut已存在者再以檔案身分比對(跟隨連結之dev與ino): 路徑字串比對放行之別名, 轉檔成功後之寫出亦會取代原docx(實測UNC管理分享, 8.3短名, 經junction之資料夾皆然; 硬連結寫出只取代該名稱, 仍拒收)
    let idOut = getFileId(fpOutAbs)
    if (idOut !== '' && idOut === getFileId(fpInAbs)) {
        return { err: msgSame }
    }

    //④fpOut若已存在須為一般檔案(資料夾, 連結不可), 免轉完才失敗; 寫出當下另由fsCopyFileSafe再判一次
    if (fsExists(fpOutAbs) && !fsIsFile(fpOutAbs)) {
        return { err: 'invalid fpOut: must be a file or not exist' }
    }

    //⑤opt
    let rd = getOptReader('w-docx2pdf WDocx2pdf', opt)

    //mode, 非預期者視為未給而用預設
    let mode = rd('mode', 'MicrosoftOffice', (x) => x === 'MicrosoftOffice' || x === 'LibreOffice', `one of 'MicrosoftOffice', 'LibreOffice'`, `'MicrosoftOffice'`)

    //timeout, 時限毫秒, 0為不限時, 未給(含null)與無效值取預設
    let timeout = rd.num('timeout', TIMEOUT_DEFAULT, { min: 0, max: TIMEOUT_MAX }, `a number between 0 and ${TIMEOUT_MAX}`)

    //fdTemp與fpExeLibreOffice, 決定寫入位置與執行檔, 給了而無效即拒(不靜默退預設); fpExeLibreOffice僅mode='LibreOffice'使用, 他模式不讀
    let fdTemp = ''
    let fpExeLibreOffice = ''
    try {
        let rt = readPathOpt(rd, 'fdTemp', fdTempDef)
        if (rt.err !== '') {
            return { err: rt.err }
        }
        fdTemp = path.resolve(rt.v)

        //winName, 同fpOut: 此類名稱建不出資料夾或複製不進去; wellFormed: 含孤立代理碼元之路徑無法原樣交給轉檔程式
        let msgTemp = chkPath(fdTemp, 'opt.fdTemp', { winName: true, wellFormed: true })
        if (msgTemp !== '') {
            return { err: msgTemp }
        }

        if (mode === 'LibreOffice') {
            let re = readPathOpt(rd, 'fpExeLibreOffice', fpExeLibreOfficeDef)
            if (re.err !== '') {
                return { err: re.err }
            }
            if (!fsIsFile(re.v, { followLink: true })) { //執行檔可為指向檔案之連結
                return { err: 'invalid opt.fpExeLibreOffice: must be an existing file' }
            }
            fpExeLibreOffice = path.resolve(re.v)
        }
    }
    catch (err) {
        return { err: err.message }
    }

    return { err: '', fpIn: fpInAbs, fpOut: fpOutAbs, mode, timeout, fpExeLibreOffice, fdTemp }
}


export { getFileId, TIMEOUT_MAX }
export default chkInput
