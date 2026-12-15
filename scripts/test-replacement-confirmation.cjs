// Uses a fake backend only. Start Vite with the pass-bilagor-test Supabase URL.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const user = { id: 'user', aud: 'authenticated', role: 'authenticated', email: 'test@example.test', user_metadata: {} };
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: 4102444800 })).toString('base64url'), 'fake'].join('.');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const width of [390, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 844 } });
      await context.addInitScript(({ user, token }) => {
        localStorage.setItem(`notis_lathund_visad_${user.id}`, 'true');
        localStorage.setItem('sb-pass-bilagor-test-auth-token', JSON.stringify({ user, access_token: token, refresh_token: 'fake', expires_at: 4102444800, token_type: 'bearer' }));
      }, { user, token });
      let writes = 0;
      let declined = true;
      let withdrawalCalls = 0;
      let failWithdrawal = true;
      const requestEvents = [];
      let failTimeSave = true;
      const shift = { id: 'pass', datum: new Date().toLocaleDateString('sv-SE'), tid_från: '08:00:00', tid_till: '16:00:00', vikarie_id: 'old', status: 'bokat', publicerad: false, personal_id: 'person', personal: { id: 'person', namn: 'Lärare' }, förfrågningar: [] };
      shift.anteckning = width === 390 ? 'Sammanhållet pass från 2 lektioner: 08:00-10:00 Fritids' : 'Möt gruppen vid entrén';
      await context.route('**/*', async route => {
        const request = route.request();
        const url = new URL(request.url());
        if (url.hostname === '127.0.0.1') return route.continue();
        if (url.hostname !== 'pass-bilagor-test.supabase.co') return route.abort();
        if (url.pathname.endsWith('/vikariepass') && request.method() === 'PATCH') {
          const patch = request.postDataJSON();
          if (patch.tid_från) {
            if (failTimeSave) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: 'Test: tiden kunde inte sparas' }) });
            requestEvents.push('times');
          }
          Object.assign(shift, patch);
        }
        if (url.pathname.endsWith('/pass_forfragningar') && request.method() === 'POST') {
          assert.equal(shift.tid_från, '09:00');
          assert.equal(shift.tid_till, '17:00');
          requestEvents.push('request');
          shift.förfrågningar = request.postDataJSON().map(row => ({ ...row, id: 'request' }));
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(shift.förfrågningar) });
        }
        if (url.pathname.endsWith('/rpc/register_substitute_withdrawal')) {
          withdrawalCalls++;
          assert.deepEqual(request.postDataJSON(), { p_pass_id: 'pass', p_vikarie_id: 'old' });
          if (failWithdrawal) return route.fulfill({ status: 409, contentType: 'application/json', body: JSON.stringify({ message: 'Bokningen har ändrats. Ladda om passet.' }) });
          Object.assign(shift, { vikarie_id: null, status: 'obokat', riktad_till_vikarie_id: null });
          return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(shift) });
        }
        let data = [];
        if (url.pathname.endsWith('/pass_forfragningar') && declined) data = [{ vikarie_id: 'new', pass: { datum: shift.datum, tid_från: '07:00', tid_till: '09:00', grupp: '4A' } }];
        if (url.pathname.includes('/auth/v1/')) data = user;
        if (url.pathname.endsWith('/profiler')) data = [{ ...user, roll: 'admin', aktiv: true }];
        if (url.pathname.endsWith('/vikarier')) data = [{ id: 'old', namn: 'Amanda', aktiv: true }, { id: 'new', namn: 'Benyamin', aktiv: true }];
        if (url.pathname.endsWith('/vikariepass')) data = [shift];
        if (url.pathname.endsWith('/personal')) data = [shift.personal];
        if (['POST', 'PATCH', 'DELETE'].includes(request.method()) && url.pathname.startsWith('/rest/')) writes++;
        if (Array.isArray(data) && request.headers().accept?.includes('vnd.pgrst.object')) data = data[0] || null;
        return route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
      });
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto('http://127.0.0.1:5178/admin/vikariepass?pass=pass');
      const dialog = page.getByRole('dialog').last();
      const button = dialog.getByRole('button', { name: 'Begär vikariebyte', exact: true });
      await dialog.getByRole('button', { name: 'Välj annan', exact: true }).waitFor();
      assert.equal(await button.count(), 0, 'Hide replacement actions while collapsed');
      assert.equal(await dialog.getByText(shift.anteckning, { exact: true }).isVisible(), width !== 390);
      assert.equal(await dialog.getByText('Rekommenderade vikarier').isVisible(), false);
      for (const label of ['Ändra personal', 'Synlighet', 'Bilagor', 'Meddelanden']) {
        const row = dialog.locator('details.pass-fold').filter({ has: page.getByText(label, { exact: true }) });
        await row.locator('summary').click();
        assert(await row.evaluate(el => el.open));
        await row.locator('summary').click();
      }
      await dialog.getByRole('button', { name: 'Välj annan', exact: true }).click();
      assert(await button.isDisabled(), 'Must not request replacement by current substitute');
      const candidate = dialog.getByRole('button', { name: /Benyamin/ }).first();
      await candidate.getByText('Tackat nej denna dag', { exact: true }).waitFor();
      assert.equal(await candidate.getByText('Okänd tillgänglighet', { exact: true }).count(), 0);
      assert.equal(await candidate.getByText('Tackat nej denna dag').evaluate(el => getComputedStyle(el).color), 'rgb(239, 68, 68)');
      const details = dialog.locator('details').filter({ hasText: 'Visa nej-svar' }).first();
      await details.locator('summary').click();
      await details.getByText(/07:00-09:00/).waitFor();
      assert(await button.isDisabled(), 'Opening decline details must not select the substitute');
      await details.locator('summary').click();
      await dialog.getByRole('button', { name: /Benyamin/ }).first().click();
      assert(await button.isEnabled());
      await dialog.getByText('Tackat nej denna dag', { exact: true }).first().waitFor();
      const declinedDialog = new Promise(resolve => page.once('dialog', async d => {
        assert(d.message().includes('07:00-09:00'));
        assert(d.message().includes('Skicka ändå'));
        await d.dismiss();
        resolve();
      }));
      const beforeDecline = writes;
      await button.click();
      await declinedDialog;
      assert.equal(writes, beforeDecline);
      declined = false;
      const before = writes;
      const replacementDialog = new Promise(resolve => page.once('dialog', async confirmation => {
        assert(confirmation.message().includes('Benyamin'));
        assert(confirmation.message().includes('Amanda'));
        await confirmation.dismiss();
        resolve();
      }));
      await button.click();
      await replacementDialog;
      assert.equal(writes, before, 'Cancel must not write any booking or request');
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await page.screenshot({ path: `../replacement-confirmation-${width}.png` });
      const withdrawal = dialog.getByRole('button', { name: 'Återbud – sök ersättare', exact: true });
      page.once('dialog', d => d.dismiss());
      await withdrawal.click();
      assert.equal(withdrawalCalls, 0);
      page.once('dialog', d => d.accept());
      await withdrawal.click();
      await dialog.getByText('Bokningen har ändrats. Ladda om passet.', { exact: true }).waitFor();
      assert.equal(shift.vikarie_id, 'old');
      assert(await withdrawal.isVisible());
      failWithdrawal = false;
      page.once('dialog', d => d.accept());
      await withdrawal.click();
      await dialog.getByText('Återbud registrerat. Passet är obemannat.', { exact: false }).waitFor();
      assert.equal(withdrawalCalls, 2);
      assert.equal(shift.vikarie_id, null);
      assert.equal(shift.status, 'obokat');
      assert.equal(await withdrawal.count(), 0);
      assert(await dialog.getByRole('button', { name: 'Skicka förfrågan', exact: true }).isDisabled());
      assert(await dialog.getByRole('button', { name: 'Boka vald vikarie', exact: true }).isDisabled());
      await page.screenshot({ path: `../withdrawal-${width}.png` });
      await dialog.getByRole('button', { name: /Benyamin/ }).first().click();
      await dialog.locator('input[type="time"]').nth(0).fill('09:00');
      await dialog.locator('input[type="time"]').nth(1).fill('17:00');
      const send = dialog.getByRole('button', { name: 'Skicka förfrågan', exact: true });
      await send.click();
      await dialog.getByText('Test: tiden kunde inte sparas', { exact: true }).waitFor();
      assert.deepEqual(requestEvents, [], 'Failed time save must not send a request');
      failTimeSave = false;
      await send.click();
      await dialog.getByText(/Förfrågan är redan skickad till/).waitFor();
      assert.deepEqual(requestEvents, ['times', 'request']);
      assert.equal(shift.förfrågningar[0].status, 'vantar');
      assert.equal(await dialog.locator('input[type="time"]').nth(0).inputValue(), '09:00');
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}: explicit replacement, same-sub guard, names, cancellation, no overflow`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(e => { console.error(e); process.exitCode = 1; });
