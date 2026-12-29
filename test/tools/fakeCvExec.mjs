import fs from 'fs'
import path from 'path'


//execProcess之替身(測試用, 見fakeCvHook.mjs): 收cv.exe之引數(base64之JSON), 於其fpOut產生假pdf, 輸出之形態同真cv.exe成功時(首行為參數之回顯, 其後success)
async function fakeCvExec(prog, b64Input) {
    if (path.basename(prog) !== 'cv.exe' || !fs.existsSync(prog)) {
        throw new Error('the converter is not cv.exe')
    }
    let inp = JSON.parse(Buffer.from(b64Input, 'base64').toString('utf8'))
    fs.writeFileSync(inp.fpOut, `%PDF-1.4 FAKE\n${fs.statSync(inp.fpIn).size}\n%%EOF`)
    return `${JSON.stringify(inp)}\r\nsuccess\r\n`
}


export default fakeCvExec
