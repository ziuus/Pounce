import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { execFileSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
const npmCli = process.env.npm_execpath;
assert(npmCli, 'Run this check using npm run test:package');
const scratch = await mkdtemp(join(tmpdir(), 'pounce-package-smoke-'));

function npm(args, cwd) {
  return execFileSync(process.execPath, [npmCli, ...args], {
    cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'inherit']
  });
}

try {
  // Use the real package lifecycle, not a source import or mocked tarball.
  const packed = JSON.parse(npm(['pack','--json','--pack-destination',scratch],root))[0];
  assert.equal(packed.name, 'pounce-core');
  const files = new Set(packed.files.map(file=>file.path));
  for (const name of [
    'dist/src/index.js','dist/src/index.d.ts',
    'dist/extension/chrome/manifest.json','dist/extension/firefox/manifest.json'
  ]) assert(files.has(name), `Archive missing ${name}`);
  assert(![...files].some(path=>path.startsWith('dist/test/')));
  const archive = join(scratch, packed.filename);

  await writeFile(join(scratch,'package.json'), JSON.stringify({
    name:'pounce-isolated-consumer',private:true,type:'module'
  }));
  npm(['install','--ignore-scripts','--no-audit','--no-fund','--no-package-lock','--offline',archive],scratch);

  await writeFile(join(scratch,'consumer.mjs'), `
import assert from 'node:assert/strict';
import {searchTargets} from 'pounce-core';
const result=searchTargets(
  [{id:'settings',label:'Settings',primaryAction:true},
   {id:'secure',label:'Security Settings',hidden:true}],
  'set',{usageHistory:new Map([['settings',3]])});
assert.equal(result.length,1);
assert.equal(result[0].target.id,'settings');
assert.equal(result[0].hint,'1');
assert.equal(result[0].usageCount,3);
const many=searchTargets(Array.from({length:12},(_,i)=>({id:String(i),label:'Item'})),'item');
assert.deepEqual(many.map(item=>item.hint),Array.from({length:12},(_,i)=>String(i+1).padStart(2,'0')));
assert.equal(new Set(many.map(item=>item.hint)).size,12);
const multilingual=searchTargets(
  [{id:'bath',label:'കുളി',primaryAction:true},{id:'bird',label:'കിളി'}], 'കിളി');
assert.deepEqual(multilingual.map(item=>item.target.id), ['bird']);
const canonical=searchTargets([{id:'plain',label:'Cafe'},{id:'accent',label:'Café'}], 'CAFE\\u0301');
assert.deepEqual(canonical.map(item=>item.target.id), ['accent']);
const fuzzy=searchTargets([{id:'different',label:'吉 野 田'},{id:'ordered',label:'𠮷 野 田'}], '𠮷田');
assert.deepEqual(fuzzy.map(item=>[item.target.id,item.matchTier]), [['ordered','fuzzy']]);
console.log('Installed ESM import, fixed-width hints and Unicode matching passed.');
`);
  execFileSync(process.execPath,[join(scratch,'consumer.mjs')],{cwd:scratch,stdio:'inherit'});

  await writeFile(join(scratch,'consumer.mts'), `
import {searchTargets,type Target,type HintedTarget} from 'pounce-core';
const target: Target = {id:'fixture',label:'Fixture'};
const result: HintedTarget[] = searchTargets([target],'fix');
const hint: string = result[0]!.hint;
// @ts-expect-error target label must be text
searchTargets([{id:'invalid',label:1}],'fix');
void hint;
`);
  execFileSync(process.execPath,[
    join(root,'node_modules','typescript','bin','tsc'),
    '--noEmit','--strict','--target','ES2022','--module','NodeNext','--moduleResolution','NodeNext',
    join(scratch,'consumer.mts')
  ],{cwd:scratch,stdio:'inherit'});
  const bytes=await readFile(archive);
  console.log(`Installed strict NodeNext declarations passed; archive ${bytes.length} bytes SHA256 ${createHash('sha256').update(bytes).digest('hex')}`);
} finally {
  await rm(scratch,{recursive:true,force:true});
}
