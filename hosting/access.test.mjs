import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPair, SignJWT } from 'jose';
import { serve } from './worker.mjs';

test('未認証・別人・期限切れ・別アプリ・別ホスト・書込を拒否し本人だけ配信', async () => {
  const { privateKey, publicKey } = await generateKeyPair('RS256');
  let count = 0;
  const env = { HOST:'app.invalid', TEAM:'demo', AUD:'local', OWNER:'test@example.invalid',
    ASSETS:{ fetch(req) {
      assert.equal(req.headers.has('Cf-Access-Jwt-Assertion'), false);
      count++;
      return new Response('ok');
    } } };
  const sign = (email=env.OWNER, aud=env.AUD, exp='1m') => new SignJWT({email,type:'app'})
    .setProtectedHeader({alg:'RS256'}).setSubject('123').setIssuer('https://demo.cloudflareaccess.com')
    .setAudience(aud).setExpirationTime(exp).sign(privateKey);
  const call = (jwt, host=env.HOST, method='GET', config=env) => serve(new Request('https://' + host + '/', {
    method, headers: jwt ? {'Cf-Access-Jwt-Assertion':jwt} : {},
  }), config, () => publicKey);
  const valid = await sign();
  for (const args of [[], ['bad'], [await sign('other@example.invalid')], [await sign(undefined,'other')],
    [await sign(undefined,undefined,1)], [valid,'other.invalid'], [valid,env.HOST,'POST'], [valid,env.HOST,'GET',{}]])
    assert.equal((await call(...args)).status, 403);
  assert.equal(count, 0);
  const ok = await call(valid);
  assert.equal(await ok.text(), 'ok');
  assert.match(ok.headers.get('cache-control'), /no-store/);
});
