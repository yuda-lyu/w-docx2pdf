import fs from 'fs'
import path from 'path'
import { spawn, spawnSync } from 'child_process'


//替身轉檔器(測試用): 以Windows內建之.NET Framework C#編譯器產生一支soffice.exe替身, 供LibreOffice模式(opt.fpExeLibreOffice)於不裝LibreOffice、不跑Word之下,
//走完整之真實流程(實際起行程、實際產生輸出檔, 之後之寫出至fpOut為本套件之真實程式)
//  行為: 於--outdir產生`<最末引數之檔名>.pdf`, 內容為`%PDF-1.4 FAKE\n`加輸入檔之內容加`\n%%EOF`; 每次執行於exe旁寫一個args-<guid>.txt(每引數一行)
//  設定檔: 須有`-env:UserInstallation=<file URL>`, 依該網址建立資料夾並於其內寫入檔案(含一層子資料夾); 該資料夾已存在(他次正在使用)則以離開碼3結束, 沒有此引數以離開碼4結束
//  輸入檔內容以下列字樣起首者另有行為:
//    `DENY-READ`: 產生輸出後對輸出檔加上拒絕目前使用者讀取之ACL, 使之後之複製失敗(來源讀不到, 但仍可stat與刪除)
//    `SLOW`: 建立設定檔後等0.8秒才產生輸出, 供並行之案重疊執行
//    `FAIL`: 建立設定檔後以離開碼5結束, 不產生輸出
//    `NO-OUTPUT`: 建立設定檔後以離開碼0結束, 不產生輸出
//    `HANG`: 建立設定檔後另起一個子行程(同真LibreOffice之soffice.exe起soffice.bin), 兩者各於exe旁寫hang-<PID>.txt後停住20秒, 不產生輸出
//    `WAIT-HELD`: 等exe旁出現held.flag(占用者已占住輸入複本, 至多20秒)才產生輸出
//  占用者: `soffice.exe --hold <資料夾>`等該資料夾出現docx2pdf_*.docx即以不許刪除之方式開啟之並寫held.flag, 至exe旁出現release.flag(至多30秒)才放開
let csSource = `
using System;
using System.Diagnostics;
using System.IO;
using System.Text;
using System.Threading;
using System.Security.AccessControl;
using System.Security.Principal;

class FakeSoffice {
    static bool WaitFile(string fp, int ms) {
        for (int i = 0; i < ms / 10; i++) {
            if (File.Exists(fp)) { return true; }
            Thread.Sleep(10);
        }
        return File.Exists(fp);
    }
    static int Hold(string dir, string exeDir) {
        for (int i = 0; i < 2000; i++) {
            foreach (string fp in Directory.GetFiles(dir, "docx2pdf_*.docx")) {
                FileStream s = null;
                try { s = new FileStream(fp, FileMode.Open, FileAccess.Read, FileShare.ReadWrite); }
                catch (IOException) { continue; }
                using (s) {
                    File.WriteAllText(Path.Combine(exeDir, "held.flag"), "x");
                    WaitFile(Path.Combine(exeDir, "release.flag"), 30000);
                }
                return 0;
            }
            Thread.Sleep(10);
        }
        return 6;
    }
    static int Hang(string exeDir) {
        File.WriteAllText(Path.Combine(exeDir, "hang-" + Process.GetCurrentProcess().Id + ".txt"), "x");
        Thread.Sleep(20000);
        return 8;
    }
    static int Main(string[] args) {
        string exeDir = AppDomain.CurrentDomain.BaseDirectory;
        if (args.Length == 1 && args[0] == "--hang") { return Hang(exeDir); }
        if (args.Length == 2 && args[0] == "--hold") { return Hold(args[1], exeDir); }
        UTF8Encoding utf8 = new UTF8Encoding(false);
        File.WriteAllText(Path.Combine(exeDir, "args-" + Guid.NewGuid().ToString("N") + ".txt"), string.Join("\\n", args), utf8);
        string outdir = null;
        string profile = null;
        string keyProfile = "-env:UserInstallation=";
        for (int i = 0; i < args.Length; i++) {
            if (args[i] == "--outdir" && i < args.Length - 1) { outdir = args[i + 1]; }
            if (args[i].StartsWith(keyProfile)) { profile = new Uri(args[i].Substring(keyProfile.Length)).LocalPath; }
        }
        if (outdir == null) { return 2; }
        if (profile == null) { return 4; }
        if (Directory.Exists(profile)) { return 3; }
        Directory.CreateDirectory(Path.Combine(profile, "user"));
        File.WriteAllText(Path.Combine(profile, "user", "registrymodifications.xcu"), "x", utf8);
        string input = args[args.Length - 1];
        string text = File.ReadAllText(input);
        if (text.StartsWith("SLOW")) { Thread.Sleep(800); }
        if (text.StartsWith("FAIL")) { return 5; }
        if (text.StartsWith("NO-OUTPUT")) { return 0; }
        if (text.StartsWith("HANG")) {
            ProcessStartInfo psi = new ProcessStartInfo(Process.GetCurrentProcess().MainModule.FileName, "--hang");
            psi.UseShellExecute = false;
            Process.Start(psi);
            return Hang(exeDir);
        }
        if (text.StartsWith("WAIT-HELD") && !WaitFile(Path.Combine(exeDir, "held.flag"), 20000)) { return 7; }
        string output = Path.Combine(outdir, Path.GetFileNameWithoutExtension(input) + ".pdf");
        File.WriteAllText(output, "%PDF-1.4 FAKE\\n" + text + "\\n%%EOF", utf8);
        if (text.StartsWith("DENY-READ")) {
            FileSecurity sec = File.GetAccessControl(output);
            sec.AddAccessRule(new FileSystemAccessRule(WindowsIdentity.GetCurrent().User, FileSystemRights.ReadData, AccessControlType.Deny));
            File.SetAccessControl(output, sec);
        }
        return 0;
    }
}
`


let fpCsc = path.join(process.env.windir || 'C:\\Windows', 'Microsoft.NET', 'Framework64', 'v4.0.30319', 'csc.exe')


//buildFakeSoffice, 於fd內編出替身exe, 回傳{ fpExe, runs(), args(), hangPids(), reset(), startHolder(資料夾) }; 編不出即拋錯(測試失敗, 不略過)
//  runs為執行次數; args為各次執行之引數陣列(次序不定); hangPids為HANG所起各行程之PID; reset清除執行紀錄與占用者之旗標; startHolder起占用者, 回傳{ release() }, release令其放開並等它結束, 回傳離開碼(0為曾占住)
function buildFakeSoffice(fd) {
    fs.mkdirSync(fd, { recursive: true })
    let fpCs = path.join(fd, 'fake-soffice.cs')
    let fpExe = path.join(fd, 'soffice.exe')
    let flags = ['held.flag', 'release.flag'].map((v) => path.join(fd, v))
    let hangFiles = () => fs.readdirSync(fd).filter((v) => /^hang-\d+\.txt$/.test(v))
    let argFiles = () => fs.readdirSync(fd).filter((v) => /^args-\w+\.txt$/.test(v)).map((v) => path.join(fd, v))
    fs.writeFileSync(fpCs, csSource, 'utf8')
    let r = spawnSync(fpCsc, ['/nologo', '/target:exe', `/out:${fpExe}`, fpCs], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
    if (r.status !== 0 || !fs.existsSync(fpExe)) {
        throw new Error(`can not compile the fake soffice: status=${r.status} ${r.error ? r.error.message : ''} ${r.stdout || ''}${r.stderr || ''}`)
    }
    return {
        fpExe,
        runs: () => {
            return argFiles().length
        },
        args: () => {
            return argFiles().map((fp) => fs.readFileSync(fp, 'utf8').split('\n'))
        },
        hangPids: () => {
            return hangFiles().map((v) => Number(v.replace(/\D/g, '')))
        },
        reset: () => {
            [...argFiles(), ...hangFiles().map((v) => path.join(fd, v)), ...flags].forEach((fp) => fs.rmSync(fp, { force: true }))
        },
        startHolder: (fdWatch) => {
            let p = spawn(fpExe, ['--hold', fdWatch], { windowsHide: true, stdio: 'ignore' })
            let pmExit = new Promise((resolve) => {
                p.on('exit', (code) => resolve(code))
                p.on('error', () => resolve(null))
            })
            return {
                release: () => {
                    fs.writeFileSync(flags[1], 'x')
                    return pmExit
                },
            }
        },
    }
}


export { buildFakeSoffice }
