from win32com import client as wc
import sys
from wordGuard import WordGuard, note, saveDocAs


def getErrorState():
    #目前例外之結果文字, 為單行; 只取文字而不留例外物件: 其回溯參照各層區域變數內之COM物件, 會使其延後釋放
    e = sys.exc_info()[1]
    return 'error: ' + ' '.join(str(e).splitlines()).replace('\t', ' ')


def j2o(v):
    #json轉物件
    import json
    return json.loads(v)


def o2j(v):
    #物件轉json
    import json
    return json.dumps(v, ensure_ascii=False)


def str2b64(v):
    #字串轉base64字串
    import base64
    v=base64.b64encode(v.encode('utf-8'))
    return str(v,'utf-8')


def b642str(v):
    #base64字串轉字串
    import base64
    return base64.b64decode(v).decode('utf-8')


def readText(fn):
    #讀取檔案fn內文字
    import codecs
    with codecs.open(fn,'r',encoding='utf8') as f:
        return f.read()


def writeText(fn,str):
    #寫出文字str至檔案fn
    import codecs
    with codecs.open(fn,'w',encoding='utf8') as f:
        f.write(str)


def resolvePaths(fpIn, fpOut):
    #解析輸入輸出路徑, 規則同第三方docx2pdf 0.1.8之單檔模式(本轉檔器不再依賴該套件):
    #  輸入須為.docx檔; 輸出為資料夾時存為<輸入檔名>.pdf, 否則須為.pdf; 輸出為空時存於輸入檔旁
    #  不含該套件之資料夾批次轉檔(本套件呼叫端恆給單一檔案)
    from pathlib import Path

    pIn = Path(fpIn).resolve()
    if pIn.is_dir():
        raise ValueError('fpIn is a folder, only a single docx file is supported')
    assert str(pIn).endswith('.docx')

    if fpOut:
        pOut = Path(fpOut).resolve()
        if pOut.is_dir():
            pOut = pOut / (str(pIn.stem) + '.pdf')
        else:
            assert str(pOut).endswith('.pdf')
    else:
        pOut = pIn.parent / (str(pIn.stem) + '.pdf')

    return str(pIn), str(pOut)


#Word另存失敗之暫時性衝突: Word經IDispatch回報之excepinfo之scode為0x800A1424(-2146823132, Word錯誤5156, 「Word 無法儲存或建立此檔案」)與0x800A1554(-2146822828, Word錯誤5460, 「發生檔案錯誤」)
#why: 兩個Word實例同時另存至同一資料夾時, 其一可能於十餘毫秒內失敗, 稍候重存即成功(實測自另存為docx之轉檔器, 規則R-WORD-15); 本轉檔器匯出pdf之實測見sgud/rule/rulebook_word.md之R-WORD-15
SCODE_SAVE_CONFLICTS = (-2146823132, -2146822828)

#重試次數(不含首次)與基準間隔(毫秒)
SAVE_RETRY_COUNT_DEFAULT = 5
SAVE_RETRY_INTERVAL_DEFAULT = 300


def isSaveConflict(e):
    #是否為另存之暫時性衝突(僅上列二碼, 其餘錯誤如路徑無效, 檔案使用中皆不重試)
    try:
        return e.excepinfo is not None and e.excepinfo[5] in SCODE_SAVE_CONFLICTS
    except:
        return False


def saveAs2WithRetry(doc, fpOut, fmt, retryCount, retryInterval, sleep=None, rand=None):
    #SaveAs2, 遇暫時性衝突(isSaveConflict)時有界重試: 最多重試retryCount次, 每次等待retryInterval毫秒乘以[1,2)之隨機倍率(避免多個失敗者同刻再撞);
    #  重試用盡或非暫時性錯誤即拋出原例外(fail-closed: 不回成功); 回傳實際重試次數. sleep, rand為注入點, 供測試以假時鐘與固定亂數驗證
    import time
    import random
    import pythoncom

    if sleep is None:
        sleep = time.sleep
    if rand is None:
        rand = random.random

    k = 0
    while True:
        try:
            saveDocAs(doc, fpOut, fmt)
            return k
        except pythoncom.com_error as e:
            if k >= retryCount or not isSaveConflict(e):
                raise
            k += 1
            ms = retryInterval * (1 + rand())
            print(f'save retry {k}/{retryCount} after {int(ms)} ms since SaveAs2 failed with {e.excepinfo[5]}', file=sys.stderr)
            sleep(ms / 1000)


def countOtherDocs(app, docsLeft):
    #實例內非本行程之文件數, 含受保護檢視之視窗(其不在Documents內); docsLeft為本行程關閉失敗而仍開著者, 以COM物件身分比對(不以路徑: 他人可能重開同一路徑)
    #回傳(數量, 狀態): 狀態'ok'為已判定, 'gone'為實例已不存在(如已被他人Quit), 'unknown'為無法判定(忙碌或讀取失敗)
    import time
    import pythoncom

    #實例已不存在之錯誤: RPC_S_SERVER_UNAVAILABLE, RPC_S_CALL_FAILED, RPC_E_DISCONNECTED
    hrsGone = (-2147023174, -2147023170, -2147417848)

    for i in range(10):
        try:
            try:
                n = app.ProtectedViewWindows.Count
            except AttributeError:
                n = 0 #無此集合之Word版本
            for d in app.Documents:
                if not any(d == o for o in docsLeft):
                    n += 1
            return n, 'ok'
        except pythoncom.com_error as e:
            if getattr(e, 'hresult', None) in hrsGone:
                return 0, 'gone'
        except:
            pass
        time.sleep(0.5) #他人呼叫中(忙碌)等暫時失敗, 稍候重試
    return None, 'unknown'


def closeOwnWord(app, docs, guard):
    #關閉本行程開啟之文件, 再結束本行程所開之Word實例; 實例內另有他人之文件時不結束, 無法盤點時不Quit
    #why: DispatchEx所開之實例仍登錄於ROT, 他行程以Dispatch(先GetActiveObject)可連上並於其中開文件(實測), 此時Quit會關掉對方之文件且不儲存;
    #  連上者(舊寫法)用畢自會Quit, 故保留實例; 盤點與Quit之間他人仍可連入, 此窗口無法消除

    #Close, 關閉失敗者仍屬本行程
    WdDoNotSaveChanges = 0 #wdDoNotSaveChanges
    docsLeft = []
    docsRaised = guard.getRaisedDocs(app) #開檔拋錯而其實已開啟之文件, 亦屬本行程; 讀不到者為None
    for doc in reversed(docs + (docsRaised or [])):
        try:
            doc.Close(WdDoNotSaveChanges)
        except:
            docsLeft.append(doc)

    #nOther
    nOther, st = countOtherDocs(app, docsLeft)
    if st == 'ok' and docsRaised is None:
        st = 'unknown' #所得之數可能含本行程者, 改以視窗判定
    if st == 'ok' and nOther > 0:
        note(f'Word instance is kept since {nOther} document(s) opened by another client')
        return

    #Quit
    WdSaveOptions = 0 #wdDoNotSaveChanges=0(不儲存擱置中變更) #https://learn.microsoft.com/zh-tw/office/vba/api/word.wdsaveoptions
    isQuit = st == 'gone'
    if st == 'ok':
        try:
            app.Quit(WdSaveOptions)
            isQuit = True
        except:
            pass

    #recover, 未能正常完成者由看守確認Word已結束, 不會自行結束者結束之
    if st != 'ok' or not isQuit or len(docsLeft) > 0:
        guard.recover(isQuit)


def docxToPdfCore(app, docs, fpIn, fpOut, guard):

    #openDoc, 以唯讀開啟: 本轉檔器只另存為pdf, 不存回輸入檔; 開啟之文件推入docs, 供docxToPdf以closeOwnWord關閉
    #  輸出為.pdf而輸入為.docx, 兩者不可能同路徑(resolvePaths已驗副檔名), 故無須如其他轉檔器之「輸出即輸入須可寫」例外
    doc = guard.openDoc(app, fpIn, True)
    docs.append(doc)

    #SaveAs2
    WdFormatPDF = 17 #wdFormatPDF=17 #https://learn.microsoft.com/zh-tw/office/vba/api/word.wdsaveformat
    guard.willSave(fpOut)
    saveAs2WithRetry(doc, fpOut, WdFormatPDF, SAVE_RETRY_COUNT_DEFAULT, SAVE_RETRY_INTERVAL_DEFAULT)


def docxToPdf(fpIn, fpOut, guard):
    #docx轉pdf並結束本行程所開之Word, 不拋錯, 回傳結果文字(success或error: ...); fpIn與fpOut須已由resolvePaths解析

    app = None

    #docs, 本行程開啟之文件, 由docxToPdfCore推入
    docs = []

    try:

        #DispatchEx, 每次另開獨立之Word實例(CoCreateInstanceEx, 實測已有其他Word時亦另起WINWORD)
        #why: 第三方docx2pdf用Dispatch, 其會先以GetActiveObject連上已在執行之Word(他行程之轉檔或使用者開啟者), 轉完Quit即關掉對方之文件, 兩邊同時轉檔則互相失敗
        app = wc.DispatchEx('Word.Application')

        #attach, 隱藏, 不詢問, 停用巨集, 並認定其行程
        guard.attach(app)

        docxToPdfCore(app, docs, fpIn, fpOut, guard)

        state = 'success'

    except:
        state = getErrorState()

    #conclude, 結果已定
    guard.conclude(state)

    #任一步驟例外時亦須關閉已開啟之文件並結束本行程所開之Word, 否則殘留之WINWORD會使後續轉檔受影響
    if app is not None:
        closeOwnWord(app, docs, guard)

    #finish, 已到時者停在此處, 由監看輸出逾時訊息並結束
    guard.finish()

    return state


def core(b64, guard=None):
    #解析輸入並轉檔, 不拋錯, 回傳結果文字

    if guard is None:
        guard = WordGuard()

    try:

        #b642str
        s=b642str(b64)

        #j2o
        o=j2o(s)

        #params
        fpIn, fpOut = resolvePaths(o['fpIn'], o['fpOut'])

        #timeLimit, 時限毫秒, 自本行程開始起算; 大於0且至多2147483647之數才採用, 其餘(含省略, 0)為不限時
        guard.begin(o.get('timeLimit'), [fpIn, fpOut])

    except:
        return getErrorState()

    #docxToPdf
    return docxToPdf(fpIn, fpOut, guard)


def run():

    #stdout與stderr改為utf-8: Python寫pipe時預設用系統ANSI字碼頁(中文Windows為cp950), 呼叫端須猜編碼才能讀, 且訊息含cp950無法編碼之字元時print會拋UnicodeEncodeError;
    #PyInstaller打包後不吃PYTHONIOENCODING與PYTHONUTF8, 只能於此設定
    for f in (sys.stdout, sys.stderr):
        try:
            f.reconfigure(encoding='utf-8', errors='backslashreplace')
        except:
            pass

    #guard, 時限自此起算
    guard = WordGuard()

    #由外部程序呼叫
    argv=sys.argv
    if len(argv)==2:
        state=core(argv[1], guard)
    else:
        state='error: invalid length of argv'

    #釋放全部COM物件之參照(含因循環參照而未即時釋放者)
    import gc
    gc.collect()

    #exit, 印結果並結束; 失敗時離開碼為1, 使呼叫端(如wsemi之execProcess)能直接以離開碼判定成敗, 不必解析輸出
    guard.exit(state)


if __name__ == '__main__':
    #正式版(PyInstaller打包後主程式之__name__亦為__main__); 以模組匯入時(測試以python載入本檔驗證saveAs2WithRetry等函數)不執行

    #run
    run()


if False:
    #產生測試輸入b64

    #inp
    inp={
        'fpIn':'ztmp.docx',
        'fpOut':'ztmp.pdf',
        'opt': {},
    }
    # print(o2j(inp))

    #str2b64
    b64=str2b64(o2j(inp))
    print(b64)

    #core
    state=core(b64)

    print(state)

