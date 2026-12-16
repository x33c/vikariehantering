const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const user = { id: 'user', aud: 'authenticated', role: 'authenticated', email: 'test@example.test', user_metadata: {} };
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: 4102444800 })).toString('base64url'), 'fake'].join('.');
const date = new Date();
do { date.setDate(date.getDate()+1); } while ([0,6].includes(date.getDay()));
const pass = {id:'shift',datum:date.toLocaleDateString('sv-SE'),tid_från:'08:00:00',tid_till:'16:30:00',
  status:'bokat',vikarie_id:'sub',grupp:'3A',updated_at:'2026-01-01T10:00:00Z',förfrågningar:[]};
const initial = {id:'proposal',pass_id:pass.id,vikarie_id:'sub',datum:pass.datum,original_start:pass.tid_från,
  original_end:pass.tid_till,new_start:pass.tid_från,new_end:'17:00:00',status:'pending'};
let proposal;
let deleted;
const alerts = [];
async function checkAccent(button) {
  await button.waitFor();
  const colors = await button.evaluate(el => [getComputedStyle(el).backgroundColor, getComputedStyle(el).color]);
  assert.deepEqual(colors, ['rgb(252, 228, 156)', 'rgb(0, 0, 0)'], 'Dark mode needs black text on yellow');
}
const availability = [1,2,3,4,5].map(i=>({id:String(i),vikarie_id:'sub',tillgänglig:i!==3,
  datum:i===5?null:'2027-01-0'+i,återkommande:i===5,veckodag:i===5?1:null}));
(async()=>{
  const browser = await chromium.launch({channel:'msedge',headless:true});
  try {
    for(const role of ['admin','vikarie']) {
      const ctx = await browser.newContext({viewport:{width:375,height:740},isMobile:true,hasTouch:true});
      const page = await ctx.newPage();
      const errors = [];
      page.on('pageerror',err=>errors.push(err.message));
      page.setDefaultTimeout(8000);
      await page.addInitScript(({token,user})=>{
        localStorage.setItem('tema','dark');
        localStorage.setItem('notis_lathund_visad_user','true');
        localStorage.setItem('sb-pass-bilagor-test-auth-token',JSON.stringify({access_token:token,refresh_token:'fake',token_type:'bearer',expires_at:4102444800,user}));
      },{token,user});
      await page.routeWebSocket('**/*',()=>{});
      await page.route('**/*',async r=>{
        const url=new URL(r.request().url()),path=decodeURIComponent(url.pathname);
        if(url.hostname==='127.0.0.1')return r.continue();
        if(url.hostname!=='pass-bilagor-test.supabase.co')return r.abort();
        let data=[];
        if(path.includes('/auth/v1/'))data=user;
        if(path.endsWith('/profiler'))data=[{...user,roll:role,namn:'Kim',aktiv:true}];
        if(path.endsWith('/vikarier'))data=[{id:'sub',namn:'Kim',profil_id:'user',aktiv:true}];
        if(path.endsWith('/vikariepass'))data=[pass];
        if(path.endsWith('/shift_extensions'))data=proposal?.status==='pending'?[proposal]:[];
        if(path.endsWith('/vikarie_tillgänglighet'))data=availability;
        if(path.endsWith('/rpc/handle_shift_extension')){
          const body=r.request().postDataJSON();
          if(body.p_action==='request'){
            assert.equal(body.p_end,'17:00');
            assert.equal(body.p_version,pass.updated_at);
            proposal={...initial};
          }else{
            assert.equal(body.p_request,initial.id);
            proposal.status=body.p_action==='accept'?'accepted':'declined';
          }
          data=proposal;
        }
        if(path.endsWith('/skicka-epost')){alerts.push(r.request().postDataJSON());data={ok:true};}
        if(path.endsWith('/rpc/clear_availability')){
          deleted=r.request().postDataJSON();
          data=deleted.p_ids.length;
        }
        if(Array.isArray(data)&&r.request().headers().accept?.includes('vnd.pgrst.object'))data=data[0]||null;
        return r.fulfill({contentType:'application/json',body:JSON.stringify(data)});
      });
      const goto=route=>page.goto('http://127.0.0.1:5178/'+route);
      const tap=name=>page.getByRole('button',{name,exact:true}).tap();
      if(role==='admin'){
        await goto('admin/vikariepass?pass=shift');
        await page.locator('summary').filter({hasText:'Förläng passet'}).tap();
        await page.getByLabel('Ny sluttid').fill('17:00');
        await checkAccent(page.getByRole('button',{name:'Skicka förfrågan om förlängning'}));
        await tap('Skicka förfrågan om förlängning');
        await page.getByText('Väntar på svar',{exact:true}).first().waitFor();
        assert.equal(await page.getByLabel('Till kl',{exact:true}).inputValue(),'16:30');
      }else{
        await goto('vikarie');
        await tap('Tacka nej');
        await tap('Avbryt');
        assert.equal(proposal.status,'pending');
        await tap('Tacka nej');
        await tap('Nej, behåll tiden');
        await page.getByText(/Du tackade nej/).waitFor();
        assert.equal(proposal.status,'declined');
        proposal={...initial};
        await goto('vikarie/mina-pass');
        await checkAccent(page.getByRole('button',{name:'Tacka ja',exact:true}));
        await tap('Tacka ja');
        await checkAccent(page.getByRole('button',{name:'Ja, förläng passet'}));
        await tap('Ja, förläng passet');
        await page.getByText(/Du tackade ja/).waitFor();
        assert.equal(proposal.status,'accepted');
        assert.equal(alerts.length,3);
        await goto('vikarie/tillganglighet');
        await checkAccent(page.getByRole('button',{name:'Lägg till tillgänglighet'}));
        await tap('Rensa flera');
        await page.getByLabel('Från datum').fill('2027-01-01');
        await page.getByLabel('Till datum').fill('2027-01-03');
        await tap('Granska');
        await tap('Avbryt');
        assert.equal(deleted,undefined);
        await tap('Rensa flera');
        await page.getByLabel('Från datum').fill('2027-01-01');
        await page.getByLabel('Till datum').fill('2027-01-03');
        await tap('Granska');
        await tap('Ta bort');
        await page.getByRole('dialog').waitFor({state:'hidden'});
        assert.deepEqual(deleted,{p_sub:'sub',p_ids:['1','2']});
        assert.equal(await page.locator('.vp-slot').count(),3);
        await tap('Rensa flera');
        await page.getByLabel('Urval').selectOption('alla');
        await page.getByRole('checkbox').check();
        await tap('Granska');
        await tap('Ta bort');
        await page.getByText('Ingen tillgänglighet registrerad.').waitFor();
        assert.deepEqual(deleted.p_ids,['3','4','5']);
      }
      assert.deepEqual(errors,[]);
      console.log('PASS',role);
      await ctx.close();
    }
  } finally {await browser.close();}
})().catch(err=>{console.error(err);process.exitCode=1;});
