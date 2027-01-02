import os as _o; _o.chdir(_o.path.join(_o.path.dirname(_o.path.abspath(__file__)),'..'))  # thư viện nằm ở tests/node_modules
import json,os,threading,functools,http.server,base64,time
from urllib.parse import urlparse,parse_qs
from playwright.sync_api import sync_playwright
FAIL=[False]
R=['admin']; calls=[]
T={'students':[],'masses':[],'attendance':[],'audit_log':[],'grade_sheets':[],'grade_records':[],'grade_scores':[],'grade_history':[],'holidays':[],'app_settings':[]}
def b64(o): return base64.urlsafe_b64encode(json.dumps(o).encode()).decode().rstrip('=')
user={'id':'u1','aud':'authenticated','email':'admin@example.com','role':'authenticated','app_metadata':{},'user_metadata':{},'created_at':'2026-01-01T00:00:00Z'}
def api(route):
    r=route.request; u=urlparse(r.url); q={k:v[0] for k,v in parse_qs(u.query).items()}
    h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
    def out(d,s=200): route.fulfill(status=s,headers=h,content_type='application/json',body=json.dumps(d))
    if r.method=='OPTIONS': return out({})
    if '/auth/v1/token' in u.path:
        return out({'access_token':b64({'alg':'HS256'})+'.'+b64({'sub':'u1','exp':int(time.time())+3600})+'.x','token_type':'bearer','expires_in':3600,'expires_at':int(time.time())+3600,'refresh_token':'r','user':user})
    if u.path.endswith('/auth/v1/user'): return out(user)
    if '/auth/' in u.path: return out({})
    if u.path.endswith('/rpc/my_role'): return out(R[0])
    if u.path.endswith('/rpc/list_accounts'): return out([{'email':'admin@example.com','role':'admin'},{'email':'b@example.com','role':None}])
    if u.path.endswith('/rpc/fix_student_sequence'): calls.append('fixseq'); return out(None)
    if u.path.endswith('/rpc/set_role'): calls.append(r.post_data_json); return out(None)
    if u.path.endswith('/auth/v1/user'): return out(user)
    if '/rpc/' in u.path:
        n=u.path.split('/')[-1]; a=r.post_data_json or {}; calls.append((n,a))
        if n=='create_grade_sheet':
            sh={'id':len(T['grade_sheets'])+1,'school_year':a['p_year'],'class_name':a['p_class'],'locked_at':None}; T['grade_sheets'].append(sh)
            for s_ in T['students']:
                if s_['active'] and s_['class_name']==a['p_class']: T['grade_records'].append({'id':len(T['grade_records'])+1,'sheet_id':sh['id'],'student_id':s_['id'],'sbd':''})
            return out(sh['id'])
        if n=='sync_grade_sheet':
            sh=a['p_sheet']; have={x['student_id'] for x in T['grade_records'] if x['sheet_id']==sh}; k=0
            cl=[x for x in T['grade_sheets'] if x['id']==sh][0]['class_name']
            for s_ in T['students']:
                if s_['active'] and s_['class_name']==cl and s_['id'] not in have: T['grade_records'].append({'id':len(T['grade_records'])+1,'sheet_id':sh,'student_id':s_['id'],'sbd':''}); k+=1
            return out(k)
        if n=='number_grade_sheet':
            for i,rid in enumerate(a['p_ids']): [x for x in T['grade_records'] if x['id']==rid][0]['sbd']=f'{i+1:03d}'
            return out(len(a['p_ids']))
        if n=='set_grade_lock':
            sh=[x for x in T['grade_sheets'] if x['id']==a['p_sheet']][0]; sh['locked_at']='2026-12-14T00:00:00Z' if a['p_lock'] else None; return out(None)
        if n=='delete_mass':
            k=len([x for x in T['attendance'] if x['mass_id']==a['p_id']]); T['attendance'][:]=[x for x in T['attendance'] if x['mass_id']!=a['p_id']]; T['masses'][:]=[x for x in T['masses'] if x['id']!=a['p_id']]; return out({'attendance_deleted':k})
        if n=='apply_class_moves':
            for mv in a['p_moves']:
                for s_ in T['students']:
                    if s_['id'] in mv['ids']:
                        for k_ in ('class_name','active','end_date'):
                            if k_ in mv: s_[k_]=(None if mv[k_]=='' else mv[k_])
            return out(sum(len(m['ids']) for m in a['p_moves']))
        if n=='restore_core':
            return out({'students':len(a['p_students']),'masses':len(a['p_masses']),'attendance':len(a['p_attendance'])})
        if n=='set_app_setting':
            T['app_settings'][:]=[{'key':a['p_key'],'value':a['p_value']}]; return out(None)
        if n=='delete_student':
            T['students'][:]=[x for x in T['students'] if x['id']!=a['p_id']]; return out({'code':'HS%04d'%a['p_id'],'attendance_deleted':0})
        return out(None)
    t=u.path.split('/')[-1]
    f=[(k,v[3:]) for k,v in q.items() if v.startswith('eq.')]
    rows=[x for x in T[t] if all(str(x[k])==v for k,v in f)]
    for k,v in q.items():
        if v.startswith('in.('): rows=[x for x in rows if str(x[k]) in v[4:-1].split(',')]
    single='pgrst.object' in r.headers.get('accept','')
    if r.method in('GET','HEAD'):
        if t=='masses': rows=sorted(rows,key=lambda x:(x['mass_date'],x['id']),reverse=True)
        if t=='students': rows=sorted(rows,key=lambda x:x['code'])
        if t=='audit_log': rows=sorted(rows,key=lambda x:x['id'],reverse=True)
        off=int(q.get('offset',0)); lim=int(q.get('limit',10**9)); rows=rows[off:off+lim]
        return out(rows)
    if r.method=='POST':
        d=r.post_data_json
        if isinstance(d,list):
            for x in d:
                x['id']=max([y['id'] for y in T[t]]+[0])+1; x.setdefault('kind','Lễ')
                if t=='students': x.setdefault('code',f"HS{x['id']:04d}"); x.setdefault('active',True); x.setdefault('start_date','2026-12-14'); x.setdefault('end_date',None)
                T[t].append(x)
            return out(d,201)
        if t=='grade_scores':
            if FAIL[0]: return out({'message':'boom'},500)
            if any(x['record_id']==d['record_id'] and x['col']==d['col'] for x in T[t]): return out({'code':'23505','message':'dup'},409)
            T[t].append(d); return out([d],201)
        if t=='attendance':
            if any(x['mass_id']==d['mass_id'] and x['student_id']==d['student_id'] for x in T[t]): return out({'code':'23505','message':'dup'},409)
            d['scanned_at']='2026-12-11T00:00:00Z'
        else:
            d['id']=len(T[t])+1; d.setdefault('kind','Lễ')
            if t=='holidays': d.update(created_email='admin@example.com',created_at='2026-12-14T01:00:00Z')
            if t=='students': d.setdefault('code',f"HS{d['id']:04d}"); d.setdefault('active',True); d.setdefault('start_date','2026-12-14')
        T[t].append(d); return out(d if single else [d],201)
    if r.method=='PATCH':
        for x in rows: x.update(r.post_data_json)
        return out(rows[0] if single else rows)
    if r.method=='DELETE':
        for x in rows: T[t].remove(x)
        return out(rows)


s=http.server.ThreadingHTTPServer(('127.0.0.1',5503),functools.partial(http.server.SimpleHTTPRequestHandler,directory=__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)),'..','..')))
threading.Thread(target=s.serve_forever,daemon=True).start()
libs={'supabase-js':'node_modules/@supabase/supabase-js/dist/umd/supabase.js','html5-qrcode':'node_modules/html5-qrcode/html5-qrcode.min.js','qrcodejs':'node_modules/qrcodejs/qrcode.min.js','exceljs':'node_modules/exceljs/dist/exceljs.min.js'}
def seed():
    mk=lambda i,n,c,a=True,st=None,en=None:{'id':i,'code':f'HS{i:04d}','saint_name':'Giuse','full_name':n,'class_name':c,'active':a,'birth_date':None,'gender':'Nam','start_date':st,'end_date':en}
    T['students'][:]=[mk(1,'Nguyễn Văn Ân','TS1'),mk(2,'Lê Đức Bình','TS1'),mk(3,'Mới Vào','TS1',True,'2026-12-10'),mk(4,'Đã Nghỉ','TS1',False,None,'2026-12-07')]
    M=lambda i,d,t,k:{'id':i,'mass_date':d,'title':t,'kind':k,'closed_at':None}
    T['masses'][:]=[M(1,'2026-12-06','CN II MV','Lễ'),M(2,'2026-12-13','CN III MV','Lễ'),M(3,'2026-12-14','Hôm nay','Lễ')]
    T['attendance'][:]=[{'mass_id':1,'student_id':1,'scanned_at':'2026-12-06T01:00:00Z','scanned_by':'A','note':''},{'mass_id':1,'student_id':4,'scanned_at':'2026-12-06T01:00:00Z','scanned_by':'A','note':'Quên thẻ'}]
    T['audit_log'][:]=[{'id':i,'at':'2026-12-13T01:00:00Z','user_id':'u','email':'giaoxu@x','action':'INSERT','table_name':'attendance','row_id':f'1/{i}','detail':{'mass_id':1}} for i in range(1,61)]
with sync_playwright() as p:
    b=p.chromium.launch()
    ctx=b.new_context(viewport={'width':390,'height':780},accept_downloads=True)
    g=ctx.new_page(); errs=[]
    g.on('pageerror',lambda e:errs.append(str(e)))
    PR=[None]
    g.on('dialog',lambda d:d.accept(PR[0]) if PR[0] else d.accept())
    g.clock.set_fixed_time('2026-12-14T09:00:00')
    def serve(v): return lambda r: r.fulfill(path=v,content_type='application/javascript')
    for k,v in libs.items(): g.route(f'**/*{k}*/**',serve(v))
    g.route('https://cdn.sheetjs.com/**',serve('node_modules/xlsx/dist/xlsx.full.min.js'))
    g.route('**/config.js*',lambda r:r.fulfill(body='const SUPABASE_URL="https://fake.supabase.co",SUPABASE_KEY="k";const CARD_ORG="GIÁO XỨ TEST";const AI_ENABLED=true;',content_type='application/javascript'))
    g.route('https://fake.supabase.co/**',api)
    seed()
    g.goto('http://127.0.0.1:5503/index.html')
    g.fill('#email','admin@example.com'); g.fill('#password','x'); g.click('#login-form button')
    g.wait_for_selector('#app-view:not([hidden])')
    g.wait_for_timeout(600)
    FAILS=[]; REQ=[]; Q=[]; HELD=[]
    def release():
        while HELD:
            rt,h,it=HELD.pop(0); rt.fulfill(status=it['s'],headers=h,content_type='application/json',body=json.dumps(it['b']))
    def chk(n,c,x=''):
        print('PASS' if c else 'FAIL',n,'' if c else x)
        if not c: FAILS.append(n)
    def fn(route):
        r=route.request
        h={'access-control-allow-origin':'*','access-control-allow-headers':'*','access-control-allow-methods':'*'}
        if r.method=='OPTIONS': return route.fulfill(status=204,headers=h)
        REQ.append({'h':r.headers,'b':r.post_data_json})
        it=Q.pop(0) if Q else {'s':200,'b':{'reply':'Mặc định','ref':'r0'}}
        if it.get('abort'): return route.abort()
        if it.get('hold'): HELD.append((route,h,it)); return
        route.fulfill(status=it['s'],headers=h,content_type='application/json',body=json.dumps(it['b']))
    g.route('**/functions/v1/hoa-giang-ai',fn)
    vis=lambda s:g.evaluate("s=>{const e=document.querySelector(s);return !!e&&!e.hidden&&getComputedStyle(e).display!=='none'}",s)
    def ask(t):
        g.fill('#ai-input',t); g.click('#ai-send'); 
    def last_bot(): return g.evaluate("()=>{const a=[...document.querySelectorAll('#ai-log .ai-msg')];return a.length?a[a.length-1].innerText:''}")
    def wait_idle(): g.wait_for_function("()=>!document.querySelector('#ai-log .typing')",timeout=8000); g.wait_for_timeout(150)

    g.set_viewport_size({'width':1280,'height':800}); g.wait_for_timeout(300)
    chk('fab inside app-view (hidden before login)', g.evaluate("!!document.querySelector('#app-view #ai-fab')"))
    fw=g.evaluate("document.getElementById('ai-fab').getBoundingClientRect().width")
    chk('desktop AI button is in the header (not floating)', g.evaluate("!!document.querySelector('header .head-buttons #ai-fab')") and 90<fw<220, str(fw))
    chk('fab visible, panel hidden', vis('#ai-fab') and not vis('#ai-panel'))
    g.click('#ai-fab'); g.wait_for_timeout(200)
    # ===== 1) 50 câu liên tục trong CÙNG một cuộc hội thoại =====
    QS=['Tên tôi là Lan, tôi dạy lớp Rước Lễ I.']+[f'Câu {i}: Kinh Thánh, bài đọc số {i} nói gì về lòng thương xót?' for i in range(2,51)]
    errs_seen=0
    for i,qtext in enumerate(QS,1):
        Q.append({'s':200,'b':{'reply':f'Trả lời câu {i}. '+('Nội dung giải thích. '*30),'ref':f'q{i}','source':'faith'}})
        ask(qtext); wait_idle()
        if i in (11,20,30,40,50): chk(f'câu {i} được trả lời bình thường', last_bot().startswith(f'Trả lời câu {i}.') and not g.evaluate("!!document.querySelector('#ai-log .ai-msg.err')"), last_bot()[:80])
    nbot=g.evaluate("document.querySelectorAll('#ai-log .ai-msg.bot').length"); nuser=g.evaluate("document.querySelectorAll('#ai-log .ai-msg.user').length")
    chk('đủ 50 câu hỏi + 50 câu trả lời trong khung chat, không câu lỗi', nbot==50 and nuser==50 and not g.evaluate("!!document.querySelector('#ai-log .ai-msg.err')"), f'{nbot}/{nuser}')
    chk('nút Gửi vẫn dùng được sau 50 câu', g.evaluate("!document.getElementById('ai-send').disabled||document.getElementById('ai-input').value===''"))
    b50=REQ[49]['b']['messages']
    chk('yêu cầu thứ 50 mang theo toàn bộ hội thoại (99 tin), không cắt còn 12', len(b50)==99, str(len(b50)))
    chk('tin cũ gửi bản rút gọn ≤300 ký tự; 12 tin gần nhất nguyên văn', all(len(m['content'])<=300 for m in b50[:-12]) and b50[-1]['content']==QS[49] and any(len(m['content'])>300 for m in b50[-12:]))
    chk('câu hỏi đầu tiên (tên, lớp) vẫn nằm trong yêu cầu thứ 50', 'Tên tôi là Lan' in b50[0]['content'])
    # ===== 2) câu hỏi dài, nhiều đoạn =====
    LONG='\n\n'.join(f'Đoạn {k}: '+('Phân tích chuyên sâu đoạn Kinh Thánh này. '*25) for k in range(1,6))
    g.focus('#ai-input'); g.keyboard.insert_text(LONG); g.wait_for_timeout(150)
    chk(f'dán {len(LONG)} ký tự nhiều đoạn: ô nhập không cắt âm thầm', g.evaluate("document.getElementById('ai-input').value.length")==len(LONG), str(g.evaluate("document.getElementById('ai-input').value.length")))
    Q.append({'s':200,'b':{'reply':'Đã nhận đủ.','ref':'long','source':'faith'}}); g.click('#ai-send'); wait_idle()
    chk('câu dài được gửi nguyên văn lên máy chủ', REQ[-1]['b']['messages'][-1]['content']==LONG.strip() or REQ[-1]['b']['messages'][-1]['content']==LONG)
    # quá 8000 ký tự: báo rõ, không gửi
    n0=len(REQ); g.focus('#ai-input'); g.evaluate("document.getElementById('ai-input').removeAttribute('maxlength')"); g.keyboard.insert_text('a'*8001); g.click('#ai-send'); g.wait_for_timeout(300)
    chk('quá 8000 ký tự: báo "Tối đa 8000 ký tự", không gửi, không mất chữ', len(REQ)==n0 and 'Tối đa 8000' in g.evaluate("document.getElementById('ai-status').textContent") and g.evaluate("document.getElementById('ai-input').value.length")==8001)
    g.fill('#ai-input','')
    # ===== 3) lỗi 429 / 503 / mất kết nối rồi tiếp tục cuộc trò chuyện =====
    for st,code,msg in [(429,'rate_limited','Bạn đã gửi 60 câu hỏi trong 10 phút. Cuộc trò chuyện vẫn còn nguyên, hãy thử lại sau 30 giây.'),(503,'ai_quota','Máy chủ Gemini đang quá tải tạm thời. Đợi khoảng 1 phút rồi bấm Thử lại.')]:
        Q.append({'s':st,'b':{'code':code,'message':msg,'ref':'e'}}); ask('Câu sau lỗi '+str(st)); wait_idle()
        chk(f'lỗi {st}: hiện thông báo + nút Thử lại (429 cũng thử lại được)', msg in last_bot() or msg[:30] in last_bot())
        Q.append({'s':200,'b':{'reply':f'Đã tiếp tục sau lỗi {st}.','ref':'ok','source':'faith'}}); g.click('#ai-log .ai-msg.err button') if g.locator('#ai-log .ai-msg.err button').count() else None; wait_idle()
        chk(f'sau lỗi {st}: bấm Thử lại → trả lời, cuộc trò chuyện còn nguyên', last_bot().startswith('Đã tiếp tục') and REQ[-1]['b']['messages'][0]['content'].startswith('Tên tôi là Lan'), last_bot()[:60])
    Q.append({'abort':True}); ask('Câu khi mất mạng'); wait_idle()
    chk('mất kết nối: báo lỗi nhẹ nhàng', 'Mất kết nối' in last_bot())
    Q.append({'s':200,'b':{'reply':'Đã nối lại.','ref':'ok2','source':'faith'}}); g.click('#ai-log .ai-msg.err button'); wait_idle()
    chk('sau khi mất mạng: thử lại thành công, vẫn đủ lịch sử', last_bot().startswith('Đã nối lại') and len(REQ[-1]['b']['messages'])>=99)
    chk('không lỗi JS', not errs, str(errs))
    print('FAILS:',FAILS); b.close(); raise SystemExit(1 if FAILS else 0)
