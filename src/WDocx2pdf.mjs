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
import chkInput from './chkInput.mjs'
import ensureBins from './ensureBins.mjs'
import judgeConvertOutput, { judgeConvertFile } from './judgeConvertOutput.mjs'


function isWindows() {
    return process.platform === 'win32'
}


//chkFs, 檢查wsemi檔案函數之結果, 失敗即拋出固定訊息之Error(系統錯誤碼在code); 原錯誤為說明字串者(輸入不合, 沒有錯誤碼)附於訊息之後, 使用端才得知原因(說明字串為固定詞彙, 不帶路徑)
function chkFs(r, msg) {
    return chkFsResult(r, isestr(r.error) ? `${msg}: ${r.error}` : msg)
}


/**
 * docx2pdf docx檔轉pdf檔
 *
 * @param {String} fpIn 輸入來源docx檔位置字串，須為非空白字串且為既存之檔案(連結不算)
 * @param {String} fpOut 輸入轉出pdf檔位置字串，須為非空白且可寫入之檔案路徑(不以分隔字元結尾，最末段為合法之Windows檔名，各段皆非Windows保留裝置名且不以點或空白結尾，非分享根、具名管道、`\\.\`裝置命名空間或磁碟區GUID等寫法)，不得與fpIn為同一檔或位於fpIn之下(先比路徑字串：大小寫、分隔字元與`\\?\`寫法視為同一檔；fpOut已存在者再比檔案身分：跟隨連結之磁碟區序號與檔案索引相同即為同一檔，UNC管理分享、8.3短名、經junction或連結到達者、硬連結皆拒；fpOut不存在或檔案系統不提供檔案索引時只有路徑字串可判)，已存在時須為一般檔案；上層資料夾不存在時自動建立
 * @param {Object} [opt={}] 輸入設定物件，預設{}。fdTemp與fpExeLibreOffice決定寫入位置與執行檔，給了而無效即拒(不改用預設)；opt須為一般物件
 * @param {String} [opt.fdTemp='./_convertTempPdf'] 輸入臨時檔資料夾位置字串，須為非空白字串，各段皆非Windows保留裝置名且不以點或空白結尾，不存在時自動建立；mode='MicrosoftOffice'時其絕對路徑只能含系統字碼頁可表示之字元(未給時含工作目錄之路徑)，否則Word未啟動即轉檔失敗，此時請給純英數之資料夾，預設'./_convertTempPdf'
 * @param {String} [opt.mode='MicrosoftOffice'] 輸入執行模式字串，可使用'MicrosoftOffice'與'LibreOffice'，若要使用皆須安裝軟體，其他值視為未給，預設'MicrosoftOffice'
 * @param {String} [opt.fpExeLibreOffice='C:\\Program Files\\LibreOffice\\program\\soffice.exe'] 輸入若mode='LibreOffice'，須提供LibreOffice執行檔soffice.exe位置字串，須為既存之檔案(指向檔案之連結亦可，僅mode='LibreOffice'時讀取)，預設'C:\\Program Files\\LibreOffice\\program\\soffice.exe'
 * @returns {Promise} 回傳Promise，resolve回傳成功訊息'ok'，reject回傳錯誤訊息。reject之值有下列型態：參數檢測失敗為說明字串(如`invalid fpOut: must not be fpIn or a path under it`，只含參數名與規則、不含傳入之值，於建資料夾、複製、起轉檔程式前即回報)；mode='MicrosoftOffice'取不到cv.exe為`[code] 訊息`字串(code取自ensureBins，如`[E_HASH_MISMATCH] ...`；離線缺檔為`[E_OFFLINE_MISSING] `加檔名與固定說明，字串不帶路徑與sha256，放置位置請呼叫`ensureBins()`自其錯誤之`err.missing[]`(`cachePath`、`mirrorPath`)取得，詳見README〈外部執行檔〉)；轉檔程式無法執行或離開碼非0為execProcess之訊息字串(如`code[N]:\n...`)；轉檔失敗(如輸入非docx、docx損毀、Word無法開啟)為字串`[E_CONVERT_FAILED] 原因`，mode='MicrosoftOffice'時cv.exe不論成敗離開碼皆為0，故依其輸出判定，原因為Word之診斷(依系統字碼頁解碼，部分語系之系統可能無法還原而成亂碼，不影響成敗判定；不回顯輸入或輸出路徑，但Word之診斷可能自行含檔名)，轉檔程式報成功卻未產生輸出檔(或為空檔)時原因為固定說明；建立opt.fdTemp、複製輸入至其內、寫出至fpOut之檔案操作失敗為Error物件(訊息以`failed to create the temp folder`、`failed to copy the input file to the temp folder`、`failed to write fpOut`起首，系統錯誤碼如`EPERM`、`EBUSY`設於code；沒有錯誤碼者訊息另附固定之原因)。寫出至fpOut採原子取代：任何失敗皆不產生或覆蓋fpOut(既有之fpOut維持原內容)；fpOut為唯讀或被其他程式開著時回報失敗而不覆蓋。各返回路徑(含失敗)皆清除本次於opt.fdTemp內之輸入複本、輸出暫存檔與LibreOffice之專屬設定檔資料夾(被占用者重試數次，仍刪不掉者留在該處，不改變本次之結果)，不刪opt.fdTemp資料夾本身，不動他次呼叫之暫存檔。本函數沒有時限：轉檔程式不結束時Promise亦不落定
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
    let errTemp = null

    //isWindows
    if (!isWindows()) {
        return Promise.reject('operating system is not windows')
    }

    //入口檢測(R-INPUT), 全部先於任何副作用; 通過後之fpIn, fpOut, fdTemp, fpExeLibreOffice皆為呼叫當下固定之絕對路徑
    let inpChk = chkInput(fpIn, fpOut, opt)
    if (inpChk.err !== '') {
        return Promise.reject(inpChk.err)
    }
    let { mode, fpExeLibreOffice, fdTemp } = inpChk
    fpIn = inpChk.fpIn
    fpOut = inpChk.fpOut

    //fdTemp
    if (!fsIsFolder(fdTemp, { followLink: true })) { //以junction等連結指向資料夾者亦可用
        chkFs(fsCreateFolder(fdTemp), 'failed to create the temp folder')
    }

    //id
    let id = `${now2strp()}_${genID(6)}`

    //fnInTemp
    let fnInTemp = `docx2pdf_${id}.docx`

    //fpInTemp
    let fpInTemp = `${fdTemp}/${fnInTemp}`
    fpInTemp = path.resolve(fpInTemp)

    //fnOutTemp
    let fnOutTemp = `docx2pdf_${id}.pdf`

    //fpOutTemp
    let fpOutTemp = `${fdTemp}/${fnOutTemp}`
    fpOutTemp = path.resolve(fpOutTemp)

    //fdProfile, LibreOffice本次專屬之使用者設定檔資料夾, 由LibreOffice自行建立
    let fdProfile = path.resolve(`${fdTemp}/docx2pdf_${id}_profile`)

    //暫存項目(fpInTemp, fpOutTemp, fdProfile)僅本次呼叫擁有(名稱含id), 任何返回路徑(成功, 取不到cv.exe而拋出, 各reject)皆於finally清除, 不刪fdTemp資料夾本身(可能為呼叫端共用), 不動他次呼叫之暫存項目
    try {

        //fsCopyFile
        chkFs(fsCopyFile(fpIn, fpInTemp), 'failed to copy the input file to the temp folder')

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

            //inp
            let inp = {
                fpIn: fpInTemp,
                fpOut: fpOutTemp,
                opt: {},
            }
            // console.log('inp', inp)

            //input to b64
            let cInput = JSON.stringify(inp)
            let b64Input = str2b64(cInput)
            // console.log('b64Input', b64Input)

            //execProcess, cv.exe以ANSI字碼頁輸出(中文系統為big5), 故codeCmd給auto依系統字碼頁解碼; auto取主控台(OEM)字碼頁, 與ANSI不同之語系(如俄文, 德文)其Word之診斷仍可能亂碼, 不影響成敗判定(標記皆為ASCII)
            let output = ''
            await execProcess(prog, b64Input, { codeCmd: 'auto' })
                .then((r) => {
                    output = r
                })
                .catch((err) => {
                    console.log('execProcess catch', err)
                    errTemp = err.toString()
                })

            //check
            if (errTemp) {
                return Promise.reject(errTemp)
            }

            //check, cv.exe轉檔失敗時(如輸入非docx, 損毀docx)只於stdout印出錯誤字典(其後仍印success)或`error: ...`且離開碼為0, execProcess不會reject, 故須依輸出判定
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

            //execProcess
            await execProcess(prog, args)
                .catch((err) => {
                    console.log('execProcess catch', err)
                    errTemp = err.toString()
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
        chkFs(fsCopyFileSafe(fpOutTemp, fpOut), 'failed to write fpOut')

        return 'ok'
    }
    finally {

        //清除, 被占用者有上限重試; 仍刪不掉者留於fdTemp, 不改變本次之結果
        fsDeleteFileSafe(fpInTemp)
        fsDeleteFileSafe(fpOutTemp)
        fsDeleteFolderSafe(fdProfile)

    }

}


//ensureBins, 部署前預先取得cv.exe(規格D1), 以屬性掛於預設匯出, 使既有之default匯出(UMD之module.exports)仍為函數
WDocx2pdf.ensureBins = ensureBins


export default WDocx2pdf
