import fs from 'fs'
import path from 'path'
import { spawnSync } from 'child_process'


//替身轉檔器(測試用): 以Windows內建之.NET Framework C#編譯器產生一支soffice.exe替身, 供LibreOffice模式(opt.fpExeLibreOffice)於不裝LibreOffice、不跑Word之下,
//走完整之真實流程(實際起行程、實際產生輸出檔, 之後之寫出至fpOut為本套件之真實程式)
//  行為: 於--outdir產生`<最末引數之檔名>.pdf`, 內容為`%PDF-1.4 FAKE\n`加輸入檔之內容加`\n%%EOF`; 每次執行於exe旁之runs.log附加一行
//  輸入檔內容以`DENY-READ`起首者, 產生輸出後對輸出檔加上拒絕目前使用者讀取之ACL, 使之後之複製失敗(來源讀不到, 但仍可stat與刪除)
let csSource = `
using System;
using System.IO;
using System.Text;
using System.Security.AccessControl;
using System.Security.Principal;

class FakeSoffice {
    static int Main(string[] args) {
        string exeDir = AppDomain.CurrentDomain.BaseDirectory;
        File.AppendAllText(Path.Combine(exeDir, "runs.log"), "run\\n");
        string outdir = null;
        for (int i = 0; i < args.Length - 1; i++) {
            if (args[i] == "--outdir") { outdir = args[i + 1]; }
        }
        if (outdir == null || args.Length == 0) { return 2; }
        string input = args[args.Length - 1];
        string text = File.ReadAllText(input);
        string output = Path.Combine(outdir, Path.GetFileNameWithoutExtension(input) + ".pdf");
        File.WriteAllText(output, "%PDF-1.4 FAKE\\n" + text + "\\n%%EOF", new UTF8Encoding(false));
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


//buildFakeSoffice, 於fd內編出替身exe, 回傳{ fpExe, runs(), reset() }; 編不出即拋錯(測試失敗, 不略過)
function buildFakeSoffice(fd) {
    fs.mkdirSync(fd, { recursive: true })
    let fpCs = path.join(fd, 'fake-soffice.cs')
    let fpExe = path.join(fd, 'soffice.exe')
    let fpLog = path.join(fd, 'runs.log')
    fs.writeFileSync(fpCs, csSource, 'utf8')
    let r = spawnSync(fpCsc, ['/nologo', '/target:exe', `/out:${fpExe}`, fpCs], { windowsHide: true, encoding: 'utf8', timeout: 60000 })
    if (r.status !== 0 || !fs.existsSync(fpExe)) {
        throw new Error(`can not compile the fake soffice: status=${r.status} ${r.error ? r.error.message : ''} ${r.stdout || ''}${r.stderr || ''}`)
    }
    return {
        fpExe,
        runs: () => {
            return fs.existsSync(fpLog) ? fs.readFileSync(fpLog, 'utf8').split('\n').filter((v) => v === 'run').length : 0
        },
        reset: () => {
            fs.rmSync(fpLog, { force: true })
        },
    }
}


export { buildFakeSoffice }
