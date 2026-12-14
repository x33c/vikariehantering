const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const [width, height] of [[320,568], [440,956], [956,440], [1280,800]]) {
      const context = await browser.newContext({ viewport: { width, height }, hasTouch: true });
      const user = { id: 'user', aud: 'authenticated', role: 'authenticated', email: 'test@example.test' };
      const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({sub:'user',exp:4102444800})).toString('base64url'),'fake'].join('.');
      await context.addInitScript(({user,token}) => {
        localStorage.setItem('notis_lathund_visad_user','true');
        localStorage.setItem('sb-pass-bilagor-test-auth-token',JSON.stringify({user,access_token:token,refresh_token:'fake',expires_at:4102444800,token_type:'bearer'}));
      },{user,token});
      const date = new Date().toLocaleDateString('sv-SE');
      const shift = {id:'shift',datum:date,tid_från:'08:00:00',tid_till:'23:59:00',status:'bokat',vikarie_id:'sub',grupp:'2A',personal:{namn:'Testperson'},förfrågningar:[]};
      const messages = Array.from({length:20},(_,i)=>({id:`m${i}`,pass_id:'shift',avsandare_roll:'admin',meddelande:'Ett långt meddelande från admin. '.repeat(8),created_at:new Date().toISOString()}));
      let sent = 0;
      await context.route('**/*',async route => {
        const url = new URL(route.request().url());
        if(url.hostname==='127.0.0.1') return route.continue();
        if(url.hostname!=='pass-bilagor-test.supabase.co') return route.abort();
        let data=[];
        if(url.pathname.includes('/auth/v1/')) data=user;
        if(url.pathname.endsWith('/profiler')) data=[{...user,roll:'vikarie',aktiv:true}];
        if(url.pathname.endsWith('/vikarier')) data=[{id:'sub',profil_id:'user',namn:'Testvikarie',aktiv:true}];
        if(url.pathname.endsWith('/vikariepass')) data=[shift];
        if(url.pathname.endsWith('/passmeddelanden')) {
          if(route.request().method()==='POST') { sent++; messages.push({...route.request().postDataJSON(),id:'reply',created_at:new Date().toISOString()}); }
          data=messages;
        }
        if(Array.isArray(data)&&route.request().headers().accept?.includes('vnd.pgrst.object')) data=data[0]||null;
        await route.fulfill({contentType:'application/json',body:JSON.stringify(data)});
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      page.setDefaultNavigationTimeout(60000);
      const errors=[];
      page.on('pageerror',e=>errors.push(e.message));
      await page.goto('http://127.0.0.1:5178/vikarie/mina-pass');
      await page.getByRole('button',{name:'Dölj',exact:true}).click();
      await page.getByRole('button',{name:'Visa pass',exact:true}).click();
      await page.getByRole('button').filter({hasText:'Testperson'}).click();
      const dialog=page.getByRole('dialog',{name:'Pass',exact:true});
      await dialog.waitFor();
      const scroller=dialog.locator('.app-dialog-body');
      const before=await page.locator('main').evaluate(el=>el.scrollTop);
      assert.equal(await page.locator('main').evaluate(el=>getComputedStyle(el).overflowY),'hidden');
      assert(await scroller.evaluate(el=>el.scrollHeight>el.clientHeight));
      const box=await scroller.boundingBox();
      await page.mouse.move(box.x+box.width/2,box.y+Math.min(100,box.height/2));
      await page.mouse.wheel(0,10000);
      await page.waitForTimeout(300);
      assert((await scroller.evaluate(el=>el.scrollTop))>0);
      assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),before);
      // Reduced viewport exercises the space available with a mobile keyboard.
      await page.setViewportSize({width,height:360});
      const input=dialog.getByPlaceholder('Skriv meddelande till admin. Undvik känsliga uppgifter.');
      await input.fill('Tack, jag har läst meddelandet.');
      const send=dialog.getByRole('button',{name:'Skicka meddelande',exact:true});
      await send.scrollIntoViewIfNeeded();
      const sendBox=await send.boundingBox();
      assert(sendBox.y>=0&&sendBox.y+sendBox.height<=360);
      await send.click();
      await dialog.getByText('Meddelandet är skickat till admin.',{exact:true}).waitFor();
      assert.equal(sent,1);
      await send.scrollIntoViewIfNeeded();
      await page.screenshot({path:`../pass-dialog-${width}.png`});
      await dialog.getByRole('button',{name:'Stäng dialog'}).click();
      await dialog.waitFor({state:'hidden'});
      assert.equal(await page.locator('main').evaluate(el=>el.style.overflow),'');
      assert.equal(await page.locator('main').evaluate(el=>el.scrollTop),before);
      assert.deepEqual(errors,[]);
      console.log(`PASS ${width}x${height}: long thread scrolls, background locked, reduced viewport reply sent, scroll restored`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error=>{console.error(error);process.exitCode=1;});
