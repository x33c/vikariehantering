const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
 const browser = await chromium.launch({channel:'msedge',headless:true});
 try {
  for (const [width,mode] of [[390,'swap'],[390,'move'],[1280,'swap'],[1280,'pull']]) {
   const context=await browser.newContext({viewport:{width,height:900}});
   const user={id:'user',aud:'authenticated',role:'authenticated',email:'test@example.test',user_metadata:{}};
   const token=[Buffer.from('{"alg":"HS256"}').toString('base64url'),Buffer.from(JSON.stringify({sub:'user',exp:4102444800})).toString('base64url'),'fake'].join('.');
   await context.addInitScript(({user,token})=>{
    localStorage.setItem('notis_lathund_visad_user','true');
    localStorage.setItem('sb-pass-bilagor-test-auth-token',JSON.stringify({user,access_token:token,refresh_token:'fake',expires_at:4102444800,token_type:'bearer'}));
   },{user,token});
   const date=new Date(); while([0,6].includes(date.getDay())) date.setDate(date.getDate()+1);
   const day=date.toLocaleDateString('sv-SE');
   const subs=[{id:'sub1',namn:'Wilmer',aktiv:true},{id:'sub2',namn:'Amanda',aktiv:true}];
   const people=[{id:'person1',namn:'Anna',aktiv:true},{id:'person2',namn:'Bertil',aktiv:true}];
   const shifts=people.map((person,i)=>({id:`pass${i+1}`,datum:day,tid_från:'08:00:00',tid_till:'16:00:00',status:'bokat',vikarie_id:subs[i].id,vikarie:subs[i],personal_id:person.id,personal:person,grupp:i?'FSK':'3A',förfrågningar:[],publicerad:false,updated_at:'2026-12-01T10:00:00Z'}));
   if(mode!=='swap') Object.assign(shifts[mode==='move'?1:0],{vikarie_id:null,vikarie:null,status:'obokat'});
   const before=shifts.map(row=>row.vikarie_id);
   const confirm=mode==='swap'?'Bekräfta byte':'Bekräfta flytt';
   let calls=0;
   await context.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='127.0.0.1')return route.continue();
    if(url.hostname!=='pass-bilagor-test.supabase.co')return route.abort();
    const path=decodeURIComponent(url.pathname);
    let data=[];
    if(path.includes('/auth/v1/'))data=user;
    if(path.endsWith('/profiler'))data=[{...user,roll:'admin',aktiv:true}];
    if(path.endsWith('/vikarier'))data=subs;
    if(path.endsWith('/personal'))data=people;
    if(path.endsWith('/vikariepass'))data=url.searchParams.has('id')?shifts.filter(row=>`eq.${row.id}`===url.searchParams.get('id')):shifts;
    if(path.endsWith('/rpc/swap_shift_assignments')) {
     calls++;
     assert.deepEqual(route.request().postDataJSON(),{p_first:'pass1',p_second:'pass2',p_first_version:'2026-12-01T10:00:00Z',p_second_version:'2026-12-01T10:00:00Z'});
     if(calls===1)return route.fulfill({status:400,contentType:'application/json',body:JSON.stringify({message:'Vikarien är redan bokad på ett pass som överlappar denna tid.'})});
     shifts.forEach((row,index)=>{row.vikarie_id=before[1-index];row.vikarie=subs.find(sub=>sub.id===row.vikarie_id);row.status=row.vikarie_id?'bokat':'obokat';});
     data=shifts;
    }
    if(Array.isArray(data)&&route.request().headers().accept?.includes('vnd.pgrst.object'))data=data[0]||null;
    return route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
   });
   const page=await context.newPage();
   page.setDefaultTimeout(20000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto('http://127.0.0.1:5178/admin/vikariepass?pass=pass1',{timeout:60000});
   await page.getByRole('button',{name:'Byt eller flytta vikarie',exact:true}).click();
   let dialog=page.getByRole('dialog',{name:'Byt eller flytta vikarie'});
   await dialog.getByLabel('Det andra passet',{exact:true}).selectOption('pass2');
   await dialog.getByText(mode==='swap'?'Efter bytet':'Efter flytten',{exact:true}).waitFor();
   assert((await dialog.innerText()).includes(mode==='move'?'Wilmer':'Amanda'));
   assert((await dialog.innerText()).includes('3A'));
   assert(await dialog.getByRole('button',{name:confirm}).isEnabled());
   await dialog.getByRole('button',{name:'Avbryt',exact:true}).click();
   assert.equal(calls,0);
   await page.getByRole('button',{name:'Byt eller flytta vikarie',exact:true}).click();
   await dialog.getByLabel('Det andra passet',{exact:true}).selectOption('pass2');
   await page.screenshot({path:`../swap-preview-${width}-${mode}.png`});
   await dialog.getByRole('button',{name:confirm}).click();
   await dialog.getByText(/överlappar denna tid/).waitFor();
   assert.equal(shifts[0].vikarie_id,before[0]);
   await dialog.getByRole('button',{name:confirm}).click();
   await dialog.waitFor({state:'hidden'});
   assert.equal(calls,2);
   assert.equal(shifts[0].vikarie_id,before[1]);
   assert.equal(shifts[1].vikarie_id,before[0]);
   assert.equal(await page.getByRole('dialog').count(),0);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   assert.deepEqual(errors,[]);
   await page.screenshot({path:`../swap-result-${width}.png`});
   console.log(`PASS ${width} ${mode}: preview, cancel, conflict and successful swap/move`);
   await context.close();
  }
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
