const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const user = { id: 'user', aud: 'authenticated', role: 'authenticated', email: 'test@example.test', user_metadata: {} };
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: 4102444800 })).toString('base64url'), 'fake'].join('.');
const booked = { id: 'a', datum: '2099-01-12', tid_från: '08:00', tid_till: '12:00', status: 'bokat', vikarie_id: 'sub' };
const request = { id: 'b', datum: '2099-01-13', tid_från: '13:00', tid_till: '17:00', status: 'notifierat',
  förfrågningar: [{ vikarie_id: 'sub', status: 'vantar' }] };
const calendar = [booked, request, { ...booked, id: 'c', datum: '2099-01-14' }, { ...request, id: 'd', datum: '2099-01-14' }];

async function checkCalendar(page, width) {
  await page.goto('http://127.0.0.1:5178/vikarie/mina-pass');
  await page.locator('.vp-day[data-kind=booked]').waitFor();
  for (const dark of [false, true]) {
    if (await page.evaluate(() => document.documentElement.classList.contains('dark')) !== dark) {
      await page.getByRole('button', { name: 'Växla tema' }).tap();
      await page.waitForFunction(mode => document.documentElement.classList.contains('dark') === mode &&
        !document.documentElement.classList.contains('theme-changing'), dark);
    }
    const colors = locator => locator.evaluateAll(els => els.map(el => getComputedStyle(el).backgroundColor));
    const markers = await colors(page.locator('.vp-key .vp-marker'));
    assert.deepEqual(markers, dark ? ['rgb(104, 211, 113)', 'rgb(255, 181, 70)'] : ['rgb(62, 144, 62)', 'rgb(181, 100, 0)']);
    for (const kind of ['booked', 'request', 'both']) {
      const day = page.locator(`.vp-day[data-kind="${kind}"]`);
      await day.tap();
      assert.equal(await day.getAttribute('aria-pressed'), 'true');
      assert.deepEqual(await colors(day.locator('.vp-marker')), kind === 'both' ? markers : [markers[kind === 'booked' ? 0 : 1]]);
    }
    assert.equal(new Set(await colors(page.locator('.vp-agenda .vp-tag'))).size, 2);
    await page.locator('.vp-planner').screenshot({ animations: 'disabled', path: `../calendar-${width}-${dark ? 'dark' : 'light'}.png` });
  }
}

(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const [width, height] of [[320,568], [440,956], [956,440]]) {
      const context = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true });
      await context.addInitScript(({ user, token }) => {
        if (window !== window.top) return;
        localStorage.setItem('notis_lathund_visad_user', 'true');
        localStorage.setItem('sb-pass-bilagor-test-auth-token', JSON.stringify({ access_token: token, refresh_token: 'fake', token_type: 'bearer', expires_at: 4102444800, user }));
      }, { user, token });
      await context.route('**/*', async route => {
        const url = new URL(route.request().url());
        if (url.hostname === '127.0.0.1') return route.continue();
        if (url.hostname !== 'pass-bilagor-test.supabase.co') return route.abort();
        let data = [];
        if (url.pathname.includes('/auth/v1/')) data = user;
        if (url.pathname.endsWith('/profiler')) data = [{ ...user, namn: 'Test', roll: 'vikarie', aktiv: true }];
        if (url.pathname.endsWith('/vikarier')) data = [{ id: 'sub', profil_id: user.id, namn: 'Test', aktiv: true }];
        if (url.pathname.endsWith('/vikariepass')) data = calendar;
        if (Array.isArray(data) && route.request().headers().accept?.includes('vnd.pgrst.object')) data = data[0] || null;
        return route.fulfill({ contentType: 'application/json', body: JSON.stringify(data) });
      });
      const page = await context.newPage();
      await page.goto('http://127.0.0.1:5178/vikarie', { timeout: 60000 });
      const header = page.locator('.vikarie-mobile-header');
      await header.waitFor();
      for (const control of await header.locator('a, button').all()) {
        const box = await control.boundingBox();
        assert(box.width >= 44 && box.height >= 44);
        await control.click({ trial: true });
      }
      assert(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await header.getByRole('link').tap();
      await page.waitForURL('**/vikarie/notiser');
      await header.getByRole('button', { name: 'Växla tema' }).tap();
      await page.screenshot({ path: `../vikarie-mobile-${width}.png` });
      await checkCalendar(page, width);
      await page.goto('http://127.0.0.1:5178/vikarie/schema');
      await page.locator('iframe[title="Schema"][src]').waitFor();
      assert.equal(await page.getByRole('link', { name: 'Öppna i ny flik' }).count(), 0);
      await page.goto('http://127.0.0.1:5178/vikarie/profil');
      await page.getByRole('main').getByRole('link', { name: 'Logga ut', exact: true }).click();
      await page.getByRole('heading', { name: 'Logga ut?' }).waitFor();
      await page.getByRole('link', { name: 'Avbryt', exact: true }).click();
      await page.waitForURL('**/vikarie');
      await page.goto('http://127.0.0.1:5178/vikarie/profil');
      await page.getByRole('main').getByRole('link', { name: 'Logga ut', exact: true }).click();
      await page.getByRole('button', { name: 'Logga ut', exact: true }).click();
      await page.waitForURL('**/login');
      assert.equal(await page.evaluate(() => localStorage.getItem('sb-pass-bilagor-test-auth-token')), null);
      await context.close();
      console.log(`PASS ${width}x${height}: touch targets, navigation, theme, overflow`);
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
