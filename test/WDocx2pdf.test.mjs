import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { spawn, spawnSync, execFileSync } from 'child_process'
import w from 'wsemi'
import assert from 'assert'
import WDocx2pdf from '../src/WDocx2pdf.mjs'
import { setBinEnv } from './tools/binEnv.mjs'
import { writeDocx, startGetHoldServer } from './tools/docxFixture.mjs'
import { sleep, wordPids, isAutomationWord, waitWordGone, killNewAutomationWords, listDisabledItems, listStartupItems, listRecoveryItems, clearDisabledItems, startHeldWord, startOpenBorrower, startVisibleWordWatch, startHoldServer } from './tools/wordInstance.mjs'


function isWindows() {
    return process.platform === 'win32'
}


//pdfInfo, 取PDF之檔頭、檔尾與頁數(頁樹之/Count)
//註: 不比對檔案大小, Word轉出之PDF大小隨Word版本與字型內嵌而異(2026-10-28本機Word 2021轉出135319, 基準檔90895, 兩者皆為有效之1頁PDF)
function pdfInfo(fp) {
    let s = fs.readFileSync(fp).toString('latin1')
    let m = s.match(/\/Type\s*\/Pages[\s\S]{0,200}?\/Count\s+(\d+)/)
    return {
        isPdf: s.startsWith('%PDF-'),
        hasEof: /%%EOF\s*$/.test(s),
        pages: m ? Number(m[1]) : null,
    }
}


describe('WDocx2pdf', function() {

    //check
    if (!isWindows()) {
        return
    }

    let fpOutTrue = `./test/ztmpTrue.pdf`

    let fpIn = `./test/ztmp.docx`
    let fpOut = `./test/ztmp.pdf`
    let opt = {}

    //cv.exe經ensureBins取得(外部執行檔制式規格), 測試不連外網: 以本地資料夾鏡像供檔(bin/cv.exe), 快取放test/_tmp
    let fdt = path.resolve('./test/_tmp/WDocx2pdf')
    let keys = ['W_BIN_CACHE', 'W_BIN_MIRROR', 'W_BIN_OFFLINE']
    let saved = {}

    before(function() {
        let manifest = JSON.parse(fs.readFileSync('bin/manifest.json', 'utf8'))
        let entry = manifest.files.find((v) => v.name === 'cv.exe')
        fs.rmSync(fdt, { recursive: true, force: true })
        fs.mkdirSync(`${fdt}/mirror/${manifest.pkg}/${entry.sha256}`, { recursive: true })
        fs.copyFileSync('bin/cv.exe', `${fdt}/mirror/${manifest.pkg}/${entry.sha256}/cv.exe`)
        for (let k of keys) {
            saved[k] = process.env[k]
        }
        process.env.W_BIN_CACHE = `${fdt}/cache`
        process.env.W_BIN_MIRROR = `${fdt}/mirror`
        process.env.W_BIN_OFFLINE = '1'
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
        fs.rmSync(fdt, { recursive: true, force: true })
    })

    it('convert', async function() {
        await WDocx2pdf(fpIn, fpOut, opt)
        let r = pdfInfo(fpOut)
        let rr = pdfInfo(fpOutTrue)
        w.fsDeleteFile(fpOut)
        assert.strict.deepEqual(r, { isPdf: true, hasEof: true, pages: rr.pages })
        assert.strict.equal(rr.pages, 1)
    })

})


describe('WDocx2pdf Word instance isolation', function() {

    //check
    if (!isWindows()) {
        return
    }

    //規格(排程第408項, 2026-11, 源自下游套件之調查): 轉檔器(cv.exe)每次另開獨立之Word實例(DispatchEx), 只結束本行程所開者, 輸入檔以唯讀開啟
    //  ①他行程已開之Word(含其未存內容)不被借用, 不被結束; ②兩行程轉檔(同時進行、一前一後交錯、同一輸入檔同時被兩個轉檔器開啟)皆成功;
    //  ③例外路徑(來源開啟失敗, 另存失敗)亦只結束自己之實例且不殘留WINWORD; ④本行程之實例被他行程(舊寫法Dispatch)連上並開文件時, 轉完不結束該實例
    //  ⑤⑥時限到時只結束自己所起之Word並清其殘留; ⑦該Word內有他行程之文件者不結束; ⑧匯出進行中到時; ⑨兩實例同刻另存; ⑩不列入最近使用清單
    //  他行程之Word以PowerShell經COM扮演(見tools/wordInstance.mjs), 一律隱藏; 本組須在無其他Word時執行(見before)
    //  各案以內含http連結圖之docx(tools/docxFixture.mjs)製造「轉檔進行中」之確定時點: Word開啟後向伺服器取圖, 伺服器扣住期間轉檔卡在匯出PDF(實測)

    let fdTmp = path.resolve('./test/_tmp/WDocx2pdf-word')
    let fdOut = path.join(fdTmp, 'out')
    let fdTemp = path.join(fdTmp, 'temp') //WDocx2pdf之opt.fdTemp(轉檔暫存)

    //png, 1×1之PNG, 由扣住點伺服器回傳
    let png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64')

    //pre, 本組開始時已存在之WINWORD(須為空, 見before); null為本組未執行(略過或初始化前失敗), 此時after不結束任何WINWORD
    let pre = null

    //restoreBinEnv, cv.exe自本機鏡像(取自repo內bin/)取得, 不連外網
    let restoreBinEnv = null

    //watch, 可見Word視窗之監看(規格: 不得開啟可見之Word視窗)
    let watch = null

    let fpStopOf = (name) => {
        return path.join(fdTmp, `${name}.stop`)
    }

    //genDoc, 產生夾具docx: title為第一頁文字, pages為頁數, linkUrl給定時第一頁含一張指向該網址之連結圖(扣住點)
    let genDoc = (name, opt) => {
        return writeDocx(path.join(fdTmp, `${name}.docx`), opt)
    }

    //longPath, 於fd之下(必要時加一層資料夾)取完整路徑恰為n字元之檔名(單一名稱至多200餘字元), 其資料夾先建立
    let longPath = (fd, n, ext) => {
        let rest = n - fd.length - ext.length
        let fdSub = rest > 200 ? path.join(fd, 's'.repeat(100)) : fd
        fs.mkdirSync(fdSub, { recursive: true })
        let fp = path.join(fdSub, 'x'.repeat(n - fdSub.length - 1 - ext.length) + ext)
        assert.strict.deepEqual(n, fp.length)
        return fp
    }

    //msgTooLong, 路徑過長而Word沒有回傳文件時, 轉檔器之訊息(R-WORD-16)
    let msgTooLong = 'Word returned no document and no reason, a common cause is that the full path is too long (Word opens paths of up to 259 characters)'

    //pyReady, 本機有python與pywin32(以轉檔器之python程式載入之案所需)
    let pyReady = () => {
        return spawnSync('python', ['-I', '-c', 'import pythoncom, win32com'], { windowsHide: true, timeout: 60000 }).status === 0
    }

    //leftAt, 指向fd之下各檔之停用項目, 開檔中之紀錄與文件復原紀錄(強制結束所留者); 須於起其他Word之前列出(見listRecoveryItems)
    let leftAt = (fd) => {
        return [...listDisabledItems(), ...listStartupItems(), ...listRecoveryItems()].filter((v) => v.fp.toLowerCase().startsWith(fd.toLowerCase()))
    }

    //conv, 經WDocx2pdf轉檔並回傳{ ok, err, fpOut }, 不拋錯; opt併入設定
    let conv = async (fpIn, name, opt = {}) => {
        let fpOut = path.join(fdOut, `${name}.pdf`)
        let r = { ok: false, err: '', fpOut }
        await WDocx2pdf(fpIn, fpOut, { fdTemp, ...opt })
            .then((v) => {
                r.ok = v === 'ok'
            })
            .catch((e) => {
                r.err = String(e)
            })
        return r
    }

    //runExe, 直接呼叫轉檔器(略過WDocx2pdf之存在檢查與暫存複製), 回傳{ code, out }(stdout與stderr合併, 以latin1收取, 僅供比對ASCII字樣)
    let runExe = (prog, inp) => {
        return new Promise((resolve) => {
            let out = ''
            let p = spawn(prog, [Buffer.from(JSON.stringify(inp), 'utf8').toString('base64')], { windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
            let timer = setTimeout(() => {
                out += ' [test: timeout]'
                p.kill()
            }, 120000)
            p.stdout.on('data', (d) => {
                out += d.toString('latin1')
            })
            p.stderr.on('data', (d) => {
                out += d.toString('latin1')
            })
            p.on('error', (err) => {
                clearTimeout(timer)
                resolve({ code: null, out: `${out} [spawn error: ${err.message}]` })
            })
            p.on('close', (code) => {
                clearTimeout(timer)
                resolve({ code, out })
            })
        })
    }

    //untilHold, 等轉檔進行到Word向伺服器取圖; 轉檔先結束者回傳false
    let untilHold = async (srv, p) => {
        return Promise.race([srv.firstRequest().then(() => true), p.then(() => false)])
    }

    //waitUntil, 以可觀察條件同步(輪詢條件, 非固定延時): cond成立回傳true, 逾ms回傳false
    let waitUntil = async (cond, ms = 60000) => {
        let t0 = Date.now()
        while (!cond()) {
            if (Date.now() - t0 > ms) {
                return false
            }
            await sleep(100)
        }
        return true
    }

    //newPids, 本組開始後新出現之WINWORD
    let newPids = () => {
        return wordPids().filter((v) => !pre.includes(v))
    }

    //assertHeldIntact, H於轉檔後仍在, 其後連續2次讀取皆為文件數不變且未存文字不變, 自始無讀取失敗
    let assertHeldIntact = async (h) => {
        let i = h.lines.length
        for (let k = 0; k < 2; k++) {
            let { i: j, line } = await h.waitLine(/^(DOCS|ERR)/, i)
            assert.strict.deepEqual(`DOCS ${h.docs} ${h.text}`, line)
            i = j + 1
        }
        assert.strict.deepEqual([], h.lines.filter((v) => /^(ERR|STDERR|SPAWNERR)/.test(v)))
        assert.strict.deepEqual(true, wordPids().includes(h.pid), `held WINWORD ${h.pid}`)
    }

    //assertNoVisible, 規格: 自監看第iw行起無可見之Word主視窗、無卡住之視窗(定義見visibleSince; 閃現後自行消失之訊息框不算; 先等到監看無待判視窗之一輪後判定)
    let assertNoVisible = async (iw) => {
        assert.strict.deepEqual([], await watch.visibleSince(iw))
    }

    //assertPdf, 輸出為有效PDF且頁數等於來源之頁數(來源各案頁數不同, 以此確認輸出出自自己之來源)
    let assertPdf = (fp, pages) => {
        assert.strict.deepEqual({ isPdf: true, hasEof: true, pages }, pdfInfo(fp), fp)
    }

    //watchNote, 自監看第iw行起之可見視窗紀錄(VISIBLE, STUCK, KILLED), 附於各失敗訊息
    //  why: 實例若曾被看門狗結束(排程第955項), 轉檔器之錯誤只是RPC失敗(0x800706BE)或Open.SaveAs之AttributeError等, 他行程端為0x800706BA或OPENFAIL, 與可見視窗無表面關聯, 須並列才看得出
    let watchNote = (iw) => {
        return JSON.stringify(watch.lines.slice(iw).filter((v) => /^(VISIBLE|STUCK|KILLED)/.test(v)))
    }

    //whyFailed, 轉檔失敗時之診斷訊息: 轉檔器之錯誤加watchNote
    let whyFailed = (r, iw) => {
        return `${r.err} | watch: ${watchNote(iw)}`
    }

    before(async function() {
        this.timeout(120000)

        //前一組之轉檔器所開之Word可能仍在結束中
        await waitWordGone(wordPids().filter(isAutomationWord), 30000)

        //有其他Word(含使用者開啟者)時不跑本組: 修前(Dispatch)之轉檔器會借用並結束之; ④之他行程以GetActiveObject連上時亦無法確定連上本行程之實例
        let pids = wordPids()
        if (pids.length > 0) {
            console.log(`skip [Word instance isolation]: other WINWORD is running(${pids.join(',')})`)
            this.skip()
        }
        pre = pids

        restoreBinEnv = setBinEnv('WDocx2pdf-word-bin')

        //並行轉檔前先取得轉檔器至快取, 免兩個轉檔同時寫快取
        await WDocx2pdf.ensureBins()

        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdOut, { recursive: true })

        //先前被強制結束之Word所留下、指向本套件檔案之停用項目, 會使開檔跳出可見訊息框而停住, 先清除
        let rd = clearDisabledItems(path.resolve('.'))
        if (rd.removed.length > 0 || rd.failed.length > 0) {
            console.log(`Word disabled items under this package: ${JSON.stringify(rd)}`)
        }

        watch = await startVisibleWordWatch(fpStopOf('watch'))
    })

    after(async function() {
        this.timeout(60000)
        if (watch) {
            await watch.stop()
        }

        //收尾: 只結束本組新出現且經COM自動化啟動之WINWORD(各案已斷言不殘留, 此處為失敗時之清理); 有強制結束者再清其可能留下之停用項目
        if (pre !== null) {
            let rk = await killNewAutomationWords(pre)
            if (rk.killed.length > 0) {
                let rd = clearDisabledItems(path.resolve('.'))
                console.log(`cleanup: killed WINWORD ${JSON.stringify(rk)}, Word disabled items ${JSON.stringify(rd)}`)
            }
        }
        if (restoreBinEnv) {
            restoreBinEnv()
        }
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    it('①他行程已開之Word(含未存文件)不被借用亦不被結束: 轉檔期間另起WINWORD, 轉完原實例仍在且文件數與未存文字不變, 轉檔器之WINWORD不殘留', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let h = await startHeldWord(fpStopOf('held1'))
        let srv = await startHoldServer(png)
        try {
            let p = conv(genDoc('held1', { title: 'Word instance held1', pages: 1, linkUrl: srv.url }), 'held1')
            assert.strict.deepEqual(true, await untilHold(srv, p), 'conversion ended before Word requested the picture')
            let during = newPids()
            srv.release()
            let r = await p

            //規格①: 轉檔成功, 輸出為來源之PDF
            assert.strict.deepEqual(true, r.ok, whyFailed(r, iw))
            assertPdf(r.fpOut, 1)

            //規格①: 轉檔進行中有H以外之WINWORD, 即轉檔器另起之實例(未借用H)
            let mine = during.filter((v) => v !== h.pid)
            assert.strict.deepEqual(true, during.includes(h.pid) && mine.length >= 1, JSON.stringify({ during, held: h.pid }))

            //規格①: 轉完H仍在, 文件數與未存文字不變
            await assertHeldIntact(h)

            //規格③: 轉檔器所開之WINWORD轉完即結束
            assert.strict.deepEqual([], await waitWordGone(mine))
        }
        finally {
            await srv.close()
            await h.stop()
        }
        assert.strict.deepEqual([], await waitWordGone(newPids()))

        //規格: 不得開啟可見之Word視窗
        await assertNoVisible(iw)
    })

    it('③例外路徑亦只結束自己之實例: 來源開啟失敗、另存失敗皆回報錯誤且不產生輸出檔, 他行程之Word仍在且文件不變, 轉檔器之WINWORD不殘留', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let h = await startHeldWord(fpStopOf('held3'))
        try {
            let prog = (await WDocx2pdf.ensureBins())['cv.exe']
            let fpOk = genDoc('fail-ok', { title: 'Word instance fail', pages: 1 })

            //(a)來源開啟失敗, (b)另存失敗(來源已開啟後, 輸出資料夾不存在): 直接呼叫轉檔器(略過WDocx2pdf之存在檢查)
            //  規格(R-CONVERT-RESULT-02): 離開碼1, stdout只有一行`error: <原因>`(不印輸入與回溯), 不產生輸出檔
            let cases = [
                { name: '(a)', inp: { fpIn: path.join(fdTmp, 'no-such.docx'), fpOut: path.join(fdOut, 'fail-a.pdf'), opt: {} } },
                { name: '(b)', inp: { fpIn: fpOk, fpOut: path.join(fdOut, 'no-such-folder', 'fail-b.pdf'), opt: {} } },
            ]
            for (let c of cases) {
                let rb = await runExe(prog, c.inp)
                assert.strict.deepEqual([1, 1], [rb.code, rb.out.trim().split('\n').length], `${c.name} ${rb.code} ${rb.out}`)
                assert.strict.match(rb.out, /^error: \S/, `${c.name} ${rb.code} ${rb.out}`)
                assert.strict.deepEqual(false, /traceback|'fpIn'/i.test(rb.out), `${c.name} ${rb.out}`)
                assert.strict.deepEqual(false, fs.existsSync(c.inp.fpOut), c.name)

                //規格③: 每一例外之後他行程之Word皆仍在且文件不變
                await assertHeldIntact(h)
            }

            //(c)來源之完整路徑過長(R-WORD-16): Word不拋錯而回傳空值, 轉檔器回報明確之原因(不含路徑); 259字元者可轉檔
            for (let [n, ok] of [[259, true], [261, false], [300, false]]) {
                let fp = longPath(path.join(fdTmp, 'long'), n, '.docx')
                fs.copyFileSync(fpOk, fp)
                let inp = { fpIn: fp, fpOut: path.join(fdOut, `long-${n}.pdf`), opt: {} }
                let rc = await runExe(prog, inp)
                assert.strict.deepEqual(ok ? [0, 'success'] : [1, `error: ${msgTooLong}`], [rc.code, rc.out.trim()], `${n}`)
                assert.strict.deepEqual(ok, fs.existsSync(inp.fpOut), `${n}`)
                await assertHeldIntact(h)
            }

            //規格③: 轉檔器所開之WINWORD皆已結束
            assert.strict.deepEqual([], await waitWordGone(newPids().filter((v) => v !== h.pid)))
        }
        finally {
            await h.stop()
        }
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    it('②兩行程交錯轉檔: 甲轉檔進行中(Word正取圖)時乙完整轉完一份, 兩者皆成功且輸出為各自之來源, 不殘留WINWORD', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let srv = await startHoldServer(png)
        let rA = null
        let rB = null
        let aSettled = false
        try {
            let pA = conv(genDoc('interleaveA', { title: 'Word instance interleaveA', pages: 1, linkUrl: srv.url }), 'interleaveA')
            pA.then(() => {
                aSettled = true
            })
            assert.strict.deepEqual(true, await untilHold(srv, pA), 'conversion A ended before Word requested the picture')
            rB = await conv(genDoc('interleaveB', { title: 'Word instance interleaveB', pages: 3 }), 'interleaveB')

            //乙轉完時甲仍被扣住(兩者確實交錯)
            assert.strict.deepEqual(false, aSettled)
            srv.release()
            rA = await pA
        }
        finally {
            await srv.close()
        }

        //規格②: 兩者皆成功, 各自輸出為其來源(頁數: 甲1頁, 乙3頁)
        assert.strict.deepEqual([true, true], [rA.ok, rB.ok], JSON.stringify({ A: rA.err, B: rB.err, watch: watchNote(iw) }))
        assertPdf(rA.fpOut, 1)
        assertPdf(rB.fpOut, 3)

        //規格③: 不殘留WINWORD
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    it('②兩行程同時轉檔(各2次): 兩轉檔同時進行於各自之Word實例, 皆成功且輸出為各自之來源, 每次結束後不殘留WINWORD', async function() {
        this.timeout(600000)
        let iw = watch.lines.length
        for (let rep = 0; rep < 2; rep++) {
            let srvA = await startHoldServer(png)
            let srvB = await startHoldServer(png)
            let rs = null
            let pA = null
            let pB = null
            try {
                pA = conv(genDoc(`race-a-${rep}`, { title: `Word instance race-a-${rep}`, pages: 2, linkUrl: srvA.url }), `race-a-${rep}`)
                pB = conv(genDoc(`race-b-${rep}`, { title: `Word instance race-b-${rep}`, pages: 3, linkUrl: srvB.url }), `race-b-${rep}`)

                //同時: 兩轉檔皆已進入Word並向各自之伺服器取圖(皆被扣住), 此時同時存在兩個轉檔器之WINWORD; 任一轉檔先結束者即失敗
                let both = await Promise.race([Promise.all([srvA.firstRequest(), srvB.firstRequest()]).then(() => true), Promise.race([pA, pB]).then(() => false)])
                assert.strict.deepEqual(true, both, 'a conversion ended before both Words requested the picture')
                let during = newPids()
                srvA.release()
                srvB.release()
                rs = await Promise.all([pA, pB])

                //規格②: 同時存在兩個實例(各轉檔一個)
                assert.strict.deepEqual(true, during.length >= 2, JSON.stringify({ rep, during }))
            }
            finally {
                await srvA.close()
                await srvB.close()
                await Promise.all([pA, pB].filter((v) => v !== null)) //失敗時亦等兩轉檔結束, 免殘留者干擾後續案
            }

            //規格②: 0失敗, 輸出為各自之來源; 規格③: 每次結束後不殘留WINWORD
            assert.strict.deepEqual([true, true], rs.map((v) => v.ok), JSON.stringify({ errs: rs.map((v) => v.err), watch: watchNote(iw) }))
            assertPdf(rs[0].fpOut, 2)
            assertPdf(rs[1].fpOut, 3)
            assert.strict.deepEqual([], await waitWordGone(newPids()))
        }
        await assertNoVisible(iw)
    })

    it('②同一輸入檔同時被兩個轉檔器開啟: 唯讀開啟, 皆成功, 不跳出「檔案使用中」等可見視窗, 輸入檔不變且無擁有者暫存檔', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let srv = await startHoldServer(png)
        let rs = null
        let pA = null
        let pB = null
        let fpIn = genDoc('shared', { title: 'Word instance shared', pages: 2, linkUrl: srv.url })
        let sha = (fp) => crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex')
        let sha0 = sha(fpIn)
        try {
            let prog = (await WDocx2pdf.ensureBins())['cv.exe']
            pA = runExe(prog, { fpIn, fpOut: path.join(fdOut, 'shared-a.pdf'), opt: {} })
            pB = runExe(prog, { fpIn, fpOut: path.join(fdOut, 'shared-b.pdf'), opt: {} })

            //兩轉檔器皆已讀入該檔並向伺服器取圖(各一次, 皆被扣住); 任一轉檔器先結束者即失敗
            let both = await Promise.race([waitUntil(() => srv.urls.length >= 2), Promise.race([pA, pB]).then(() => false)])
            assert.strict.deepEqual(true, both, `a conversion ended before both Words requested the picture: ${JSON.stringify(srv.urls)}`)
            let during = newPids()
            srv.release()
            rs = await Promise.all([pA, pB])
            assert.strict.deepEqual(true, during.length >= 2, JSON.stringify(during))
        }
        finally {
            await srv.close()
            await Promise.all([pA, pB].filter((v) => v !== null))
        }

        //規格②: 兩者皆成功(離開碼0且輸出為來源之2頁PDF); 規格(唯讀): 輸入檔位元不變, 旁無Word之擁有者暫存檔(~$開頭)
        assert.strict.deepEqual([0, 0], rs.map((v) => v.code), JSON.stringify({ rs, watch: watchNote(iw) }))
        assertPdf(path.join(fdOut, 'shared-a.pdf'), 2)
        assertPdf(path.join(fdOut, 'shared-b.pdf'), 2)
        assert.strict.deepEqual(sha0, sha(fpIn))
        assert.strict.deepEqual([], fs.readdirSync(fdTmp).filter((v) => v.startsWith('~$')))
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    it('④本行程之Word被他行程(舊寫法Dispatch)連上並開文件時: 轉檔成功, 轉完不結束該實例, 對方之文件保留, 對方用畢結束後不殘留', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let srv = await startGetHoldServer()
        let b = null
        let x = []
        let r = null
        try {
            //扣住點用附加範本(Word開啟時向伺服器取範本, GET被扣住期間Open不返回但Word受理他行程之COM呼叫); 連結圖之扣住點下Word於匯出期間不受理他行程之COM呼叫(實測), 不適用於本案
            let p = conv(genDoc('borrowed', { title: 'Word instance borrowed', pages: 1, templateUrl: srv.url }), 'borrowed')
            assert.strict.deepEqual(true, await untilHold(srv, p), `conversion ended before Word requested the template: ${JSON.stringify(srv.log)}`)

            //x, 轉檔器之實例(本組開始時無其他Word, 故此時僅此一個)
            x = newPids()
            assert.strict.deepEqual(1, x.length, JSON.stringify(x))

            //他行程以GetActiveObject連上並開啟自己之一份文件(開啟既有檔而非新增空白文件: Word開啟文件時會關閉未更動之空白新文件, 且Word忙於開啟時寫入文字會被拒)
            b = startOpenBorrower(fpStopOf('borrower'), { fp: genDoc('borrower-doc', { title: 'Word instance borrower doc', pages: 1 }) })
            let { line } = await b.waitLine(/^(OPENED|OPENFAIL|NOATTACH|VISIBLE|EXIT)/)
            assert.strict.deepEqual('OPENED', line, `${b.lines.join(' / ')} | watch: ${watchNote(iw)}`)
            srv.release()
            r = await p

            //規格④: 轉檔成功, 輸出為來源之1頁PDF
            assert.strict.deepEqual(true, r.ok, whyFailed(r, iw))
            assertPdf(r.fpOut, 1)

            //規格④: 對方於轉完後仍持有其同一份文件(文件數1, 以其文件參考讀得其檔名), 即實例與該文件皆未被轉檔器關閉
            await b.stop()
            assert.strict.deepEqual(true, b.lines.includes('DOCS 1 borrower-doc.docx'), b.lines.join(' / '))
            b = null
        }
        finally {
            if (b) {
                await b.stop()
            }
            await srv.close()
        }

        //對方用畢以Quit結束該實例, 不殘留
        assert.strict.deepEqual([], await waitWordGone(x))
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    //holds, 時限案之兩種扣住點: 匯出PDF期間取連結圖, 開檔期間取附加範本
    let holds = [
        { no: '⑤', name: '匯出PDF期間', key: 'linkUrl', start: () => startHoldServer(png) },
        { no: '⑥', name: '開檔期間', key: 'templateUrl', start: () => startGetHoldServer() },
    ]
    for (let c of holds) {
        it(`${c.no}時限於${c.name}到(R-WORD-08, 09, 11): 轉檔器結束自己所起之Word並reject可辨認為逾時之訊息; 他行程之Word不受影響, 原有之輸出檔不變, 不留暫存檔與停用項目, 同一輸入檔隨即可再轉檔`, async function() {
            this.timeout(240000)
            let iw = watch.lines.length
            let h = await startHeldWord(fpStopOf(`held-${c.key}`))
            let srv = await c.start()
            let fdT = path.join(fdTmp, `timeout-${c.key}`)
            let fdT2 = path.join(fdT, 'temp')
            fs.mkdirSync(fdT2, { recursive: true })
            let fpIn = genDoc(`timeout-${c.key}/in`, { title: `Word instance timeout ${c.key}`, pages: 2, [c.key]: srv.url })
            let fpOut = path.join(fdT, 'out.pdf')
            let convT = (opt) => WDocx2pdf(fpIn, fpOut, { fdTemp: fdT2, ...opt }).then((v) => ({ ok: true, v })).catch((v) => ({ ok: false, v }))
            fs.writeFileSync(fpOut, 'OLD')
            try {

                //規格: 經WDocx2pdf者, 時限5秒
                let p = convT({ timeout: 5000 })
                assert.strict.deepEqual(true, await untilHold(srv, p), 'conversion ended before Word requested the resource')
                let mine = newPids().filter((v) => v !== h.pid)
                assert.strict.deepEqual(1, mine.length, JSON.stringify(mine))
                let r = await p

                //規格: 拒絕訊息可辨認為逾時, 並寫明Word已結束
                assert.strict.deepEqual({ ok: false, v: '[E_CONVERT_FAILED] TimeoutError: conversion exceeded 5000 ms (Word instance is terminated)' }, r)

                //規格: 自己之WINWORD不留, 他行程之Word仍在且文件不變
                assert.strict.deepEqual([], await waitWordGone(mine))
                await assertHeldIntact(h)

                //規格: 原有之輸出檔不變, 不留暫存檔, 不留停用項目與開檔中之紀錄
                assert.strict.deepEqual(['in.docx', 'out.pdf', 'temp'], fs.readdirSync(fdT).sort())
                assert.strict.deepEqual([], fs.readdirSync(fdT2))
                assert.strict.deepEqual('OLD', fs.readFileSync(fpOut, 'utf8'))
                assert.strict.deepEqual([], leftAt(fdTmp))

                //規格: 同一輸入檔隨即可再轉檔成功. 經WDocx2pdf者每次複製為不同檔名, 看不出停用項目之影響, 故另直接呼叫轉檔器使Word兩次開同一檔(其第一次之時限亦到)
                let prog = (await WDocx2pdf.ensureBins())['cv.exe']
                let srv2 = await c.start()
                let fpIn2 = genDoc(`timeout-${c.key}/in2`, { title: `Word instance timeout2 ${c.key}`, pages: 2, [c.key]: srv2.url })
                let fdOut2 = path.join(fdT, 'out2') //匯出中被結束之Word於輸出夾留下mso*.tmp, 由轉檔器清除(R-WORD-11); 直接呼叫轉檔器, 不經WDocx2pdf之專屬輸出夾
                fs.mkdirSync(fdOut2)
                let inp2 = { fpIn: fpIn2, fpOut: path.join(fdOut2, 'out2.pdf'), opt: {} }
                try {
                    let p2 = runExe(prog, { ...inp2, timeLimit: 5000 })
                    assert.strict.deepEqual(true, await untilHold(srv2, p2), 'converter ended before Word requested the resource')
                    let r2 = await p2
                    assert.strict.deepEqual([1, true, true], [r2.code, /^error: TimeoutError: conversion exceeded 5000 ms\r?$/m.test(r2.out), r2.out.includes('Word instance is terminated')], r2.out)
                    assert.strict.deepEqual([], leftAt(fdTmp))
                    assert.strict.deepEqual(['in.docx', 'in2.docx', 'out.pdf', 'out2', 'temp'], fs.readdirSync(fdT).sort())
                    assert.strict.deepEqual([], fs.readdirSync(fdOut2))
                    srv2.release()
                    let r3 = await runExe(prog, inp2)
                    assert.strict.deepEqual([0, 'success'], [r3.code, r3.out.trim()])
                    assertPdf(inp2.fpOut, 2)
                }
                finally {
                    await srv2.close()
                }
                srv.release()
                assert.strict.deepEqual({ ok: true, v: 'ok' }, await convT())
                assertPdf(fpOut, 2)
                assert.strict.deepEqual([], leftAt(fdTmp))
                await assertHeldIntact(h)
            }
            finally {
                await srv.close()
                await h.stop()
            }
            assert.strict.deepEqual([], await waitWordGone(newPids()))
            await assertNoVisible(iw)
        })
    }

    it('⑦時限到時而實例內有他行程之文件(R-WORD-10): 不結束該Word, 於訊息寫明, 對方之文件保留而可續用', async function() {
        this.timeout(240000)
        let iw = watch.lines.length

        //扣住點有二: 附加範本扣住期間他行程才能連上並開文件, 但扣住逾數秒Word即顯示下載訊息框; 故他行程開妥後即放行範本, 改由連結圖扣住至時限到
        let srv = await startGetHoldServer()
        let srv2 = await startHoldServer(png)
        let b = null
        let x = []
        let fdT = path.join(fdTmp, 'timeout-borrowed')
        fs.mkdirSync(fdT, { recursive: true })
        try {
            let p = conv(genDoc('timeout-borrowed-in', { title: 'Word instance timeout borrowed', pages: 1, templateUrl: srv.url, linkUrl: srv2.url }), 'timeout-borrowed', { fdTemp: fdT, timeout: 10000 })
            assert.strict.deepEqual(true, await untilHold(srv, p), `conversion ended before Word requested the template: ${JSON.stringify(srv.log)}`)
            x = newPids()
            assert.strict.deepEqual(1, x.length, JSON.stringify(x))
            b = startOpenBorrower(fpStopOf('borrower7'), { fp: genDoc('borrower7-doc', { title: 'Word instance borrower7 doc', pages: 1 }) })
            let { line } = await b.waitLine(/^(OPENED|OPENFAIL|NOATTACH|VISIBLE|EXIT)/)
            assert.strict.deepEqual('OPENED', line, `${b.lines.join(' / ')} | watch: ${watchNote(iw)}`)
            srv.release()
            assert.strict.deepEqual(true, await untilHold(srv2, p), 'conversion ended before Word requested the picture')
            let r = await p

            //規格: 仍以逾時reject, 訊息寫明保留之理由; 該WINWORD仍在, 不產生輸出檔
            assert.strict.deepEqual([false, '[E_CONVERT_FAILED] TimeoutError: conversion exceeded 10000 ms (Word instance is kept since 1 document(s) opened by another client)'], [r.ok, r.err], whyFailed(r, iw))
            assert.strict.deepEqual(x, newPids())
            assert.strict.deepEqual(false, fs.existsSync(r.fpOut))

            //規格: 放行後對方仍持有其文件(以其文件參考讀得其檔名); 對方用畢以Quit結束該實例
            srv2.release()
            await b.stop()
            assert.strict.deepEqual(true, b.lines.some((v) => /^DOCS \d+ borrower7-doc\.docx$/.test(v)), b.lines.join(' / '))
            b = null
        }
        finally {
            await srv2.close()
            if (b) {
                await b.stop()
            }
            await srv.close()
        }
        assert.strict.deepEqual([], await waitWordGone(x))
        assert.strict.deepEqual([], leftAt(fdTmp))
        await assertNoVisible(iw)
    })

    it('⑧時限於Word匯出PDF進行中到(R-WORD-08, 11): 結束自己所起之Word並以逾時結束, 不產生輸出檔, 不留Word之暫存檔mso*.tmp; 他行程之Word正開啟同一輸入檔者, 其文件復原紀錄不動', async function() {
        this.timeout(240000)
        if (!pyReady()) {
            console.log('skip [⑧]: python with pywin32 is not available')
            this.skip()
        }
        let iw = watch.lines.length

        //規格⑧: 以轉檔器之python程式載入, 於大檔之匯出開始後始令其到時(時刻由匯出開始推算, 非以整體耗時猜測)
        let fdS = path.join(fdTmp, 'timeout-saving')
        let fdSOut = path.join(fdS, 'out')
        fs.mkdirSync(fdSOut, { recursive: true })
        let fpIn = genDoc('timeout-saving/in', { title: 'Word instance timeout saving', pages: 1 })

        //他行程之Word唯讀開啟同一輸入檔: 其文件復原紀錄(路徑同, 行程代號不同)於轉檔器清理時須保留
        let h = await startHeldWord(fpStopOf('held-saving'), { fpRead: fpIn })
        let rec0 = listRecoveryItems()
        let r = null
        try {
            assert.strict.deepEqual([[Number(h.pid), fpIn]], rec0.map((v) => [v.pid, v.fp]))
            r = spawnSync('python', ['-I', '-B', path.resolve('./test/tools/saveTimeoutProbe.py'), path.resolve('./srcPython/cv.py'), fpIn, path.join(fdSOut, 'out.pdf')], { encoding: 'utf8', windowsHide: true, timeout: 180000 })
            assert.strict.deepEqual(rec0, listRecoveryItems(), r.stderr)
            await assertHeldIntact(h)
        }
        finally {
            await h.stop()
        }
        assert.strict.deepEqual(1, r.status, `${r.stdout} ${r.stderr}`)
        assert.strict.match(r.stdout.trim(), /^error: TimeoutError: conversion exceeded \d+ ms$/)

        //前提: 到時當下確在匯出中, 且輸出夾內有Word使用中之mso*.tmp, 否則本案空過
        assert.strict.match(r.stderr, /^expired while saving: mso[0-9a-f]+\.tmp\r?$/im)
        assert.strict.deepEqual(true, r.stderr.includes('Word instance is terminated'), r.stderr)
        assert.strict.deepEqual(['in.docx', 'out'], fs.readdirSync(fdS).sort())
        assert.strict.deepEqual([], fs.readdirSync(fdSOut))
        assert.strict.deepEqual([], leftAt(fdTmp))
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    it('⑨兩個真實Word實例於同一刻另存PDF至同一資料夾(R-WORD-15, 10輪): 全部成功且輸出完整, 不殘留WINWORD', async function() {
        this.timeout(300000)
        if (!pyReady()) {
            console.log('skip [⑨]: python with pywin32 is not available')
            this.skip()
        }
        let iw = watch.lines.length

        //本套件匯出PDF量得之自然衝突率為0(見帳本R-WORD-15), 故本案只驗並行之結果, 不能證明重試有效; 重試之邏輯由unit-cv.test.mjs以假物件驗
        let fdR = path.join(fdTmp, 'save-race')
        fs.mkdirSync(fdR, { recursive: true })
        let r = spawnSync('python', ['-I', '-B', path.resolve('./test/tools/saveRaceProbe.py'), path.resolve('./srcPython/cv.py'), genDoc('save-race-src', { title: 'Word instance save race', pages: 2 }), fdR, '10'], { encoding: 'utf8', windowsHide: true, timeout: 240000 })
        assert.strict.deepEqual(0, r.status, `${r.stdout} ${r.stderr}`)
        let o = JSON.parse(String(r.stdout).trim().split(/\r?\n/).pop())
        assert.strict.deepEqual({ saves: 20, failed: [], bad: [], errs: [] }, { saves: o.saves, failed: o.failed, bad: o.bad, errs: o.errs })
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    it('⑩不列入最近使用清單(R-WORD-12): 轉檔後Word之各清單皆無輸入複本, 來源與輸出, 原有之項目不被擠掉', async function() {
        this.timeout(180000)
        let iw = watch.lines.length

        //mru, Word登錄內名稱含MRU之各機碼之全部檔案項目(只讀)
        let mru = () => {
            let out = execFileSync('reg', ['query', 'HKCU\\Software\\Microsoft\\Office\\16.0\\Word', '/s'], { encoding: 'latin1', windowsHide: true, maxBuffer: 64 * 1024 * 1024 })
            let rs = []
            let key = ''
            for (let l of out.split(/\r?\n/)) {
                if (/^HKEY_/.test(l)) {
                    key = l
                }
                else if (/\\(File|Place|User) MRU/i.test(key) && /REG_SZ/.test(l)) {
                    rs.push(l.replace(/^\s+\S+ \d+\s+REG_SZ\s+/, '').replace(/^(\[[^\]]*\])+\*?/, ''))
                }
            }
            return rs
        }

        //檔名取本次獨有之名稱: 清單之項目為路徑(非ASCII字元以系統字碼頁讀出為亂碼, 故以英數之檔名比對)
        let token = `mru${process.pid}${Date.now()}`
        let fdM = path.join(fdTmp, token)
        fs.mkdirSync(fdM, { recursive: true })
        let fpIn = genDoc(`${token}/in-${token}`, { title: 'Word instance mru', pages: 1 })
        let pre0 = mru()
        let r = await WDocx2pdf(fpIn, path.join(fdM, `out-${token}.pdf`), { fdTemp: path.join(fdM, 'temp') })
        assert.strict.deepEqual('ok', r)
        assert.strict.deepEqual([], await waitWordGone(newPids())) //清單於Word結束時才寫入登錄
        let post0 = mru()
        assert.strict.deepEqual([], post0.filter((v) => v.includes(token)))
        assert.strict.deepEqual([], pre0.filter((v) => !post0.includes(v)))
        await assertNoVisible(iw)
    })

    it('⑪Word於開檔時拋錯而該檔其實已開啟者(R-WORD-02, 16; 文字之字級為1638點): 回報Word原來之錯誤, 返回後自己之WINWORD已不在, 不留文件復原紀錄, 輸出與可見視窗; 他行程之Word不受影響, 其後照常轉檔', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let fdT = path.join(fdTmp, 'raised')
        fs.mkdirSync(fdT)
        let fpIn = genDoc('raised/in', { title: 'Word instance raised', size: 1638 })
        let h = await startHeldWord(fpStopOf('held-raised'))
        try {
            let rec0 = listRecoveryItems()

            //同一輸入檔連續2次: 前一次若留下Word或停用項目, 後一次會停住
            for (let i = 0; i < 2; i++) {
                let t0 = Date.now()
                let r = await conv(fpIn, 'raised')
                let ms = Date.now() - t0

                //規格: 錯誤為開檔時Word所拋者(scode -2146822286, 「Word 無法開始事件」), 沒有收尾之說明(Word未被保留, 亦不需強制結束)
                assert.strict.deepEqual([false, true, false], [r.ok, r.err.includes('-2146822286'), r.err.includes('Word instance')], r.err)

                //規格: Word由轉檔器關閉文件後自行結束(不等收尾之上限30秒), 文件復原紀錄與轉檔前相同, 沒有輸出與暫存檔
                assert.strict.ok(ms < 30000, `${ms} ms`)
                assert.strict.deepEqual([], await waitWordGone(newPids().filter((v) => v !== h.pid), 10000))
                assert.strict.deepEqual(rec0, listRecoveryItems())
                assert.strict.deepEqual([['in.docx'], false, []], [fs.readdirSync(fdT), fs.existsSync(r.fpOut), fs.existsSync(fdTemp) ? fs.readdirSync(fdTemp) : []])
            }
            await assertHeldIntact(h)
            let r = await conv(genDoc('raised/ok', { title: 'Word instance raised' }), 'raised')
            assert.strict.deepEqual([true, ''], [r.ok, r.err])
            assertPdf(r.fpOut, 1)
        }
        finally {
            await h.stop()
        }
        assert.strict.deepEqual([], await waitWordGone(newPids()))

        //規格: 不出現可見視窗
        await assertNoVisible(iw)
    })

})


describe('WDocx2pdf when cv.exe fails internally', function() {

    //check
    if (!isWindows()) {
        return
    }

    //規格(排程第410項, R-CONVERT-RESULT-01, 02): cv.exe轉檔失敗時(輸入非docx, 損毀docx, Word無法開啟)於stdout印`error: 原因`而離開碼1;
    //  ①WDocx2pdf須reject字串`[E_CONVERT_FAILED] 原因`, 原因取自Word之診斷(不亂碼, 不回顯輸入或輸出路徑), 不產生輸出檔, 輸出路徑上既有之檔不被改動
    //  ②失敗後fdTemp內無本次之暫存檔(輸入複本與輸出暫存), 他次呼叫之暫存檔不被動到, fdTemp資料夾本身保留; ③其後正常docx仍resolve 'ok'、輸出為有效PDF、無暫存殘留; ④不殘留WINWORD, 不開啟可見之Word視窗
    //  本組同〈Word instance isolation〉須在無其他Word時執行(有則整組略過並印出原因); 開檔失敗案先起可見視窗看門狗(自動化實例之視窗連續可見達5秒即結束並記錄, 見startVisibleWordWatch)

    let fdTmp = path.resolve('./test/_tmp/WDocx2pdf-fail')
    let fdOut = path.join(fdTmp, 'out')
    let fdTemp = path.join(fdTmp, 'temp') //WDocx2pdf之opt.fdTemp(轉檔暫存)
    let prefix = '[E_CONVERT_FAILED] '
    let fixedReasons = ['cv.exe reported an error', 'cv.exe returned no success result', 'output file was not generated or is empty']
    let fnDecoy = 'docx2pdf_20000101000000_DECOY1.docx' //他次呼叫之暫存檔(模擬), 本組之失敗呼叫不得動它

    //pre, 本組開始時已存在之WINWORD(須為空); null為本組未執行(略過或初始化前失敗), 此時after不結束任何WINWORD
    let pre = null
    let restoreBinEnv = null
    let watch = null

    let newPids = () => {
        return wordPids().filter((v) => !pre.includes(v))
    }

    let tempFiles = () => {
        return fs.readdirSync(fdTemp).filter((v) => v.startsWith('docx2pdf_')).sort()
    }

    //assertNoVisible, 規格④: 自監看第iw行起無可見之Word主視窗、無卡住之視窗(定義見visibleSince; 閃現後自行消失之訊息框不算; 先等到監看無待判視窗之一輪後判定)
    let assertNoVisible = async (iw) => {
        assert.strict.deepEqual([], await watch.visibleSince(iw))
    }

    //conv, 經WDocx2pdf轉檔並回傳{ ok, v }(v為resolve值或reject值), 不拋錯; opt併入設定
    let conv = async (fpIn, fpOut, opt = {}) => {
        let r = { ok: false, v: null }
        await WDocx2pdf(fpIn, fpOut, { fdTemp, ...opt })
            .then((v) => {
                r = { ok: true, v }
            })
            .catch((e) => {
                r = { ok: false, v: e }
            })
        return r
    }

    //bads, 轉檔必失敗之輸入: 副檔名為.docx但內容非docx, 損毀之docx(截去後半之zip)
    let bads = [
        {
            name: 'a text file named .docx',
            gen: (fp) => {
                fs.writeFileSync(fp, 'this is plain text, not a docx\r\nline2')
            },
        },
        {
            name: 'a truncated (corrupt) docx',
            gen: (fp) => {
                let fpGood = writeDocx(`${fp}.good`, { title: 'Word fail corrupt', pages: 1 })
                let b = fs.readFileSync(fpGood)
                fs.writeFileSync(fp, b.subarray(0, Math.floor(b.length / 2)))
                fs.rmSync(fpGood, { force: true })
            },
        },
    ]

    before(async function() {
        this.timeout(120000)

        //前一組之轉檔器所開之Word可能仍在結束中
        await waitWordGone(wordPids().filter(isAutomationWord), 30000)

        //有其他Word(含使用者開啟者)時不跑本組, 免本組之收尾誤傷與判定受干擾
        let pids = wordPids()
        if (pids.length > 0) {
            console.log(`skip [when cv.exe fails internally]: other WINWORD is running(${pids.join(',')})`)
            this.skip()
        }
        pre = pids

        restoreBinEnv = setBinEnv('WDocx2pdf-fail-bin')

        //先取得轉檔器至快取
        await WDocx2pdf.ensureBins()

        fs.rmSync(fdTmp, { recursive: true, force: true })
        fs.mkdirSync(fdOut, { recursive: true })
        fs.mkdirSync(fdTemp, { recursive: true })

        //先前被強制結束之Word所留下、指向本套件檔案之停用項目, 會使開檔跳出可見訊息框而停住, 先清除
        let rd = clearDisabledItems(path.resolve('.'))
        if (rd.removed.length > 0 || rd.failed.length > 0) {
            console.log(`Word disabled items under this package: ${JSON.stringify(rd)}`)
        }

        watch = await startVisibleWordWatch(path.join(fdTmp, 'watch.stop'))
    })

    after(async function() {
        this.timeout(60000)
        if (watch) {
            await watch.stop()
        }

        //收尾: 只結束本組新出現且經COM自動化啟動之WINWORD(各案已斷言不殘留, 此處為失敗時之清理); 開檔失敗之Word可能留下停用項目, 一律清除指向本套件之項目並記錄
        if (pre !== null) {
            let rk = await killNewAutomationWords(pre)
            let rd = clearDisabledItems(path.resolve('.'))
            if (rk.killed.length > 0 || rd.removed.length > 0 || rd.failed.length > 0) {
                console.log(`cleanup: killed WINWORD ${JSON.stringify(rk)}, Word disabled items ${JSON.stringify(rd)}`)
            }
        }
        if (restoreBinEnv) {
            restoreBinEnv()
        }
        fs.rmSync(fdTmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        try {
            fs.rmdirSync(path.resolve('./test/_tmp')) //尚有其他測試之暫存時非空, 略過
        }
        catch (err) {}
    })

    //前一案失敗時其模擬之他次暫存檔亦須移除, 免連帶影響其後各案
    afterEach(function() {
        fs.rmSync(path.join(fdTemp, fnDecoy), { force: true })
    })

    for (let c of bads) {
        it(`${c.name}: rejects "[E_CONVERT_FAILED] <Word diagnosis>" (decoded, no paths), leaves no temp file of this call, keeps the existing output file, no WINWORD residue`, async function() {
            this.timeout(180000)
            let iw = watch.lines.length
            let fpIn = path.join(fdTmp, `bad-${bads.indexOf(c)}.docx`)
            let fpOut = path.join(fdOut, `bad-${bads.indexOf(c)}.pdf`)
            c.gen(fpIn)
            fs.writeFileSync(fpOut, 'STALE-OLD-CONTENT')
            fs.writeFileSync(path.join(fdTemp, fnDecoy), 'other call input')

            let r = await conv(fpIn, fpOut)

            //規格①: reject字串`[E_CONVERT_FAILED] 原因`, 原因為Word之診斷(非固定說明), 不亂碼, 不含輸入或輸出路徑
            assert.strict.equal(r.ok, false, `resolved [${r.v}]`)
            assert.strict.equal(typeof r.v, 'string', String(r.v))
            assert.strict.equal(r.v.startsWith(prefix), true, r.v)
            let reason = r.v.slice(prefix.length)
            assert.strict.equal(reason.includes('Microsoft Word'), true, r.v)
            assert.strict.equal(fixedReasons.includes(reason), false, r.v)
            assert.strict.equal(r.v.includes('�'), false, r.v)
            assert.strict.equal(r.v.includes('can not convert'), false, r.v)
            for (let p of [fpIn, fpOut, fdTemp, fdTmp]) {
                assert.strict.equal(r.v.includes(p), false, r.v)
                assert.strict.equal(r.v.includes(p.replace(/\\/g, '/')), false, r.v)
                assert.strict.equal(r.v.includes(p.replace(/\\/g, '\\\\')), false, r.v)
            }

            //規格①: 輸出路徑上既有之檔不被改動
            assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), 'STALE-OLD-CONTENT')

            //規格②: fdTemp內只剩他次呼叫之暫存檔(afterEach移除之), 資料夾本身保留
            assert.strict.deepEqual([fnDecoy], tempFiles())

            //規格④: 不殘留WINWORD, 不開啟可見視窗
            assert.strict.deepEqual([], await waitWordGone(newPids()))
            await assertNoVisible(iw)
        })
    }

    it('removes both temp files also when the converted PDF can not be written to fpOut (read-only fpOut): rejects a string, keeps the old fpOut, no temp file', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let fpIn = writeDocx(path.join(fdTmp, 'out-read-only.docx'), { title: 'Word fail out read only', pages: 1 })
        let fpOut = path.join(fdOut, 'out-read-only.pdf')
        fs.writeFileSync(fpOut, 'STALE-OLD-CONTENT')
        fs.chmodSync(fpOut, 0o444)

        let r = null
        try {
            r = await conv(fpIn, fpOut)
        }
        finally {
            fs.chmodSync(fpOut, 0o666)
        }

        //規格①(R-CONVERT-WRITE-01): 轉檔成功後寫出至fpOut失敗, 此時輸出暫存檔已存在; reject固定訊息之字串(非[E_CONVERT_FAILED]), 既有fpOut維持原內容
        assert.strict.equal(r.ok, false, `resolved [${r.v}]`)
        assert.strict.equal(r.v, 'failed to write fpOut (code EPERM)')
        assert.strict.equal(fs.readFileSync(fpOut, 'utf8'), 'STALE-OLD-CONTENT')
        assert.strict.deepEqual([], fs.readdirSync(fdOut).filter((v) => v.endsWith('.tmp')))

        //規格②: 輸入複本與輸出暫存皆清除
        assert.strict.deepEqual([], tempFiles())
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    it('a normal docx after the failures still resolves "ok" with a valid PDF of its own pages, and leaves no temp file', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let fpIn = writeDocx(path.join(fdTmp, 'after-fail.docx'), { title: 'Word fail after', pages: 2 })
        let fpOut = path.join(fdOut, 'after-fail.pdf')

        let r = await conv(fpIn, fpOut)

        //規格③: resolve 'ok', 輸出為來源之2頁PDF
        assert.strict.deepEqual({ ok: true, v: 'ok' }, r)
        assert.strict.deepEqual({ isPdf: true, hasEof: true, pages: 2 }, pdfInfo(fpOut))

        //規格②③: 成功路徑亦清除暫存
        assert.strict.deepEqual([], tempFiles())
        assert.strict.equal(fs.existsSync(fdTemp), true)

        //規格④
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

    //README〈已知限制〉: 路徑不受系統字碼頁限制(轉檔程式只看得到opt.fdTemp內之暫存檔, 故以opt.fdTemp驗其收發)
    it('characters outside the system code page are allowed in the paths and names of fpIn and fpOut and in opt.fdTemp, and a failure there is still readable', async function() {
        this.timeout(180000)
        let iw = watch.lines.length
        let odd = '简体 한국 é 😀'
        let fd = path.join(fdTmp, odd)
        fs.mkdirSync(fd, { recursive: true })
        let fpIn = writeDocx(path.join(fd, `${odd}.docx`), { title: 'Word odd names', pages: 2 })
        let fpOut = path.join(fd, `${odd}.pdf`)

        let r = await conv(fpIn, fpOut)
        assert.strict.deepEqual({ ok: true, v: 'ok' }, r)
        assert.strict.deepEqual({ isPdf: true, hasEof: true, pages: 2 }, pdfInfo(fpOut))
        assert.strict.deepEqual([], tempFiles())
        assert.strict.deepEqual([], await waitWordGone(newPids()))

        //opt.fdTemp含此類字元: 亦成功
        let fdOdd = path.join(fd, 'temp')
        fs.rmSync(fpOut)
        let ro = await conv(fpIn, fpOut, { fdTemp: fdOdd })
        assert.strict.deepEqual({ ok: true, v: 'ok' }, ro)
        assert.strict.deepEqual({ isPdf: true, hasEof: true, pages: 2 }, pdfInfo(fpOut))
        assert.strict.deepEqual([], fs.readdirSync(fdOdd))

        //於該處轉檔失敗者: 原因為Word之診斷而不亂碼, 無暫存殘留, 既有之fpOut不變
        let shaOf = (fp) => crypto.createHash('sha256').update(fs.readFileSync(fp)).digest('hex')
        let shaOut = shaOf(fpOut)
        fs.writeFileSync(fpIn, 'this is plain text, not a docx')
        let rf = await conv(fpIn, fpOut, { fdTemp: fdOdd })
        assert.strict.equal(rf.ok, false, `resolved [${rf.v}]`)
        assert.strict.equal(rf.v.startsWith(prefix) && rf.v.includes('Microsoft Word') && !rf.v.includes('�'), true, String(rf.v))
        assert.strict.deepEqual([], fs.readdirSync(fdOdd))
        assert.strict.equal(shaOf(fpOut), shaOut)
        assert.strict.deepEqual([], await waitWordGone(newPids()))
        await assertNoVisible(iw)
    })

})
