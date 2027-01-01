import { chromium } from 'playwright';
import { pathToFileURL } from 'node:url';
import assert from 'node:assert/strict';
import {mkdirSync} from 'node:fs';
mkdirSync('test-output',{recursive:true});
const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
function silence(name, seconds=6){
  const size=44100*4*seconds;
  const buffer=Buffer.alloc(size+44);
  buffer.write('RIFF');buffer.write('WAVEfmt ',8);buffer.write('data',36);
  for(const [k,v] of [[4,size+36],[16,16],[24,44100],[28,176400],[40,size]])buffer.writeUInt32LE(v,k);
  for(const [k,v] of [[20,1],[22,2],[32,4],[34,16]])buffer.writeUInt16LE(v,k);
  return {name:name+'.wav',mimeType:'audio/wav',buffer};
}
try {
  for(const width of [1024,390]){
    const p=await browser.newPage({viewport:{width,height:800},hasTouch:width===390});
    const requests=[];
    p.on('request',r=>requests.push(r.url()));
    await p.goto(pathToFileURL('practice/mixer.html').href);
    const files=['harmonic','percussive','residual'].map(n=>silence(n));
    await p.setInputFiles('#files',files);
    await p.waitForSelector('#play:enabled');
    await p.click('#play');
    await p.waitForFunction(()=>Number(document.querySelector('#seek').value)>0.05);
    await p.getByLabel('持続音のソロ').click();
    await p.getByLabel('打撃音の消音').click();
    await p.keyboard.press('5');
    assert.ok(await p.evaluate(()=>parts.every(x=>x.source.buffer.length===264600)&&now()>=3));
    await p.click('#play');
    await p.screenshot({path:'test-output/parts-'+width+'.jpg',quality:88});
    await p.setInputFiles('#files',[files[0],silence('short',1)]);
    await p.waitForFunction(()=>document.querySelector('#status').textContent.startsWith('同じ長さ'));
    assert.equal(await p.locator('.row').count(),3);
    assert.equal(await p.evaluate(()=>document.documentElement.scrollWidth),width);
    assert.equal(requests.length,1);
    await p.close();
  }
}finally{await browser.close()}
