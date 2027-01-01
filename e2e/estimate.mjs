import { createServer } from '../scripts/serve.js';
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

function syntheticPart(seconds, notes) {
  const rate=11025;
  const size=Math.round(rate*seconds)*2;
  const buffer=Buffer.alloc(size+44);
  buffer.write('RIFF');buffer.write('WAVEfmt ',8);buffer.write('data',36);
  for(const [k,v] of [[4,size+36],[16,16],[24,rate],[28,rate*2],[40,size]])buffer.writeUInt32LE(v,k);
  for(const [k,v] of [[20,1],[22,1],[32,2],[34,16]])buffer.writeUInt16LE(v,k);
  for (let i=0;i<size/2;i++) {
    const sample=notes.reduce((s,n)=>s+3000*Math.sin(2*Math.PI*440*2**((n-69)/12)*i/rate),0);
    buffer.writeInt16LE(Math.round(sample),44+2*i);
  }
  return { name:'example.wav',mimeType:'audio/wav',buffer };
}

mkdirSync('test-output',{recursive:true});
execFileSync(process.execPath,['scripts/portable.js','test-output/estimate.html']);
const frame=Buffer.alloc(417);
frame.set([0xff,0xfb,0x90,0x64]);
const browser=await chromium.launch({args:['--autoplay-policy=no-user-gesture-required']});
const server=createServer();
await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
const local='http://127.0.0.1:'+server.address().port+'/';
try {
  for(const [width,url] of [[1280,local],[390,pathToFileURL('test-output/estimate.html').href]]) {
    const p=await browser.newPage({viewport:{width,height:830},hasTouch:width===390});
    const external=[];
    p.on('request',r=>{if(/^https?:/.test(r.url()) && (!r.url().startsWith(local) || r.method()!=='GET' || new URL(r.url()).search)) external.push(r.url())});
    await p.goto(url);
    await p.setInputFiles('#picker',{name:'合成無音.mp3',mimeType:'audio/mpeg',buffer:Buffer.concat(Array(1500).fill(frame))});
    await p.waitForFunction(()=>!document.querySelector('audio').paused && !document.querySelector('#seek').disabled);
    await p.click('#play');
    if(width===390)await p.tap('#mini');
    await p.click('#tab-chords');
    await p.click('.empty button:has-text("入力する")');
    await p.fill('#text','既存のメモ');
    await p.click('#estimate');
    await p.waitForFunction(()=>document.querySelector('#suggestions').textContent.includes('候補がありません'));
    const seconds=await p.locator('audio').evaluate(a=>a.duration);
    await p.setInputFiles('#partPicker',syntheticPart(seconds,[60,64,67]));
    await p.waitForSelector('#appendEstimate');
    assert.match(await p.innerText('#suggestions'),/\[C\]/);
    assert.equal(await p.inputValue('#text'),'既存のメモ');
    await p.screenshot({path:'test-output/chord-'+width+'.jpg',quality:88});
    await p.click('#appendEstimate');
    await p.click('#save');
    await p.waitForSelector('.chordline');
    assert.match(await p.innerText('#sheet'),/既存のメモ/);
    await p.click('#tab-tab');
    await p.click('.empty button:has-text("入力する")');
    await p.setInputFiles('#partPicker',syntheticPart(1,[38]));
    await p.waitForFunction(()=>document.querySelector('#suggestions').textContent.includes('長さが一致しません'));
    assert.ok(await p.isHidden('#appendEstimate'));
    await p.selectOption('#tuning','drop');
    await p.setInputFiles('#partPicker',syntheticPart(seconds,[38]));
    await p.waitForSelector('#appendEstimate');
    assert.match(await p.innerText('#suggestions'),/6弦0F/);
    assert.equal(await p.evaluate(()=>document.querySelector('#editor').scrollWidth <= document.querySelector('#editor').clientWidth),true);
    await p.screenshot({path:'test-output/tab-'+width+'.jpg',quality:88});
    await p.click('#appendEstimate');
    await p.fill('#text',(await p.inputValue('#text'))+'\n手動メモ');
    await p.click('#save');
    await p.waitForSelector('#sheet pre');
    assert.match(await p.innerText('#sheet'),/手動メモ/);
    await p.reload();
    await p.waitForSelector('[data-ready]');
    if(width===390)await p.tap('#mini');
    await p.click('#tab-tab');
    await p.waitForSelector('#sheet pre');
    assert.match(await p.innerText('#sheet'),/手動メモ/);
    await p.click('#tab-chords');
    assert.match(await p.innerText('#sheet'),/既存のメモ/);
    assert.deepEqual(external,[]);
    await p.close();
  }
}finally{server.close();await browser.close()}
