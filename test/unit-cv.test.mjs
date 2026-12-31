import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'


//srcPython/cv.py之流程與結果輸出, 規則見sgud/rule/rulebook_word.md, rulebook_convert.md
//  不啟動Word: 由test/tools/converterProbe.py以假Word物件跑出各情境之觀察值, 本檔逐項斷言; 真Word之案在WDocx2pdf.test.mjs
describe('cv.py(以假Word物件驗證, 不啟動Word)', function() {

    //check
    if (process.platform !== 'win32') {
        return
    }

    let fdW = path.resolve('./test/_tmp/unit-cv')
    let fpPy = path.resolve('./srcPython/cv.py')
    let fpProbe = path.resolve('./test/tools/converterProbe.py')
    let o = null

    before(function() {
        this.timeout(120000)
        let chk = spawnSync('python', ['-I', '-c', 'import pythoncom, win32com'], { encoding: 'utf8', windowsHide: true, timeout: 60000 })
        if (chk.status !== 0) {
            console.log('skip [cv.py]: python with pywin32 is not available')
            this.skip()
        }
        fs.rmSync(fdW, { recursive: true, force: true })
        let r = spawnSync('python', ['-I', '-B', fpProbe, fpPy, fdW], { encoding: 'utf8', windowsHide: true, timeout: 100000 })
        assert.equal(r.status, 0, `${r.stdout} ${r.stderr}`)
        o = JSON.parse(String(r.stdout).trim().split(/\r?\n/).pop())
    })

    after(function() {
        fs.rmSync(fdW, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    let fpOf = (...vs) => path.join(fdW, ...vs)

    //reasonOf, 假Word之另存錯誤之文字
    let reasonOf = (scode, msg = 'cannot save') => `(-2147352567, '發生例外狀況。', (0, 'Microsoft Word', '${msg}', 'wdmain11.chm', 0, ${scode}), None)`

    //run, 照轉檔器之入口執行, 回傳離開碼, stdout與stderr(原始位元組以utf-8嚴格解碼, 不合即拋錯)
    let run = (kind, args) => {
        let r = spawnSync('python', ['-I', '-B', fpProbe, fpPy, '--run', kind, ...args], { windowsHide: true, timeout: 60000 })
        let dec = (b) => new TextDecoder('utf-8', { fatal: true }).decode(b).split(/\r?\n/).filter((v) => v !== '')
        return { code: r.status, out: dec(r.stdout), err: dec(r.stderr) }
    }
    let b64 = (v) => Buffer.from(JSON.stringify(v), 'utf8').toString('base64')
    let inp = { fpIn: 'in.docx', fpOut: 'out.pdf', opt: {} }

    it('R-WORD-08 看守之接法: 計時於起Word之前開始, 開檔前設定並認定Word, 另存前登記輸出檔, 結果已定才關閉文件與結束Word, 之後停止計時', function() {
        assert.deepEqual(o.c_ok.order, ['begin', 'DispatchEx', 'attach', 'openDoc', 'Open', 'willSave', 'SaveAs2', 'conclude', 'Close', 'Quit', 'finish'])
        assert.equal(o.c_ok.state, 'success')

        //時限取自timeLimit, 省略者為不限時; 看守之檔為解析後之輸入與輸出
        assert.deepEqual(o.c_ok.begin, [[5000, [fpOf('in.docx'), fpOf('out.pdf')]]])
        assert.deepEqual(o.c_no_limit, [[null, [fpOf('in.docx'), fpOf('out.pdf')]]])
    })

    it('R-WORD-04, 12, 14 開檔與另存之引數: 唯讀開啟, 不列入最近使用清單, 以SaveAs2存為pdf(格式17), 不用SaveAs; Word隱藏, 不詢問, 停用巨集', function() {
        assert.deepEqual(o.c_ok.open, [[fpOf('in.docx'), false, true, false]])
        assert.deepEqual(o.c_ok.save, [[fpOf('out.pdf'), 17, false, '', false]])
        assert.equal(o.c_ok.saveAsOld, 0)
        assert.deepEqual(o.c_ok.attached, [false, false, 3])

        //輸出為既有資料夾, 為空時之檔名(行為不變)
        assert.deepEqual(o.c_out_folder, [[fpOf('out', 'in.pdf'), 17, false, '', false]])
        assert.deepEqual(o.c_out_empty, [[fpOf('in.pdf'), 17, false, '', false]])
    })

    it('R-CONVERT-RESULT-01 失敗回傳單行之error: 原因, 不印輸入與回溯; 各步驟失敗皆關閉已開之文件並結束Word, 未起Word者不關閉', function() {
        assert.equal(o.c_open_error.state, `error: ${reasonOf(-2146822496, '檔案似乎已毀損。')}`)
        assert.deepEqual(o.c_open_error.order, ['begin', 'DispatchEx', 'attach', 'openDoc', 'Open', 'conclude', 'Quit', 'finish'])
        assert.equal(o.c_other_code.state, `error: ${reasonOf(-2146822935)}`)
        assert.deepEqual(o.c_other_code.order.slice(-4), ['conclude', 'Close', 'Quit', 'finish'])
        assert.equal(o.c_dispatch_error.state, 'error: line1 line2 x')
        assert.deepEqual(o.c_dispatch_error.order, ['begin', 'DispatchEx', 'conclude', 'finish'])
        for (let k of Object.keys(o).filter((v) => v.startsWith('c_') && o[v].state !== undefined)) {
            assert.equal(o[k].stdout, '', k)
            assert.deepEqual(o[k].stderr.filter((v) => !v.startsWith('save retry ')), [], k)
        }
    })

    it('R-CONVERT-RESULT-01 輸入不合者不起Word: 非docx, 輸出非pdf(原因為空), 輸入為資料夾, 缺鍵, 非JSON', function() {
        assert.deepEqual(['c_empty_reason', 'c_out_not_pdf', 'c_in_folder', 'c_no_key', 'c_not_json'].map((k) => [o[k].state, o[k].order]), [
            ['error: ', []],
            ['error: ', []],
            ['error: fpIn is a folder, only a single docx file is supported', []],
            [`error: 'fpIn'`, []],
            ['error: Expecting value: line 1 column 1 (char 0)', []],
        ])
    })

    it('R-WORD-15 另存之暫時性衝突(scode -2146823132, -2146822828)重試至成功: 兩碼之次數合計, 每次等待為基準間隔乘以[1,2)之倍率', function() {
        assert.deepEqual(o.r_first_ok, { ret: 0, raised: null, calls: 1, sleeps: [] })
        assert.deepEqual(o.r_two_then_ok, { ret: 2, raised: null, calls: 3, sleeps: [0.375, 0.375] }) //基準300毫秒, 倍率1.25
        assert.deepEqual(o.r_second_code, { ret: 2, raised: null, calls: 3, sleeps: [0.375, 0.375] })
        assert.deepEqual(o.r_rand_lo.sleeps, [0.3]) //倍率下界1
        assert.ok(o.r_rand_hi.sleeps.length === 1 && o.r_rand_hi.sleeps[0] > 0.59 && o.r_rand_hi.sleeps[0] <= 0.6, JSON.stringify(o.r_rand_hi)) //倍率趨近2(不含)
    })

    it('R-WORD-15 重試用盡者拋出原例外, 次數為0即不重試; 其他錯誤(他種scode, 沒有scode, 非COM例外, 重試中改回他種錯誤)不重試', function() {
        assert.deepEqual(o.r_exhausted, { ret: null, raised: 'com_error:-2146823132', calls: 4, sleeps: [0.45, 0.45, 0.45] })
        assert.deepEqual(o.r_second_exhausted, { ret: null, raised: 'com_error:-2146822828', calls: 3, sleeps: [0.375, 0.375] })
        assert.deepEqual(o.r_count0, { ret: null, raised: 'com_error:-2146823132', calls: 1, sleeps: [] })
        assert.deepEqual(o.r_other_code, { ret: null, raised: 'com_error:-2146822935', calls: 1, sleeps: [] })
        assert.deepEqual([o.r_no_excepinfo.calls, o.r_not_com_error], [1, { ret: null, raised: 'ValueError:boom', calls: 1, sleeps: [] }])
        assert.deepEqual(o.r_conflict_then_other, { ret: null, raised: 'com_error:-2146822935', calls: 2, sleeps: [0.375] })
    })

    it('R-WORD-15 轉檔流程: 至多重試5次, 基準間隔300毫秒, 每次於stderr印一行; 用盡回報原錯誤而不回成功', function() {
        assert.deepEqual([o.c_retry_ok.state, o.c_retry_ok.calls], ['success', 3])
        assert.deepEqual(o.c_retry_ok.stderr.map((v) => v.replace(/ after \d+ ms /, ' ')), [
            'save retry 1/5 since SaveAs2 failed with -2146823132',
            'save retry 2/5 since SaveAs2 failed with -2146822828',
        ])
        assert.deepEqual([o.c_exhausted.state, o.c_exhausted.calls, o.c_exhausted.sleeps.length], [`error: ${reasonOf(-2146823132)}`, 6, 5])
        assert.deepEqual(o.c_exhausted.sleeps.filter((v) => !(v >= 0.3 && v < 0.6)), [])
        assert.deepEqual([o.c_other_code.calls, o.c_other_code.sleeps], [1, []])
    })

    it('R-CONVERT-RESULT-01 入口之輸出與離開碼: 成功為success與0, 失敗為單行error:與1; stdout與stderr皆為utf-8, 含罕用字與表情符號, 無法編碼者為跳脫碼', function() {
        this.timeout(120000)
        assert.deepEqual(run('ok', [b64(inp)]), { code: 0, out: ['success'], err: [] })
        assert.deepEqual(run('error', [b64(inp)]), { code: 1, out: ['error: 原因 𠮷 😀 \\ud800 第二行 末'], err: ['說明 𠮷 😀'] })
        assert.deepEqual(run('ok', []), { code: 1, out: ['error: invalid length of argv'], err: [] })
        assert.deepEqual(run('ok', ['a', 'b']), { code: 1, out: ['error: invalid length of argv'], err: [] })
    })

    it('R-WORD-08 開檔不返回時依timeLimit到時結束: 只印逾時訊息, 離開碼1', function() {
        this.timeout(60000)
        assert.deepEqual(run('hang', [b64({ ...inp, timeLimit: 800 })]), { code: 1, out: ['error: TimeoutError: conversion exceeded 800 ms'], err: ['Word instance is kept since its process is not identified'] })
    })

})
