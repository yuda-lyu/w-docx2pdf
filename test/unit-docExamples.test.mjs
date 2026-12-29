import fs from 'fs'
import path from 'path'
import assert from 'assert/strict'
import { spawnSync } from 'child_process'
import { pathToFileURL } from 'url'
import { setBinEnv } from './tools/binEnv.mjs'


//文件範例須可原樣執行(R-DOC-01): 自README.md之程式碼區塊、src各檔JSDoc之@example、g.mjs取出全文, 各以一個node行程執行
//  轉檔以替身(test/tools/fakeCvHook.mjs)代替cv.exe與Word, 其餘為真實程式; cv.exe取自本機鏡像, 不連外網
function isWindows() {
    return process.platform === 'win32'
}


let root = path.resolve(import.meta.dirname, '..')
let readText = (name) => fs.readFileSync(path.join(root, name), 'utf8').replace(/\r\n/g, '\n')


//examplesOf, 取文件內含匯入之範例, 回傳[{ name, code }]
let examplesOf = (name) => {
    let text = readText(name)
    if (name === 'g.mjs') {
        return [{ name, code: text }]
    }
    let codes = []
    if (name.endsWith('.md')) {
        codes = [...text.matchAll(/^```(?:alias|js)\n([\s\S]*?)^```$/gm)].map((m) => m[1])
    }
    else {
        codes = [...text.matchAll(/^ \* @example\n([\s\S]*?)^ \*\/$/gm)].map((m) => m[1].replace(/^ \* ?/gm, ''))
    }
    return codes.filter((v) => /^import /m.test(v)).map((code, i) => ({ name: `${name} example ${i + 1}`, code }))
}


describe('documentation examples', function() {
    this.timeout(60000)

    //check
    if (!isWindows()) {
        return
    }

    let fdt = path.resolve('./test/_tmp/docExamples')
    let restoreBinEnv = null

    //run, 於專用之工作目錄執行一段範例, 回傳{ status, out, files }(files為執行後工作目錄內之檔)
    let run = (code, env = {}) => {
        let fdRun = path.join(fdt, 'run')
        fs.rmSync(fdRun, { recursive: true, force: true })
        fs.mkdirSync(path.join(fdRun, 'test'), { recursive: true })
        fs.copyFileSync(path.join(root, 'test/ztmp.docx'), path.join(fdRun, 'test/ztmp.docx'))
        fs.copyFileSync(path.join(root, 'test/ztmp.docx'), path.join(fdRun, 'in.docx'))
        fs.writeFileSync(path.join(fdRun, 'example.mjs'), code)
        let hook = pathToFileURL(path.join(root, 'test/tools/fakeCvHook.mjs')).href
        let r = spawnSync(process.execPath, ['--import', hook, 'example.mjs'], { cwd: fdRun, env: { ...process.env, ...env }, encoding: 'utf8', windowsHide: true, timeout: 50000 })
        return { status: r.status, out: `${r.stdout}${r.stderr}`.trim(), files: fs.readdirSync(fdRun, { recursive: true }).map((v) => v.replace(/\\/g, '/')).filter((v) => /\.(pdf|docx)$/.test(v)).sort() }
    }

    before(function() {
        fs.rmSync(fdt, { recursive: true, force: true })
        restoreBinEnv = setBinEnv('docExamples-bin')
    })

    after(function() {
        fs.rmSync(fdt, { recursive: true, force: true, maxRetries: 10, retryDelay: 300 })
        if (restoreBinEnv) {
            restoreBinEnv() //一併移除空的test/_tmp
        }
    })

    //各文件之範例數(增減範例時須同改), 與執行結果: 印出者為範例註解所載之結果
    let ok = ['in.docx', 'test/ztmp.docx']
    let expects = {
        'g.mjs': [{ out: /^ok$/, files: ok }], //轉出之pdf已由範例末尾刪除
        'src/WDocx2pdf.mjs': [{ out: /^ok$/, files: ok }],
        'src/ensureBins.mjs': [{ out: /^\S.*[\\/]w-docx2pdf[\\/][0-9a-f]{64}[\\/]cv\.exe$/, files: ok }],
        'src/autoDownloadFiles.mjs': [{ out: /^fpExe .*[\\/]w-docx2pdf[\\/][0-9a-f]{64}[\\/]cv\.exe$/, files: ok }],
        'README.md': [
            { out: /^ok$/, files: ok },
            { out: /^ok$/, files: ['in.docx', 'out.pdf', 'test/ztmp.docx'] },
            { out: /^\[[\s\S]*name: 'cv\.exe'[\s\S]*cachePath: '[\s\S]*mirrorPath: null[\s\S]*\]$/, files: ok, env: { W_BIN_OFFLINE: '1', W_BIN_MIRROR: '' } }, //離線缺檔之範例
        ],
    }

    for (let name of Object.keys(expects)) {
        it(`${name}: every example runs as written and prints what its comments say`, function() {
            let exs = examplesOf(name)
            assert.equal(exs.length, expects[name].length)
            exs.forEach((ex, i) => {
                let { out, files, env = {} } = expects[name][i]
                if (env.W_BIN_MIRROR === '') {
                    env = { ...env, W_BIN_CACHE: path.join(fdt, 'empty-cache') }
                }
                let r = run(ex.code, env)
                assert.equal(r.status, 0, `${ex.name}: ${r.out}`)
                assert.equal(out.test(r.out), true, `${ex.name}: ${r.out}`)
                assert.deepEqual(r.files, files, ex.name)
            })
        })
    }

    it('covers every source file that has an @example', function() {
        let names = fs.readdirSync(path.join(root, 'src')).filter((v) => v.endsWith('.mjs')).map((v) => `src/${v}`).filter((v) => readText(v).includes('@example'))
        assert.deepEqual(names.sort(), Object.keys(expects).filter((v) => v.startsWith('src/')).sort())
    })

})
