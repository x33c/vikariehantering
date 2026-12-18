// Run against Vite with VITE_SUPABASE_URL=https://pass-bilagor-test.supabase.co.
const { chromium } = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const output = process.env.TEST_SCREENSHOTS || '../admin-mobile-screenshots';
fs.mkdirSync(output, { recursive: true });
const user = { id: 'user', aud: 'authenticated', role: 'authenticated', email: 'test@example.test', user_metadata: {} };
const token = [Buffer.from('{"alg":"HS256"}').toString('base64url'), Buffer.from(JSON.stringify({ sub: user.id, exp: 4102444800 })).toString('base64url'), 'fake'].join('.');
const testDay = new Date();
if (testDay.getDay() === 6) testDay.setDate(testDay.getDate() + 2);
if (testDay.getDay() === 0) testDay.setDate(testDay.getDate() + 1);
const date = testDay.toLocaleDateString('sv-SE');
const previous = new Date(`${date}T12:00:00`);
do { previous.setDate(previous.getDate() - 1); } while ([0, 6].includes(previous.getDay()));
const followUpPerson = { id: 'follow-up', namn: 'Fortsatt Frånvaro Testperson', aktiv: true };
const people = Array.from({ length: 18 }, (_, i) => ({ id: `person-${i}`, namn: `Testpersonal ${i} Med Ett Längre Efternamn`, aktiv: true, arbetslag_id: 'team', arbetslag: { id: 'team', namn: 'Åk.1' } }));
const shifts = people.map((person, i) => ({ id: `pass-${i}`, datum: date, tid_från: '08:00:00', tid_till: '16:30:00', grupp: 'Åk.1', status: 'bokat', vikarie_id: 'sub', personal_id: person.id, personal: person, frånvaro: null, förfrågningar: [], publicerad: false }));
async function prepare(browser, width, height) {
  const context = await browser.newContext({ viewport: { width, height }, isMobile: width < 768, hasTouch: width < 1024 });
  await context.addInitScript(({ user, token }) => {
    localStorage.setItem(`notis_lathund_visad_${user.id}`, 'true');
    localStorage.setItem('sb-pass-bilagor-test-auth-token', JSON.stringify({ access_token: token, refresh_token: 'fake', token_type: 'bearer', expires_at: 4102444800, user }));
  }, { user, token });
  await context.route('https://pass-bilagor-test.supabase.co/**', async route => {
    const url = new URL(route.request().url());
    const path = decodeURIComponent(url.pathname);
    const reportQuery = path.endsWith('/frånvaro') && url.searchParams.get('select')?.startsWith('id,personal_id,');
    if (reportQuery && context.reportFailure) return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ message: 'test failure' }) });
    let data = [];
    if (path.includes('/auth/v1/')) data = user;
    if (path.endsWith('/profiler')) data = [{ ...user, namn: 'Testadmin', roll: 'admin', aktiv: true }];
    if (path.endsWith('/personal')) data = [...people, followUpPerson];
    if (path.endsWith('/arbetslag')) data = [{ id: 'team', namn: 'Åk.1', aktiv: true }];
    if (path.endsWith('/vikarier')) data = [{ id: 'sub', profil_id: 'sub-profile', namn: 'Testvikarie Med Långt Namn', aktiv: true }];
    if (path.endsWith('/vikariepass')) data = shifts.filter(p => p.personal_id !== 'person-1');
    if (path.endsWith('/vikariepass') && context.testSuggestions) data = data.slice(0, -5);
    if (path.endsWith('/vikariepass') && context.delayWeek) {
      const delay = context.delayWeek;
      context.delayWeek = null;
      await delay;
      data = [];
    }
    if (path.endsWith('/frånvaro')) data = [...people.map(p => ({ id: `absence-${p.id}`, personal_id: p.id, personal: p, datum_från: date, datum_till: date, hel_dag: true, anteckning: p.id === 'person-1' ? 'Ingen vikarie behövs' : null })), { id: 'previous-absence', personal_id: followUpPerson.id, personal: followUpPerson, datum_från: previous.toLocaleDateString('sv-SE'), datum_till: previous.toLocaleDateString('sv-SE'), hel_dag: true }];
    if (reportQuery && context.reportPagination) {
      const offset = Number(url.searchParams.get('offset') || 0);
      context.reportPages = (context.reportPages || 0) + 1;
      data = Array.from({ length: 501 }, (_, i) => ({ id: `report-${i}`, personal_id: people[0].id, personal: people[0], datum_från: date, datum_till: date, hel_dag: true })).slice(offset, offset + 500);
    }
    if (Array.isArray(data) && route.request().headers().accept?.includes('vnd.pgrst.object')) data = data[0] || null;
    await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(data) });
  });
  return context;
}
async function checkShiftSelection(page, touch) {
  const cards = page.locator('.ad-shift:visible');
  const panel = page.locator('.ad-selection');
  const motion = await page.evaluate(() => matchMedia('(min-width:1024px) and (prefers-reduced-motion:no-preference)').matches);
  await panel.evaluate(el => {
    el.addEventListener('transitionrun', event => {
      if (event.target === el && event.propertyName === 'grid-template-rows') {
        el.dataset.transitions = String(Number(el.dataset.transitions || 0) + 1);
      }
    });
  });
  const toggle = async (index, selected) => {
    const card = cards.nth(index);
    const pick = card.locator('.ad-pick');
    await card.scrollIntoViewIfNeeded();
    if (touch) {
      await pick.tap();
    } else {
      // Enter via the card first: its hover style must not intercept the checkbox.
      await card.locator('strong').hover();
      const box = await pick.boundingBox();
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      await page.mouse.move(x, y, { steps: 6 });
      await page.mouse.click(x, y);
    }
    assert.equal(await pick.getAttribute('aria-pressed'), String(selected), 'Clicking the checkbox must toggle the shift');
    assert.equal(await page.getByRole('dialog').count(), 0, 'Checkbox must not open shift details');
    await panel.evaluate(async el => {
      await Promise.all(el.getAnimations().map(animation => animation.finished));
    });
  };
  await toggle(0, true);
  await toggle(1, true);
  await page.getByText('2 markerade pass', { exact: true }).waitFor();
  await toggle(0, false);
  await toggle(1, false);
  assert.equal(Number(await panel.getAttribute('data-transitions')), motion ? 2 : 0, 'Only the first selection and final deselection animate on desktop');
  if (motion) {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await toggle(0, true);
    await toggle(0, false);
    assert.equal(await panel.getAttribute('data-transitions'), '2', 'Reduced motion must skip both transitions');
    await page.emulateMedia({ reducedMotion: 'no-preference' });
  }
  await page.getByText('Kopiera till fler veckor').waitFor({ state: 'hidden', timeout: 1000 });
  await cards.first().locator('.ad-shift-open').click();
  const details = page.locator('[role=dialog][data-from-card]');
  await details.waitFor();
  assert.equal(await details.evaluate(el => getComputedStyle(el.parentElement).backdropFilter), touch ? 'blur(3px)' : 'blur(4px)');
  await page.keyboard.press('Escape');
  await page.getByRole('dialog').waitFor({ state: 'hidden' });
}
async function checkMobileNavigation(page) {
  const drawer = page.locator('#admin-navigation');
  const open = page.getByRole('button', { name: 'Öppna meny' });
  const tabs = page.getByRole('navigation', { name: 'Snabbmeny' });
  const settle = locator => locator.evaluate(async el => {
    await Promise.all(el.getAnimations({ subtree: true }).filter(a => a instanceof CSSTransition).map(a => a.finished));
  });
  await open.tap();
  await settle(drawer);
  assert.equal((await drawer.boundingBox()).x, 0);
  await drawer.getByRole('button', { name: 'Stäng meny' }).tap();
  await settle(drawer);
  assert.equal(await drawer.isVisible(), false);
  await page.getByRole('button', { name: 'Adminnotiser' }).tap();
  await page.locator('.admin-notification-panel').waitFor();
  await page.getByRole('button', { name: page.viewportSize().width < 640 ? 'Stäng notispanel' : 'Adminnotiser' }).tap();
  await page.locator('.admin-notification-panel').waitFor({ state: 'hidden', timeout: 1500 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  for (const [label, offset] of [['Frånvaro', 0], ['Utskick', 12], ['Personer', 12], ['Bemanning', -12]]) {
    let release;
    if (label === 'Bemanning') page.context().delayWeek = new Promise(resolve => { release = resolve; });
    await tabs.getByRole('link', { name: label }).tap();
    if (release) {
      await page.waitForFunction(() => document.querySelector('.admin-content img.animate-spin')
        ?.getAnimations().some(a => a.animationName === 'spin' && a.playState === 'running' && a.currentTime > 50));
      release();
    }
    const panel = page.locator('.admin-content > div:first-child:not(.h-64)');
    await panel.waitFor();
    assert.equal(await panel.evaluate(el => getComputedStyle(el).animationName), 'register-enter');
    assert.equal(await panel.evaluate(el => getComputedStyle(el).getPropertyValue('--tab-offset')), offset + 'px');
    await settle(tabs);
    assert((await tabs.getByRole('link', { name: label }).boundingBox()).height >= 54);
    const delta = await tabs.evaluate(nav => {
      const active = nav.querySelector('[aria-current]').getBoundingClientRect();
      const marker = getComputedStyle(nav, '::before');
      const left = nav.getBoundingClientRect().left + parseFloat(marker.left) + new DOMMatrix(marker.transform).m41;
      return left + parseFloat(marker.width) / 2 - active.left - active.width / 2;
    });
    assert(Math.abs(delta) < 1, 'Mobile tab marker is misaligned');
  }
  await open.tap();
  assert.notEqual(await drawer.evaluate(el => getComputedStyle(el).transitionDuration), '0s');
  await page.keyboard.press('Escape');
  await drawer.waitFor({ state: 'hidden' });
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}
async function checkWeekMotion(page, route) {
  const next = page.getByRole('button', { name: 'Nästa vecka', exact: true });
  const previous = page.getByRole('button', { name: 'Föregående vecka', exact: true });
  await next.waitFor();
  const position = await next.boundingBox();
  async function checkMove(button, direction) {
    await button.click();
    await page.waitForFunction(direction => document.getAnimations().some(animation => {
      const effect = animation.effect;
      return effect?.target?.tagName === 'DIV' &&
        effect.getKeyframes()[0]?.transform === 'translateX(' + direction * 12 + 'px)';
    }), direction, { timeout: 5000 });
    const after = await next.boundingBox();
    assert(Math.abs(position.x - after.x) < 1 && Math.abs(position.y - after.y) < 1, route + ': navigation moved');
  }
  await checkMove(next, 1);
  await checkMove(previous, -1);
  if (route !== 'franvaro') {
    let release;
    page.context().delayWeek = new Promise(resolve => { release = resolve; });
    const waiting = page.waitForRequest(req => req.url().includes('/rest/v1/vikariepass?'));
    await next.click();
    const delayedRequest = await waiting;
    await page.locator('.period-loading').waitFor();
    if (route === 'utskick') assert(await page.getByRole('button', { name: 'Skicka mail' }).isDisabled());
    await previous.click();
    await page.locator('.period-loading').waitFor({ state: 'hidden' });
    release();
    await (await delayedRequest.response()).finished();
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await page.locator('.period-loading').count(), 0, 'Late data must not replace the chosen week');
    if (route === 'vikariepass') assert(await page.locator('.ad-shift:visible').count() > 0);
    else assert(await page.getByRole('button', { name: 'Skicka mail' }).isEnabled());
  }
}
async function checkRegisterTabs(page) {
  const nav = page.getByRole('navigation', { name: 'Personregister' });
  const links = nav.getByRole('link');
  const panel = page.locator('.register-panel');
  await panel.waitFor();
  const initial = await nav.boundingBox();
  async function checkActive(heading) {
    await panel.getByRole('heading', { name: heading, exact: true }).waitFor();
    const aligned = await nav.evaluate(async el => {
      await Promise.all(el.getAnimations({ subtree: true }).map(animation => animation.finished));
      const marker = getComputedStyle(el, '::before');
      const active = el.querySelector('a[aria-current]').getBoundingClientRect();
      const x = el.getBoundingClientRect().left + new DOMMatrix(marker.transform).m41;
      return Math.abs(x - active.left) < 1 && Math.abs(parseFloat(marker.width) - active.width) < 1;
    });
    assert(aligned, 'Register marker must align with the active link');
    assert.deepEqual(await nav.boundingBox(), initial, 'Tab bar moved while changing lists');
  }
  await checkActive('Vikarier');
  await links.nth(1).click();
  await links.nth(2).click();
  await checkActive('Admin-konton');
  await page.goBack();
  await checkActive('Personal');
  assert.equal(await panel.evaluate(el => getComputedStyle(el).getPropertyValue('--tab-offset')), '-12px');
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await links.first().press('Enter');
  await checkActive('Vikarier');
  const mobile = page.viewportSize().width < 1024;
  assert.equal(await panel.evaluate(el => getComputedStyle(el).animationName), mobile ? 'register-enter' : 'none');
  assert.equal(await nav.evaluate(el => getComputedStyle(el, '::before').transitionDuration.split(',')[0]), mobile ? '0.3s' : '0s');
  await page.emulateMedia({ reducedMotion: 'no-preference' });
}
async function checkDialog(page, name) {
  const dialog = page.getByRole('dialog').last();
  await dialog.waitFor();
  const body = dialog.locator('.app-dialog-body');
  const timeFieldsFit = await dialog.locator('.admin-time-grid').evaluateAll(grids => grids.every(grid => {
    const bounds = grid.getBoundingClientRect();
    const inputs = [...grid.querySelectorAll('input[type="time"]')].map(input => input.getBoundingClientRect());
    return inputs.every(rect => rect.left >= bounds.left - 1 && rect.right <= bounds.right + 1) &&
      inputs.every((rect, i) => inputs.slice(i + 1).every(other => rect.right <= other.left || other.right <= rect.left || rect.bottom <= other.top || other.bottom <= rect.top));
  }));
  assert(timeFieldsFit, `${name}: time fields overlap`);
  if (await dialog.locator('.admin-time-grid').count()) {
    await dialog.locator('.admin-time-grid').first().scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${output}/${name}-times.png` });
  }
  const last = dialog.getByRole('button').last();
  await last.scrollIntoViewIfNeeded();
  await last.click({ trial: true });
  const rect = await dialog.boundingBox();
  assert(rect.y >= -1 && rect.y + rect.height <= page.viewportSize().height + 1, `${name}: dialog outside viewport`);
  const metrics = await body.evaluate(el => ({ top: el.scrollTop, max: el.scrollHeight - el.clientHeight }));
  if (metrics.max > 4) {
    await body.evaluate(el => { el.scrollTop = 0; });
    await body.hover();
    await page.mouse.wheel(0, 700);
    await page.waitForFunction(() => [...document.querySelectorAll('.app-dialog-body')].some(el => el.scrollTop > 0));
  }
  await last.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${output}/${name}.png` });
  await page.keyboard.press('Escape');
  await dialog.waitFor({ state: 'hidden' });
}
(async () => {
  const browser = await chromium.launch({ channel: 'msedge', headless: true });
  try {
    for (const [width, height] of [[1440, 500], [320, 568], [390, 844], [768, 600]]) {
      const context = await prepare(browser, width, height);
      const page = await context.newPage();
      const errors = [];
      page.on('pageerror', error => errors.push(error.message));
      for (const route of ['vikariepass', 'franvaro', 'register/vikarier', 'register/personal', 'register/konton', 'import', 'historik', 'utskick', 'export', 'datastadning', 'notiser']) {
        context.testSuggestions = route === 'vikariepass' && width < 768;
        await page.goto(`http://127.0.0.1:5178/admin/${route}`);
        await page.locator('.admin-content').waitFor();
        await page.waitForFunction(() => document.querySelector('.admin-content')?.innerText.trim().length > 15);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${route} ${width}: page overflow`);
        if (['vikariepass', 'franvaro', 'utskick'].includes(route)) await checkWeekMotion(page, route);
        if (route === 'vikariepass') {
          if (width < 768) {
            const day = page.getByTestId('mobile-staffing-day');
            const summary = day.locator('summary').filter({ hasText: 'Frånvaro utan pass (5)' });
            const suggestions = day.locator('details button');
            await summary.waitFor({ timeout: 5000 });
            assert.equal(await suggestions.first().isVisible(), false);
            await summary.tap();
            assert.equal(await suggestions.count(), 5);
            await suggestions.last().tap();
            await page.getByRole('dialog').waitFor();
            await page.keyboard.press('Escape');
            await page.getByRole('dialog').waitFor({ state: 'hidden' });
            await summary.tap();
            assert.equal(await suggestions.first().isVisible(), false);
          }
          await checkShiftSelection(page, width < 1024);
          await page.getByRole('button', { name: /^\+ Pass$/ }).first().click();
          await page.getByRole('button', { name: /Veckopass/ }).click();
          await checkDialog(page, `week-${width}`);
          await page.goto('http://127.0.0.1:5178/admin/vikariepass?pass=pass-0');
          await checkDialog(page, `details-${width}`);
        }
        if (route === 'franvaro') {
          if (width < 768) {
            assert.equal(await page.getByRole('searchbox').count(), 0);
            await page.getByRole('button', { name: 'Sök', exact: true }).tap();
            await page.getByRole('searchbox').fill(people[0].namn);
            await page.getByRole('button', { name: 'Rapport och historik' }).tap();
          }
          const report = page.getByRole('region', { name: 'Frånvarorapport', exact: true });
          const reportToggle = report.getByRole('button', { name: /Frånvaro och bemanning/ });
          assert.equal(await reportToggle.getAttribute('aria-expanded'), 'false');
          assert((await report.boundingBox()).height < 130, 'Collapsed report stays compact');
          await reportToggle.click();
          await report.getByRole('button', { name: 'Visa rapportdetaljer' }).waitFor();
          if (width >= 768) await page.getByRole('searchbox').fill(people[0].namn);
          assert.equal(await report.locator('dl > div').filter({ has: page.getByText('Unika frånvarande', { exact: true }) }).locator('dd').innerText(), '1');
          assert.equal(await report.locator('dl > div').filter({ has: page.getByText('Unika bokade vikarier', { exact: true }) }).locator('dd').innerText(), '1');
          await report.getByLabel('Rapportperiod').selectOption('day');
          await report.getByLabel('Rapportdatum').fill(date);
          await report.getByRole('button', { name: 'Visa rapportdetaljer' }).waitFor();
          await report.getByLabel('Rapportperiod').selectOption('month');
          await report.getByLabel('Månad', { exact: true }).fill(date.slice(0, 7));
          await report.getByRole('button', { name: 'Visa rapportdetaljer' }).waitFor();
          await report.getByLabel('Rapportperiod').selectOption('custom');
          await report.getByLabel('Från datum', { exact: true }).fill(date);
          await report.getByLabel('Till datum', { exact: true }).fill(date);
          await report.getByRole('button', { name: 'Visa rapportdetaljer' }).click();
          await report.getByRole('columnheader', { name: 'Unika vikarier', exact: true }).waitFor();
          await report.getByLabel('Detaljvy').selectOption('people');
          await report.getByText(`${people[0].namn} · Åk.1`, { exact: true }).waitFor();
          await report.getByLabel('Detaljvy').selectOption('substitutes');
          await report.getByText('1 dagar · 1 pass', { exact: true }).waitFor();
          await report.getByLabel('Detaljvy').selectOption('absences');
          await report.getByText(people[0].namn, { exact: true }).waitFor();
          assert.equal(await report.locator('li').count(), 1);
          assert(await report.evaluate(el => el.scrollWidth <= el.clientWidth), `report ${width}: overflow`);
          await page.screenshot({ path: `${output}/absence-report-${width}.png` });
          context.reportFailure = true;
          await report.getByRole('button', { name: 'Uppdatera rapport' }).click();
          await report.getByText('Rapporten kunde inte hämtas. Försök igen.').waitFor();
          assert.equal(await report.locator('dl').count(), 0, 'Do not present stale or zero totals after failure');
          context.reportFailure = false;
          context.reportPagination = true;
          context.reportPages = 0;
          await report.getByRole('button', { name: 'Uppdatera rapport' }).click();
          await report.getByText(/501 frånvaroposter/).waitFor();
          assert.equal(context.reportPages, 2, 'Fetch every result page');
          assert.equal(await report.locator('dl > div').filter({ has: page.getByText('Persondagar', { exact: true }) }).locator('dd').innerText(), '1');
          context.reportPagination = false;
          await report.getByLabel('Från datum', { exact: true }).fill('2027-12-31');
          await report.getByText('Välj ett giltigt datumintervall på högst 366 dagar.').waitFor();
          await report.getByLabel('Rapportperiod').selectOption('week');
          await reportToggle.click();
          assert.equal(await report.getByLabel('Rapportperiod').isVisible(), false);
          if (width < 768) await page.getByRole('button', { name: 'Sök', exact: true }).tap();
          await page.getByRole('searchbox').fill('');
          if (width < 768) await page.getByRole('button', { name: 'Sök', exact: true }).tap();
          const card = page.locator('article:visible').filter({ hasText: people[0].namn });
          await card.getByRole('button', { name: 'Öppna pass', exact: true }).waitFor();
          assert.equal(await card.getByRole('button', { name: 'Markera löst', exact: true }).isVisible(), false);
          await card.locator('summary').click();
          await card.getByRole('button', { name: 'Markera löst', exact: true }).waitFor();
          await card.getByRole('button', { name: 'Redigera', exact: true }).click();
          await checkDialog(page, `absence-edit-${width}`);
          await card.locator('summary').click();
          assert(await card.evaluate(el => el.scrollWidth <= el.clientWidth), `absence ${width}: card overflow`);
          await page.locator('article:visible').filter({ hasText: people[0].namn }).getByText('bemannat', { exact: true }).waitFor();
          await page.locator('article:visible').filter({ hasText: people[1].namn }).getByText('Vikarie behövs ej', { exact: true }).waitFor();
          await page.getByRole('button', { name: '+ Ny frånvaro', exact: true }).click();
          await checkDialog(page, `absence-${width}`);
        }
        if (route === 'register/vikarier') await checkRegisterTabs(page);
        if (route === 'utskick') {
          await page.getByRole('button', { name: 'Skicka mail', exact: true }).click();
          const review = page.getByRole('dialog', { name: 'Kontrollera fortsatt frånvaro' });
          await review.getByText(followUpPerson.namn, { exact: true }).waitFor();
          const proceed = review.getByRole('button', { name: 'Fortsätt till mail' });
          assert.equal(await proceed.isDisabled(), true);
          await page.screenshot({ path: `${output}/follow-up-${width}.png` });
          await review.getByRole('checkbox').check();
          assert.equal(await proceed.isEnabled(), true);
          await review.getByRole('checkbox').uncheck();
          assert.equal(await proceed.isDisabled(), true);
          await review.getByRole('button', { name: 'Registrera frånvaro' }).click();
          const registration = page.getByRole('dialog', { name: 'Ny frånvaro' });
          await registration.waitFor();
          assert.equal(await registration.locator('select').first().inputValue(), followUpPerson.id);
          assert.equal(await registration.locator('input[type="date"]').first().inputValue(), date);
          await page.keyboard.press('Escape');
        }
        await page.screenshot({ path: `${output}/${route.replaceAll('/', '-')}-${width}.png` });
      }
      if (width < 1024) await checkMobileNavigation(page);
      for (const route of ['/demo/vikarie', '/admin/beta/start', '/admin/beta/franvaro', '/admin/beta/bemanning', '/admin/beta/utskick']) {
        await page.goto(`http://127.0.0.1:5178${route}`);
        await page.waitForURL('**/admin/vikariepass');
        await page.locator('.admin-content').waitFor();
        assert.equal(await page.locator('a[href*="/beta"],a[href*="/demo"]').count(), 0);
      }
      assert.deepEqual(errors, []);
      console.log(`PASS ${width}x${height}: admin routes, retired links, week/absence/details scrolling and reachable buttons`);
      await context.close();
    }
  } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
