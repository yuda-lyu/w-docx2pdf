import path from 'path'
import process from 'process'
import { pathToFileURL } from 'url'
import get from 'lodash-es/get.js'
import isestr from 'wsemi/src/isestr.mjs'
import genID from 'wsemi/src/genID.mjs'
import now2strp from 'wsemi/src/now2strp.mjs'
import str2b64 from 'wsemi/src/str2b64.mjs'
import execProcess from 'wsemi/src/execProcess.mjs'
import fsCopyFile from 'wsemi/src/fsCopyFile.mjs'
import fsCopyFileSafe from 'wsemi/src/fsCopyFileSafe.mjs'
import fsDeleteFileSafe from 'wsemi/src/fsDeleteFileSafe.mjs'
import fsDeleteFolderSafe from 'wsemi/src/fsDeleteFolderSafe.mjs'
import fsIsFolder from 'wsemi/src/fsIsFolder.mjs'
import fsCreateFolder from 'wsemi/src/fsCreateFolder.mjs'
import chkFsResult from 'wsemi/src/chkFsResult.mjs'
import chkInput, { TIMEOUT_MAX } from './chkInput.mjs'
import ensureBins from './ensureBins.mjs'
import judgeConvertOutput, { judgeProcessError, judgeTimeoutError, judgeConvertFile } from './judgeConvertOutput.mjs'


//TIMEOUT_BUFFER, 後備時限較轉檔器時限多出之毫秒, 供轉檔器啟動與回收Word之用
let TIMEOUT_BUFFER = 60000


function isWindows() {
    return process.platform === 'win32'
}


//chkFs, 檢查wsemi檔案函數之結果, 成功回傳'', 失敗回傳固定訊息附系統錯誤碼之字串`<訊息> (code <錯誤碼>)`(其他失敗亦皆為字串); 原錯誤為說明字串者(輸入不合, 沒有錯誤碼)附於訊息之後, 使用端才得知原因(說明字串為固定詞彙, 不帶路徑), 錯誤碼為UNKNOWN
function chkFs(r, msg) {
    try {
        chkFsResult(r, isestr(r.error) ? `${msg}: ${r.error}` : msg)
    }
    catch (err) {
        return `${err.message} (code ${get(err, 'code', 'UNKNOWN')})`
    }
    return ''
}


/**
 * docx2pdf docx檔轉pdf檔
 *
 * @param {String} fpIn 輸入來源docx檔位置字串，須為非空白字串且為既存之檔案(連結不算)
 * @param {String} fpOut 輸入轉出pdf檔位置字串，須為非空白且可寫入之檔案路徑(不以分隔字元結尾，最末段為合法之Windows檔名，上層各段不含`<>:"|?*`與控制字元，各段皆非Windows保留裝置名且不以點或空白結尾，不含孤立之代理碼元，非分享根、具名管道、`\\.\`裝置命名空間或磁碟區GUID等寫法)，不得與fpIn為同一檔或位於fpIn之下(先比路徑字串：大小寫、分隔字元與`\\?\`寫法視為同一檔；fpOut已存在者再比檔案身分：跟隨連結之磁碟區序號與檔案索引相同即為同一檔，UNC管理分享、8.3短名、經junction或連結到達者、硬連結皆拒；fpOut不存在或檔案系統不提供檔案索引時只有路徑字串可判)，已存在時須為一般檔案；上層資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}。fdTemp與fpExeLibreOffice決定寫入位置與執行檔，給了而無效即拒(不改用預設)；opt須為一般物件
 * @param {String} [opt.fdTemp='./_convertTempPdf'] 輸入臨時檔資料夾位置字串，須為非空白字串，上層各段不含`<>:"|?*`與控制字元，各段皆非Windows保留裝置名且不以點或空白結尾，不含孤立之代理碼元，不存在時自動建立，預設'./_convertTempPdf'
 * @param {String} [opt.mode='MicrosoftOffice'] 輸入執行模式字串，可使用'MicrosoftOffice'與'LibreOffice'，若要使用皆須安裝軟體，其他值視為未給，預設'MicrosoftOffice'
 * @param {String} [opt.fpExeLibreOffice='C:\\Program Files\\LibreOffice\\program\\soffice.exe'] 輸入若mode='LibreOffice'，須提供LibreOffice執行檔soffice.exe位置字串，須為既存之檔案(指向檔案之連結亦可，僅mode='LibreOffice'時讀取)，預設'C:\\Program Files\\LibreOffice\\program\\soffice.exe'
 * @param {Number} [opt.timeout=1800000] 輸入轉檔時限毫秒數字，可用0至2147483647之數字或數字字串，0為不限時，自轉檔程式啟動起算(不含首次使用時下載cv.exe之時間)，其他值(含null)視為未給，預設1800000(30分鐘)
 * @returns {Promise} 回傳Promise，resolve回傳成功訊息'ok'，reject回傳錯誤訊息字串，有下列型態：參數檢測失敗為說明字串(如`invalid fpOut: must not be fpIn or a path under it`，只含參數名與規則、不含傳入之值，於建資料夾、複製、起轉檔程式前即回報)；mode='MicrosoftOffice'取不到cv.exe為`[code] 訊息`(code取自ensureBins，如`[E_HASH_MISMATCH] ...`；離線缺檔為`[E_OFFLINE_MISSING] `加檔名與固定說明，字串不帶路徑與sha256，放置位置請呼叫`ensureBins()`自其錯誤之`err.missing[]`(`cachePath`、`mirrorPath`)取得，詳見README〈外部執行檔〉)；轉檔失敗(如輸入非docx、docx損毀、Word無法開啟)為`[E_CONVERT_FAILED] 原因`，mode='MicrosoftOffice'時原因為Word之診斷(不回顯輸入或輸出路徑，但Word之診斷可能自行含檔名)，轉檔程式報成功卻未產生輸出檔(或為空檔)、或mode='MicrosoftOffice'時異常結束者，原因為固定說明；逾opt.timeout為`[E_CONVERT_FAILED] TimeoutError: conversion exceeded <毫秒> ms`起首之字串，本次所起之轉檔程式與Word皆已結束，無法確定可安全結束該Word者予以保留並於其後括號內寫明理由，詳見README〈逾時〉；轉檔程式無法啟動為execProcess之訊息字串(如`spawn[ENOENT]:\n...`)，mode='LibreOffice'時離開碼非0者亦同(`code[N]:\n...`)；建立opt.fdTemp、複製輸入至其內、寫出至fpOut之檔案操作失敗為`<訊息> (code <錯誤碼>)`(訊息以`failed to create the temp folder`、`failed to copy the input file to the temp folder`、`failed to write fpOut`起首，錯誤碼為系統錯誤碼如`EPERM`、`EBUSY`；沒有錯誤碼者為`UNKNOWN`，訊息另附固定之原因)。寫出至fpOut採原子取代：任何失敗皆不產生或覆蓋fpOut(既有之fpOut維持原內容)；fpOut為唯讀或被其他程式開著時回報失敗而不覆蓋。各返回路徑(含失敗與逾時)皆清除本次於opt.fdTemp內之暫存項目(輸入複本、輸出暫存與LibreOffice之專屬設定檔資料夾；被占用者重試數次，仍刪不掉者留在該處，不改變本次之結果)，不刪opt.fdTemp資料夾本身，不動他次呼叫之暫存檔
 * @example
 *
 * import w from 'wsemi'
 * import WDocx2pdf from './src/WDocx2pdf.mjs'
 * //import WDocx2pdf from 'w-docx2pdf/src/WDocx2pdf.mjs'
 * //import WDocx2pdf from 'w-docx2pdf'
 *
 * async function test() {
 *
 *     let fpIn = `./test/ztmp.docx`
 *     let fpOut = `./test/ztmp.pdf`
 *     let opt = {}
 *
 *     let r = await WDocx2pdf(fpIn, fpOut, opt)
 *     console.log(r)
 *     // => ok
 *
 *     w.fsDeleteFile(fpOut)
 *
 * }
 * test()
 *     .catch((err) => {
 *         console.log('catch', err)
 *     })
 *
 */
async function WDocx2pdf(fpIn, fpOut, opt = {}) {
    let errTemp = ''

    //isWindows
    if (!isWindows()) {
        return Promise.reject('operating system is not windows')
    }

    //入口檢測(R-INPUT), 全部先於任何副作用; 通過後之fpIn, fpOut, fdTemp, fpExeLibreOffice皆為呼叫當下固定之絕對路徑
    let inpChk = chkInput(fpIn, fpOut, opt)
    if (inpChk.err !== '') {
        return Promise.reject(inpChk.err)
    }
    let { mode, timeout, fpExeLibreOffice, fdTemp } = inpChk
    fpIn = inpChk.fpIn
    fpOut = inpChk.fpOut

    //fdTemp
    if (!fsIsFolder(fdTemp, { followLink: true })) { //以junction等連結指向資料夾者亦可用
        errTemp = chkFs(fsCreateFolder(fdTemp), 'failed to create the temp folder')
        if (errTemp !== '') {
            return Promise.reject(errTemp)
        }
    }

    //id
    let id = `${now2strp()}_${genID(6)}`

    //fnInTemp
    let fnInTemp = `docx2pdf_${id}.docx`

    //fpInTemp
    let fpInTemp = `${fdTemp}/${fnInTemp}`
    fpInTemp = path.resolve(fpInTemp)

    //fdOutTemp, Office模式本次專屬之輸出資料夾, 於起轉檔器前才建立: 匯出中被結束之Word會於輸出檔之資料夾留下其自行命名之暫存檔(mso*.tmp), 逾時者由cv.exe清除, 但cv.exe被外部強制結束時無從清除, 專屬者才能由此整夾清除而不動他次呼叫之檔
    //  Word所收之輸出路徑至多255字元(實測), 故名稱取短
    let fdOutTemp = path.resolve(`${fdTemp}/docx2pdf_${genID(10)}`)

    //fpOutTemp, LibreOffice模式之檔名由其依輸入檔名決定
    let fpOutTemp = mode === 'MicrosoftOffice' ? path.resolve(fdOutTemp, 'o.pdf') : path.resolve(fdTemp, `docx2pdf_${id}.pdf`)

    //fdProfile, LibreOffice本次專屬之使用者設定檔資料夾, 由LibreOffice自行建立
    let fdProfile = path.resolve(`${fdTemp}/docx2pdf_${id}_profile`)

    //暫存項目(fpInTemp, fpOutTemp, fdOutTemp, fdProfile)僅本次呼叫擁有(名稱含亂數), 任何返回路徑(成功, 取不到cv.exe而拋出, 各reject)皆於finally清除, 不刪fdTemp資料夾本身(可能為呼叫端共用), 不動他次呼叫之暫存項目
    try {

        //fsCopyFile
        errTemp = chkFs(fsCopyFile(fpIn, fpInTemp), 'failed to copy the input file to the temp folder')
        if (errTemp !== '') {
            return Promise.reject(errTemp)
        }

        if (mode === 'MicrosoftOffice') {

            //prog, 經ensureBins取得cv.exe(首次使用時下載或自鏡像取得並依bin/manifest.json校驗, 之後自快取取得並校驗)
            //取不到時以字串reject(同w-docx-split、w-html2docx、w-docx2html), 故將ensureBins帶code之Error轉為`[code] message`; 暫存檔仍由finally清除
            //訊息不帶路徑與sha256(規格V20): E_OFFLINE_MISSING時wsemi之訊息指向錯誤物件之missing欄位, 但字串無此欄位, 故改為只含檔名與固定說明(放置位置請呼叫ensureBins()自其err.missing[]之cachePath、mirrorPath取得); 其他錯誤碼沿用wsemi之訊息(其已不帶值與路徑)
            let prog = ''
            let errBin = null
            await ensureBins({ names: 'cv.exe' })
                .then((r) => {
                    prog = r['cv.exe']
                })
                .catch((err) => {
                    if (get(err, 'code') === 'E_OFFLINE_MISSING') {
                        let names = (Array.isArray(get(err, 'missing')) ? err.missing : []).map((v) => get(v, 'name')).filter((v) => isestr(v))
                        if (names.length === 0) {
                            names = ['cv.exe']
                        }
                        errBin = `[E_OFFLINE_MISSING] offline: ${names.join(', ')} is not in the cache or the mirror; to get where to place it, call ensureBins() of this package and read the err.missing[] (cachePath, mirrorPath) of its E_OFFLINE_MISSING error`
                        return
                    }
                    errBin = `${isestr(get(err, 'code')) ? `[${err.code}] ` : ''}${isestr(get(err, 'message')) ? err.message : String(err)}`
                })
            if (errBin) {
                return Promise.reject(errBin)
            }
            // console.log('prog', prog)

            //fdOutTemp
            errTemp = chkFs(fsCreateFolder(fdOutTemp), 'failed to create the temp folder')
            if (errTemp !== '') {
                return Promise.reject(errTemp)
            }

            //inp, timeLimit為時限毫秒, 由轉檔器自其啟動起計時
            let inp = {
                fpIn: fpInTemp,
                fpOut: fpOutTemp,
                opt: {},
                timeLimit: timeout,
            }
            // console.log('inp', inp)

            //input to b64
            let cInput = JSON.stringify(inp)
            let b64Input = str2b64(cInput)
            // console.log('b64Input', b64Input)

            //execProcess, cv.exe成功時印success且離開碼0, 失敗時印`error: 原因`且離開碼1, 離開碼非0即reject並帶其輸出
            //  cv.exe以utf-8輸出; codeCmd給auto為先以utf-8嚴格解碼, 不成才用系統字碼頁
            //  timeout為轉檔器之時限加緩衝, 只作後備: 到時由轉檔器自己結束其所起之Word(Word不在轉檔器之程序樹內, 由此結束轉檔器時會留下); null為不限時
            let timeoutExec = timeout > 0 ? Math.min(timeout + TIMEOUT_BUFFER, TIMEOUT_MAX) : null
            let output = ''
            await execProcess(prog, b64Input, { codeCmd: 'auto', timeout: timeoutExec })
                .then((r) => {
                    output = r
                })
                .catch((err) => {
                    errTemp = judgeProcessError(String(err), timeout)
                })

            //check
            if (errTemp) {
                return Promise.reject(errTemp)
            }

            //check, 離開碼0者仍須有success
            let j = judgeConvertOutput(output)
            if (!j.ok) {
                return Promise.reject(j.msg)
            }

        }
        else if (mode === 'LibreOffice') {

            //prog
            let prog = fpExeLibreOffice
            // console.log('prog', prog)

            //args, UserInstallation為本次專屬之設定檔: 共用預設設定檔時, 已開啟之LibreOffice或並行之呼叫會接手本次之工作, 或互搶設定檔而失敗
            let args = [
                `-env:UserInstallation=${pathToFileURL(fdProfile).href}`,
                '--headless',
                '--norestore',
                '--invisible',
                '--convert-to', 'pdf:writer_pdf_Export',
                '--outdir', fdTemp,
                fpInTemp,
            ]

            //execProcess, 到時結束整個程序樹(soffice.exe所起之soffice.bin亦在其內); timeout為null者不限時
            await execProcess(prog, args, { timeout: timeout > 0 ? timeout : null })
                .catch((err) => {
                    let msgTimeout = judgeTimeoutError(String(err), timeout)
                    errTemp = msgTimeout !== null ? msgTimeout : String(err)
                })

            //check
            if (errTemp) {
                return Promise.reject(errTemp)
            }

        }

        //check, 轉檔程式報成功(或離開碼0)後仍須有輸出暫存檔, 兩種模式共用
        let jf = judgeConvertFile(fpOutTemp)
        if (!jf.ok) {
            return Promise.reject(jf.msg)
        }

        //寫出至fpOut(R-CONVERT-WRITE-01): 原子取代(同資料夾暫存檔後改名), 失敗時fpOut維持原狀; 目標為資料夾, 連結等非一般檔案時拒收; 上層資料夾不存在時自動建立
        errTemp = chkFs(fsCopyFileSafe(fpOutTemp, fpOut), 'failed to write fpOut')
        if (errTemp !== '') {
            return Promise.reject(errTemp)
        }

        return 'ok'
    }
    finally {

        //清除, 被占用者有上限重試; 仍刪不掉者留於fdTemp, 不改變本次之結果
        fsDeleteFileSafe(fpInTemp)
        fsDeleteFileSafe(fpOutTemp)
        fsDeleteFolderSafe(fdOutTemp)
        fsDeleteFolderSafe(fdProfile)

    }

}


//ensureBins, 部署前預先取得cv.exe(規格D1), 以屬性掛於預設匯出, 使既有之default匯出(UMD之module.exports)仍為函數
WDocx2pdf.ensureBins = ensureBins


export default WDocx2pdf
