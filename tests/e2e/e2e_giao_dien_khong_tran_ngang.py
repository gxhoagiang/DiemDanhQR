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
    FULL=[M(1,'2026-11-15'),M(2,'2026-11-22','Học'),M(3,'2026-11-29'),M(4,'2026-12-06','Học'),M(5,'2026-12-13'),M(6,'2026-12-14'),M(7,'2026-12-20'),M(8,'2026-12-27','Học')]
    fullatt=lambda m,s: m['mass_date']<'2026-12-14' and not (s==5) and not (s%3==2 and s%2==0 and m['id']>=3) or (m['id']==6 and s%4==0)
    # ===== V25 =====
    def go(t): g.evaluate(CK,t); g.wait_for_timeout(700)
    def choose(mid):
        go('list'); g.select_option('#mass-select',str(mid)); g.wait_for_timeout(400); go('dashboard'); g.wait_for_timeout(900)
    errs0=len(errs)
    seed(FULL,fullatt); choose(5)
    st=g.eval_on_selector_all('#dash-stats .stat','e=>e.map(x=>x.innerText.replace(/\\n/g," | "))')
    print(st)
    chk('V25 4 stat cards each have icon tile', g.locator('#dash-stats .stat .stat-ico svg').count()==4)
    went5=len({a['student_id'] for a in T['attendance'] if a['mass_id']==5}); went3=len({a['student_id'] for a in T['attendance'] if a['mass_id']==3})
    elig5=len([s for s in T['students'] if s['active']])
    chk('V25 equal attendance -> "= bằng buổi trước (06/12)"', went5==went3 and '= bằng buổi trước (06/12)' in st[1], st[1])
    seed(FULL,lambda m,s: fullatt(m,s) and not (m['id']==5 and s%7==0)); choose(5)
    st=g.eval_on_selector_all('#dash-stats .stat','e=>e.map(x=>x.innerText.replace(/\\n/g," | "))')
    went5=len({a['student_id'] for a in T['attendance'] if a['mass_id']==5}); went3=len({a['student_id'] for a in T['attendance'] if a['mass_id']==3})
    d=went5-went3; print('went5',went5,'went3',went3,st[1])
    chk('V25 present delta correct (▼ n so với buổi trước (06/12))', d<0 and f'▼ {abs(d)} em so với buổi trước (06/12)' in st[1], st[1])
    r5=round(went5/elig5*100); r3=round(went3/elig5*100)
    chk('V25 rate delta in points', f'▼ {abs(r5-r3)} điểm % so với buổi trước' in st[3], st[3])
    chk('V25 absent card delta is bad when absent grows', f'▲ {abs(d)} em' in st[2] and g.locator('#dash-stats .stat >> nth=2 >> .delta.down').count()==1, st[2])
    chk('V25 present decreased -> red delta', g.locator('#dash-stats .stat >> nth=1 >> .delta.down').count()==1)
    # ongoing mass: không so sánh
    choose(6); st=g.eval_on_selector_all('#dash-stats .stat','e=>e.map(x=>x.innerText)')
    chk('V25 ongoing mass has no delta', g.locator('#dash-stats .delta').count()==0)
    choose(5)
    # biểu đồ đường
    chk('V25 trend is a line chart: paths + circles, no bars', g.locator('#dash-trend svg path[stroke]').count()>=2 and g.locator('#dash-trend svg circle').count()>=6 and g.locator('#dash-trend svg rect[fill="#1f3a68"]').count()==0)
    chk('V25 legend: Thánh lễ, Giáo lý, hollow dot', all(t in g.inner_text('#dash-legend') for t in ['Thánh lễ','Giáo lý','chưa kết thúc']))
    chk('V25 hollow dot for unclosed mass (buổi 6)', g.locator('#dash-trend svg circle[fill="white"]').count()>=1)
    tip=g.get_attribute('#dash-trend svg g >> nth=0','aria-label'); chk('V25 point tooltip keeps data', '%' in tip and 'em' in tip, tip)
    # lịch
    chk('V25 calendar shows month of selected mass', g.inner_text('#cal-title')=='Tháng 12/2026', g.inner_text('#cal-title'))
    days=g.eval_on_selector_all('#dash-cal .mcal-day.has:not(.out)','e=>e.map(x=>x.innerText.trim().split("\\n")[0])')
    chk('V25 calendar marks exactly the real mass days of Dec', days==['6','13','14','20','27'], str(days))
    chk('V25 selected day highlighted (13)', g.eval_on_selector('#dash-cal .mcal-day.sel','e=>e.innerText.trim().split("\\n")[0]')=='13')
    chk('V25 today (14) outlined', g.eval_on_selector('#dash-cal .mcal-day.today','e=>e.innerText.trim().split("\\n")[0]')=='14')
    chk('V25 days without mass disabled', g.eval_on_selector('#dash-cal .mcal-day:not(.has)','e=>e.disabled'))
    g.click('#dash-cal .mcal-day.has:not(.out) >> text=20'); g.wait_for_timeout(1000)
    chk('V25 click day selects that mass (buổi 7)', g.evaluate("massId()")==7, str(g.evaluate("massId()")))
    chk('V25 dashboard reloaded for new mass (phase text)', 'Chưa diễn ra' in g.inner_text('#dash-mass-info'))
    g.click('#cal-prev'); g.wait_for_timeout(200); nov=g.inner_text('#cal-title')
    chk('V25 prev month = 11/2026 with 15,22,29', nov=='Tháng 11/2026' and g.eval_on_selector_all('#dash-cal .mcal-day.has:not(.out)','e=>e.map(x=>x.innerText.trim().split("\\n")[0])')==['15','22','29'], nov)
    g.click('#cal-next'); g.click('#cal-next'); g.wait_for_timeout(200)
    chk('V25 next month 01/2027 no mass days', g.inner_text('#cal-title')=='Tháng 1/2027' and g.locator('#dash-cal .mcal-day.has:not(.out)').count()==0)
    g.click('#cal-today'); g.wait_for_timeout(200); chk('V25 "Nay" returns to current month', g.inner_text('#cal-title')=='Tháng 12/2026')
    # hai buổi cùng ngày
    two=FULL+[M(9,'2026-12-20','Học')]; seed(two,fullatt); choose(5)
    g.click('#dash-cal .mcal-day.has:not(.out) >> text=20'); g.wait_for_timeout(300)
    chk('V25 two masses same day -> chooser list', g.locator('#cal-list button').count()==2, g.inner_text('#cal-list'))
    g.click('#cal-list button >> nth=1'); g.wait_for_timeout(900)
    chk('V25 chooser picks the right mass', g.evaluate("massId()")==9)
    # lối tắt
    chk('V25 six quick actions', g.locator('.quick .tile').count()==6)
    g.click('#quick-add-student'); g.wait_for_timeout(700)
    chk('V25 quick "Thêm học sinh" opens the form drawer', g.is_visible('#form-title') or g.evaluate("!!document.querySelector('#drawer-overlay') && !document.querySelector('#student-form, #student-drawer')?.hidden"))
    g.keyboard.press('Escape'); g.wait_for_timeout(300); go('dashboard')
    g.click('.quick [data-go=stats]'); g.wait_for_timeout(700); chk('V25 quick Thống kê -> stats tab', g.is_visible('#tab-stats')); go('dashboard')
    g.click('.quick [data-go=holidays]'); g.wait_for_timeout(700); chk('V25 quick Ngày nghỉ -> holidays tab', g.is_visible('#tab-holidays')); go('dashboard')
    g.click('.quick .link-btn'); g.wait_for_timeout(500); chk('V25 quick Quản lý buổi opens #mass-manage', g.evaluate("document.getElementById('mass-manage').open")); go('dashboard')
    # AI: nút trên thanh trên (máy tính)
    chk('V25 AI button inside header on desktop (no floating overlap)', g.evaluate("!!document.querySelector('header .head-buttons #ai-fab')") and g.evaluate("getComputedStyle(document.getElementById('ai-fab')).position")=='static')
    # layout
    seed(FULL,fullatt); choose(5)
    r=lambda s:g.evaluate("s=>{const e=document.querySelector(s).getBoundingClientRect();return [e.left,e.top,e.right,e.bottom]}",s)
    t,c=r('.an-trend'),r('.an-cal')
    chk('V25 desktop: trend and calendar side by side', c[0]>t[2]-2 and abs(t[1]-c[1])<4, str((t,c)))
    w=g.evaluate("[document.querySelectorAll('.watch-grid > .panel').length, document.querySelectorAll('.act-grid > .panel').length]")
    chk('V25 sections: 3 watch panels + 2 activity panels', w==[3,2], str(w))
    g.screenshot(path=_os.path.join(_tmp,'v25_1440_full.png'), full_page=True)
    for wdt,name in [(1280,'1280'),(1024,'1024'),(820,'820'),(390,'390'),(320,'320')]:
        g.set_viewport_size({'width':wdt,'height':900}); g.wait_for_timeout(500)
        ov=g.evaluate("document.documentElement.scrollWidth-window.innerWidth")
        chk(f'V25 no horizontal overflow at {wdt}', ov<=0, str(ov))
        g.screenshot(path=_os.path.join(_tmp,f'v25_{name}.png'), full_page=(wdt in (1024,820,390)))
    g.set_viewport_size({'width':1440,'height':900}); g.wait_for_timeout(300)
    fails=[x for x in res if x[0]=='FAIL']; print('FAILS:',fails); print('JS errors:',errs[errs0:] if len(errs)>errs0 else errs)
    b.close()
