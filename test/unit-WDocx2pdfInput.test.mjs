import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import assert from 'assert'
import { execFileSync } from 'child_process'
import WDocx2pdf from '../src/WDocx2pdf.mjs'
import * as chkInputMod from '../src/chkInput.mjs'
import { buildFakeSoffice } from './tools/fakeSoffice.mjs'


//不需Word與LibreOffice之入口檢測與寫出測試(帳本R-INPUT, R-CONVERT-WRITE-01): LibreOffice模式以test/tools/fakeSoffice.mjs之替身soffice.exe走完整真實流程(實際起行程與產生輸出, 寫出至fpOut為本套件程式)
//  入口檢測之斷言以三項佐證[先於任何副作用]: reject值為固定訊息(不含傳入之值), 指定之opt.fdTemp未被建立(複製亦須寫入其內), 替身執行次數為0
function isWindows() {
    return process.platform === 'win32'
}


let sha = (fp) => crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex')


//uncOf, 本機路徑之管理分享寫法(\\<host>\C$\...)
let uncOf = (p, host = 'localhost') => `\\\\${host}\\${p[0]}$${p.slice(2)}`


//shortNameOf, 夾內某檔之8.3短名(只取最末段, 以dir /x於該夾列出; 短名為ASCII, 免經cmd傳中文路徑); 取不到回''
let shortNameOf = (fd, name) => {
    try {
        let out = execFileSync('cmd.exe', ['/d', '/c', 'dir', '/x'], { cwd: fd, encoding: 'latin1', windowsHide: true, timeout: 20000 })
        let m = new RegExp(`(\\S+~\\d+\\.\\S*)\\s+${name.replace('.', '\\.')}\\s*$`, 'im').exec(out)
        return m ? m[1] : ''
    }
    catch (err) {
        return ''
    }
}


describe('WDocx2pdf input checks and output write', function() {
    this.timeout(60000)

    //check
    if (!isWindows()) {
        return
    }

    let fdt = path.resolve('./test/_tmp/WDocx2pdf-input')
    let fdWork = path.join(fdt, 'work') //放輸入與輸出
    let fdNoTemp = path.join(fdt, 'no-temp') //指定為opt.fdTemp而不應被建立者
    let fpIn = path.join(fdWork, 'InDoc.docx')
    let fake = null
    let junctions = []
    let keys = ['W_BIN_CACHE', 'W_BIN_MIRROR', 'W_BIN_OFFLINE']
    let saved = {}

    let content = 'user document content'

    //call, 呼叫WDocx2pdf並回傳{ ok, v }, 不拋錯
    let call = async (a, b, o) => {
        let r = { ok: false, v: null }
        await WDocx2pdf(a, b, o)
            .then((v) => {
                r = { ok: true, v }
            })
            .catch((e) => {
                r = { ok: false, v: e }
            })
        return r
    }

    let libre = (o = {}) => {
        return { mode: 'LibreOffice', fpExeLibreOffice: fake.fpExe, fdTemp: fdNoTemp, ...o }
    }

    //assertRejectedAtEntry, 規格R-INPUT-01: reject固定訊息字串, 無任何副作用(fdTemp未建, 替身未起), fpIn位元不變
    let assertRejectedAtEntry = (r, msg, shaIn, label = '') => {
        assert.strict.equal(r.ok, false, `${label} resolved [${r.v}]`)
        assert.strict.equal(r.v, msg, label)
        assert.strict.equal(fs.existsSync(fdNoTemp), false, `${label} fdTemp was created`)
        assert.strict.equal(fake.runs(), 0, `${label} converter was started`)
        assert.strict.equal(sha(fpIn), shaIn, `${label} fpIn was changed`)
    }

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(fdWork, { recursive: true })
        fake = buildFakeSoffice(path.join(fdt, 'fake'))
        for (let k of keys) {
            saved[k] = process.env[k]
        }

        //取不到cv.exe: 離線, 空快取, 無鏡像(MicrosoftOffice模式之案以E_OFFLINE_MISSING顯示已通過入口檢測)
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
        for (let p of junctions) {
            if (fs.existsSync(p)) {
                fs.rmdirSync(p) //先拆junction再遞迴刪除
            }
        }
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    beforeEach(function() {
        fs.rmSync(fdWork, { recursive: true, force: true })
        fs.mkdirSync(fdWork, { recursive: true })
        fs.writeFileSync(fpIn, content)
        fs.rmSync(fdNoTemp, { recursive: true, force: true })
        fake.reset()
    })

    describe('fpOut must not be fpIn (R-INPUT-02)', function() {

        //same, 指向同一檔之各種寫法
        let spellings = () => {
            let rel = path.relative(process.cwd(), fpIn)
            return [
                { name: 'the same string', a: fpIn, b: fpIn },
                { name: 'another letter case (basename)', a: fpIn, b: path.join(fdWork, 'INDOC.DOCX') },
                { name: 'another letter case (whole path)', a: fpIn, b: fpIn.toUpperCase() },
                { name: 'forward slashes', a: fpIn, b: fpIn.replace(/\\/g, '/') },
                { name: 'a ".." segment', a: fpIn, b: `${fdWork}\\..\\work\\InDoc.docx` },
                { name: 'a "." segment', a: fpIn, b: `${fdWork}\\.\\InDoc.docx` },
                { name: 'relative fpOut, absolute fpIn', a: fpIn, b: rel },
                { name: 'relative fpIn, absolute fpOut', a: rel, b: fpIn },
                { name: '"./" prefixed relative fpOut', a: fpIn, b: `./${rel.replace(/\\/g, '/')}` },
                { name: '".\\" prefixed relative fpOut and "./" relative fpIn', a: `./${rel.replace(/\\/g, '/')}`, b: `.\\${rel}` },
                { name: 'namespaced "\\\\?\\" fpOut', a: fpIn, b: `\\\\?\\${fpIn}` },
                { name: 'namespaced "\\\\?\\" fpIn', a: `\\\\?\\${fpIn}`, b: fpIn },
            ]
        }

        it('LibreOffice mode: rejects every spelling of the same file before any side effect, and fpIn keeps its bytes', async function() {
            let shaIn = sha(fpIn)
            for (let c of spellings()) {
                let r = await call(c.a, c.b, libre())
                assertRejectedAtEntry(r, 'invalid fpOut: must not be fpIn or a path under it', shaIn, c.name)
            }
        })

        it('MicrosoftOffice mode: rejects before obtaining cv.exe (not E_OFFLINE_MISSING) and before creating fdTemp', async function() {
            let shaIn = sha(fpIn)
            for (let c of spellings()) {
                let r = await call(c.a, c.b, { fdTemp: fdNoTemp })
                assertRejectedAtEntry(r, 'invalid fpOut: must not be fpIn or a path under it', shaIn, c.name)
            }
        })

        it('rejects before creating the default temp folder when opt.fdTemp is not given', async function() {
            let fdCwd = path.join(fdt, 'cwd-reject')
            fs.rmSync(fdCwd, { recursive: true, force: true })
            fs.mkdirSync(fdCwd, { recursive: true })
            let shaIn = sha(fpIn)
            let cwd = process.cwd()
            let r = null
            process.chdir(fdCwd)
            try {
                r = await call(fpIn, fpIn, { mode: 'LibreOffice', fpExeLibreOffice: fake.fpExe })
            }
            finally {
                process.chdir(cwd)
            }
            assertRejectedAtEntry(r, 'invalid fpOut: must not be fpIn or a path under it', shaIn)
            assert.strict.deepStrictEqual(fs.readdirSync(fdCwd), [])
        })

        //只有路徑字串比對抓得到: fpOut不存在, 無檔案身分可比(檔案身分比對見下一組)
        it('rejects a path under fpIn, in the same spellings (the path does not exist, so only the path strings can tell)', async function() {
            let shaIn = sha(fpIn)
            let rel = path.relative(process.cwd(), fpIn)
            let under = [
                { name: 'plain', b: path.join(fpIn, 'x.pdf') },
                { name: 'another letter case', b: path.join(fpIn.toUpperCase(), 'x.pdf') },
                { name: 'forward slashes', b: `${fpIn.replace(/\\/g, '/')}/x.pdf` },
                { name: 'relative', b: `${rel}\\x.pdf` },
                { name: 'namespaced', b: `\\\\?\\${fpIn}\\x.pdf` },
            ]
            for (let c of under) {
                let r = await call(fpIn, c.b, libre())
                assertRejectedAtEntry(r, 'invalid fpOut: must not be fpIn or a path under it', shaIn, c.name)
            }
        })

        it('does not reject a different file in the same folder, nor a name that only starts with the input name', async function() {
            for (let name of ['InDoc.pdf', 'InDoc.docx.pdf']) {
                let fpOut = path.join(fdWork, name)
                let r = await call(fpIn, fpOut, libre({ fdTemp: path.join(fdt, 'temp') }))
                assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' }, name)
                assert.strict.equal(fs.readFileSync(fpIn, 'utf8'), content)
            }
        })

    })

    describe('fpOut that already exists as another name of fpIn is rejected by file identity (R-INPUT-02)', function() {

        let msgSame = 'invalid fpOut: must not be fpIn or a path under it'

        //assertAlias, a為fpIn之寫法, b為fpOut之寫法(b已存在且與a為同一檔): 入口即拒(固定訊息), 無副作用, fpIn位元不變, fpIn所在夾之項目不增不減
        let assertAlias = async (a, b, label) => {
            let shaIn = sha(fpIn)
            let before = fs.readdirSync(fdWork).sort()
            let r = await call(a, b, libre())
            assertRejectedAtEntry(r, msgSame, shaIn, label)
            assert.strict.deepStrictEqual(fs.readdirSync(fdWork).sort(), before, `${label} entries changed`)
        }

        //junction, 夾具之junction置於fdt下(不在fdWork內), 用畢即拆
        let withJunction = async (fn) => {
            let j = path.join(fdt, 'jct-alias')
            fs.rmSync(j, { recursive: true, force: true })
            fs.symlinkSync(fdWork, j, 'junction')
            junctions.push(j)
            try {
                await fn(j)
            }
            finally {
                fs.rmdirSync(j)
                junctions.splice(junctions.indexOf(j), 1)
            }
        }

        it('rejects fpOut or fpIn spelled as a UNC administrative share (by name and by address)', async function() {
            if (!fs.existsSync(uncOf(fpIn))) {
                this.skip() //本機之管理分享不可達(非管理者帳號等)
            }
            await assertAlias(fpIn, uncOf(fpIn), 'unc fpOut by name')
            await assertAlias(fpIn, uncOf(fpIn, '127.0.0.1'), 'unc fpOut by address')
            await assertAlias(uncOf(fpIn), fpIn, 'unc fpIn')
        })

        it('rejects fpOut given by the 8.3 short name of fpIn', async function() {
            let short = shortNameOf(fdWork, 'InDoc.docx')
            if (short === '' || !fs.existsSync(path.join(fdWork, short))) {
                this.skip() //磁碟區未產生8.3短名
            }
            await assertAlias(fpIn, path.join(fdWork, short), short)
            await assertAlias(path.join(fdWork, short), fpIn, `fpIn ${short}`)
        })

        it('rejects fpOut or fpIn reached through a junction to the folder of fpIn', async function() {
            await withJunction(async (j) => {
                await assertAlias(fpIn, path.join(j, 'InDoc.docx'), 'junction fpOut')
                await assertAlias(path.join(j, 'InDoc.docx'), fpIn, 'junction fpIn')
            })
        })

        it('rejects fpOut that is a hard link to fpIn', async function() {
            let link = path.join(fdWork, 'link.pdf')
            fs.linkSync(fpIn, link)
            await assertAlias(fpIn, link, 'hard link fpOut')
            await assertAlias(link, fpIn, 'hard link fpIn')
            assert.strict.equal(sha(link), sha(fpIn))
        })

        it('rejects fpOut that is a symbolic link to fpIn (only where the machine lets a symbolic link be created)', async function() {
            let link = path.join(fdWork, 'sym.pdf')
            try {
                fs.symlinkSync(fpIn, link, 'file')
            }
            catch (err) {
                this.skip() //建立檔案符號連結需權限(系統管理員或開發人員模式)
            }
            await assertAlias(fpIn, link, 'symbolic link fpOut')
        })

        it('still writes when fpOut is another file, also through a junction (existing or not yet existing)', async function() {
            await withJunction(async (j) => {
                let fpOther = path.join(fdWork, 'other.pdf')
                fs.writeFileSync(fpOther, 'OLD')
                let fdTemp = path.join(fdt, 'temp-alias')
                let r1 = await call(fpIn, path.join(j, 'other.pdf'), libre({ fdTemp }))
                assert.strict.deepStrictEqual(r1, { ok: true, v: 'ok' })
                assert.strict.equal(fs.readFileSync(fpOther, 'utf8').startsWith('%PDF-1.4 FAKE'), true)
                let r2 = await call(fpIn, path.join(j, 'new.pdf'), libre({ fdTemp }))
                assert.strict.deepStrictEqual(r2, { ok: true, v: 'ok' })
                assert.strict.equal(fs.existsSync(path.join(fdWork, 'new.pdf')), true)
                assert.strict.equal(fs.readFileSync(fpIn, 'utf8'), content)
            })
        })

        it('getFileId: dev and ino of the file followed through links; empty when unknown (missing, unreadable, ino 0)', function() {
            let getFileId = chkInputMod.getFileId
            let link = path.join(fdWork, 'hl.docx')
            fs.linkSync(fpIn, link)
            let other = path.join(fdWork, 'other.docx')
            fs.writeFileSync(other, content)
            let id = getFileId(fpIn)
            assert.strict.equal(/^\d+:\d+$/.test(id), true, id)
            assert.strict.equal(getFileId(link), id)
            assert.strict.equal(getFileId(other) !== id, true)
            assert.strict.equal(getFileId(path.join(fdWork, 'missing.docx')), '')

            //注入之fs: ino為0(檔案系統不提供)不判, 拋錯不判, ino大於安全整數時以bigint保留全部位數
            let calls = []
            let fsx = (s) => ({
                statSync: (fp, o) => {
                    calls.push(o)
                    if (s instanceof Error) {
                        throw s
                    }
                    return s
                },
            })
            assert.strict.equal(getFileId('x', fsx({ dev: 7n, ino: 0n })), '')
            assert.strict.equal(getFileId('x', fsx({ dev: 7n })), '')
            assert.strict.equal(getFileId('x', fsx(new Error('boom'))), '')
            assert.strict.equal(getFileId('x', fsx({ dev: 7n, ino: 9007199254740993n })), '7:9007199254740993')
            assert.strict.equal(calls.every((o) => o && o.bigint === true), true)

            //同ino不同dev(不同磁碟區)為不同檔; 同dev同ino(不論路徑)為同一檔
            assert.strict.notEqual(getFileId('x', fsx({ dev: 7n, ino: 5n })), getFileId('x', fsx({ dev: 8n, ino: 5n })))
            assert.strict.equal(getFileId('x', fsx({ dev: 7n, ino: 5n })), getFileId('y', fsx({ dev: 7n, ino: 5n })))
        })

    })

    describe('fpIn and fpOut forms (R-INPUT-01, R-INPUT-03)', function() {

        it('rejects an invalid fpIn with a fixed message that does not contain the value', async function() {
            let shaIn = sha(fpIn)
            let fpOut = path.join(fdWork, 'o.pdf')
            let cases = [
                [undefined, 'invalid fpIn: must be a non-empty string'],
                [null, 'invalid fpIn: must be a non-empty string'],
                [123, 'invalid fpIn: must be a non-empty string'],
                ['', 'invalid fpIn: must be a non-empty string'],
                ['   ', 'invalid fpIn: must be a non-blank string'],
                ['a\u0000b.docx', 'invalid fpIn: must not contain a NUL character'],
                [path.join(fdWork, 'secret-not-there.docx'), 'invalid fpIn: must be an existing file'],
                [fdWork, 'invalid fpIn: must be an existing file'],
            ]
            for (let [v, msg] of cases) {
                let r = await call(v, fpOut, libre())
                assertRejectedAtEntry(r, msg, shaIn, `${String(v)}`)
            }
        })

        it('rejects an fpOut that is not a writable file path, before any side effect', async function() {
            let shaIn = sha(fpIn)
            let base = path.join(fdWork, 'o.pdf')
            let notPath = 'invalid fpOut: must be a file path'
            let cases = [
                [undefined, 'invalid fpOut: must be a non-empty string'],
                [null, 'invalid fpOut: must be a non-empty string'],
                [1, 'invalid fpOut: must be a non-empty string'],
                ['', 'invalid fpOut: must be a non-empty string'],
                ['  ', 'invalid fpOut: must be a non-blank string'],
                ['o\u0000.pdf', 'invalid fpOut: must not contain a NUL character'],
                [`${base}\\`, notPath],
                [`${base}/`, notPath],
                [`${fdWork}\\.`, notPath], //'.', '..'之案一律使解析結果落在本測試夾具內(修前版或變異不致對夾具外動作)
                [`${fdWork}\\sub\\..`, notPath],
                [`${base}.`, notPath],
                [`${base} `, notPath],
                [`${fpIn}.`, notPath], //Win32會去尾端點而指向fpIn之寫法
                [`${fpIn}::$DATA`, notPath], //fpIn之預設資料流
                [path.join(fdWork, 'nul.pdf'), notPath],
                [`\\\\.\\${fpIn}`, notPath], //裝置命名空間寫法之fpIn(寫出用之函數不收, 須於入口即拒)
                [`//./${path.join(fdWork, 'o.pdf').replace(/\\/g, '/')}`, notPath],
                ['\\\\?\\Volume{00000000-0000-0000-0000-000000000000}\\o.pdf', notPath], //不存在之磁碟區, 非磁碟亦非UNC之寫法
            ]
            let cwd = process.cwd()
            process.chdir(fdWork) //相對寫法之案(如純空白)解析後亦落在夾具內
            try {
                for (let [v, msg] of cases) {
                    let r = await call(fpIn, v, libre())
                    assertRejectedAtEntry(r, msg, shaIn, `${String(v)}`)
                }
            }
            finally {
                process.chdir(cwd)
            }
        })

        it('rejects an fpOut with a folder name that Windows reserves or that ends with a dot or space, a share root and a remote named pipe, before any side effect', async function() {
            let shaIn = sha(fpIn)
            let badName = 'invalid fpOut: must not contain a name that is reserved on Windows or ends with a dot or space'
            let notPath = 'invalid fpOut: must be a file path'
            let cases = [
                [path.join(fdWork, 'sub.', 'o.pdf'), badName],
                [path.join(fdWork, 'sub ', 'o.pdf'), badName],
                [path.join(fdWork, 'sub.', 'deep', 'o.pdf'), badName],
                [path.join(fdWork, 'nul', 'o.pdf'), badName],
                [path.join(fdWork, 'CON', 'o.pdf'), badName],
                [path.join(fdWork, 'sub', 'aux', 'o.pdf'), badName],
                [`${fdWork.replace(/\\/g, '/')}/sub./o.pdf`, badName],
                [`\\\\?\\${fdWork}\\sub.\\o.pdf`, badName],
                ['\\\\localhost\\share', notPath],
                ['\\\\localhost\\pipe\\o.pdf', notPath],
                ['//localhost/pipe/o.pdf', notPath],
            ]
            for (let [v, msg] of cases) {
                let r = await call(fpIn, v, libre())
                assertRejectedAtEntry(r, msg, shaIn, v)
                assert.strict.deepStrictEqual(fs.readdirSync(fdWork), ['InDoc.docx'], v)
            }

            //判定對象為固定後之絕對路徑: 相對寫法同拒; 會被'..'消去之段不在結果內, 不拒
            let cwd = process.cwd()
            process.chdir(fdWork)
            try {
                assertRejectedAtEntry(await call(fpIn, 'sub./o.pdf', libre()), badName, shaIn, 'relative')
                let r = await call(fpIn, 'nul/../o.pdf', libre({ fdTemp: path.join(fdt, 'temp') }))
                assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
                assert.strict.equal(fs.existsSync(path.join(fdWork, 'o.pdf')), true)
            }
            finally {
                process.chdir(cwd)
            }
        })

        it('still accepts folder names that only look like the rejected ones (dots inside, leading dot or space, "com10", "nul.x")', async function() {
            for (let name of ['v1.2.x', '.hidden', ' lead', 'com10', 'nul.x', 'a b', '中文 #1%20']) {
                let fpOut = path.join(fdWork, name, 'o.pdf')
                let r = await call(fpIn, fpOut, libre({ fdTemp: path.join(fdt, 'temp') }))
                assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' }, name)
                assert.strict.equal(fs.existsSync(fpOut), true, name)
            }
        })

        it('rejects an existing folder or folder junction as fpOut, and leaves it untouched', async function() {
            let shaIn = sha(fpIn)
            let fdOut = path.join(fdWork, 'out-is-folder.pdf')
            fs.mkdirSync(fdOut)
            let fdReal = path.join(fdWork, 'junc-target')
            fs.mkdirSync(fdReal)
            let fdJunc = path.join(fdWork, 'junc.pdf')
            fs.symlinkSync(fdReal, fdJunc, 'junction')
            junctions.push(fdJunc)
            for (let p of [fdOut, fdJunc]) {
                let r = await call(fpIn, p, libre())
                assertRejectedAtEntry(r, 'invalid fpOut: must be a file or not exist', shaIn, p)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(fdOut), [])
            assert.strict.deepStrictEqual(fs.readdirSync(fdReal), [])
            assert.strict.equal(fs.lstatSync(fdJunc).isSymbolicLink(), true)
            fs.rmdirSync(fdJunc)
        })

    })

    describe('opt (R-INPUT-04)', function() {

        it('rejects a given but invalid opt.fdTemp instead of falling back to the default folder', async function() {
            let shaIn = sha(fpIn)
            let fdCwd = path.join(fdt, 'cwd-fdtemp')
            fs.mkdirSync(fdCwd, { recursive: true })
            let cwd = process.cwd()
            let badName = 'invalid opt.fdTemp: must not contain a name that is reserved on Windows or ends with a dot or space'
            let cases = [
                ['', 'invalid opt.fdTemp: must be a non-empty string'],
                ['  ', 'invalid opt.fdTemp: must be a non-blank string'],
                [123, 'invalid opt.fdTemp: must be a non-blank string'],
                [{}, 'invalid opt.fdTemp: must be a non-blank string'],
                [false, 'invalid opt.fdTemp: must be a non-blank string'],
                ['a\u0000b', 'invalid opt.fdTemp: must not contain a NUL character'],
                ['a/ /b', 'invalid opt.fdTemp: must not contain a blank path segment'],
                ['temp.', badName],
                ['temp ', badName],
                ['temp./sub', badName],
                ['nul', badName],
                ['con/sub', badName],
            ]
            process.chdir(fdCwd)
            try {
                for (let [v, msg] of cases) {
                    let r = await call(fpIn, path.join(fdWork, 'o.pdf'), libre({ fdTemp: v }))
                    assert.strict.deepStrictEqual(r, { ok: false, v: msg }, String(v))
                }
            }
            finally {
                process.chdir(cwd)
            }
            assert.strict.deepStrictEqual(fs.readdirSync(fdCwd), [])
            assert.strict.equal(fake.runs(), 0)
            assert.strict.equal(sha(fpIn), shaIn)
        })

        it('rejects a given but invalid opt.fpExeLibreOffice in LibreOffice mode instead of falling back to the default launcher, without echoing the value', async function() {
            let shaIn = sha(fpIn)
            let cases = [
                ['', 'invalid opt.fpExeLibreOffice: must be a non-empty string'],
                ['  ', 'invalid opt.fpExeLibreOffice: must be a non-blank string'],
                [123, 'invalid opt.fpExeLibreOffice: must be a non-blank string'],
                [path.join(fdWork, 'secret-no-such-soffice.exe'), 'invalid opt.fpExeLibreOffice: must be an existing file'],
                [fdWork, 'invalid opt.fpExeLibreOffice: must be an existing file'],
            ]
            for (let [v, msg] of cases) {
                let r = await call(fpIn, path.join(fdWork, 'o.pdf'), libre({ fpExeLibreOffice: v }))
                assertRejectedAtEntry(r, msg, shaIn, String(v))
            }
        })

        it('accepts an opt.fpExeLibreOffice that is a link to an existing file, but not a link whose target is a folder or missing', async function() {

            //檔案符號連結需權限才建得出, 故以改寫lstatSync使該路徑本身讀起來是連結(其指向仍由真實之statSync回答)
            let links = [fake.fpExe, fdWork, path.join(fdWork, 'missing.exe')].map((v) => path.resolve(v))
            let real = fs.lstatSync
            fs.lstatSync = (fp, ...rest) => {
                if (links.includes(path.resolve(String(fp)))) {
                    return { isFile: () => false, isDirectory: () => false, isSymbolicLink: () => true, size: 0 }
                }
                return real(fp, ...rest)
            }
            let rs = []
            try {
                for (let v of links) {
                    rs.push(await call(fpIn, path.join(fdWork, 'o.pdf'), libre({ fpExeLibreOffice: v, fdTemp: path.join(fdt, 'temp') })))
                }
            }
            finally {
                fs.lstatSync = real
            }
            let msg = 'invalid opt.fpExeLibreOffice: must be an existing file'
            assert.strict.deepStrictEqual(rs, [{ ok: true, v: 'ok' }, { ok: false, v: msg }, { ok: false, v: msg }])
            assert.strict.equal(fake.runs(), 1)
        })

        it('does not read opt.fpExeLibreOffice in MicrosoftOffice mode, and an invalid opt.mode still means MicrosoftOffice', async function() {
            for (let o of [{ fpExeLibreOffice: '' }, { fpExeLibreOffice: 123 }, { mode: 'libreoffice', fpExeLibreOffice: fake.fpExe }, { mode: 5 }, { mode: null }]) {
                let r = await call(fpIn, path.join(fdWork, 'o.pdf'), { ...o, fdTemp: path.join(fdt, 'temp') })
                assert.strict.equal(r.ok, false)
                assert.strict.equal(typeof r.v, 'string', String(r.v))
                assert.strict.equal(r.v.startsWith('[E_OFFLINE_MISSING] '), true, `${JSON.stringify(o)} ${r.v}`)
            }
            assert.strict.equal(fake.runs(), 0)
        })

        it('rejects an opt that is not a plain object (its path keys can not be read strictly)', async function() {
            let shaIn = sha(fpIn)
            class Opt {
                constructor() {
                    this.mode = 'LibreOffice'
                    this.fdTemp = fdNoTemp
                }
            }
            for (let o of [new Opt(), [], 'LibreOffice', new Map()]) {
                let r = await call(fpIn, path.join(fdWork, 'o.pdf'), o)
                assertRejectedAtEntry(r, 'invalid opt: must be a readable object', shaIn, Object.prototype.toString.call(o))
            }
        })

        it('uses the defaults when opt is undefined or null (default fdTemp under the working directory)', async function() {
            let fdCwd = path.join(fdt, 'cwd-default')
            let cwd = process.cwd()
            for (let o of [undefined, null, { fdTemp: undefined, mode: undefined }]) {
                fs.rmSync(fdCwd, { recursive: true, force: true })
                fs.mkdirSync(fdCwd, { recursive: true })
                let r = null
                process.chdir(fdCwd)
                try {
                    r = await call(fpIn, 'o.pdf', o)
                }
                finally {
                    process.chdir(cwd)
                }
                assert.strict.equal(r.ok, false)
                assert.strict.equal(String(r.v).startsWith('[E_OFFLINE_MISSING] '), true, String(r.v))
                assert.strict.deepStrictEqual(fs.readdirSync(fdCwd), ['_convertTempPdf'])
                assert.strict.deepStrictEqual(fs.readdirSync(path.join(fdCwd, '_convertTempPdf')), [])
            }
        })

    })

    describe('README message table (R-INPUT-06)', function() {

        it('lists exactly the strings that the input checks reject with', async function() {

            //規格: README〈入口檢測之訊息〉首欄之每一字樣皆為實際之reject值, 且無漏列
            let text = fs.readFileSync(path.join(import.meta.dirname, '../README.md'), 'utf8').replace(/\r\n/g, '\n')
            let sec = (text.split('### 入口檢測之訊息\n')[1] || '').split(/\n#+ /)[0]
            let listed = [...sec.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1])

            let fpOut = path.join(fdWork, 'o.pdf')
            let fdOut = path.join(fdWork, 'folder.pdf')
            fs.mkdirSync(fdOut)
            let blank = path.join(fdWork, ' ', 'x')
            let nul = 'a\u0000b'
            let asLinux = async () => {
                let d = Object.getOwnPropertyDescriptor(process, 'platform')
                Object.defineProperty(process, 'platform', { ...d, value: 'linux' })
                try {
                    return await call(fpIn, fpOut, libre())
                }
                finally {
                    Object.defineProperty(process, 'platform', d)
                }
            }
            let rs = [await asLinux()]
            for (let v of ['', nul, '  ', blank, path.join(fdWork, 'missing.docx')]) {
                rs.push(await call(v, fpOut, libre()))
            }
            for (let v of ['', nul, '  ', blank, `${fpOut}\\`, path.join(fdWork, 'nul', 'o.pdf'), fpIn, fdOut]) {
                rs.push(await call(fpIn, v, libre()))
            }
            rs.push(await call(fpIn, fpOut, []))
            for (let v of ['', nul, '  ', blank, 'temp.']) {
                rs.push(await call(fpIn, fpOut, libre({ fdTemp: v })))
            }
            for (let v of ['', nul, '  ', blank, path.join(fdWork, 'missing.exe')]) {
                rs.push(await call(fpIn, fpOut, libre({ fpExeLibreOffice: v })))
            }
            assert.strict.equal(rs.every((r) => r.ok === false && typeof r.v === 'string'), true)
            assert.strict.equal(new Set(rs.map((r) => r.v)).size, rs.length)
            assert.strict.deepStrictEqual(listed.slice().sort(), rs.map((r) => r.v).sort())
            assert.strict.equal(fake.runs(), 0)
        })

    })

    describe('relative paths are fixed at call time (R-INPUT-05)', function() {

        it('writes to the fpOut and fdTemp resolved against the working directory of the call, even if it changes while converting', async function() {
            let fdA = path.join(fdt, 'cwd-a')
            let fdB = path.join(fdt, 'cwd-b')
            for (let d of [fdA, fdB]) {
                fs.rmSync(d, { recursive: true, force: true })
                fs.mkdirSync(d, { recursive: true })
            }
            fs.writeFileSync(path.join(fdA, 'rel.docx'), content)
            let cwd = process.cwd()
            let p = null
            process.chdir(fdA)
            try {
                p = call('rel.docx', 'rel.pdf', { mode: 'LibreOffice', fpExeLibreOffice: fake.fpExe, fdTemp: 'tmpA' })
                process.chdir(fdB) //呼叫返回(已通過入口並起轉檔程式)後改變工作目錄
                let r = await p
                assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
            }
            finally {
                process.chdir(cwd)
            }
            assert.strict.equal(fs.readFileSync(path.join(fdA, 'rel.pdf'), 'utf8'), `%PDF-1.4 FAKE\n${content}\n%%EOF`)
            assert.strict.deepStrictEqual(fs.readdirSync(fdB), [])
            assert.strict.deepStrictEqual(fs.readdirSync(path.join(fdA, 'tmpA')), [])
        })

    })

    describe('temp folder, input copy and output write (R-CONVERT-WRITE-01)', function() {

        let fdTemp = null
        let tempFiles = () => fs.readdirSync(fdTemp).filter((v) => v.startsWith('docx2pdf_'))

        beforeEach(function() {
            fdTemp = path.join(fdt, 'temp-write')
            fs.rmSync(fdTemp, { recursive: true, force: true })
        })

        it('replaces an existing fpOut with the converted file and leaves no temporary entry beside it', async function() {
            let fpOut = path.join(fdWork, 'o.pdf')
            fs.writeFileSync(fpOut, 'OLD')
            let r = await call(fpIn, fpOut, libre({ fdTemp }))
            assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
            assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), `%PDF-1.4 FAKE\n${content}\n%%EOF`)
            assert.strict.deepStrictEqual(fs.readdirSync(fdWork).sort(), ['InDoc.docx', 'o.pdf'])
            assert.strict.deepStrictEqual(tempFiles(), [])
        })

        it('creates the missing parent folders of fpOut', async function() {
            let fpOut = path.join(fdWork, 'a', 'b', 'o.pdf')
            let r = await call(fpIn, fpOut, libre({ fdTemp }))
            assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
            assert.strict.equal(fs.existsSync(fpOut), true)
        })

        it('rejects an Error "failed to write fpOut" and keeps the old fpOut when the new content can not be written (read-only fpOut)', async function() {
            let fpOut = path.join(fdWork, 'o.pdf')
            fs.writeFileSync(fpOut, 'OLD')
            fs.chmodSync(fpOut, 0o444)
            let r = null
            try {
                r = await call(fpIn, fpOut, libre({ fdTemp }))
            }
            finally {
                fs.chmodSync(fpOut, 0o666)
            }
            assert.strict.equal(r.ok, false, `resolved [${r.v}]`)
            assert.strict.equal(r.v instanceof Error, true, String(r.v))
            assert.strict.equal(r.v.message, 'failed to write fpOut')
            assert.strict.equal(r.v.code, 'EPERM')
            assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), 'OLD')
            assert.strict.deepStrictEqual(fs.readdirSync(fdWork).sort(), ['InDoc.docx', 'o.pdf'])
            assert.strict.deepStrictEqual(tempFiles(), [])
        })

        it('keeps the old fpOut when the converted file can not be read for copying (the failure happens after the converter succeeded)', async function() {
            fs.writeFileSync(fpIn, 'DENY-READ document')
            let fpOut = path.join(fdWork, 'o.pdf')
            fs.writeFileSync(fpOut, 'OLD')
            let r = await call(fpIn, fpOut, libre({ fdTemp }))
            assert.strict.equal(r.ok, false, `resolved [${r.v}]`)
            assert.strict.equal(fs.existsSync(fpOut), true, 'the old fpOut was removed')
            assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), 'OLD')
            assert.strict.equal(r.v instanceof Error, true, String(r.v))
            assert.strict.equal(r.v.message, 'failed to write fpOut')
            assert.strict.equal(fake.runs(), 1)
            assert.strict.deepStrictEqual(fs.readdirSync(fdWork).sort(), ['InDoc.docx', 'o.pdf'])
            assert.strict.deepStrictEqual(tempFiles(), [])
        })

        it('does not overwrite fpOut in place: while fpOut is held open (read/write shared), it rejects and fpOut keeps its content', async function() {
            let fpOut = path.join(fdWork, 'o.pdf')
            fs.writeFileSync(fpOut, 'OLD')
            let h = fs.openSync(fpOut, 'r') //一般開啟(允許他方讀寫): 就地覆寫會成功, 改名取代不成
            let r = null
            let during = null
            try {
                r = await call(fpIn, fpOut, libre({ fdTemp }))
                during = fs.readFileSync(fpOut, 'utf8')
            }
            finally {
                fs.closeSync(h)
            }
            assert.strict.equal(r.ok, false, `resolved [${r.v}]`)
            assert.strict.equal(during, 'OLD')
            assert.strict.equal(r.v.message, 'failed to write fpOut')
            assert.strict.deepStrictEqual(fs.readdirSync(fdWork).sort(), ['InDoc.docx', 'o.pdf'])
        })

        it('rejects "failed to create the temp folder" when opt.fdTemp is a file, without starting the converter', async function() {
            let fpTempAsFile = path.join(fdWork, 'temp-is-a-file')
            fs.writeFileSync(fpTempAsFile, 'x')
            let r = await call(fpIn, path.join(fdWork, 'o.pdf'), libre({ fdTemp: fpTempAsFile }))
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.v instanceof Error, true, String(r.v))
            assert.strict.equal(r.v.message, 'failed to create the temp folder')
            assert.strict.equal(fake.runs(), 0)
            assert.strict.equal(fs.readFileSync(fpTempAsFile, 'utf8'), 'x')
            assert.strict.equal(fs.existsSync(path.join(fdWork, 'o.pdf')), false)
        })

        it('rejects "failed to copy the input file to the temp folder" when fpIn can not be read, without starting the converter', async function() {
            let fpOut = path.join(fdWork, 'o.pdf')
            let h = fs.openSync(fpIn, fs.constants.O_RDONLY | 0x10000000) //UV_FS_O_EXLOCK: 不共用開啟, 他次讀取皆失敗
            let r = null
            try {
                r = await call(fpIn, fpOut, libre({ fdTemp }))
            }
            finally {
                fs.closeSync(h)
            }
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.v instanceof Error, true, String(r.v))
            assert.strict.equal(r.v.message, 'failed to copy the input file to the temp folder')
            assert.strict.equal(r.v.code, 'EBUSY')
            assert.strict.equal(fake.runs(), 0)
            assert.strict.equal(fs.existsSync(fpOut), false)
            assert.strict.deepStrictEqual(tempFiles(), [])
        })

        it('adds the fixed reason to the message when the file function reports one without a system error code (fpIn spelled with a volume GUID)', async function() {
            let vol = ''
            try {
                vol = execFileSync('mountvol', [`${fpIn[0]}:`, '/L'], { encoding: 'latin1', windowsHide: true, timeout: 20000 }).trim()
            }
            catch (err) {}
            let fpGuid = `${vol}${fpIn.slice(3)}`
            if (vol === '' || !fs.existsSync(fpGuid)) {
                this.skip() //磁碟區沒有GUID寫法(網路磁碟等)
            }
            let r = await call(fpGuid, path.join(fdWork, 'o.pdf'), libre({ fdTemp }))
            assert.strict.equal(r.ok, false)
            assert.strict.equal(r.v instanceof Error, true, String(r.v))
            assert.strict.equal(/^failed to copy the input file to the temp folder: invalid \w+: must be .+/.test(r.v.message), true, r.v.message)
            assert.strict.equal(r.v.message.includes('Volume{'), false, r.v.message)
            assert.strict.equal(r.v.code, undefined)
            assert.strict.equal(fake.runs(), 0)
            assert.strict.deepStrictEqual(tempFiles(), [])
        })

        it('still accepts an opt.fdTemp that is a junction to a folder', async function() {
            let fdReal = path.join(fdt, 'junc-temp-real')
            let fdJunc = path.join(fdt, 'junc-temp')
            fs.mkdirSync(fdReal, { recursive: true })
            fs.symlinkSync(fdReal, fdJunc, 'junction')
            junctions.push(fdJunc)
            let fpOut = path.join(fdWork, 'o.pdf')
            let r = await call(fpIn, fpOut, libre({ fdTemp: fdJunc }))
            fs.rmdirSync(fdJunc)
            assert.strict.deepStrictEqual(r, { ok: true, v: 'ok' })
            assert.strict.equal(fs.existsSync(fpOut), true)
            assert.strict.deepStrictEqual(fs.readdirSync(fdReal), [])
        })

    })

})
