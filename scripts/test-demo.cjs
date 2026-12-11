const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async()=>{
 const browser=await chromium.launch({channel:'msedge',headless:true});
 try {
  for(const width of [320,440,1280]) {
   const context=await browser.newContext({viewport:{width,height:900}});
   // A real-looking existing login must not be used, changed or sent by the demo.
   await context.addInitScript(()=>localStorage.setItem('sb-pass-bilagor-test-auth-token','production-session-sentinel'));
   const remote=[];
   const modules=[];
   await context.route('**/*',route=>{
    const url=new URL(route.request().url());
    if(url.hostname==='fonts.googleapis.com'||url.hostname==='fonts.gstatic.com') return route.abort();
    if(url.hostname!=='127.0.0.1'){remote.push(url.href);return route.abort();}
    modules.push(url.pathname);return route.continue();
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(60000);
   const errors=[];page.on('pageerror',e=>errors.push(e.message));
   await page.goto(`${process.env.DEMO_BASE_URL || 'http://127.0.0.1:5178'}/demo/vikarie`);
   await page.getByText('Demoläge',{exact:true}).waitFor();
   assert.equal(await page.getByRole('button',{name:'Tacka ja',exact:true}).count(),2);
   await page.getByRole('button',{name:'Tacka ja',exact:true}).first().click();
   await page.getByRole('button',{name:'Tacka nej',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'Tacka ja',exact:true}).count(),0);
   await page.getByRole('navigation').getByRole('button',{name:'Mina pass',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'Öppna pass',exact:true}).count(),4);
   await page.getByRole('button',{name:'Öppna pass',exact:true}).first().click();
   const dialog=page.getByRole('dialog',{name:'Pass',exact:true});
   await dialog.getByLabel('Meddelande till admin').fill('Ett demosvar');
   await dialog.getByRole('button',{name:'Skicka meddelande',exact:true}).click();
   await dialog.getByText('Ett demosvar',{exact:true}).waitFor();
   await dialog.getByText('Föreslå ändring av tid',{exact:true}).click();
   await dialog.getByLabel('Från',{exact:true}).fill('09:00');
   await dialog.getByLabel('Anledning',{exact:true}).fill('Övning');
   await dialog.getByRole('button',{name:'Skicka för godkännande'}).click();
   await dialog.getByText(/Ditt tidsförslag väntar/).waitFor();
   await dialog.getByRole('button',{name:'Be om avbokning'}).click();
   await dialog.getByRole('button',{name:'Bekräfta förfrågan'}).click();
   await dialog.getByText(/Avbokning begärd/).waitFor();
   await dialog.getByRole('button',{name:'Stäng dialog'}).click();
   await page.getByText(/Tidsförslag väntar på admin: 09:00/).waitFor();
   await page.getByRole('navigation').getByRole('button',{name:'Tid',exact:true}).click();
   await page.locator('select').first().selectOption({label:'Tillgänglig heldag'});
   await page.getByRole('navigation').getByRole('button',{name:'Schema',exact:true}).click();
   await page.getByText('Matematik',{exact:false}).waitFor();
   await page.getByRole('navigation').getByRole('button',{name:'Profil',exact:true}).click();
   await page.getByLabel('Rapportera problem eller lämna förslag').fill('Demo-feedback');
   await page.getByRole('button',{name:'Skicka demorapport'}).click();
   await page.getByText(/Din demorapport är registrerad/).waitFor();
   await page.getByRole('button',{name:'Återställ demo'}).click();
   await page.getByRole('dialog').getByRole('button',{name:'Återställ',exact:true}).click();
   assert.equal(await page.getByRole('button',{name:'Tacka ja',exact:true}).count(),2);
   assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
   await page.screenshot({path:`../demo-${width}.png`,fullPage:true});
   await page.reload();
   await page.getByRole('button',{name:'Tacka ja',exact:true}).first().waitFor();
   assert.equal(await page.evaluate(()=>localStorage.getItem('sb-pass-bilagor-test-auth-token')),'production-session-sentinel');
   assert.deepEqual(remote,[],'Demo must make zero external requests except shared font assets');
   assert(!modules.some(p=>/supabase|useAuth|\/App[-.]|\/lib\/api/.test(p)),'Demo must not load production API/auth modules');
   assert.deepEqual(errors,[]);
   console.log(`PASS ${width}: requests, booking, messages, proposal, withdrawal, availability, reset, reload, no backend or auth access`);
   await context.close();
  }
 } finally {await browser.close();}
})().catch(error=>{console.error(error);process.exitCode=1;});
