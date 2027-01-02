/** Pure rankTargets benchmark; no browser, package install, network or user data. */
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const root = path.dirname(fileURLToPath(import.meta.url));
const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
const blob = bytes => createHash("sha1").update(`blob ${bytes.length}\0`).update(bytes).digest("hex");
const source = {
  baseline: { tree: "df5a3bf18f9d40bd812af5296297093b77e7ff93", blob: "8e6c820268e642a13847d6030fbfd917734a68aa", js: "bf211f6c784433f45f971fc54e1728473f4a6097fe34f5499eae6461d3ddc086" },
  current: { tree: "d03ca116b6afeb8c0029a6525b665e0b8f6211a5", blob: "bac92c0c09876134376b7f6323a359f1843de0c6", js: "703180aefd629b8e29361b82844a5c77f76c315ab1b73ead60863e1e54e24041" },
};
const versions = {};
for (const [name, identity] of Object.entries(source)) {
  const ts = readFileSync(path.join(root, name, "src/index.ts"));
  const jsPath = path.join(root, name, "dist/src/index.js");
  assert.equal(blob(ts), identity.blob);
  assert.equal(sha256(readFileSync(jsPath)), identity.js);
  versions[name] = (await import(pathToFileURL(jsPath))).rankTargets;
  assert.equal(typeof versions[name], "function");
}

// Independent, hand-written tier expectations for this finite vocabulary.
// Historical mistakes are recorded as historical behavior, not correctness.
const queries = [
  { id: "exact-en", text: "Settings" },
  { id: "prefix-en", text: "set" },
  { id: "fuzzy-en", text: "sng" },
  { id: "canonical-accent", text: "  CAFE\u0301  " },
  { id: "malayalam-vowel", text: "കിളി" },
  { id: "no-match", text: "zzqxv" },
];
const vocab = [
  { label: "Settings", both: {"exact-en":"exact","prefix-en":"prefix","fuzzy-en":"fuzzy"} },
  { label: "Settings panel", both: {"exact-en":"exact","prefix-en":"prefix","fuzzy-en":"fuzzy"} },
  { label: "Setup", both: {"prefix-en":"prefix"} },
  { label: "Preset", both: {"prefix-en":"substring"} },
  { label: "Sing", both: {"fuzzy-en":"fuzzy"} },
  { label: "Song", both: {"fuzzy-en":"fuzzy"} },
  { label: "About", both: {} },
  { label: "Cafe", baseline: {"canonical-accent":"exact"}, current: {} },
  { label: "Café", baseline: {}, current: {"canonical-accent":"exact"} },
  { label: "Cafe\u0301 menu", both: {"canonical-accent":"exact"} },
  { label: "Cafè", both: {} },
  { label: "കിളി", both: {"malayalam-vowel":"exact"} },
  { label: "കുളി", baseline: {"malayalam-vowel":"exact"}, current: {} },
  { label: "കിളിക്കൂട്", baseline: {"malayalam-vowel":"exact"}, current: {"malayalam-vowel":"prefix"} },
  { label: "മരം", both: {} },
  { label: "No match", both: {} },
];
const tiers = new Map([["exact",0],["prefix",1],["substring",2],["fuzzy",3]]);
function rng(seed) {
  let x = seed >>> 0;
  return () => { x ^= x << 13; x ^= x >>> 17; x ^= x << 5; return (x >>> 0) / 2 ** 32; };
}
function shuffle(items, random) {
  const a = [...items];
  for (let i = a.length - 1; i > 0; --i) { const j = Math.floor(random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
const sizes = [50,250,1000,5000];
const seed = 0x7e570a21;
function dataset(n) {
  const random = rng(seed ^ n);
  const usage = new Map();
  const items = Array.from({length:n}, (_, i) => {
    const id = `fixture-${n}-${i}`;
    const idx = i % vocab.length;
    const entry = { id, label:vocab[idx].label, primaryAction:random()<0.25, hidden:random()<0.05 };
    if (random() < 0.9) entry.proximity = 1 + Math.floor(random()*15);
    if (random() < 0.7) usage.set(id, Math.floor(random()*4));
    return { entry, vocabIndex:idx };
  });
  const shuffled = shuffle(items,random);
  return { targets:shuffled.map(x=>x.entry), indices:shuffled.map(x=>x.vocabIndex), usage };
}
function expectedList(data, query, version) {
  const out = [];
  data.targets.forEach((target, i)=>{
    if (target.hidden) return;
    const v = vocab[data.indices[i]];
    const tier = (v.both || v[version])[query.id];
    if (tier) out.push({id:target.id,tier,primary:!!target.primaryAction,usage:data.usage.get(target.id)??0,proximity:target.proximity??Infinity,index:i});
  });
  out.sort((a,b)=> tiers.get(a.tier)-tiers.get(b.tier) || Number(b.primary)-Number(a.primary) || b.usage-a.usage ||
    (a.proximity===b.proximity?0:a.proximity<b.proximity?-1:1) || a.index-b.index);
  return out;
}
function verifyResult(result, expected, context) {
  assert.equal(result.length, expected.length, context + ": count");
  for(let i=0;i<expected.length;i++){
    const a=result[i], b=expected[i];
    if(a.target.id!==b.id || a.matchTier!==b.tier || a.usageCount!==b.usage || a.originalIndex!==b.index)
      throw new Error(`${context} result ${i}: ${JSON.stringify([a.target.id,a.matchTier,a.usageCount,a.originalIndex])} expected ${JSON.stringify([b.id,b.tier,b.usage,b.index])}`);
  }
}
const cases=[];
for(const n of sizes){
  const data=dataset(n);
  const before=JSON.stringify(data.targets), usageBefore=JSON.stringify([...data.usage]);
  for(const query of queries){
    const expected={baseline:expectedList(data,query,"baseline"),current:expectedList(data,query,"current")};
    for(const version of Object.keys(versions))
      verifyResult(versions[version](data.targets,query.text,{usageHistory:data.usage}),expected[version],`preflight ${n} ${query.id} ${version}`);
    cases.push({n,query,data,before,usageBefore,expected,raw:[]});
  }
}

// Small independent checks from the established #4 fixture logic, no test-suite rerun.
const ids = (fn,labels,q) => fn(labels.map(([id,label,proximity])=>({id,label,proximity})),q).map(x=>[x.target.id,x.matchTier]);
assert.deepEqual(ids(versions.current,[["bath","കുളി",1],["bird","കിളി",20],["nest","കിളിക്കൂട്",30]],"കിളി"),[["bird","exact"],["nest","prefix"]]);
assert.deepEqual(ids(versions.current,[["plain","Cafe",1],["grave","Cafè",2],["acute","Café",20],["decomposed","Cafe\u0301 menu",30]],"  CAFE\u0301  "),[["acute","exact"],["decomposed","exact"]]);
assert.deepEqual(ids(versions.current,[["different","吉 野 田",1],["ordered","𠮷 野 田",20],["reversed","田 野 𠮷",30]],"𠮷田"),[["ordered","fuzzy"]]);
assert.deepEqual(ids(versions.baseline,[["bath","കുളി",1],["bird","കിളി",20],["nest","കിളിക്കൂട്",30]],"കിളി"),[["bath","exact"],["bird","exact"],["nest","exact"]]);
const warmup=12, repeats=40;
function run(c, version, measure) {
  const start=process.hrtime.bigint();
  const results=versions[version](c.data.targets,c.query.text,{usageHistory:c.data.usage});
  const duration=Number(process.hrtime.bigint()-start)/1e6;
  verifyResult(results,c.expected[version],`${c.n}/${c.query.id}/${version}`);
  return measure?duration:null;
}
const ordering=rng(seed^0x9e3779b9);
for(let round=0;round<warmup+repeats;round++){
  const measuring=round>=warmup;
  const r=measuring?round-warmup:round;
  for(const i of shuffle(cases.map((_,i)=>i),ordering)){
    const c=cases[i];
    const names=(r+i)%2===0?["baseline","current"]:["current","baseline"];
    const pair={round:r,order:names.join("→")};
    for(const name of names) pair[name]=run(c,name,measuring);
    if(measuring)c.raw.push(pair);
  }
}
const pct=(numbers,p)=>[...numbers].sort((a,b)=>a-b)[Math.ceil(p*numbers.length)-1];
const stats=arr=>({p50_ms:pct(arr,.5),p95_ms:pct(arr,.95),min_ms:Math.min(...arr),max_ms:Math.max(...arr)});
const result=[];
for(const c of cases){
  assert.equal(JSON.stringify(c.data.targets),c.before);
  assert.equal(JSON.stringify([...c.data.usage]),c.usageBefore);
  assert.equal(c.raw.length,repeats);
  assert.equal(c.raw.filter(x=>x.order==="baseline→current").length,repeats/2);
  assert.equal(c.raw.filter(x=>x.order==="current→baseline").length,repeats/2);
  const a=c.raw.map(x=>x.baseline), b=c.raw.map(x=>x.current);
  const delta=c.raw.map(x=>x.current-x.baseline);
  result.push({size:c.n,query:c.query.id,text:c.query.text,visible_targets:c.data.targets.filter(x=>!x.hidden).length,
    result_count:{baseline:c.expected.baseline.length,current:c.expected.current.length},
    baseline:stats(a),current:stats(b),paired_delta:stats(delta),raw:c.raw});
}
const output={source,environment:{node:process.version,v8:process.versions.v8,platform:os.platform(),kernel:os.release(),arch:os.arch(),cpu:os.cpus()[0]?.model??"unknown",logical_processors_reported:os.cpus().length,available_parallelism:os.availableParallelism(),compiler:"cached TypeScript 5.7.3",timestamp_utc:new Date().toISOString()},
  method:{seed:`0x${seed.toString(16)}`,sizes,queries,warmup_pairs_per_cell:warmup,measured_pairs_per_cell:repeats,clock:"process.hrtime.bigint",quantile:"nearest rank",paired_order:"AB/BA alternates per cell; deterministic shuffled cell order each round",timed:"only rankTargets invocation; result verification outside timer",controls:"independent finite-vocabulary tier table and independent order comparator; small expected Unicode fixtures",fictional:true,shared_host:true},
  results:result};
writeFileSync(path.join(root,"measurements.json"),JSON.stringify(output,null,2)+"\n",{flag:"wx"});
for(const x of result)console.log([x.size,x.query,x.result_count.baseline,x.result_count.current,x.baseline.p50_ms.toFixed(3),x.current.p50_ms.toFixed(3),x.baseline.p95_ms.toFixed(3),x.current.p95_ms.toFixed(3)].join("\t"));
console.log(`Verified ${cases.length} cells, ${cases.length*warmup*2} warmup calls and ${cases.length*repeats*2} measured calls.`);
