import fs from 'fs'
import path from 'path'
import crypto from 'crypto'
import { spawnSync } from 'child_process'


//替身轉檔器(測試用, 不需Word): 以Windows內建之.NET Framework C#編譯器產生一支cv.exe替身, 配合模擬安裝夾(只含src/*.mjs, bin/manifest.json, package.json;
//  清單之sha256與大小改為替身者)與本機鏡像, 使WDocx2pdf()之Office模式走完整之真實流程(經ensureBins校驗取得執行檔, 實際起行程), 用於驗交給轉檔器之值, 時限, 離開碼與輸出之解讀
//  行為: 單一引數為base64之JSON(欄位同srcPython/cv.py之入口: fpIn, fpOut, opt, timeLimit), 收到之JSON原文附加於runs.log(一行一次);
//  於fpOut寫出假pdf, stdout印success, 離開碼0; 只寫於夾具資料夾(runs.log所在之fdRoot)之內, 寫出於其外者印error而離開碼1
//  環境變數W_FAKE_MODE扮演轉檔器之各種結束方式, 未給即上述行為:
//    out: 寫出一部分後, 將W_FAKE_STDOUT64, W_FAKE_STDERR64(base64)所示之位元組原樣寫至stdout, stderr, 以W_FAKE_EXIT為離開碼結束
//    slow: 寫出一部分, 並如匯出中之Word於同夾另寫一個mso*.tmp後停住, 到timeLimit時如真轉檔器印逾時之error與其對Word之處置而離開碼1; hang: 同slow而不理會timeLimit(供後備時限之案). 兩者皆至多停20秒
let csSource = `
using System;
using System.Collections.Generic;
using System.IO;
using System.Text;
using System.Threading;
using System.Web.Script.Serialization;

class FakeCv {
    static string Env(string k) { return Environment.GetEnvironmentVariable(k) ?? ""; }
    static void Put(Stream s, byte[] bs) { using (s) { s.Write(bs, 0, bs.Length); } }
    static int Main(string[] args) {
        if (args.Length != 1) { Console.WriteLine("error: invalid length of argv"); return 1; }
        UTF8Encoding utf8 = new UTF8Encoding(false);
        string json = Encoding.UTF8.GetString(Convert.FromBase64String(args[0]));
        string root = Path.GetFullPath(Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "..", "..", "..")).TrimEnd(Path.DirectorySeparatorChar) + Path.DirectorySeparatorChar;
        File.AppendAllText(Path.Combine(root, "runs.log"), json + "\\n", utf8);
        var o = new JavaScriptSerializer().Deserialize<Dictionary<string, object>>(json);
        string fpOut = (string)o["fpOut"];
        if (!Path.GetFullPath(fpOut).StartsWith(root, StringComparison.OrdinalIgnoreCase)) { Console.WriteLine("error: outside the fixture folder"); return 1; }
        string mode = Env("W_FAKE_MODE");
        File.WriteAllText(fpOut, mode == "" ? "%PDF-1.4 FAKE\\n" + File.ReadAllText((string)o["fpIn"]) + "\\n%%EOF" : "PART", utf8);
        if (mode == "out") {
            Put(Console.OpenStandardError(), Convert.FromBase64String(Env("W_FAKE_STDERR64")));
            Put(Console.OpenStandardOutput(), Convert.FromBase64String(Env("W_FAKE_STDOUT64")));
            return int.Parse(Env("W_FAKE_EXIT"));
        }
        if (mode == "hang" || mode == "slow") { File.WriteAllText(Path.Combine(Path.GetDirectoryName(fpOut), "msoFA4E.tmp"), "x"); }
        if (mode == "hang") { Thread.Sleep(20000); }
        if (mode == "slow") {
            double ms = o.ContainsKey("timeLimit") ? Convert.ToDouble(o["timeLimit"]) : 0;
            Thread.Sleep(ms > 0 && ms < 20000 ? (int)Math.Ceiling(ms) : 20000);
            Console.Error.WriteLine("Word instance is terminated");
            Console.WriteLine("error: TimeoutError: conversion exceeded " + ms + " ms");
            return 1;
        }
        Console.WriteLine("success");
        return 0;
    }
}
`


let fpCsc = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')


//buildFakeCvPkg, 於fdRoot內建立: 替身exe, 本機鏡像, 模擬安裝夾pkg/(src/*.mjs取自呼叫當下工作目錄之src)
//  回傳{ fpModule(模擬安裝夾之src/WDocx2pdf.mjs), env(使ensureBins自鏡像取得), runs(), reset() }; 編不出替身即拋錯(測試失敗, 不略過)
//  runs.log位於fdRoot(替身exe執行於快取<fdRoot>/cache/<pkg>/<sha256>/內, 往上三層即fdRoot), runs()回傳各次收到之輸入物件
function buildFakeCvPkg(fdRoot) {
    let fdBuild = path.join(fdRoot, 'build')
    fs.mkdirSync(fdBuild, { recursive: true })
    let fpCs = path.join(fdBuild, 'fake-cv.cs')
    let fpExe = path.join(fdBuild, 'cv.exe')
    fs.writeFileSync(fpCs, csSource, 'utf8')
    let r = spawnSync(fpCsc, ['/nologo', '/target:exe', '/r:System.Web.Extensions.dll', `/out:${fpExe}`, fpCs], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
    if (r.status !== 0 || !fs.existsSync(fpExe)) {
        throw new Error(`can not compile the fake converter: status=${r.status} ${r.error ? r.error.message : ''} ${r.stdout || ''}${r.stderr || ''}`)
    }
    let bytes = fs.readFileSync(fpExe)
    let sha256 = crypto.createHash('sha256').update(bytes).digest('hex')

    let manifest = JSON.parse(fs.readFileSync('bin/manifest.json', 'utf8'))
    manifest.files[0].sha256 = sha256
    manifest.files[0].size = bytes.length

    let fdPkg = path.join(fdRoot, 'pkg')
    fs.mkdirSync(path.join(fdPkg, 'src'), { recursive: true })
    fs.mkdirSync(path.join(fdPkg, 'bin'), { recursive: true })
    for (let fn of fs.readdirSync('src').filter((v) => v.endsWith('.mjs'))) {
        fs.copyFileSync(path.join('src', fn), path.join(fdPkg, 'src', fn))
    }
    fs.writeFileSync(path.join(fdPkg, 'bin', 'manifest.json'), JSON.stringify(manifest, null, 2), 'utf8')
    fs.copyFileSync('package.json', path.join(fdPkg, 'package.json'))

    let fdMirror = path.join(fdRoot, 'mirror')
    fs.mkdirSync(path.join(fdMirror, manifest.pkg, sha256), { recursive: true })
    fs.copyFileSync(fpExe, path.join(fdMirror, manifest.pkg, sha256, manifest.files[0].name))

    let fpLog = path.join(fdRoot, 'runs.log')
    return {
        fpModule: path.join(fdPkg, 'src', 'WDocx2pdf.mjs'),
        env: { W_BIN_MIRROR: fdMirror, W_BIN_CACHE: path.join(fdRoot, 'cache'), W_BIN_OFFLINE: '1' },
        runs: () => {
            if (!fs.existsSync(fpLog)) {
                return []
            }
            return fs.readFileSync(fpLog, 'utf8').split('\n').filter((v) => v !== '').map((v) => JSON.parse(v))
        },
        reset: () => {
            fs.rmSync(fpLog, { force: true })
        },
    }
}


export { buildFakeCvPkg }
