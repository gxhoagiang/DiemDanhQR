import os as _o; _o.chdir(_o.path.join(_o.path.dirname(_o.path.abspath(__file__)),'..'))  # thư viện nằm ở tests/node_modules
import tempfile, os as _os
_tmp = tempfile.gettempdir()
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
    g.route('**/config.js*',lambda r:r.fulfill(body='const SUPABASE_URL="https://fake.supabase.co",SUPABASE_KEY="k";const CARD_ORG="GIÁO XỨ TEST";',content_type='application/javascript'))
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
    FULL=[M(1,'2026-11-15'),M(2,'2026-11-22','Học'),M(3,'2026-11-29'),M(4,'2026-12-06','Học'),M(5,'2026-12-13'),M(6,'2026-12-14'),M(7,'2026-12-20'),M(8,'2026-12-27','Học')]
    fullatt=lambda m,s: m['mass_date']<'2026-12-14' and not (s==5) and not (s%3==2 and s%2==0 and m['id']>=3) or (m['id']==6 and s%4==0)
    # --- Kịch bản kiểm thử V23 ---
    def stats(): return g.eval_on_selector_all('#dash-stats .stat','e=>e.map(x=>x.innerText.replace(/\\n/g," | "))')
    def go(t): g.evaluate(CK,t); g.wait_for_timeout(700)
    def choose(mid):
        go('list'); g.select_option('#mass-select',str(mid)); g.wait_for_timeout(400); go('dashboard'); g.wait_for_timeout(800)
    # 1. đầy đủ dữ liệu, buổi 5 (13/12, đã kết thúc)
    seed(FULL,fullatt); choose(5)
    st=stats(); print(st)
    chk('S1 done: phase label + final rate card', 'Đã hoàn thành điểm danh' in g.inner_text('#dash-mass-info') and 'Tỷ lệ chuyên cần' in st[3] and 'Vắng mặt' in st[2], st[3])
    elig=len([s for s in T['students'] if s['active']]); went5=len({a['student_id'] for a in T['attendance'] if a['mass_id']==5})
    chk('S1 numbers equal data', f'Có mặt | {went5}' in st[1] and f'Tổng số học sinh | {elig}' in st[0], st[1])
    chk('S1 trend has TL+GL colors + legend', g.locator('#dash-trend svg g').count()>=5 and 'Giáo lý' in g.inner_text('#dash-legend'))
    chk('S1 tooltip text present', 'em' in g.get_attribute('#dash-trend svg g >> nth=0','aria-label'), g.get_attribute('#dash-trend svg g >> nth=0','aria-label'))
    chk('S1 care rows open profile', g.locator('#dash-care .link-row').count()>=1)
    g.click('#dash-care .link-row >> nth=0'); g.wait_for_timeout(500)
    chk('S1 care row opens student dialog', g.is_visible('#detail'))
    g.click('#detail-close'); g.wait_for_timeout(200)
    # bấm cột biểu đồ -> chọn buổi đó
    g.locator('#dash-trend svg g').nth(0).click(); g.wait_for_timeout(1000)
    chk('S1 click bar selects that mass', g.evaluate("massId()")==1, str(g.evaluate("massId()")))
    # 2. buổi tương lai chưa diễn ra
    choose(7); st=stats()
    chk('S2 future mass: not started, rate dash, absent not red', 'Chưa diễn ra' in g.inner_text('#dash-mass-info') and '—' in st[3] and 'Chưa quét' in st[2] and 'bad' not in g.get_attribute('#dash-stats .stat >> nth=2','class'), st[3])
    # 3. buổi hôm nay chưa có lượt quét
    seed(FULL,lambda m,s: fullatt(m,s) and m['id']!=6); choose(6); st=stats()
    chk('S3 today no scans: "Chưa bắt đầu điểm danh", not red 0%', 'Chưa bắt đầu điểm danh' in g.inner_text('#dash-mass-info') and '—' in st[3] and 'bad' not in g.get_attribute('#dash-stats .stat >> nth=3','class'), st[3])
    chk('S3 scans empty state', 'Chưa có lượt quét nào' in g.inner_text('#dash-scans'))
    chk('S3 class rows say "chưa điểm danh"', 'chưa điểm danh' in g.inner_text('#dash-class'))
    # 4. đang điểm danh một phần
    seed(FULL,fullatt); choose(6); st=stats()
    chk('S4 ongoing: provisional rate, not colored bad', 'Đang điểm danh' in g.inner_text('#dash-mass-info') and 'tạm tính' in st[3] and 'bad' not in g.get_attribute('#dash-stats .stat >> nth=3','class'), st[3])
    # 5. mọi người đi đủ: không có em cần quan tâm
    seed(FULL,lambda m,s: m['mass_date']<'2026-12-14'); choose(5)
    chk('S5 no care students: friendly empty state', 'Không có em nào vắng liên tiếp' in g.inner_text('#dash-care'), g.inner_text('#dash-care')[:60])
    # 6. không có buổi sắp tới
    seed([m for m in FULL if m['mass_date']<='2026-12-14'],fullatt)
    chk('S6 no upcoming: empty state with hint', 'Chưa có buổi nào sắp tới' in g.inner_text('#dash-upcoming'))
    # 7. toàn bộ chưa điểm danh (không buổi nào có lượt quét) -> không vẽ cột rỗng
    seed(FULL,lambda m,s: False)
    chk('S7 all zero: no empty bars, empty state', g.locator('#dash-trend svg g').count()==0 and 'Chưa có lượt điểm danh' in g.inner_text('#dash-trend'), g.inner_text('#dash-trend')[:70])
    # 8. nhiều em cần quan tâm + xem thêm
    seed(FULL,lambda m,s: m['mass_date']<'2026-11-29' and s%2==0); choose(5)
    n=g.locator('#dash-care li.care-row').count(); chk('S8 many care: list capped at 4 visible + Xem thêm', g.locator('#dash-care li.care-row:visible').count()==4 and g.locator('#dash-care button:has-text("Xem thêm")').count()==1, f'{n} rows')
    g.click('#dash-care button:has-text("Xem thêm")'); g.wait_for_timeout(200)
    chk('S8 xem thêm reveals all', g.locator('#dash-care li.care-row:visible').count()==n)
    # 9. lỗi tải
    g.route('**/rest/v1/attendance*',lambda r:r.fulfill(status=500,content_type='application/json',body='{"message":"boom"}'))
    g.click('#dash-refresh'); g.wait_for_timeout(900)
    chk('S9 error state with retry', g.locator('#dash-stats .error-box button').count()==1)
    g.unroute('**/rest/v1/attendance*'); g.click('#dash-stats .error-box button'); g.wait_for_timeout(900)
    chk('S9 retry recovers', g.locator('#dash-stats .stat').count()==4)
    # 10. tải chậm: skeleton hiện
    g.route('**/rest/v1/attendance*',lambda r:(g.wait_for_timeout(1200),r.continue_()))
    g.click('#dash-refresh'); g.wait_for_timeout(300)
    chk('S10 slow load shows skeleton', g.locator('#dash-stats .skel').count()==4)
    g.wait_for_timeout(2500); g.unroute('**/rest/v1/attendance*')
    # 11. phân quyền
    seed(FULL,fullatt); R[0]='editor'; g.reload(); g.wait_for_selector('#dash-stats .stat:not(.skel)'); g.wait_for_timeout(500)
    chk('S11 editor: no audit panel', not g.is_visible('#dash-audit'))
    R[0]='viewer'; g.reload(); g.wait_for_selector('#dash-stats .stat:not(.skel)'); g.wait_for_timeout(500)
    chk('S11 viewer: scan tile hidden, list tile shown', not g.is_visible('.tile.primary') and g.is_visible('.tile:not(.primary)'))
    R[0]='admin'; g.reload(); g.wait_for_selector('#dash-stats .stat:not(.skel)'); g.wait_for_timeout(500)
    # 12. responsive + ảnh
    for w,h,name in [(1440,900,'1440'),(1280,800,'1280'),(820,1000,'820'),(390,780,'390'),(320,640,'320')]:
        g.set_viewport_size({'width':w,'height':h}); g.wait_for_timeout(500)
        ov=g.evaluate('document.documentElement.scrollWidth-document.documentElement.clientWidth')
        chk(f'S12 no h-overflow @{w}', ov<=0, str(ov))
        g.screenshot(path=_os.path.join(_tmp,f'v23_{name}.png'), full_page=(w in (390,)))
    g.set_viewport_size({'width':320,'height':640}); g.wait_for_timeout(500)
    print('WIDE',g.evaluate('''[...document.querySelectorAll("#tab-dashboard *")].filter(e=>e.getBoundingClientRect().right>322&&e.offsetParent).slice(0,8).map(e=>e.tagName+"."+e.className+" "+Math.round(e.getBoundingClientRect().right))'''))
    cw=g.evaluate("document.querySelector('#app-view > #app-body > main').getBoundingClientRect().width")
    print('FAILS:',[r for r in res if r[0]=='FAIL']); print('JS errors:',errs)
    b.close()
