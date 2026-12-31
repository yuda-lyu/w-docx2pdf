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


if sys.argv[2] == '--run':
    m.wc.DispatchEx = {'ok': lambda name: makeApp(MagicMock()), 'hang': dispatchHang, 'error': dispatchError}[sys.argv[3]]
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
