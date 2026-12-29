import path from 'path'
import { registerHooks } from 'module'
import { pathToFileURL } from 'url'


//執行文件範例用之預載模組(node --import <本檔>): 範例原樣執行, 只換掉兩件事
//  ①範例內之匯入(`./src/…`、`w-docx2pdf`、`w-docx2pdf/src/…`)指向本套件之src
//  ②src/WDocx2pdf.mjs所用之execProcess換成替身(fakeCvExec.mjs), 不啟動cv.exe與Word; 其餘(含ensureBins之取檔與校驗)皆為真實程式
let root = path.resolve(import.meta.dirname, '../..')
let urlOf = (fp) => pathToFileURL(path.join(root, fp)).href
let urlMain = urlOf('src/WDocx2pdf.mjs')


registerHooks({
    resolve(specifier, context, nextResolve) {
        if (specifier === 'wsemi/src/execProcess.mjs' && context.parentURL === urlMain) {
            return { url: urlOf('test/tools/fakeCvExec.mjs'), shortCircuit: true }
        }
        if (specifier === 'w-docx2pdf') {
            return { url: urlMain, shortCircuit: true }
        }
        let m = /^(?:\.|w-docx2pdf)\/(src\/[\w.]+\.mjs)$/.exec(specifier)
        if (m) {
            return { url: urlOf(m[1]), shortCircuit: true }
        }
        return nextResolve(specifier, context)
    },
})
