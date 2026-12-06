// Fake Supabase for the phone width test: a signed-in admin and a few demo rows, no network.
// Phone test harness: serves dist via vite preview and fakes Supabase so screens render offline from it.
const UID='00000000-0000-0000-0000-000000000001'
const today=new Date();const d=n=>{const x=new Date(today);x.setDate(x.getDate()+n);return x.toISOString().slice(0,10)}
const sites=[{id:'s1',name:'Tank 3',town:'Kwinana',region:'Metro',lat:-32.2,lng:115.77},{id:'s2',name:'North tower',town:'Perth',region:'Metro',lat:-31.95,lng:115.86}]
const projects=[{id:'p1',job_no:'104',name:'Demo Tank 3 refurbishment',status:'active',division:'Scaffold',contract_value:586000,approved_variations:0,built_pct:85,handover_due:d(29),site_id:'s1',client_id:'c1',clients:{id:'c1',name:'Demo Energy'},client_divisions:{name:'Metro'},sites:sites[0],scope_of_works:null},
{id:'p2',job_no:'106',name:'North tower facade',status:'active',division:'Scaffold',contract_value:220000,approved_variations:0,built_pct:40,handover_due:d(60),site_id:'s2',client_id:'c2',clients:{id:'c2',name:'Demo Build Co'},client_divisions:null,sites:sites[1]}]
const st=['in_service','in_service','in_service','hold','in_service','awaiting_handover','dismantled','reinspection_required']
const tags=Array.from({length:40},(_,i)=>{const p=projects[i%5===0?1:0];return {id:'t'+i,tag_no:`ETA-${p.job_no}-${String(i+1).padStart(3,'0')}`,project_id:p.id,location:`Tank 3, bay B${String(i+1).padStart(2,'0')}`,scaffold_type:'Facade',duty:'Medium',status:st[i%8],status_note:null,erected_on:d(-40),next_inspection_due:d((i%12)-2),projects:{job_no:p.job_no,name:p.name}}})
const T={profiles:[{id:UID,email:'test@example.com',full_name:'Test Supervisor',role:'admin'}],projects,sites,scaffold_tags:tags,
 inspections:tags.slice(0,30).map((t,i)=>({id:'i'+i,tag_id:t.id,inspected_at:d(-(i%10)),result:'pass',kind:'routine',inspector_name:'K. Demo'})),
 safety_items:[{id:'h1',ref:'HZ-0001',kind:'hazard',title:'Loose boards at bay 4',status:'open',risk:'medium',raised_at:d(-1),project_id:'p1',projects:{job_no:'104',name:'Demo Tank 3 refurbishment'}}],
 corrective_actions:[{id:'a1',title:'Fix boards',status:'open',due_on:d(-1),assignee_id:UID,assignee_name:'Test Supervisor',safety_item_id:'h1'}],
 events:[{id:1,kind:'x',tone:'ok',title:'Pre-start signed',detail:'Tank 3',at:new Date().toISOString()}],
 clients:[{id:'c1',name:'Demo Energy'},{id:'c2',name:'Demo Build Co'}],
}
function filt(rows,url){const u=new URL(url);for(const [k,v] of u.searchParams){if(['select','order','limit','offset','or','and'].includes(k))continue;const m=v.match(/^eq\.(.*)$/);if(m)rows=rows.filter(r=>String(r[k])===decodeURIComponent(m[1]))}const l=u.searchParams.get('limit');return l?rows.slice(0,+l):rows}
async function setup(page,{role='admin'}={}){
 T.profiles[0].role=role
 await page.addInitScript(([uid])=>{const exp=Math.floor(Date.now()/1000)+36000;localStorage.setItem('sb-yegyodadhqkxvzfpxggb-auth-token',JSON.stringify({access_token:'x.eyJzdWIiOiIxIn0.x',refresh_token:'r',expires_at:exp,expires_in:36000,token_type:'bearer',user:{id:uid,email:'test@example.com',aud:'authenticated',role:'authenticated'}}))},[UID])
 await page.route(/supabase\.co/,async r=>{const url=r.request().url();const m=url.match(/\/rest\/v1\/(?:rpc\/)?([a-z_]+)/);
  if(!m)return r.fulfill({status:200,contentType:'application/json',body:'{}'})
  if(r.request().method()!=='GET'&&r.request().method()!=='HEAD')return r.fulfill({status:201,contentType:'application/json',body:'[]'})
  let rows=filt(T[m[1]]??[],url);const one=(r.request().headers()['accept']||'').includes('pgrst.object');
  return r.fulfill({status:200,contentType:'application/json',headers:{'content-range':`0-${rows.length}/${rows.length}`},body:JSON.stringify(one?(rows[0]??null):rows)})})
 await page.route(/fonts\.(googleapis|gstatic)/,r=>r.abort())
}
module.exports={setup,UID}
