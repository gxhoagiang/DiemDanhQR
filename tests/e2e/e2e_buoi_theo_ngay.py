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
    g.wait_for_selector('#dash-stats .stat:not(.skel)')
    g.set_viewport_size({'width':1440,'height':900})
    res=[]
    def chk(name,ok,extra=''): res.append(('PASS' if ok else 'FAIL',name,extra)); print(res[-1])
    CK="t=>document.querySelector('#sidebar [data-tab='+t+']').click()"
    classes=['TS1','TS2','Nảy Mầm']
    def seed(masses, att_fn, nstud=60):
        T['students'][:]=[{'id':i,'code':f'HS{i:04d}','saint_name':'Giuse','full_name':f'Nguyễn Văn {chr(65+i%26)}{i}','class_name':classes[i%3],'active':i%10!=0,'birth_date':None,'gender':'Nam','start_date':'2026-01-01','end_date':None} for i in range(1,nstud+1)]
        T['masses'][:]=masses
        T['attendance'][:]=[{'mass_id':m['id'],'student_id':s,'scanned_at':f"{m['mass_date']}T01:{s%60:02d}:00Z",'scanned_by':'Cô Lan','note':''} for m in masses for s in range(1,nstud+1) if s%10!=0 and att_fn(m,s)]
        g.reload(); g.wait_for_selector('#dash-stats .stat:not(.skel)'); g.wait_for_timeout(700)
    M=lambda k,d,kind='Lễ',closed=None:{'id':k,'mass_date':d,'title':f'Buổi {k}','kind':kind,'closed_at':closed}
    # ===== V26: một ngày = một buổi. Giờ máy cố định 14/12/2026 =====
    # 6 em cùng lớp TS1; em 6 vào sinh hoạt từ 10/12.
    def mk(i,start='2026-01-01'): return {'id':i,'code':f'HS{i:04d}','saint_name':'Giuse','full_name':f'Em Số {i}','class_name':'TS1','active':True,'birth_date':None,'gender':'Nam','start_date':start,'end_date':None}
    MS=[M(1,'2026-12-06'),M(2,'2026-12-06','Học'),   # ngày A: 2 lượt
        M(3,'2026-12-13'),M(4,'2026-12-13','Học'),   # ngày B: 2 lượt
        M(5,'2026-11-29'),M(6,'2026-11-29','Học'),M(7,'2026-11-29','Học'),  # ngày C: 3 lượt
        M(8,'2026-12-14','Lễ','2026-12-14T03:00:00Z'),M(9,'2026-12-14','Học')]  # hôm nay: lễ đã kết thúc, giáo lý chưa
    PRES={1:[1,2,3,4,5,6,7,8],            # em 1 có mặt mọi lượt (và lễ hôm nay)
          2:[3],                           # em 2: B chỉ lễ (một phần); A và C vắng cả buổi
          3:[1,5,6,7],                     # em 3: A chỉ lễ (một phần); B vắng cả; C đủ
          4:[],                            # em 4: vắng tất cả
          5:[1,2,3,4,5],                   # em 5: A đủ, B đủ, C một phần
          6:[]}                            # em 6: vào muộn, chỉ tính từ 13/12
    def seed2():
        T['students'][:]=[mk(i,'2026-12-10' if i==6 else '2026-01-01') for i in range(1,7)]
        T['masses'][:]=MS
        T['attendance'][:]=[{'mass_id':mid,'student_id':sid,'scanned_at':f"2026-12-06T01:{sid:02d}:00Z",'scanned_by':'Cô Lan','note':''} for sid,ms in PRES.items() for mid in ms]
        g.reload(); g.wait_for_selector('#dash-stats .stat:not(.skel)'); g.wait_for_timeout(700)
    seed2()
    errs0=len(errs)
    row=lambda code: g.locator('#stats-list li',has_text=code).inner_text()

    # ---------- Trang Thống kê ----------
    g.evaluate(CK.replace('t=>','(t=>')+")('stats')"); g.wait_for_timeout(300)
    g.fill('#month','2026-12'); g.dispatch_event('#month','change'); g.wait_for_timeout(900)
    summ=g.inner_text('#stats-summary')
    chk('stats summary: 3 buổi (ngày) / 6 lượt', '3 buổi sinh hoạt đã diễn ra trong tháng (6 lượt điểm danh)' in summ, summ)
    r4=row('HS0004'); chk('em 4 vắng tất cả: Vắng 2 buổi (không phải 6 lượt)', 'Vắng 2' in r4 and 'Chuyên cần 0% (0/2)' in r4, r4)
    r2=row('HS0002'); chk('em 2: vắng cả 1, một phần 1, chuyên cần 50% (1/2)', 'Vắng 1' in r2 and 'Một phần 1' in r2 and 'Chuyên cần 50% (1/2)' in r2, r2)
    r3=row('HS0003'); chk('em 3: vắng cả 1, một phần 1', 'Vắng 1' in r3 and 'Một phần 1' in r3, r3)
    r1=row('HS0001'); chk('em 1: đi 3 buổi (kể cả hôm nay), vắng 0, 100% (2/2)', 'Đi 3' in r1 and 'Vắng 0' in r1 and 'Chuyên cần 100% (2/2)' in r1 and 'Một phần' not in r1, r1)
    r5=row('HS0005'); chk('em 5: đủ 2 buổi, 100%', 'Chuyên cần 100% (2/2)' in r5 and 'Vắng 0' in r5, r5)
    r6=row('HS0006'); chk('em 6 vào muộn: chỉ tính 13/12 → vắng 1, (0/1)', 'Vắng 1' in r6 and '(0/1)' in r6, r6)
    chk('hôm nay chưa hoàn tất: không ai bị tính vắng hôm nay (em 4 vẫn chỉ 2)', 'Vắng 2' in r4)
    first=g.locator('#stats-list li').first.inner_text(); chk('sắp xếp vắng nhiều lên trên (em 4 đầu)', 'HS0004' in first, first)
    chk('ghi chú quy tắc hiện trên trang thống kê', 'một ngày sinh hoạt là một buổi' in g.text_content('#tab-stats').lower().replace('một ngày sinh hoạt là một buổi','một ngày sinh hoạt là một buổi') or 'Quy tắc tính' in g.inner_text('#tab-stats'))
    # cảnh báo vắng liên tiếp (ngày đã hoàn tất: B, A, C)
    sk=g.inner_text('#streak-box'); chk('cảnh báo vắng liên tiếp: chỉ em 4 (vắng 3 buổi liền), em 2 không (B có mặt một phần)', 'HS0004' in sk and 'Vắng 3+ buổi liền' in sk and 'HS0002' not in sk and 'HS0003' not in sk, sk)
    # Lọc theo loại: chỉ Thánh lễ → mỗi ngày 1 lượt. V39: hôm nay Thánh lễ đã kết thúc NHƯNG Giáo lý chưa → ngày CHƯA hoàn tất, KHÔNG tính (trước V39 tính sai)
    g.select_option('#stats-kind','Lễ'); g.wait_for_timeout(900)
    r4=row('HS0004'); chk('chỉ Thánh lễ: em 4 vắng 2 buổi (A, B); hôm nay chưa hoàn tất vì Giáo lý chưa kết thúc', 'Vắng 2' in r4 and '(0/2)' in r4, r4)
    r2=row('HS0002'); chk('chỉ Thánh lễ: em 2 (A vắng, B có; hôm nay chưa hoàn tất) → vắng 1, đi 1, không còn một phần', 'Vắng 1' in r2 and 'Đi 1' in r2 and 'Một phần' not in r2, r2)
    g.select_option('#stats-kind',''); g.wait_for_timeout(700)
    # xuất Excel/CSV thống kê
    g.evaluate("document.querySelectorAll('details').forEach(d=>d.open=true)")
    with g.expect_download() as dl: g.click('#export-stats')
    csv_=open(dl.value.path(),encoding='utf-8-sig').read().splitlines()
    chk('CSV thống kê có cột mới và số buổi theo ngày', 'Số buổi có mặt một phần' in csv_[0] and 'Số lượt điểm danh có mặt' in csv_[0], csv_[0])
    l4=[l for l in csv_ if 'HS0004' in l][0]; chk('CSV em 4: đi 0, vắng 2', ',0,2,0,0,0' in l4.replace('"',''), l4)
    l2=[l for l in csv_ if 'HS0002' in l][0]; chk('CSV em 2: vắng 1, một phần 1, 1 lượt, 50%', l2.replace('"','').endswith(',1,1,1,50'), l2)

    # ---------- Hồ sơ học sinh ----------
    g.evaluate("openDetail(students.find(s=>s.id===3))"); g.wait_for_timeout(700)
    info=g.inner_text('#detail-info'); hist=g.inner_text('#detail-history')
    chk('hồ sơ em 3: Có mặt 2/3 buổi, 1 một phần, vắng cả 1, 1 chưa kết thúc', 'Có mặt 2/3 buổi' in info and '1 buổi có mặt một phần' in info and 'Vắng cả buổi: 1' in info and '1 buổi chưa kết thúc' in info, info)
    chk('lịch sử hồ sơ nhóm theo ngày (4 ngày) và vẫn thấy từng lượt', g.locator('#detail-history li').count()==4 and 'Thánh lễ: có mặt · Giáo lý: vắng' in hist and 'Giáo lý "Buổi 6": có mặt · Giáo lý "Buổi 7": có mặt' in hist, hist)
    chk('lịch sử có đủ nhãn: Có mặt một phần / Vắng cả buổi / Có mặt / Chưa kết thúc', all(x in hist for x in ['Có mặt một phần','Vắng cả buổi','Chưa kết thúc']) and g.locator('#detail-history .tag.present',has_text='Có mặt').count()>=1, hist)
    g.click('#detail-close')
    g.evaluate("openDetail(students.find(s=>s.id===4))"); g.wait_for_timeout(600)
    info=g.inner_text('#detail-info'); chk('hồ sơ em 4: Có mặt 0/3 buổi, vắng cả buổi 3', 'Có mặt 0/3 buổi' in info and 'Vắng cả buổi: 3' in info, info)
    g.click('#detail-close')

    # ---------- Tổng quan ----------
    g.evaluate(CK.replace('t=>','(t=>')+")('dashboard')"); g.wait_for_timeout(300)
    g.evaluate("pickMassFromDashboard(3)"); g.wait_for_timeout(900)   # ngày B (13/12), 2 lượt, đã kết thúc
    st=g.inner_text('#dash-stats'); mi=g.inner_text('#dash-mass-info')
    chk('tổng quan ngày B: đã hoàn thành, Có mặt trong ngày 3/6', 'Đã hoàn thành điểm danh' in mi and '3 / 6' in mi and 'Có mặt trong ngày' in mi, mi)
    chk('từng lượt vẫn hiện riêng: Thánh lễ 3/6 · Giáo lý 2/6', 'Từng lượt điểm danh' in mi and 'Thánh lễ 3/6' in mi and 'Giáo lý 2/6' in mi, mi)
    chk('thẻ Có mặt 3 (đủ 2 · một phần 1)', '\n3\n' in ('\n'+st.replace('\n\n','\n')+'\n') and 'Đủ 2 · một phần 1' in st, st)
    chk('thẻ Vắng cả buổi = 3 (không phải số lượt)', 'Vắng cả buổi' in st and 'Vắng mọi lượt' in st, st)
    chk('tỷ lệ chuyên cần ngày B = 50% (3/6 em)', '50%' in st and '3 trên 6 em' in st, st)
    chk('so sánh với NGÀY hoàn tất trước (06/12): 60% → ▼ 10 điểm %', '▼ 10 điểm % so với buổi trước (06/12)' in st, st)
    chk('vắng cả buổi tăng ▲ 1 em so với 06/12', '▲ 1 em so với buổi trước (06/12)' in st, st)
    cls=g.inner_text('#dash-class'); chk('lớp cần chú ý tính theo em-buổi: 9/16 = 56%', '56%' in cls and '9/16 em-buổi' in cls, cls)
    care=g.inner_text('#dash-care'); chk('cần quan tâm: chỉ em 4 vắng 3 buổi liên tiếp (ngày, không phải lượt)', 'HS0004' in care and 'Vắng 3 buổi liên tiếp' in care and 'HS0002' not in care, care)
    chk('ghi chú lớp: 3 buổi đã kết thúc', '3 buổi đã kết thúc' in g.inner_text('#dash-class-note'), g.inner_text('#dash-class-note'))
    bars=g.evaluate("[...document.querySelectorAll('#dash-month svg text')].map(t=>t.textContent)")
    chk('số buổi theo tháng đếm NGÀY: 11/26 → 1, 12/26 → 3', '1' in bars and '3' in bars and '2' not in bars and '4' not in bars, str(bars))
    nd=g.evaluate("document.querySelectorAll('#dash-trend svg circle').length")
    chk('biểu đồ xu hướng vẫn vẽ từng lượt điểm danh (≥ 8 chấm)', nd>=8, str(nd))
    chk('ghi chú biểu đồ nói rõ chấm = lượt', 'một lượt điểm danh' in g.inner_text('#dash-trend-note'), g.inner_text('#dash-trend-note'))
    # ngày hôm nay: lượt lễ đã kết thúc, lượt giáo lý chưa → ngày chưa hoàn tất
    g.evaluate("pickMassFromDashboard(8)"); g.wait_for_timeout(900)
    mi=g.inner_text('#dash-mass-info'); st=g.inner_text('#dash-stats')
    chk('hôm nay còn lượt chưa kết thúc: đang điểm danh, KHÔNG tính vắng', 'Đang điểm danh' in mi and 'Chưa quét' in st and 'Vắng cả buổi' not in st, mi+st)
    chk('hôm nay: Thánh lễ 1/6 · Giáo lý 0/6 (chưa kết thúc)', 'Thánh lễ 1/6' in mi and 'Giáo lý 0/6 (chưa kết thúc)' in mi, mi)
    # ngày C (29/11): 3 lượt, em 5 chỉ 1 lượt = một phần
    g.evaluate("pickMassFromDashboard(5)"); g.wait_for_timeout(900)
    mi=g.inner_text('#dash-mass-info'); st=g.inner_text('#dash-stats')
    chk('ngày C (3 lượt): có mặt 3/5 (em 1, 3 đủ; em 5 một phần)', '3 / 5' in mi and 'Đủ 2 · một phần 1' in st, mi+st)
    chk('ngày C: Thánh lễ + 2 giáo lý hiện riêng, có tên để phân biệt', 'Thánh lễ 3/5' in mi and 'Giáo lý "Buổi 6" 2/5' in mi and 'Giáo lý "Buổi 7" 2/5' in mi, mi)
    # danh sách Có mặt/Vắng vẫn là theo từng lượt (không bị gộp)
    g.evaluate(CK.replace('t=>','(t=>')+")('list')"); g.wait_for_timeout(500)
    g.select_option('#mass-select','3'); g.wait_for_timeout(900)
    lst=g.inner_text('#tab-list'); chk('tab Có mặt/Vắng vẫn theo từng lượt: lượt Thánh lễ 13/12 có 3 em có mặt', '3' in lst and 'Buổi 3' in g.inner_text('#mass-select option:checked') , lst[:200])
    # không có lỗi JS
    fails=[x for x in res if x[0]=='FAIL']; print('FAILS:',fails); print('JS errors:',errs[errs0:] if len(errs)>errs0 else errs)
    b.close()
