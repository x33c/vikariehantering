const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const width of [390, 1280]) {
      const context = await browser.newContext({ viewport: { width, height: 900 } });
      const user = { id: 'user', aud: 'authenticated', role: 'authenticated', email: 'test@example.test' };
      const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: 'user', exp: 4102444800 })).toString('base64url'), 'fake'].join('.');
      await context.addInitScript(({ user, token }) => {
        localStorage.setItem('notis_lathund_visad_user', 'true');
        localStorage.setItem('sb-pass-bilagor-test-auth-token', JSON.stringify({ user, access_token: token, refresh_token: 'fake', expires_at: 4102444800, token_type: 'bearer' }));
      }, { user, token });
      const person = { id: 'p1', namn: 'Anna Andersson', aktiv: true, arbetslag: { namn: 'FSK' } };
      let absence;
      const writes = [];
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname === '127.0.0.1') return route.continue();
        if (url.hostname !== 'pass-bilagor-test.supabase.co') return route.abort();
        const path = decodeURIComponent(url.pathname);
        let data = [];
        if (path.includes('/auth/v1/')) data = user;
        if (path.endsWith('/profiler')) data = [{ ...user, roll: 'admin', aktiv: true }];
        if (path.endsWith('/personal')) data = [person];
        if (path.endsWith('/frånvaro')) {
          if (['POST', 'PATCH'].includes(route.request().method())) {
            const body = route.request().postDataJSON();
            writes.push(body);
            absence = { ...absence, ...body, id: 'absence', personal: person };
          }
          data = absence ? [absence] : [];
        }
        if (Array.isArray(data) && route.request().headers().accept?.includes('vnd.pgrst.object')) data = data[0] || null;
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
      });
      const page = await context.newPage();
      page.setDefaultTimeout(15000);
      const errors = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto('http://127.0.0.1:5178/admin/franvaro');
      await page.getByRole('button', { name: '+ Ny frånvaro', exact: true }).click();
      let dialog = page.getByRole('dialog');
      await dialog.getByLabel('Sök personal').fill('Anna');
      await dialog.getByRole('button', { name: /Anna Andersson/ }).click();
      await dialog.getByText('Heldag', { exact: true }).click();
      await dialog.getByLabel('Från', { exact: true }).fill('10:00');
      await dialog.getByLabel('Okänd återkomsttid').check();
      assert.equal(await dialog.getByLabel('Till', { exact: true }).count(), 0);
      await dialog.getByRole('checkbox', { name: /Ingen vikarie behövs/ }).check();
      await dialog.getByRole('button', { name: 'Spara', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(writes.at(-1).tid_till, null);
      assert.equal(writes.at(-1).tid_från, '10:00');
      await page.getByText('fr. 10:00', { exact: true }).filter({ visible: true }).first().waitFor();
      await page.getByLabel('Åtgärder för Anna Andersson').filter({ visible: true }).first().click();
      await page.getByRole('button', { name: 'Redigera', exact: true }).filter({ visible: true }).first().click();
      dialog = page.getByRole('dialog');
      assert(await dialog.getByLabel('Okänd återkomsttid').isChecked());
      await page.screenshot({ path: `../unknown-return-${width}.png` });
      await dialog.getByLabel('Okänd återkomsttid').uncheck();
      await dialog.getByLabel('Till', { exact: true }).fill('12:00');
      await dialog.getByRole('button', { name: 'Spara ändringar', exact: true }).click();
      await dialog.waitFor({ state: 'hidden' });
      assert.equal(writes.at(-1).tid_till, '12:00');
      const actions = page.locator('details:not([open]) summary[aria-label="Åtgärder för Anna Andersson"]').filter({ visible: true });
      if (await actions.count()) await actions.first().click();
      await page.getByRole('button', { name: 'Redigera', exact: true }).filter({ visible: true }).first().click();
      assert.equal(await page.getByLabel('Okänd återkomsttid').isChecked(), false);
      assert.equal(await page.getByLabel('Till', { exact: true }).inputValue(), '12:00');
      assert.deepEqual(errors, []);
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      console.log(`PASS ${width}: create unknown return, reopen, restore known end, no overflow`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exit(1); });
