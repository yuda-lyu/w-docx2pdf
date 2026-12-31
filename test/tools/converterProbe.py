#測試輔助(可自行以 python -I -B 執行): 載入srcPython/cv.py(以模組載入, 不執行run), 以假Word物件驗證另存重試, 轉檔流程與結果之輸出
#  用法: python -I -B converterProbe.py <cv.py之絕對路徑> <工作夾之絕對路徑>
#        python -I -B converterProbe.py <cv.py之絕對路徑> --run <情境> <引數>  (照轉檔器之入口執行, 輸出與離開碼即轉檔器者)
#  前提: 已安裝pywin32(建置轉檔器之相依); 不啟動Word
#  輸出: 一行JSON, 各鍵為檢查項, 值為觀察結果(由unit-cv.test.mjs逐項斷言)
import base64
import contextlib
import importlib.util
import io
import json
import os
import sys
import threading
import time
from unittest.mock import MagicMock

import pythoncom

SCODE_CONFLICT = -2146823132 #Word「無法儲存或建立此檔案」
SCODE_CONFLICT2 = -2146822828 #Word「發生檔案錯誤」(同一情境之另一碼)
SCODE_IN_USE = -2146822935 #Word「檔案正被另一處理程序使用」(占用輸出檔時之回報, 非暫時性衝突之碼)

sys.path.insert(0, os.path.dirname(sys.argv[1])) #轉檔器匯入同夾之wordGuard.py, 而python -I不含該夾
spec = importlib.util.spec_from_file_location('cvUnderTest', sys.argv[1])
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
m.WordGuard._identify = lambda self, app: None #假Word沒有視窗與行程, 不認定


def comErr(scode, msg='cannot save'):
    return pythoncom.com_error(-2147352567, '發生例外狀況。', (0, 'Microsoft Word', msg, 'wdmain11.chm', 0, scode), None)


def makeApp(doc):
    app = MagicMock()
    app.ProtectedViewWindows.Count = 0
    app.Documents.Open.return_value = doc
    return app


#----- --run: 照轉檔器之入口執行 -----


def dispatchHang(name):
    #開檔不返回之Word
    app = makeApp(MagicMock())
    app.Documents.Open.side_effect = lambda *args: time.sleep(60)
    return app


def dispatchError(name):
    print('說明 𠮷 😀', file=sys.stderr)
    raise ValueError('原因 𠮷 😀 ' + chr(0xD800) + '\r\n第二行\t末')


def setClosing(flags):
    #收尾之情境, 回傳DispatchEx之替身: Word之行程以停住之python子行程代表, 其映像名與視窗清單以替身提供, 其餘(行程之認定, 結束)皆為真
    #  flags: convert-fails 另存時拋錯; close-raises, close-hangs(所開之文件), quit-raises, quit-hangs; release-hangs 釋放COM物件時停住; quit-ignored Quit未拋錯而Word不結束(其餘於0.3秒後結束);
    #    other-doc COM盤點時有他人之文件; other-window 只有視窗清單看得到他人之文件; busy 盤點時一律拋錯; gone 盤點時實例已失聯而行程仍在; gone-exits 同gone而行程於0.3秒後自行結束; unidentified 行程未認定
    #    open-raises, open-none 開輸入檔時拋錯, 回傳空值, 加opened者該檔其實已開啟(此時close-raises指該檔); before 開檔前他人已開同一輸入檔; list-hangs 列舉文件時停住; busy-first 只有前10次列舉拋錯
    #  stderr另印quit(呼叫了Quit)與結束前Word之有無(word alive, word gone)
    import subprocess
    wg = sys.modules['wordGuard']
    W = m.WordGuard
    word = []

    def dispatch(name):
        word.append(subprocess.Popen([sys.executable, '-I', '-c', 'import time; print("READY", flush=True); time.sleep(60)', '/Automation'], stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW))
        word[0].stdout.readline() #行程剛起之數毫秒內查不到其命令列(實測約2%), 而真Word之DispatchEx返回時早已開始執行
        return app

    def identify(self, app):
        self.version = 'converterProbe' #登錄內無此版本, 讀取為空
        self.pid = word[0].pid
        self.handle = wg.kernel32.OpenProcess(wg.PROCESS_TERMINATE | wg.PROCESS_QUERY_LIMITED_INFORMATION | wg.SYNCHRONIZE, False, self.pid)

    def fail(kind, scode, msg):
        if kind + '-raises' in flags:
            raise comErr(scode, msg)
        if kind + '-hangs' in flags:
            threading.Event().wait(30)

    def quitWord(*args):
        wg.note('quit')
        fail('quit', -2146822286, '尚有開啟的對話方塊')
        if 'quit-ignored' not in flags:
            threading.Timer(0.3, word[0].kill).start()

    doc = MagicMock()
    doc.ActiveWindow.Hwnd = 1
    doc.Close.side_effect = lambda *args: (fail('close', -2146819189, '無效指令'), opened.remove(doc))
    if 'convert-fails' in flags:
        doc.SaveAs2.side_effect = comErr(-2146819189, '無效指令')

    #opened為本行程所開而尚未關閉之文件; other為他人之文件(before者為開檔前已開之同一輸入檔); wins為各視窗, 沒有文件時之視窗由第一份文件沿用
    opened = []
    other = MagicMock()
    other.FullName = 'in.docx' if 'before' in flags else 'letter.docx'
    other.ActiveWindow.Hwnd = 8
    other.Close.side_effect = lambda *args: wg.note('other closed')
    wins = [{'hwnd': 1, 'pid': 0, 'title': 'Word'}]
    if 'before' in flags or 'other-window' in flags:
        wins.append({'hwnd': 8, 'pid': 0, 'title': other.FullName + ' - Word'})

    def show(d, fp):
        #文件出現於實例內
        d.FullName = fp
        wins[:] = [w for w in wins if w['hwnd'] != d.ActiveWindow.Hwnd] + [{'hwnd': d.ActiveWindow.Hwnd, 'pid': 0, 'title': os.path.basename(fp) + ' - Word'}]
        opened.append(d)
        return d

    class Docs:
        #Documents: 列舉為本行程所開而尚未關閉者與他人之文件
        n = 0

        def Open(self, fp, *args):
            isFailed = 'open-raises' in flags or 'open-none' in flags
            if 'before' in flags and not isFailed:
                wg.note('other reopened') #Word會改動他人已開之文件並回傳它
                return other
            if not isFailed or 'opened' in flags:
                show(doc, fp)
            if 'open-raises' in flags:
                raise comErr(-2146822286, 'Word 無法開始事件。')
            return None if 'open-none' in flags else doc

        def __iter__(self):
            self.n += 1
            if 'list-hangs' in flags:
                threading.Event().wait(30)
            if 'gone-exits' in flags:
                threading.Timer(0.3, word[0].kill).start()
            if 'gone' in flags or 'gone-exits' in flags:
                raise pythoncom.com_error(-2147023174, 'x', None, None)
            if 'busy' in flags or ('busy-first' in flags and self.n <= 10):
                raise pythoncom.com_error(-2147418111, 'x', None, None)
            return iter(opened + ([other] if 'other-doc' in flags or 'before' in flags else []))

    if 'release-hangs' in flags:
        import gc
        gc.collect = lambda: threading.Event().wait(30)
    exitReal = W.exit

    def exitAndTell(self, state):
        wg.note('word ' + ('alive' if word[0].poll() is None else 'gone'))
        word[0].kill()
        exitReal(self, state)

    app = makeApp(doc)
    app.Documents = Docs()
    app.Quit.side_effect = quitWord
    if 'unidentified' not in flags:
        W._identify = identify
    W.exit = exitAndTell
    wg.getProcessImage = lambda handle: 'WINWORD.EXE'
    wg.listWordWindows = lambda pid=None: [dict(w) for w in wins]
    time.sleep = lambda sec: None #盤點之重試不等待; 監看不用time.sleep
    if 'quit-ignored' in flags or 'gone' in flags: #等待之秒數須為整數
        wg.QUIT_GRACE = 1
    if any(v.endswith('-hangs') for v in flags):
        wg.CLOSE_LIMIT = 0.5
    return dispatch


if sys.argv[2] == '--run':
    kind, _, flags = sys.argv[3].partition(':')
    m.wc.DispatchEx = setClosing(flags.split(',')) if kind == 'closing' else {'ok': lambda name: makeApp(MagicMock()), 'hang': dispatchHang, 'error': dispatchError}[kind]
    sys.argv = [sys.argv[1]] + sys.argv[4:]
    m.run()


#----- 以下於同一行程內逐項檢查 -----


sys.modules['wordGuard'].EXIT_GRACE = float('inf') #本檔於同一行程內多次呼叫core, 各次之監看不得代為結束行程
fdW = sys.argv[2]
os.makedirs(os.path.join(fdW, 'folder.docx'), exist_ok=True)
os.makedirs(os.path.join(fdW, 'out'), exist_ok=True)
res = {}


def makeDoc(errs, always):
    #假文件: SaveAs2依序拋出errs中之例外, 其後(或errs耗盡)成功; always為True時永遠拋errs[-1]; st['calls']為SaveAs2之呼叫次數
    doc = MagicMock()
    st = {'errs': list(errs), 'calls': 0}

    def saveAs2(*args):
        st['calls'] += 1
        if always:
            raise st['errs'][-1]
        if len(st['errs']) > 0:
            raise st['errs'].pop(0)

    doc.SaveAs2.side_effect = saveAs2
    return doc, st


def runRetry(errs, always, retryCount, retryInterval, rand=lambda: 0.25):
    #直接呼叫saveAs2WithRetry, 回傳{ ret, raised, calls, sleeps }
    doc, st = makeDoc(errs, always)
    sleeps = []
    r = {'ret': None, 'raised': None}
    with contextlib.redirect_stderr(io.StringIO()):
        try:
            r['ret'] = m.saveAs2WithRetry(doc, 'x.pdf', 17, retryCount, retryInterval, sleep=lambda s: sleeps.append(round(s, 6)), rand=rand)
        except BaseException as e:
            info = getattr(e, 'excepinfo', None)
            r['raised'] = type(e).__name__ + ':' + (str(info[5]) if info is not None else str(e))
    r['calls'] = st['calls']
    r['sleeps'] = sleeps
    return r


C = lambda: comErr(SCODE_CONFLICT)
C2 = lambda: comErr(SCODE_CONFLICT2)
res['r_first_ok'] = runRetry([], False, 5, 300)
res['r_two_then_ok'] = runRetry([C(), C()], False, 5, 300)
res['r_second_code'] = runRetry([C2(), C()], False, 5, 300) #兩碼皆重試, 次數合計
res['r_second_exhausted'] = runRetry([C2()], True, 2, 300)
res['r_exhausted'] = runRetry([C()], True, 3, 300, rand=lambda: 0.5)
res['r_other_code'] = runRetry([comErr(SCODE_IN_USE)], True, 5, 300)
res['r_no_excepinfo'] = runRetry([pythoncom.com_error(-2147023170, 'x', None, None)], True, 5, 300)
res['r_not_com_error'] = runRetry([ValueError('boom')], True, 5, 300)
res['r_count0'] = runRetry([C()], True, 0, 300)
res['r_rand_lo'] = runRetry([C()], False, 5, 300, rand=lambda: 0.0)
res['r_rand_hi'] = runRetry([C()], False, 5, 300, rand=lambda: 0.999999)
res['r_conflict_then_other'] = runRetry([C(), comErr(SCODE_IN_USE)], False, 5, 300)


#----- 完整流程(core, 輸入為b64之json, 與轉檔器之命令列相同) -----


def runCore(inp, errs=(), always=False, openErr=None, dispatchErr=None, raw=None):
    #回傳{ state, order, open, save, begin, stdout, stderr, sleeps, ... }; order為看守與Word各步驟之次序
    order = []
    doc, st = makeDoc(errs, always)
    app = makeApp(doc)
    saveAs2 = doc.SaveAs2.side_effect
    begun = []

    def log(name, f=None):
        def g(*args, **kwargs):
            order.append(name)
            return f(*args, **kwargs) if f is not None else None
        return g

    def openDoc(*args):
        if openErr is not None:
            raise openErr
        return doc

    app.Documents.Open.side_effect = log('Open', openDoc)
    doc.SaveAs2.side_effect = log('SaveAs2', saveAs2)
    doc.Close.side_effect = log('Close')
    app.Quit.side_effect = log('Quit')

    def dispatch(name):
        order.append('DispatchEx')
        if dispatchErr is not None:
            raise dispatchErr
        return app

    W = m.WordGuard
    names = ('attach', 'openDoc', 'willSave', 'conclude', 'finish')
    bk = {k: getattr(W, k) for k in names}
    bkBegin, bkDispatchEx, bkSleep = W.begin, m.wc.DispatchEx, time.sleep
    sleeps = []
    for k in names:
        setattr(W, k, log(k, bk[k]))
    W.begin = lambda self, limit, fps: (order.append('begin'), begun.append([limit, fps]))
    m.wc.DispatchEx = dispatch
    time.sleep = lambda s: sleeps.append(round(s, 6))
    out = io.StringIO()
    err = io.StringIO()
    b64 = raw if raw is not None else base64.b64encode(json.dumps(inp).encode('utf-8')).decode('ascii')
    try:
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            state = m.core(b64)
    finally:
        for k in names:
            setattr(W, k, bk[k])
        W.begin, m.wc.DispatchEx, time.sleep = bkBegin, bkDispatchEx, bkSleep
    return {
        'state': state, 'order': order, 'begin': begun, 'sleeps': sleeps, 'calls': st['calls'],
        'open': [list(c.args) for c in app.Documents.Open.call_args_list],
        'save': [list(c.args) for c in doc.SaveAs2.call_args_list],
        'saveAsOld': doc.SaveAs.call_count,
        'stdout': out.getvalue(), 'stderr': err.getvalue().splitlines(),
        'attached': [app.Visible, app.DisplayAlerts, app.AutomationSecurity] if 'attach' in order else [],
    }


fpIn = os.path.join(fdW, 'in.docx')
fpOut = os.path.join(fdW, 'out.pdf')
base = {'fpIn': fpIn, 'fpOut': fpOut, 'opt': {}}
res['paths'] = [fpIn, fpOut]
res['c_ok'] = runCore({**base, 'timeLimit': 5000})
res['c_no_limit'] = runCore(base)['begin']
res['c_out_folder'] = runCore({**base, 'fpOut': os.path.join(fdW, 'out')})['save']
res['c_out_empty'] = runCore({**base, 'fpOut': ''})['save']
res['c_retry_ok'] = runCore(base, [C(), C2()])
res['c_exhausted'] = runCore(base, [C()], True)
res['c_other_code'] = runCore(base, [comErr(SCODE_IN_USE)], True)
res['c_open_error'] = runCore(base, openErr=comErr(-2146822496, '檔案似乎已毀損。'))
res['c_dispatch_error'] = runCore(base, dispatchErr=ValueError('line1\r\nline2\tx'))
res['c_empty_reason'] = runCore({**base, 'fpIn': os.path.join(fdW, 'in.txt')})
res['c_out_not_pdf'] = runCore({**base, 'fpOut': os.path.join(fdW, 'out.txt')})
res['c_in_folder'] = runCore({**base, 'fpIn': os.path.join(fdW, 'folder.docx')})
res['c_no_key'] = runCore({'fpOut': fpOut})
res['c_not_json'] = runCore(None, raw=base64.b64encode(b'x').decode('ascii'))

print(json.dumps(res)) #ASCII輸出(含\uXXXX跳脫), 不受管線字碼頁影響
