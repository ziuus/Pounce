import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import test from "node:test";
import vm from "node:vm";
import { parseHTML } from "linkedom";

const bundle = (browser: "chrome" | "firefox") =>
  readFileSync(resolve("dist", "extension", browser, "content.js"), "utf8");

type Listener = (message: unknown, sender: unknown) => unknown;
function fixture(markup: string, browser: "chrome" | "firefox" = "chrome") {
  const parsed = parseHTML("<html><body>" + markup + "</body></html>");
  const document = parsed.document as unknown as Document;
  const window = parsed.window as unknown as Window;
  const listeners: Listener[] = [];
  const roots: ShadowRoot[] = [];
  const focuses: Element[] = [];
  const rects = new Map<Element, DOMRect>();
  const occluded = new Set<Element>();
  let active: Element = document.body;
  let queries = 0;
  let clicks = 0;
  let network = 0;
  const query = document.querySelectorAll.bind(document);
  Object.defineProperty(document, "querySelectorAll", {value: (s: string) => {queries++; return query(s);}});
  Object.defineProperty(document, "activeElement", {get: () => active});
  Object.defineProperty(document, "baseURI", {value: "https://fixture.invalid/"});
  Object.defineProperty(document, "elementFromPoint", {value: (x: number, y: number) =>
    [...rects].find(([e, r])=>e.isConnected&&x>=r.left&&x<r.right&&y>=r.top&&y<r.bottom&&!occluded.has(e))?.[0] ?? document.body});
  Object.defineProperty(window, "innerWidth", {value: 1000, configurable: true});
  Object.defineProperty(window, "innerHeight", {value: 800, configurable: true});
  Object.defineProperty(window, "getComputedStyle", {value: (el: HTMLElement) => el.style, configurable: true});
  const instrument = (el: HTMLElement) => {
    if (Object.prototype.hasOwnProperty.call(el, "focus")) return;
    Object.defineProperty(el, "focus", {value: () => {active=el; focuses.push(el);}});
    Object.defineProperty(el, "click", {value: () => {clicks++;}});
    Object.defineProperty(el, "getBoundingClientRect", {value: () => rects.get(el) ?? {top:0,left:0,right:0,bottom:0,width:0,height:0}});
  };
  const create = document.createElement.bind(document);
  Object.defineProperty(document, "createElement", {value: (tag: string) => {
    const el=create(tag); instrument(el);
    const attach=el.attachShadow.bind(el);
    Object.defineProperty(el,"attachShadow",{value:(opts: ShadowRootInit)=>{const root=attach(opts);roots.push(root);return root;}});
    return el;
  }});
  const place = (el: Element, left: number, top: number, width = 80, height = 20) => {
    instrument(el as HTMLElement);
    rects.set(el,{left,top,right:left+width,bottom:top+height,width,height} as DOMRect);
  };
  [...query("a,button,input,textarea,select,[contenteditable]")].forEach((el,i)=>place(el,20,30+i*30));
  const runtime={id:"pounce-fixture",onMessage:{addListener(l: Listener){listeners.push(l);}}};
  const ctx=vm.createContext({document,window,URL,console,fetch:()=>{network++;throw new Error("network forbidden");},
    ...(browser==="chrome"?{chrome:{runtime}}:{browser:{runtime}})});
  new vm.Script(bundle(browser)).runInContext(ctx);
  const send=(message:unknown={type:"open",inputFirst:false},sender:unknown={id:"pounce-fixture"})=>
    listeners[0]?.(message,sender);
  const root=()=>{const r=roots.at(-1);assert.ok(r);return r;};
  const byId=(id:string)=>{const el=root().querySelector("#"+id);assert.ok(el,id);return el as HTMLInputElement;};
  const keyEvent=(type:string,key:string,el:Element=byId("pounce-search"),trusted=true) => {
    const e=new parsed.window.Event(type,{bubbles:true,cancelable:true}) as unknown as KeyboardEvent;
    Object.defineProperties(e,{key:{value:key},isTrusted:{value:trusted},isComposing:{value:false},
      altKey:{value:false},ctrlKey:{value:false},metaKey:{value:false},shiftKey:{value:false}});
    el.dispatchEvent(e);return e;
  };
  const action=(key:string,el:Element=byId("pounce-search"),trusted=true)=>{keyEvent("keydown",key,el,trusted);keyEvent("keyup",key,el,trusted);};
  const type=(id:string,value:string,trusted=true)=>{
    const el=byId(id); el.value=value;
    const e=new parsed.window.Event("input",{bubbles:true,cancelable:true});
    Object.defineProperty(e,"isTrusted",{value:trusted});el.dispatchEvent(e as unknown as Event);
  };
  const results=()=>[...root().querySelectorAll("[data-pounce-result]")].map(el=>el.textContent);
  return {document,window,listeners,roots,focuses,rects,occluded,place,send,root,byId,action,keyEvent,type,results,
    active:()=>active,setActive:(el:Element)=>{active=el;},queries:()=>queries,clicks:()=>clicks,network:()=>network,
    opened:()=>!!document.querySelector("[data-pounce-overlay]")};
}

test("compiled Chrome and Firefox content scripts wait for an extension-owned command",()=>{
  for(const browser of ["chrome","firefox"] as const){
    const f=fixture('<a id="open" href="/open">Open</a>',browser);
    assert.equal(f.listeners.length,1);assert.equal(f.queries(),0);assert.equal(f.opened(),false);
    f.send({type:"open",inputFirst:false},{id:"unknown"});assert.equal(f.opened(),false);
    f.send({type:"open",inputFirst:false},{id:"pounce-fixture",tab:{id:1}});assert.equal(f.opened(),false);
    f.send();assert.ok(f.opened());assert.equal(f.roots.length,1);assert.equal(f.document.querySelector("[data-pounce-overlay]")?.shadowRoot,null);
    f.action("Escape");assert.equal(f.opened(),false);
    assert.equal(f.network(),0);
  }
});
test("only visible top-page safe controls are ranked; never focus or read form fields",()=>{
  const f=fixture('<a id="docs" href="/docs">Documentation</a><button type="button" id="settings">Settings</button>'+
    '<button type="button" hidden>Hidden</button><div aria-hidden="true"><a href="/hidden">Ancestor hidden</a></div>'+
    '<button type="button" disabled>Disabled</button><div inert><button type="button">Inert</button></div>'+
    '<form><input id="secret" type="password" value="fixture-secret"><button type="submit">Submit</button><a href="/form">Form link</a></form>'+
    '<button form="remote" type="button">Associated form</button><button type="submit">Submit outside</button>'+
    '<a href="javascript:void(0)">Unsafe link</a><a href="/download" download>Download</a>'+
    '<div contenteditable="true"><button type="button">Editable child</button></div>'+
    '<button type="button" id="offscreen">Offscreen</button><button type="button" id="covered">Covered</button>');
  f.place(f.document.querySelector("#offscreen")!,5,1000);
  f.occluded.add(f.document.querySelector("#covered")!);
  f.send();
  assert.deepEqual(f.results(),["1 Documentation","2 Settings"]);
  assert.doesNotMatch(f.root().textContent??"",/fixture-secret|Submit|Hidden|Covered|Inert|Unsafe link/);
  f.type("pounce-search","set");assert.deepEqual(f.results(),["1 Settings"]);
  f.action("Enter");assert.equal(f.active(),f.document.querySelector("#settings"));assert.equal(f.opened(),false);
  assert.equal(f.clicks(),0);assert.equal(f.network(),0);
});
test("numeric hints require explicit Enter, exact fixed width, and trusted input",()=>{
  const f=fixture(Array.from({length:12},(_,i)=>'<button type="button" id="b'+i+'">Item '+(i+1)+'</button>').join(""));
  f.send();assert.equal(f.results().length,12);assert.equal(f.results()[0],"01 Item 1");
  f.type("pounce-hint","1");f.action("Enter",f.byId("pounce-hint"));assert.ok(f.opened());
  f.type("pounce-hint","10");assert.ok(f.opened());
  f.action("Enter",f.byId("pounce-hint"),false);assert.ok(f.opened());
  f.keyEvent("keydown","Enter",f.byId("pounce-hint"));assert.ok(f.opened());
  f.keyEvent("keyup","Enter",f.byId("pounce-hint"));assert.equal(f.active(),f.document.querySelector("#b9"));assert.equal(f.opened(),false);
  assert.equal(f.clicks(),0);
});
test("changed and removed targets cannot be selected from a stale hint",()=>{
  const f=fixture('<button id="old" type="button">Old</button><button id="second" type="button">Second</button>');
  f.send();const old=f.document.querySelector("#old")!;old.remove();
  const replacement=f.document.createElement("button");replacement.type="button";replacement.textContent="Old";f.document.body.append(replacement);f.place(replacement,20,30);
  f.type("pounce-hint","1");f.action("Enter",f.byId("pounce-hint"));
  assert.ok(f.opened());assert.notEqual(f.active(),replacement);assert.match(f.byId("pounce-status").textContent??"",/changed/i);
  f.type("pounce-search","Second");const second=f.document.querySelector("#second")!;second.setAttribute("disabled","");
  f.action("Enter");assert.ok(f.opened());assert.notEqual(f.active(),second);assert.equal(f.clicks(),0);
  f.action("Escape");assert.equal(f.opened(),false);
});
test("no opening in editable fields, Escape restores safe focus, and repeated commands close",()=>{
  const f=fixture('<input id="password" type="password" value="fixture-secret"><div id="unknown" tabindex="0">Unknown host</div><a id="previous" href="/previous">Previous</a>');
  const password=f.document.querySelector("#password")!,previous=f.document.querySelector("#previous")!;
  f.setActive(password);f.send();assert.equal(f.opened(),false);assert.equal(f.queries(),0);assert.equal(f.active(),password);
  f.setActive(f.document.querySelector("#unknown")!);f.send();assert.equal(f.opened(),false);
  f.setActive(previous);f.send({type:"open",inputFirst:true});assert.ok(f.opened());assert.equal(f.active(),f.byId("pounce-search"));
  f.action("Escape");assert.equal(f.active(),previous);assert.equal(f.opened(),false);
  f.send();f.send();assert.equal(f.opened(),false);assert.equal(f.active(),previous);assert.equal(f.clicks(),0);
});
test("changed link destinations and newly hidden or covered targets fail closed",()=>{
  const f=fixture('<a id="link" href="/original">Read</a><button id="other" type="button">Other</button>');
  f.send();const link=f.document.querySelector("#link")!;
  link.setAttribute("href","/changed");f.type("pounce-hint","1");f.action("Enter",f.byId("pounce-hint"));
  assert.ok(f.opened());assert.match(f.byId("pounce-status").textContent??"",/changed/);assert.notEqual(f.active(),link);
  const other=f.document.querySelector("#other")!;f.occluded.add(other);
  f.type("pounce-hint","2");f.action("Enter",f.byId("pounce-hint"));assert.notEqual(f.active(),other);
  f.action("Escape");assert.equal(f.clicks(),0);
});
test("untrusted input cannot change the ranked query and hidden search result cannot focus",()=>{
  const f=fixture('<button id="one" type="button">Alpha</button><button id="two" type="button">Beta</button>');
  f.send();f.type("pounce-search","Beta",false);assert.deepEqual(f.results(),["1 Alpha","2 Beta"]);
  f.type("pounce-search","Beta");assert.deepEqual(f.results(),["1 Beta"]);
  f.document.querySelector("#two")!.setAttribute("hidden","");f.action("Enter");
  assert.ok(f.opened());assert.match(f.byId("pounce-status").textContent??"",/changed/);assert.equal(f.clicks(),0);
  f.action("Escape");
});

test("compiled previews search multilingual labels and focus only the intended control", () => {
  for (const browser of ["chrome", "firefox"] as const) {
    const f = fixture('<button type="button" id="bath">കുളി</button>' +
      '<button type="button" id="bird">കിളി</button><a id="cafe" href="/cafe">Café</a>', browser);
    f.send();
    f.type("pounce-search", "കിളി");
    assert.deepEqual(f.results(), ["1 കിളി"]);
    f.action("Enter");
    assert.equal(f.active(), f.document.querySelector("#bird"));
    assert.equal(f.opened(), false);
    f.send();
    f.type("pounce-search", "CAFE\u0301");
    assert.deepEqual(f.results(), ["1 Café"]);
    f.action("Enter");
    assert.equal(f.active(), f.document.querySelector("#cafe"));
    assert.equal(f.opened(), false);
    assert.equal(f.clicks(), 0);
    assert.equal(f.network(), 0);
  }
});
