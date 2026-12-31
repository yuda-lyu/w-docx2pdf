#測試輔助(可自行以 python -I -B 執行): 真Word匯出pdf進行中始令時限到, 驗證轉檔器之回收與清理
#  用法: python -I -B saveTimeoutProbe.py <cv.py之絕對路徑> <來源docx之絕對路徑> <輸出pdf之絕對路徑>
#  前提: 已安裝pywin32與Word 2016以後; 須在Word測試閘內執行
#  作法: 載入轉檔器之程式並照其入口執行, 只於另存之呼叫前後加料: 先把文件加長(約120萬字, 匯出歷時數秒), 匯出之呼叫開始1秒後而仍未返回者, 把時限設為此刻
#    輸出檔於完成時才出現, 期間輸出夾內有Word使用中之暫存檔(mso加16進位之.tmp, 約於開始後0.3秒出現, 實測); 以呼叫未返回認定進行中
#  輸出: 同轉檔器(stdout為結果, 離開碼1); 於匯出進行中令其到時者, stderr另印一行「expired while saving: <當下輸出夾內使用中之檔名>」
import base64
import importlib.util
import json
import os
import sys
import threading
import time

fpPy, fpIn, fpOut = sys.argv[1:4]
sys.path.insert(0, os.path.dirname(fpPy)) #轉檔器匯入同夾之wordGuard.py, 而python -I不含該夾
spec = importlib.util.spec_from_file_location('cvUnderTest', fpPy)
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
wg = sys.modules['wordGuard']

guard = wg.WordGuard()
saveDocAs = wg.saveDocAs
returned = threading.Event()


def expireWhenSaving():
    if not returned.wait(1):
        fd = os.path.dirname(os.path.abspath(fpOut))
        fns = [fn for fn in sorted(os.listdir(fd)) if wg.getOpenError(os.path.join(fd, fn)) == wg.ERROR_SHARING_VIOLATION]
        wg.note('expired while saving: ' + ' '.join(fns))
        guard.timeLimit = int((time.monotonic() - guard.t0) * 1000)


def save(doc, fp, fmt):
    doc.Content.InsertAfter(('x' * 99 + ' ') * 12000)
    threading.Thread(target=expireWhenSaving, daemon=True).start()
    saveDocAs(doc, fp, fmt)
    returned.set()


m.saveDocAs = save
inp = {'fpIn': fpIn, 'fpOut': fpOut, 'opt': {}}
state = m.core(base64.b64encode(json.dumps(inp).encode('utf-8')).decode('ascii'), guard)
guard.exit(state)
