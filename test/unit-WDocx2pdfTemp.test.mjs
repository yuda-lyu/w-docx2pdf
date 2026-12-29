import fs from 'fs'
import path from 'path'
import assert from 'assert'
import { fileURLToPath } from 'url'
import WDocx2pdf from '../src/WDocx2pdf.mjs'
import { buildFakeSoffice } from './tools/fakeSoffice.mjs'


//不需Word之暫存檔清除測試(R-CONVERT-RESULT-01): WDocx2pdf先把輸入複製為opt.fdTemp下之docx2pdf_<id>.docx再轉檔,
//任何返回路徑(成功, 取不到cv.exe, 轉檔器失敗, 輸出檔不存在)皆須清除本次之輸入暫存檔與輸出暫存檔, 不刪fdTemp資料夾本身, 不動他次呼叫之暫存檔
//真Word之失敗路徑與成功路徑見WDocx2pdf.test.mjs; 本檔以LibreOffice模式搭配假啟動檔(opt.fpExeLibreOffice)驗證本機未裝LibreOffice時之清除邏輯
function isWindows() {
    return process.platform === 'win32'
}


describe('WDocx2pdf temp files', function() {
    this.timeout(60000)

    //check
    if (!isWindows()) {
        return
    }

    let fdt = path.resolve('./test/_tmp/WDocx2pdf-temp')
    let fdTemp = path.join(fdt, 'temp')
    let fpIn = path.join(fdt, 'in.docx')
    let fpOut = path.join(fdt, 'out.pdf')
    let keys = ['W_BIN_CACHE', 'W_BIN_MIRROR', 'W_BIN_OFFLINE']
    let saved = {}

    //假啟動檔: node.exe對`--headless ...`引數回報bad option並以離開碼9結束(LibreOffice模式下execProcess因離開碼非0而reject; 不用cmd.exe: 其會進入互動模式等stdin而懸置);
    //Git for Windows附之true.exe一律以離開碼0結束且不產生任何檔案(LibreOffice模式下execProcess成功但無輸出檔), 本機無則略過該案
    let fpExeFail = process.execPath
    let fpExeNoOutput = 'C:\\Program Files\\Git\\usr\\bin\\true.exe'

    let tempFiles = () => {
        return fs.existsSync(fdTemp) ? fs.readdirSync(fdTemp).filter((v) => v.startsWith('docx2pdf_')).sort() : null
    }

    //call, 呼叫WDocx2pdf並回傳{ ok, v }, 不拋錯
    let call = async (o) => {
        let r = { ok: false, v: null }
        await WDocx2pdf(fpIn, fpOut, { fdTemp, ...o })
            .then((v) => {
                r = { ok: true, v }
            })
            .catch((e) => {
                r = { ok: false, v: e }
            })
        return r
    }

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdTemp, { recursive: true })
        fs.writeFileSync(fpIn, 'user document content')
        for (let k of keys) {
            saved[k] = process.env[k]
        }

        //取不到cv.exe: 離線, 空快取, 無鏡像
        process.env.W_BIN_CACHE = path.join(fdt, 'cache')
        process.env.W_BIN_OFFLINE = '1'
        delete process.env.W_BIN_MIRROR
    })

    after(function() {
        for (let k of keys) {
            if (saved[k] === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = saved[k]
            }
        }
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        fs.rmSync(fpOut, { force: true })
    })

    it('removes the input temp copy when cv.exe can not be obtained (ensureBins rejects), and rejects a string "[E_OFFLINE_MISSING] ..." (not an Error object) like w-docx-split, w-html2docx and w-docx2html', async function() {
        let r = await call({ mode: 'MicrosoftOffice' })
        assert.strict.equal(r.ok, false)
        assert.strict.equal(typeof r.v, 'string', String(r.v))
        assert.strict.equal(r.v.startsWith('[E_OFFLINE_MISSING] '), true, r.v)
        assert.strict.equal(r.v.includes('cv.exe'), true, r.v)

        //規格V20: 字串含檔名與固定說明(離線準備請呼叫ensureBins()並讀err.missing[]), 不含sha256、大小、快取位置與快取根
        let manifest = JSON.parse(fs.readFileSync('bin/manifest.json', 'utf8'))
        let entry = manifest.files.find((v) => v.name === 'cv.exe')
        let cachePath = path.join(process.env.W_BIN_CACHE, manifest.pkg, entry.sha256, 'cv.exe')
        assert.strict.equal(r.v.includes('ensureBins()'), true, r.v)
        assert.strict.equal(r.v.includes('err.missing[]'), true, r.v)
        for (let s of [entry.sha256, `${entry.size}`, cachePath, process.env.W_BIN_CACHE, fdt]) {
            assert.strict.equal(r.v.includes(s), false, `message should not include [${s}]: ${r.v}`)
        }

        //應放之位置改由說明所指之途徑取得: 同環境下WDocx2pdf.ensureBins()之err.missing[](規格T6; 原案以字串內含sha256與路徑驗)
        let errBins = await WDocx2pdf.ensureBins().then(() => null).catch((e) => e)
        assert.strict.equal(errBins instanceof Error, true)
        assert.strict.equal(errBins.code, 'E_OFFLINE_MISSING', errBins.message)
        assert.strict.deepStrictEqual(errBins.missing.map((v) => [v.name, v.sha256, v.size, v.cachePath]), [['cv.exe', entry.sha256, entry.size, cachePath]])

        assert.strict.deepStrictEqual(tempFiles(), [])
        assert.strict.equal(fs.existsSync(fdTemp), true)
        assert.strict.equal(fs.existsSync(fpOut), false)
        assert.strict.equal(fs.readFileSync(fpIn, 'utf8'), 'user document content')
    })

    it('does not touch temp files of other calls nor the fdTemp folder itself', async function() {
        let fpOther = path.join(fdTemp, 'docx2pdf_20000101000000_OTHER1.docx')
        let fpOtherPdf = path.join(fdTemp, 'docx2pdf_20000101000000_OTHER1.pdf')
        fs.writeFileSync(fpOther, 'other call input')
        fs.writeFileSync(fpOtherPdf, 'other call output')
        let r = await call({ mode: 'MicrosoftOffice' })
        assert.strict.equal(r.ok, false)
        assert.strict.deepStrictEqual(tempFiles(), ['docx2pdf_20000101000000_OTHER1.docx', 'docx2pdf_20000101000000_OTHER1.pdf'])
        assert.strict.equal(fs.readFileSync(fpOther, 'utf8'), 'other call input')
        assert.strict.equal(fs.readFileSync(fpOtherPdf, 'utf8'), 'other call output')
        fs.rmSync(fpOther, { force: true })
        fs.rmSync(fpOtherPdf, { force: true })
    })

    it('removes the temp copy when the LibreOffice launcher fails (non-zero exit code)', async function() {
        let r = await call({ mode: 'LibreOffice', fpExeLibreOffice: fpExeFail })
        assert.strict.equal(r.ok, false)
        assert.strict.equal(typeof r.v, 'string')
        assert.strict.equal(r.v.startsWith('code['), true, r.v)
        assert.strict.deepStrictEqual(tempFiles(), [])
        assert.strict.equal(fs.existsSync(fpOut), false)
    })

    it('rejects [E_CONVERT_FAILED] and removes the temp copy when the launcher exits 0 but produces no output file', async function() {
        if (!fs.existsSync(fpExeNoOutput)) {
            console.log(`skip: ${fpExeNoOutput} does not exist`)
            this.skip()
        }
        fs.writeFileSync(fpOut, 'STALE-OLD-CONTENT')
        let r = await call({ mode: 'LibreOffice', fpExeLibreOffice: fpExeNoOutput })
        assert.strict.equal(r.ok, false)
        assert.strict.equal(r.v, '[E_CONVERT_FAILED] output file was not generated or is empty')
        assert.strict.deepStrictEqual(tempFiles(), [])

        //輸出路徑上既有之檔不被動到
        assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), 'STALE-OLD-CONTENT')
    })

})


//LibreOffice模式之專屬設定檔資料夾與清除(R-CONVERT-PROFILE-01, R-CONVERT-TEMP-01): 以替身轉檔器走真實流程; 替身於設定檔資料夾已被他次使用, 或沒有收到設定檔位置時失敗
describe('WDocx2pdf LibreOffice profile folder and cleanup', function() {
    this.timeout(60000)

    //check
    if (!isWindows()) {
        return
    }

    let fdt = path.resolve('./test/_tmp/WDocx2pdf-profile')
    let fdWork = path.join(fdt, 'work') //放輸入與輸出
    let fdTemp = path.join(fdt, 'te mp 測試#1%20') //網址中須跳脫之字元皆有
    let keyProfile = '-env:UserInstallation='
    let fake = null

    let pdfOf = (content) => `%PDF-1.4 FAKE\n${content}\n%%EOF`

    let writeIn = (name, content) => {
        let fp = path.join(fdWork, name)
        fs.writeFileSync(fp, content)
        return fp
    }

    //call, 呼叫WDocx2pdf並回傳{ ok, v }, 不拋錯
    let call = async (fpIn, fpOut, o = {}) => {
        let r = { ok: false, v: null }
        await WDocx2pdf(fpIn, fpOut, { mode: 'LibreOffice', fpExeLibreOffice: fake.fpExe, fdTemp, ...o })
            .then((v) => {
                r = { ok: true, v }
            })
            .catch((e) => {
                r = { ok: false, v: e }
            })
        return r
    }

    //withUnlinkBusy, 執行fn期間, 對名稱符合re之檔案之刪除先以EBUSY失敗times次(每檔分別計), 其後照常; 回傳fn之結果
    let withUnlinkBusy = async (re, times, fn) => {
        let real = fs.unlinkSync
        let n = {}
        fs.unlinkSync = (fp, ...rest) => {
            let name = path.basename(String(fp))
            if (re.test(name)) {
                n[name] = (n[name] || 0) + 1
                if (n[name] <= times) {
                    let err = new Error('EBUSY: resource busy or locked, unlink')
                    err.code = 'EBUSY'
                    throw err
                }
            }
            return real(fp, ...rest)
        }
        try {
            return await fn()
        }
        finally {
            fs.unlinkSync = real
        }
    }

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fake = buildFakeSoffice(path.join(fdt, 'fake'))
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        for (let fd of [fdWork, fdTemp]) {
            fs.rmSync(fd, { recursive: true, force: true })
            fs.mkdirSync(fd, { recursive: true })
        }
        fake.reset()
    })

    it('gives LibreOffice a profile folder of this call inside opt.fdTemp, as a file URL that decodes back to the path (spaces, non-ASCII letters, "#", "%"), and removes it', async function() {
        let fpIn = writeIn('in.docx', 'one')
        let fpOut = path.join(fdWork, 'out.pdf')
        let r = await call(fpIn, fpOut)
        assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
        assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), pdfOf('one'))

        //網址須已跳脫, 還原後為fdTemp下與輸入複本同一id之資料夾
        let args = fake.args()
        assert.strict.equal(args.length, 1)
        let url = args[0].find((v) => v.startsWith(keyProfile)).slice(keyProfile.length)
        let fpCopy = args[0][args[0].length - 1]
        assert.strict.equal(/^file:\/\/\/[\x21-\x7e]+$/.test(url) && !url.includes('#'), true, url)
        assert.strict.equal(fileURLToPath(url), fpCopy.replace(/\.docx$/, '_profile'))
        assert.strict.equal(path.dirname(fpCopy), fdTemp)

        //其餘引數不變
        assert.strict.deepStrictEqual(args[0].filter((v) => !v.startsWith(keyProfile)), ['--headless', '--norestore', '--invisible', '--convert-to', 'pdf:writer_pdf_Export', '--outdir', fdTemp, fpCopy])

        //替身已於該處建立資料夾與檔案, 結束後無殘留, 亦無建於他處者
        assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [])
        assert.strict.deepStrictEqual(fs.readdirSync(fdt).sort(), ['fake', 'te mp 測試#1%20', 'work'])
    })

    it('removes the profile folder and the temp copy also when the launcher fails or produces no output file', async function() {
        for (let [content, start] of [['FAIL', 'code[5]'], ['NO-OUTPUT', '[E_CONVERT_FAILED] output file was not generated or is empty']]) {
            fake.reset()
            let r = await call(writeIn('in.docx', content), path.join(fdWork, 'out.pdf'))
            assert.strict.equal(r.ok, false, content)
            assert.strict.equal(String(r.v).startsWith(start), true, String(r.v))
            assert.strict.equal(fake.runs(), 1)
            assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [], content)
        }
    })

    it('two calls at the same time use two different profile folders, and both succeed with their own content', async function() {
        let names = ['a', 'b']
        let rs = await Promise.all(names.map((v) => call(writeIn(`${v}.docx`, `SLOW ${v}`), path.join(fdWork, `${v}.pdf`))))
        assert.strict.deepStrictEqual(rs, [{ ok: true, v: 'ok' }, { ok: true, v: 'ok' }])
        for (let v of names) {
            assert.strict.equal(fs.readFileSync(path.join(fdWork, `${v}.pdf`), 'utf8'), pdfOf(`SLOW ${v}`))
        }
        let urls = fake.args().map((a) => a.find((v) => v.startsWith(keyProfile)))
        assert.strict.equal(urls.length, 2)
        assert.strict.notEqual(urls[0], urls[1])
        assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [])
    })

    it('two calls at the same time with the same fpOut: fpOut is the whole output of one of them, never a mix', async function() {
        let contents = ['a', 'b'].map((v) => `SLOW ${v.repeat(200000)}`)
        let fpOut = path.join(fdWork, 'same.pdf')
        let rs = await Promise.all(contents.map((v, i) => call(writeIn(`${i}.docx`, v), fpOut)))
        assert.strict.deepStrictEqual(rs, [{ ok: true, v: 'ok' }, { ok: true, v: 'ok' }])
        assert.strict.equal(contents.map(pdfOf).includes(fs.readFileSync(fpOut, 'utf8')), true)
        assert.strict.deepStrictEqual(fs.readdirSync(fdWork).sort(), ['0.docx', '1.docx', 'same.pdf'])
        assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [])
    })

    it('retries when a temp file is briefly in use, and leaves nothing behind (failed conversion and successful conversion)', async function() {
        let fpIn = writeIn('in.docx', 'one')
        let fpOut = path.join(fdWork, 'out.pdf')

        //轉檔失敗之路徑: 只有輸入複本(以node.exe為啟動檔, 對--headless以離開碼9結束)
        let r1 = await withUnlinkBusy(/^docx2pdf_/, 2, () => call(fpIn, fpOut, { fpExeLibreOffice: process.execPath }))
        assert.strict.equal(String(r1.v).startsWith('code['), true, String(r1.v))
        assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [])

        //轉檔成功之路徑: 輸入複本與輸出暫存檔
        let r2 = await withUnlinkBusy(/^docx2pdf_/, 2, () => call(fpIn, fpOut))
        assert.strict.deepStrictEqual(r2, { ok: true, v: 'ok' })
        assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [])
    })

    it('a temp file that stays in use is left in opt.fdTemp and does not change the result', async function() {

        //他行程以不許刪除之方式占住輸入複本至轉檔結束之後
        let fpOut = path.join(fdWork, 'out.pdf')
        let holder = fake.startHolder(fdTemp)
        let r = null
        let left = null
        let code = null
        try {
            r = await call(writeIn('in.docx', 'WAIT-HELD'), fpOut)
            left = fs.readdirSync(fdTemp)
        }
        finally {
            code = await holder.release()
        }
        assert.strict.equal(code, 0, 'the temp copy was never held')
        assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
        assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), pdfOf('WAIT-HELD'))
        assert.strict.equal(left.length, 1, left.join(','))
        assert.strict.equal(/^docx2pdf_.+\.docx$/.test(left[0]), true, left[0])

        //失敗之結果亦不變: 仍為轉檔程式之訊息
        fs.rmSync(path.join(fdTemp, left[0]))
        let rf = await withUnlinkBusy(/^docx2pdf_/, Infinity, () => call(writeIn('in.docx', 'FAIL'), fpOut))
        assert.strict.equal(rf.ok, false)
        assert.strict.equal(String(rf.v).startsWith('code[5]'), true, String(rf.v))
    })

    it('a read-only fpIn leaves no temp file, whether the conversion succeeds or fails, and stays as it was', async function() {
        let fpIn = path.join(fdWork, 'ro.docx')
        for (let [content, ok] of [['one', true], ['FAIL', false]]) {
            fs.writeFileSync(fpIn, content)
            fs.chmodSync(fpIn, 0o444)
            try {
                let r = await call(fpIn, path.join(fdWork, 'out.pdf'))
                assert.strict.equal(r.ok, ok, String(r.v))
                assert.strict.deepStrictEqual(fs.readdirSync(fdTemp), [], content)
                assert.strict.equal(fs.readFileSync(fpIn, 'utf8'), content)
                assert.strict.equal(fs.statSync(fpIn).mode & 0o200, 0)
            }
            finally {
                fs.chmodSync(fpIn, 0o666)
            }
        }
    })

})
