// Synthetic Access origin. No browser traffic leaves Playwright.
import { readFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { serve } from './worker.mjs';

export async function checkHosted(browser, songs) {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  const env = { HOST:'app.invalid', TEAM:'demo', AUD:'local', OWNER:'test@example.invalid',
    ASSETS: { async fetch(req) {
      const file = new URL(req.url).pathname;
      const type = {html:'text/html',js:'text/javascript',css:'text/css',png:'image/png',webmanifest:'application/manifest+json'}[file.split('.').pop()];
      const bytes = await readFile(new URL('./dist' + file, import.meta.url));
      return new Response(bytes, {headers:{'content-type':type}});
    } } };
  const jwt = await new SignJWT({email:env.OWNER,type:'app'}).setProtectedHeader({alg:'RS256'})
    .setSubject('123').setIssuer('https://demo.cloudflareaccess.com').setAudience(env.AUD)
    .setExpirationTime('10m').sign(privateKey);
  for (const width of [1280,390]) {
    const ctx = await browser.newContext({viewport:{width,height:800}, serviceWorkers:'block'});
    const page = await ctx.newPage();
    const unexpected = [];
    let owner = false;
    await ctx.route('**/*', async route => {
      const r = route.request();
      if (new URL(r.url()).origin !== 'https://app.invalid' || r.method() !== 'GET' || r.postData() ||
          new URL(r.url()).search || !/^\/(index.html|manifest.webmanifest|sonaris-\d+.png|src\/(main.js|queue.js|library.js|sheets.js|estimate.js|player.css))?$/.test(new URL(r.url()).pathname)) {
        unexpected.push(r.method());
        return route.abort();
      }
      const res = await serve(new Request(r.url(), {headers: owner ? {'Cf-Access-Jwt-Assertion':jwt} : {}}),env,()=>publicKey);
      await route.fulfill({status:res.status,headers:Object.fromEntries(res.headers),body:Buffer.from(await res.arrayBuffer())});
    });
    const url = 'https://app.invalid/';
    assert.equal((await page.goto(url)).status(),403);
    owner = true;
    await page.goto(url);
    await page.waitForSelector('[data-ready]');
    assert.equal(await page.locator('.track').count(), 0);
    assert.match(await page.innerText('.library'), /同期されません/);
    await page.setInputFiles('#picker', songs);
    await page.waitForSelector('.track');
    await page.waitForFunction(() => document.querySelectorAll('.track').length === 3);
    await page.reload();
    await page.waitForSelector('[data-ready]');
    assert.equal(await page.locator('.track').count(), 3);
    const label = width === 1280 ? 'pc' : 'phone';
    await page.screenshot({path:'test-output/host-' + label + '.jpg',quality:88});
    if (width === 1280) {
      const shot = () => page.screenshot({clip:{x:0,y:0,width:1280,height:65}});
      const first = await shot();
      await page.waitForTimeout(2100);
      assert.ok(!first.equals(await shot()));
      await page.click('#ambient');
      await page.mouse.move(0,0);
      await page.waitForTimeout(500);
      const stopped = await shot();
      await page.waitForTimeout(1100);
      assert.ok(stopped.equals(await shot()));
    }
    owner = false;
    assert.equal((await page.reload()).status(),403);
    assert.deepEqual(unexpected, []);
    await ctx.close();
  }
}
