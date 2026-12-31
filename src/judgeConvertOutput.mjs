import fs from 'fs'
import isestr from 'wsemi/src/isestr.mjs'
import sep from 'wsemi/src/sep.mjs'


//cv.exe(srcPython/cv.py之run)之輸出(utf-8): stdout只有一行結果, 成功為`success`且離開碼0, 失敗為`error: <原因>`且離開碼1
//  離開碼非0時wsemi之execProcess以`code[<離開碼>]:\n<stdout與stderr合併之輸出>`reject, 由judgeProcessError取出原因; 離開碼0時由judgeConvertOutput判定
//  stderr可能另有不以`error:`起首之說明, 如`Word instance is kept since ...`(R-WORD-02, R-WORD-10)與`save retry ...`(R-WORD-15), 合併後不影響判定
let codeFail = 'E_CONVERT_FAILED'


//failMsg, 組出失敗訊息`[E_CONVERT_FAILED] 原因`, 內部函數(不入JSDoc), 失敗碼與格式僅此一處
function failMsg(detail) {
    return `[${codeFail}] ${detail}`
}


//getErrorReason, 由輸出之各行取失敗原因: 第一個以`error:`開頭之行其後之文字, 沒有文字者為固定說明; 沒有此行回傳null
function getErrorReason(lines) {
    let line = lines.find((v) => v.startsWith('error:'))
    if (line === undefined) {
        return null
    }
    let detail = line.slice('error:'.length).trim()
    return detail !== '' ? detail : 'cv.exe reported an error'
}


//judgeTimeoutError, 將wsemi execProcess之逾時reject字串(`timeout[<毫秒>ms]:\n<輸出>`)轉為逾時之失敗訊息, 內部函數(不入JSDoc); 非逾時者回傳null
//字樣同轉檔器自己到時所報者(srcPython/wordGuard.py), 使兩種模式之逾時一致; timeout為opt.timeout之毫秒, note為附註(不給則不附)
function judgeTimeoutError(err, timeout, note = '') {
    if (!err.startsWith('timeout[')) {
        return null
    }
    return failMsg(`TimeoutError: conversion exceeded ${timeout} ms${note !== '' ? ` (${note})` : ''}`)
}


//judgeProcessError, 將執行cv.exe之reject字串轉為本套件之reject字串, 內部函數(不入JSDoc)
//  `code[<離開碼>]:\n<輸出>`: 原因取自輸出之`error:`行, 沒有者為固定說明加離開碼; 不回顯其餘輸出. 原因為逾時者, 另附轉檔器對其所起之Word之處置(`Word instance ...`各行, 為轉檔器之固定字樣)
//  `timeout[<毫秒>ms]:`: 後備時限到(轉檔器逾其時限仍未自行結束), 亦為逾時
//  其餘(如`spawn[<錯誤碼>]:\n<訊息>`, 轉檔器未能啟動)原樣回傳: 屬執行環境之問題, 非轉檔失敗, 故不用同一失敗碼
function judgeProcessError(err, timeout) {
    let msgTimeout = judgeTimeoutError(err, timeout, 'cv.exe did not end by itself and is terminated, its Word instance may be left')
    if (msgTimeout !== null) {
        return msgTimeout
    }
    let m = /^code\[([^\]]*)\]:/.exec(err)
    if (m === null) {
        return err
    }
    let lines = sep(err.slice(m[0].length), '\n')
    let reason = getErrorReason(lines)
    if (reason === null) {
        return failMsg(`cv.exe ended abnormally (exit code ${m[1]})`)
    }
    let notes = reason.startsWith('TimeoutError: ') ? lines.filter((v) => v.startsWith('Word instance ')) : []
    return failMsg(notes.length > 0 ? `${reason} (${notes.join('; ')})` : reason)
}


//judgeConvertOutput, 依cv.exe之輸出判定轉檔成敗, 內部函數(不入JSDoc), 回傳{ ok, msg }
//判準為fail-closed: 輸出中任一行以`error:`開頭視為失敗(即使同時有`success`行); 無`error:`行時須有整行為`success`之行才視為成功; 其餘(空輸出, 未知輸出, 非字串)一律視為失敗
//失敗訊息為`[E_CONVERT_FAILED] 原因`, 原因取自`error:`行, 無`error:`行時為固定說明, 不回顯其餘輸出內容
function judgeConvertOutput(out) {
    let lines = sep(out, '\n') //各行去頭尾空白(含CR)並略去空行; 非字串回[]

    //exe自報失敗
    let reason = getErrorReason(lines)
    if (reason !== null) {
        return { ok: false, msg: failMsg(reason) }
    }

    //成功須有明確之success行
    if (lines.includes('success')) {
        return { ok: true, msg: '' }
    }

    return { ok: false, msg: failMsg('cv.exe returned no success result') }
}


//judgeConvertFile, 判成功後另驗輸出檔: fp須為存在且大小>0之檔案, 否則視為失敗, 內部函數(不入JSDoc), 回傳{ ok, msg }
//失敗訊息為固定說明, 不回顯路徑; 兩種轉檔模式(cv.exe與LibreOffice)共用
function judgeConvertFile(fp) {
    let ok = false
    try {
        if (isestr(fp)) {
            let st = fs.statSync(fp)
            ok = st.isFile() && st.size > 0
        }
    }
    catch (err) {
        ok = false
    }
    if (ok) {
        return { ok: true, msg: '' }
    }
    return { ok: false, msg: failMsg('output file was not generated or is empty') }
}


export default judgeConvertOutput
export { judgeProcessError, judgeTimeoutError, judgeConvertFile }
