import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { execSync } from 'child_process'
import { pathToFileURL } from 'url'
import { buildFakeCvPkg } from './tools/fakeCv.mjs'
import { buildFakeSoffice } from './tools/fakeSoffice.mjs'


//不需Word之轉檔器呼叫測試: Office模式以替身cv.exe(test/tools/fakeCv.mjs), LibreOffice模式以替身soffice.exe(test/tools/fakeSoffice.mjs)走完整之真實流程
//  對應規則: R-INPUT-07(opt.timeout), R-WORD-08(時限), R-CONVERT-RESULT-01, 02, 05, 06(結果判定, 時限到, 不自行輸出), R-CONVERT-TEMP-01(暫存清除)
describe('WDocx2pdf converter call (fake cv.exe and fake soffice.exe)', function() {
    this.timeout(60000)

    //check
    if (process.platform !== 'win32') {
        return
    }

    let fdW = path.resolve('./test/_tmp/unit-WDocx2pdfCv')
    let fdTemp = path.join(fdW, 'temp')
    let fdOut = path.join(fdW, 'out')
    let fpIn = path.join(fdW, 'in.docx')
    let fpOut = path.join(fdOut, 'o.pdf')
    let content = 'user document content'
    let pdf = `%PDF-1.4 FAKE\n${content}\n%%EOF`
    let WDocx2pdf = null
    let fk = null
    let fs2 = null
    let saved = {}

    //call, 呼叫WDocx2pdf並回傳{ ok, v }, 不拋錯
    let call = async (o = {}) => {
        try {
            return { ok: true, v: await WDocx2pdf(fpIn, fpOut, { fdTemp, ...o }) }
        }
        catch (err) {
            return { ok: false, v: err }
        }
    }
    let libre = (o = {}) => ({ mode: 'LibreOffice', fpExeLibreOffice: fs2.fpExe, ...o })

    //withEnv, 於fun執行期間設定環境變數, 其後移除(所用之鍵平時皆未設)
    let withEnv = async (env, fun) => {
        Object.assign(process.env, env)
        try {
            return await fun()
        }
        finally {
            Object.keys(env).forEach((k) => delete process.env[k])
        }
    }

    //withOut, 令替身cv.exe輸出指定之位元組與離開碼
    let withOut = (stdout, stderr, code, fun) => withEnv({ W_FAKE_MODE: 'out', W_FAKE_STDOUT64: Buffer.from(stdout).toString('base64'), W_FAKE_STDERR64: Buffer.from(stderr).toString('base64'), W_FAKE_EXIT: `${code}` }, fun)

    //asTimer, 於fun執行期間攔截setTimeout: 記下各次之毫秒; 毫秒等於msHold者不計時, 其函數存於held供案內觸發
    let asTimer = async (msHold, fun) => {
        let org = globalThis.setTimeout
        let mss = []
        let held = []
        globalThis.setTimeout = (f, ms, ...args) => {
            mss.push(ms)
            if (ms === msHold) {
                held.push(f)
                return org(() => {}, 0)
            }
            return org(f, ms, ...args)
        }
        try {
            return await fun(mss, held, org)
        }
        finally {
            globalThis.setTimeout = org
        }
    }

    //assertClean, 不留暫存項目, 既有之輸出檔內容不變
    let assertClean = (label) => {
        assert.deepEqual(fs.readdirSync(fdTemp), [], label)
        assert.deepEqual(fs.readdirSync(fdOut), ['o.pdf'], label)
        assert.equal(fs.readFileSync(fpOut, 'utf8'), 'OLD', label)
    }

    before(async function() {
        this.timeout(120000)
        fs.rmSync(fdW, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        fs.mkdirSync(fdW, { recursive: true })
        fs.writeFileSync(fpIn, content)
        fk = buildFakeCvPkg(fdW)
        fs2 = buildFakeSoffice(path.join(fdW, 'soffice'))
        for (let k of Object.keys(fk.env)) {
            saved[k] = process.env[k]
            process.env[k] = fk.env[k]
        }
        WDocx2pdf = (await import(pathToFileURL(fk.fpModule).href)).default
    })

    beforeEach(function() {
        for (let fd of [fdTemp, fdOut]) {
            fs.rmSync(fd, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
            fs.mkdirSync(fd, { recursive: true })
        }
        fs.writeFileSync(fpOut, 'OLD')
        fk.reset()
        fs2.reset()
    })

    after(function() {
        for (let k of Object.keys(saved)) {
            if (saved[k] === undefined) {
                delete process.env[k]
            }
            else {
                process.env[k] = saved[k]
            }
        }
        fs.rmSync(fdW, { recursive: true, force: true, maxRetries: 20, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    it('R-WORD-08, R-CONVERT-TEMP-02 gives cv.exe the input copy, an output path in a folder of this call only, and the time limit, and writes its output to fpOut', async function() {
        assert.deepEqual(await call(), { ok: true, v: 'ok' })
        assert.equal(fs.readFileSync(fpOut, 'utf8'), pdf)
        let runs = fk.runs()
        assert.equal(runs.length, 1)
        assert.deepEqual(Object.keys(runs[0]).sort(), ['fpIn', 'fpOut', 'opt', 'timeLimit'])
        assert.deepEqual([path.dirname(runs[0].fpIn), path.dirname(path.dirname(runs[0].fpOut)), runs[0].opt, runs[0].timeLimit], [fdTemp, fdTemp, {}, 1800000])
        assert.match(path.basename(path.dirname(runs[0].fpOut)), /^docx2pdf_\w{10}$/)
        assert.deepEqual(fs.readdirSync(fdTemp), [])

        //規格: 每次呼叫各一個輸出資料夾; Word所收之輸出路徑至多255字元, 其較fdTemp多出者不逾改用專屬資料夾之前(35字元)
        assert.equal((await call()).ok, true)
        let fds = fk.runs().map((r) => path.dirname(r.fpOut))
        assert.equal(new Set(fds).size, 2)
        assert.equal(runs[0].fpOut.length - fdTemp.length <= 35, true, runs[0].fpOut)
    })

    it('R-INPUT-07 opt.timeout: a number or numeric string between 0 and 2147483647 is used (0 is no limit), anything else including null means the default 1800000', async function() {
        for (let [v, want] of [[0, 0], ['0', 0], [0.5, 0.5], [5, 5], ['600000', 600000], [1800001, 1800001], [2147483647, 2147483647]]) {
            fk.reset()
            assert.equal((await call({ timeout: v })).ok, true)
            assert.deepEqual(fk.runs().map((r) => r.timeLimit), [want], `timeout given ${typeof v} should be used as ${want}`)
        }
        let bad = [null, undefined, -1, 2147483648, Infinity, NaN, 'abc', '', ' ', '0x10', true, false, [], [5], {}]
        for (let v of bad) {
            fk.reset()
            assert.equal((await call({ timeout: v })).ok, true)
            assert.deepEqual(fk.runs().map((r) => r.timeLimit), [1800000], `timeout given #${bad.indexOf(v)} (${typeof v}) should be the default`)
        }
    })

    it('R-INPUT-07 opt.debug: an opt.timeout that is not used is reported to opt.funLog with the accepted range and the default, and without the given value', async function() {
        let msgs = []
        let funLog = (msg) => msgs.push(msg)
        assert.equal((await call({ debug: true, funLog, timeout: 600000 })).ok, true)
        assert.deepEqual(msgs, [])
        assert.equal((await call({ debug: true, funLog, timeout: 'secret' })).ok, true)
        assert.deepEqual(msgs, ['[w-docx2pdf WDocx2pdf] invalid opt.timeout: must be a number between 0 and 2147483647, using default 1800000'])
    })

    it('R-WORD-08 the backup time limit: 60000 ms more than the limit given to cv.exe and at most 2147483647, none without a limit', async function() {
        await call() //先取得執行檔: 首次取得另有鎖之長計時, 不列入下方之計數
        for (let [v, want] of [[undefined, [1860000]], [5000, [65000]], [1, [60001]], [0, []], [2147483647, [2147483647]], [2147423647, [2147483647]], [2147423646, [2147483646]]]) {
            let mss = await asTimer(null, async (mss) => {
                assert.equal((await call({ timeout: v })).ok, true)
                return mss
            })
            assert.deepEqual(mss.filter((ms) => ms >= 60000), want, `timeout given ${v}`)
        }
    })

    it('R-WORD-08 cv.exe that ignores its time limit is ended by the backup limit: rejects a timeout message, and leaves no temp file', async function() {
        let r = await withEnv({ W_FAKE_MODE: 'hang' }, () => asTimer(65000, async (mss, held, org) => {
            let p = call({ timeout: 5000 })
            let t0 = Date.now()
            let left = () => fs.readdirSync(fdTemp, { recursive: true }).map((v) => path.basename(v)).filter((v) => /^(o\.pdf|mso\w+\.tmp)$/.test(v)).sort()
            while (left().length < 2 && Date.now() - t0 < 15000) { //待其已寫出一部分與另一暫存檔才觸發, 不實際等待65秒
                await new Promise((resolve) => org(resolve, 20))
            }
            assert.deepEqual([held.length, left()], [1, ['msoFA4E.tmp', 'o.pdf']], 'cv.exe should be running with one backup timer')
            held[0]()
            return await p
        }))
        assert.deepEqual(r, { ok: false, v: '[E_CONVERT_FAILED] TimeoutError: conversion exceeded 5000 ms (cv.exe did not end by itself and is terminated, its Word instance may be left)' })
        assertClean('backup')
    })

    it('R-WORD-08 cv.exe that ends itself at the time limit: rejects a timeout message with what it did with Word, leaves no temp file (also none that Word named by itself) and keeps the old fpOut', async function() {
        let r = await withEnv({ W_FAKE_MODE: 'slow' }, () => call({ timeout: 1500 }))
        assert.deepEqual(r, { ok: false, v: '[E_CONVERT_FAILED] TimeoutError: conversion exceeded 1500 ms (Word instance is terminated)' })
        assertClean('slow')
    })

    it('R-CONVERT-TEMP-02 rejects "failed to create the temp folder" when the output folder of this call can not be created, without starting cv.exe', async function() {
        let org = fs.mkdirSync
        fs.mkdirSync = (fp, ...rest) => {
            if (/docx2pdf_\w{10}$/.test(String(fp))) {
                throw Object.assign(new Error('EACCES: permission denied, mkdir'), { code: 'EACCES' })
            }
            return org(fp, ...rest)
        }
        let r = null
        try {
            r = await call()
        }
        finally {
            fs.mkdirSync = org
        }
        assert.deepEqual(r, { ok: false, v: 'failed to create the temp folder (code EACCES)' })
        assert.equal(fk.runs().length, 0)
        assertClean('mkdir')
    })

    it('R-CONVERT-RESULT-01 a non-zero exit code: rejects a string with the reason of the "error:" line only, in the same form as an exit code 0 with an "error:" line', async function() {
        let reason = '(-2147352567, \'發生例外狀況。\', (0, \'Microsoft Word\', \'檔案似乎已毀損。 𠮷 😀\', \'wdmain11.chm\', 25272, -2146822496), None)'
        for (let code of [1, 0]) {
            let r = await withOut(`error: ${reason}\r\n`, 'save retry 1/5 after 375 ms since SaveAs2 failed with -2146823132\r\n', code, () => call())
            assert.deepEqual(r, { ok: false, v: `[E_CONVERT_FAILED] ${reason}` }, `exit code ${code}`)
            assertClean(`exit code ${code}`)
        }
    })

    it('R-CONVERT-RESULT-01 cv.exe that dies without an "error:" line, or ends with 0 but without "success": rejects a fixed message that does not echo the output', async function() {
        let r = await withOut(`${fpIn}\r\n`, 'Traceback secret\r\n', 3, () => call())
        assert.deepEqual(r, { ok: false, v: '[E_CONVERT_FAILED] cv.exe ended abnormally (exit code 3)' })
        assertClean('exit code 3')
        let r0 = await withOut(`${fpIn}\r\n`, '', 0, () => call())
        assert.deepEqual(r0, { ok: false, v: '[E_CONVERT_FAILED] cv.exe returned no success result' })
        assertClean('exit code 0')
    })

    it('R-CONVERT-RESULT-01 a reason printed in the system code page is still readable (utf-8 is tried first)', async function() {

        //bs, 「找不到」之big5位元組, 不是合法之utf-8; 期望值以本機主控台字碼頁解碼, 字碼頁不在對照內之機器略過
        let label = { 950: 'big5', 936: 'gbk', 932: 'shift_jis', 949: 'euc-kr' }[execSync('chcp', { shell: 'cmd.exe', windowsHide: true, encoding: 'latin1' }).replace(/\D/g, '')]
        if (!label) {
            this.skip()
        }
        let bs = Buffer.from('a7e4a4a3a8ec', 'hex')
        let r = await withOut(Buffer.concat([Buffer.from('error: '), bs, Buffer.from('\r\n')]), '', 1, () => call())
        assert.deepEqual(r, { ok: false, v: `[E_CONVERT_FAILED] ${new TextDecoder(label).decode(bs)}` })
    })

    it('R-CONVERT-RESULT-06 prints nothing by itself, whether the conversion succeeds or fails, in both modes', async function() {
        let logs = []
        let org = {}
        for (let k of ['log', 'info', 'warn', 'error', 'debug']) {
            org[k] = console[k]
            console[k] = (...vs) => logs.push([k, ...vs])
        }
        let rs = []
        try {
            rs.push(await call(), await withOut('error: x\r\n', '', 1, () => call()), await call(libre()))
            fs.writeFileSync(fpIn, 'FAIL')
            rs.push(await call(libre()))
        }
        finally {
            Object.assign(console, org)
            fs.writeFileSync(fpIn, content)
        }
        assert.deepEqual(rs.map((r) => r.ok), [true, false, true, false])
        assert.deepEqual(logs, [])
    })

    it('R-CONVERT-RESULT-05 LibreOffice mode: opt.timeout is the time limit of soffice.exe itself, none for 0', async function() {
        for (let [v, want] of [[undefined, [1800000]], [70000, [70000]], [0, []], [2147483647, [2147483647]]]) {
            let mss = await asTimer(null, async (mss) => {
                assert.deepEqual(await call(libre({ timeout: v })), { ok: true, v: 'ok' })
                return mss
            })
            assert.deepEqual(mss.filter((ms) => ms >= 60000), want, `timeout given ${v}`)
        }
        assert.equal(fk.runs().length, 0)

        //規格: 只有0為不限時, 1毫秒以內者仍為時限
        for (let v of [1, 0.5]) {
            assert.deepEqual(await call(libre({ timeout: v })), { ok: false, v: `[E_CONVERT_FAILED] TimeoutError: conversion exceeded ${v} ms` })
        }
    })

    it('R-CONVERT-RESULT-05 LibreOffice mode: at the time limit soffice.exe and the process it started are both ended, rejects the same timeout message, and leaves no temp file nor profile folder', async function() {
        fs.writeFileSync(fpIn, 'HANG')
        let p = null
        let pids = []
        let r = null
        try {
            p = call(libre({ timeout: 3000 }))
            let t0 = Date.now()
            while (pids.length < 2 && Date.now() - t0 < 2500) {
                await new Promise((resolve) => setTimeout(resolve, 20))
                pids = fs2.hangPids()
            }
            assert.equal(pids.length, 2, 'the launcher and its child should be running before the limit')
            assert.deepEqual(pids.map(isAlive), [true, true])
            r = await p
        }
        finally {
            fs.writeFileSync(fpIn, content)
        }
        assert.deepEqual(r, { ok: false, v: '[E_CONVERT_FAILED] TimeoutError: conversion exceeded 3000 ms' })
        assert.deepEqual(pids.map(isAlive), [false, false])
        assertClean('LibreOffice')

        //時限到後同一呼叫可再成功
        assert.deepEqual(await call(libre()), { ok: true, v: 'ok' })
    })

    //isAlive, 行程是否仍在
    function isAlive(pid) {
        try {
            process.kill(pid, 0)
            return true
        }
        catch (err) {
            return err.code === 'EPERM'
        }
    }

})
