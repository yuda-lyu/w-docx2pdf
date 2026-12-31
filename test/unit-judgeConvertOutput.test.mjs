import fs from 'fs'
import path from 'path'
import assert from 'assert'
import judgeConvertOutput, { judgeProcessError, judgeTimeoutError, judgeConvertFile } from '../src/judgeConvertOutput.mjs'


//純函數測試(不需Word): cv.exe之輸出與離開碼之判定(R-CONVERT-RESULT-01)
//樣本取自真cv.exe + 真Word之實測輸出(成功為單行success且離開碼0, 失敗為單行`error: <原因>`且離開碼1)
describe('judgeConvertOutput', function() {

    let prefix = '[E_CONVERT_FAILED] '
    let reasonWord = `(-2147352567, '發生例外狀況。', (0, 'Microsoft Word', '檔案似乎已毀損。', 'wdmain11.chm', 25272, -2146822496), None)`

    describe('success (output carries the "success" line and no "error:" line)', function() {

        it('judges the real success output as ok (R02: a valid conversion is not rejected)', function() {
            assert.strict.deepStrictEqual(judgeConvertOutput('success\r\n'), { ok: true, msg: '' })
            assert.strict.deepStrictEqual(judgeConvertOutput('success\n'), { ok: true, msg: '' })
            assert.strict.deepStrictEqual(judgeConvertOutput('success'), { ok: true, msg: '' })
        })

        it('tolerates the stderr notices merged before or after the success line (R02, R-WORD-02, R-WORD-15)', function() {
            for (let notice of [
                'Word instance is kept since 1 document(s) opened by another client',
                'save retry 1/5 after 375 ms since SaveAs2 failed with -2146823132',
            ]) {
                assert.strict.equal(judgeConvertOutput(`${notice}\r\nsuccess\r\n`).ok, true)
                assert.strict.equal(judgeConvertOutput(`success\r\n${notice}\r\n`).ok, true)
                assert.strict.equal(judgeConvertOutput(`${notice}\r\n\r\n  success  \r\n`).ok, true)
            }
        })

        it('counts the failure marker only at the start of a line (R02)', function() {
            assert.strict.equal(judgeConvertOutput('notice error: x\r\nsuccess\r\n').ok, true)
        })

    })

    describe('failure reported by the exe as an "error:" line', function() {

        it('judges the invalid-argv output as failure with the code and the reason (R01)', function() {
            assert.strict.deepStrictEqual(judgeConvertOutput('error: invalid length of argv\r\n'), { ok: false, msg: `${prefix}invalid length of argv` })
        })

        it('uses the text after "error:" as the reason, and does not echo the other lines (R01, R04)', function() {
            assert.strict.deepStrictEqual(judgeConvertOutput(`C:\\secret\\in.docx\r\nerror: ${reasonWord}\r\n`), { ok: false, msg: `${prefix}${reasonWord}` })
        })

        it('gives a fixed reason when the "error:" line carries no text (e.g. AssertionError has an empty message) (R01)', function() {
            for (let s of ['error:', 'error:\r\n', 'error:   \r\n']) {
                assert.strict.deepStrictEqual(judgeConvertOutput(s), { ok: false, msg: `${prefix}cv.exe reported an error` }, s)
            }
        })

        it('fails closed: an "error:" line wins even when a "success" line is also present (R01, R03)', function() {
            assert.strict.equal(judgeConvertOutput('success\r\nerror: x\r\n').ok, false)
            assert.strict.equal(judgeConvertOutput('error: x\r\nsuccess\r\n').ok, false)
            assert.strict.equal(judgeConvertOutput('success\r\nerror: x\r\n').msg, `${prefix}x`)
        })

        it('takes the first "error:" line as the reason when there are several', function() {
            assert.strict.equal(judgeConvertOutput('error: first\r\nerror: second\r\n').msg, `${prefix}first`)
        })

    })

    describe('fails closed on anything that is not the success output (R03)', function() {

        let msgNo = `${prefix}cv.exe returned no success result`

        it('judges empty or blank output as failure', function() {
            for (let s of ['', ' ', '\r\n', '\n\n']) {
                assert.strict.deepStrictEqual(judgeConvertOutput(s), { ok: false, msg: msgNo }, JSON.stringify(s))
            }
        })

        it('judges unknown output as failure and does not echo it (R04)', function() {
            let s = 'Traceback: C:\\secret\\input.docx failed'
            let r = judgeConvertOutput(s)
            assert.strict.deepStrictEqual(r, { ok: false, msg: msgNo })
            assert.strict.equal(r.msg.includes('secret'), false)
        })

        it('requires the whole line to be "success" (lookalikes are not success)', function() {
            for (let s of ['successful', 'not success', 'success: no', 'Success', 'SUCCESS', 'succes', 'xsuccess', `{'fpIn': 'a'} success`]) {
                assert.strict.equal(judgeConvertOutput(s).ok, false, s)
            }
        })

        it('judges non-string input as failure without throwing (R05)', function() {
            let vs = [undefined, null, 0, 1, true, false, {}, [], ['success'], () => 'success', Symbol('x'), NaN]
            for (let v of vs) {
                let r = null
                assert.strict.doesNotThrow(() => {
                    r = judgeConvertOutput(v)
                })
                assert.strict.deepStrictEqual(r, { ok: false, msg: msgNo }, String(typeof v))
            }
        })

    })

})


//execProcess之reject字串(wsemi): 離開碼非0為`code[N]:\n<輸出>`, 時限到為`timeout[N ms]:\n<輸出>`, 未能啟動為`spawn[碼]:\n<訊息>`
describe('judgeProcessError', function() {

    let prefix = '[E_CONVERT_FAILED] '
    let reasonWord = `(-2147352567, '發生例外狀況。', (0, 'Microsoft Word', '檔案似乎已毀損。', 'wdmain11.chm', 25272, -2146822496), None)`

    it('takes the reason of the "error:" line out of a non-zero exit code, in the same form as before (R01)', function() {
        assert.strict.equal(judgeProcessError(`code[1]:\nerror: ${reasonWord}\r\n`, 5000), `${prefix}${reasonWord}`)
        assert.strict.equal(judgeProcessError('code[1]:\nerror: invalid length of argv\r\n', 5000), `${prefix}invalid length of argv`)
        assert.strict.equal(judgeProcessError('code[1]:\nerror: \r\n', 5000), `${prefix}cv.exe reported an error`)
        assert.strict.equal(judgeProcessError('code[1]:error: x', 5000), `${prefix}x`)
    })

    it('does not add the stderr notices nor any other output to a reason that is not a timeout (R04)', function() {
        let out = [
            'code[1]:',
            'save retry 1/5 after 375 ms since SaveAs2 failed with -2146823132',
            'Word instance is kept since 1 document(s) opened by another client',
            'C:\\secret\\in.docx',
            'error: x',
            '',
        ].join('\r\n')
        assert.strict.equal(judgeProcessError(out, 5000), `${prefix}x`)
        assert.strict.equal(judgeProcessError('code[1]:\nWord instance is terminated\nerror: a TimeoutError: b', 5000), `${prefix}a TimeoutError: b`)
    })

    it('R-WORD-10: adds what the converter did with its Word instance when the reason is the time limit', function() {
        let mk = (...vs) => ['code[1]:', ...vs, ''].join('\r\n')
        let e = 'error: TimeoutError: conversion exceeded 5000 ms'
        let r = `${prefix}TimeoutError: conversion exceeded 5000 ms`
        assert.strict.equal(judgeProcessError(mk('Word instance is terminated', e), 5000), `${r} (Word instance is terminated)`)
        assert.strict.equal(judgeProcessError(mk(e, 'Word instance is kept since 1 document(s) opened by another client'), 5000), `${r} (Word instance is kept since 1 document(s) opened by another client)`)
        assert.strict.equal(judgeProcessError(mk('Word instance a', 'C:\\secret', e, 'Word instance b'), 5000), `${r} (Word instance a; Word instance b)`)
        assert.strict.equal(judgeProcessError(mk('save retry 1/5', e), 5000), r)
    })

    it('gives a fixed reason with the exit code when the converter died without an "error:" line, and does not echo its output (R03, R04)', function() {
        assert.strict.equal(judgeProcessError('code[3221225477]:\nC:\\secret\\in.docx\r\n', 5000), `${prefix}cv.exe ended abnormally (exit code 3221225477)`)
        assert.strict.equal(judgeProcessError('code[1]:\nsuccess\r\n', 5000), `${prefix}cv.exe ended abnormally (exit code 1)`)
        assert.strict.equal(judgeProcessError('code[null]:\n', 5000), `${prefix}cv.exe ended abnormally (exit code null)`)
    })

    it('R-WORD-08: reports the backup time limit as a timeout, with opt.timeout rather than the backup limit', function() {
        assert.strict.equal(judgeProcessError('timeout[65000ms]:\nsave retry 1/5', 5000), `${prefix}TimeoutError: conversion exceeded 5000 ms (cv.exe did not end by itself and is terminated, its Word instance may be left)`)
    })

    it('returns any other message as it is: the converter was not started, so it is not a conversion failure', function() {
        for (let s of ['spawn[ENOENT]:\nspawn cv.exe ENOENT', 'invalid prog', '', 'x code[1]:\nerror: x', 'x timeout[1ms]:\n']) {
            assert.strict.equal(judgeProcessError(s, 5000), s)
        }
    })

    it('judgeTimeoutError: only a time limit is converted, the note is optional (LibreOffice mode gives none)', function() {
        assert.strict.equal(judgeTimeoutError('timeout[5000ms]:\nx', 5000), `${prefix}TimeoutError: conversion exceeded 5000 ms`)
        assert.strict.equal(judgeTimeoutError('timeout[5000ms]:\nx', 5000, 'n'), `${prefix}TimeoutError: conversion exceeded 5000 ms (n)`)
        for (let s of ['code[5]:\ntimeout[1ms]:', 'spawn[ENOENT]:\n', '']) {
            assert.strict.equal(judgeTimeoutError(s, 5000), null)
        }
    })

})


describe('judgeConvertFile', function() {

    let prefix = '[E_CONVERT_FAILED] '
    let fdt = path.resolve('./test/_tmp/unit-judgeConvertOutput')

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(path.join(fdt, 'folder.pdf'), { recursive: true })
        fs.writeFileSync(path.join(fdt, 'ok.pdf'), '%PDF-1.7\n')
        fs.writeFileSync(path.join(fdt, 'empty.pdf'), '')
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    it('judges an existing non-empty file as ok', function() {
        assert.strict.deepStrictEqual(judgeConvertFile(path.join(fdt, 'ok.pdf')), { ok: true, msg: '' })
    })

    it('judges a missing file as failure with a fixed reason that does not echo the path (R07)', function() {
        let r = judgeConvertFile(path.join(fdt, 'missing-secret.pdf'))
        assert.strict.deepStrictEqual(r, { ok: false, msg: `${prefix}output file was not generated or is empty` })
        assert.strict.equal(r.msg.includes('secret'), false)
    })

    it('judges an empty file as failure (R07)', function() {
        assert.strict.equal(judgeConvertFile(path.join(fdt, 'empty.pdf')).ok, false)
    })

    it('judges a folder as failure (R07)', function() {
        assert.strict.equal(judgeConvertFile(path.join(fdt, 'folder.pdf')).ok, false)
    })

    it('judges a non-string or empty path as failure without throwing (R07)', function() {
        for (let v of [undefined, null, '', 0, {}, [], true]) {
            let r = null
            assert.strict.doesNotThrow(() => {
                r = judgeConvertFile(v)
            })
            assert.strict.equal(r.ok, false, String(typeof v))
        }
    })

})
