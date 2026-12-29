import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import { readFile } from "node:fs/promises";

const source = await readFile(new URL("../src/75-composer.js",import.meta.url),"utf8");

function setup(draft = "") {
  const events = [], listeners = {}, state = {};
  const document = {
    defaultView: {InputEvent: class { constructor(type, init){Object.assign(this,{type},init);} }},
    querySelectorAll(sel){ return sel.includes("textarea") ? [input] : []; },
    addEventListener(type, fn){listeners[type] = fn;}, readyState: "loading"
  };
  const input = {
    ownerDocument:document, isConnected:true, value:draft, maxLength:-1,
    selectionStart:draft.length, selectionEnd:draft.length, focus(){},
    closest(){return null;}, getClientRects(){return [{}];},
    setRangeText(text,start,end){
      this.value=this.value.slice(0,start)+text+this.value.slice(end);
      this.setSelectionRange(start+text.length,start+text.length);
    },
    setSelectionRange(start,end){this.selectionStart=start;this.selectionEnd=end;},
    dispatchEvent(e){events.push(e);}
  };
  const c = vm.runInNewContext(source+"\nComposerTools",{
    document, state, setInterval(){},isStopControl:b=>b.stop
  });
  return {c, input, state, events, document, listeners};
}

test("inserting a snippet preserves both sides of a Chinese draft and fires a single native input",()=>{
  const {input,c,events}=setup("小七正在做饭🍰");
  input.setSelectionRange(2,2);
  c.insert(input,"和婚后");
  assert.equal(input.value,"小七和婚后正在做饭🍰");
  assert.equal(input.selectionStart,5);
  assert.deepEqual(events.map(e=>[e.type,e.data,e.bubbles]),[["input","和婚后",true]]);
});

test("selected text survives, multiple snippets insert consecutively, line endings normalize",()=>{
  const {input,c}=setup("abcd");
  input.setSelectionRange(1,3);
  c.insert(input,"X\r\nY");
  c.insert(input,"!");
  assert.equal(input.value,"abcX\nY!d");
});

test("search is a reversible visible prefix on this draft only and leaves the original selection intact",()=>{
  const {input,c,events}=setup("核对原著中的日期");
  input.setSelectionRange(1,4);
  assert.equal(c.insert(input,"",true),true);
  assert.ok(input.value.startsWith(c.SEARCH));
  assert.ok(!input.value.includes("sujiu"));
  assert.equal(input.value.slice(input.selectionStart,input.selectionEnd),"对原著");
  assert.equal(c.insert(input,"",true),false);
  assert.equal(input.value,"核对原著中的日期");
  assert.deepEqual([input.selectionStart,input.selectionEnd],[1,4]);
  assert.equal(events.length,2);
});

test("an edited or relocated search request is not removed or duplicated",()=>{
  const {input,c}=setup();
  input.value="先说一个条件。"+c.SEARCH;
  const before=input.value;
  assert.throws(()=>c.insert(input,"",true),/已有/);
  assert.equal(input.value,before);
});

test("IME, disabled, detached, read-only and overlong inputs are never overwritten",()=>{
  const {input,c,listeners,state,events}=setup("草稿");
  c.init();
  listeners.compositionstart({target:input});
  assert.throws(()=>c.insert(input,"x"),/不可用/);
  listeners.compositionend({target:input});
  for(const key of ["readOnly","disabled","isConnected"]){
    input[key]=key!=="isConnected";
    assert.throws(()=>c.insert(input,"x"),/不可用/);
    input[key]=key==="isConnected";
  }
  for (const key of ["compressionInProgress","branchInProgress"]) {
    state[key]=true;
    assert.throws(()=>c.insert(input,"x"),/不可用/);
    state[key]=false;
  }
  input.maxLength=2;
  assert.throws(()=>c.insert(input,"x"),/长度/);
  assert.equal(input.value,"草稿");
  assert.equal(events.length,0);
});

test("a hidden native transport, editor and ambiguous visible composers are excluded",()=>{
  const {input,c,document}=setup("abc");
  const hidden={...input,closest(){return {};}};
  const invisible={...input,getClientRects(){return [];}};
  document.querySelectorAll=()=>[hidden,invisible];
  assert.equal(c.findInput(document),null);
  document.querySelectorAll=()=>[input,hidden,invisible];
  assert.equal(c.findInput(document),input);
  document.querySelectorAll=()=>[input,{...input}];
  assert.equal(c.findInput(document),null);
  assert.throws(()=>c.insert(input,"x"),/不可用/);
});

function turn(user, text, evidence=""){
  return {
    textContent:text,
    classList:{contains:cls=>user&&cls==="user-turn"},
    querySelector(selector){
      if(selector.includes("ms-search-entry-point") && evidence==="search")return {};
      if(selector.includes("ms-grounding-sources") && evidence==="sources")return {};
      return null;
    },
    querySelectorAll(selector){
      if(selector.includes(".step-item"))return evidence==="step" ? [
        {querySelector:s=>s===".step-icon"?{textContent:"search"}:{}}
      ]:[];
      return user?[]:[{closest:()=>null}];
    }
  };
}

test("only tool evidence in the current requested exchange counts, not old hits, links or claims",()=>{
  const {c}=setup();
  const old=turn(true,c.SEARCH), latest=turn(true,c.SEARCH+" 这轮");
  const turns=[old,turn(false,"old","search"),latest,turn(false,"我查过了 https://example.org")];
  const doc={querySelectorAll:()=>turns,querySelector:()=>null};
  assert.match(c.searchStatus(doc,old),/未检测/);
  assert.equal(c.searchStatus(doc,latest),"");
  turns[3]=turn(false,"source","sources");
  assert.match(c.searchStatus(doc),/未确认/);
  turns[3]=turn(false,"activity","step");
  assert.match(c.searchStatus(doc),/已检测到搜索步骤/);
  turns[3]=turn(false,"entry","search");
  assert.match(c.searchStatus(doc),/已检测到搜索记录/);
  turns.push(turn(true,"普通对话"),turn(false,"正常回答"));
  assert.equal(c.searchStatus(doc),"");
});

test("while native Stop is visible, the indicator waits without clicking any control",()=>{
  const {c}=setup();
  const doc={querySelectorAll:()=>[turn(true,c.SEARCH),turn(false,"partial")],
    querySelector:()=>({stop:true,click(){assert.fail("must not click");}})};
  assert.match(c.searchStatus(doc),/生成中/);
  assert.doesNotMatch(source,/\.click\(|\.submit\(|requestSubmit\(|new KeyboardEvent|fetch\(|XMLHttpRequest|\.innerHTML\s*=/);
});

function draftFixture(){
  const {c,input,events}=setup("已有草稿");
  const location={pathname:"/prompts/test"};
  const local=vm.runInNewContext(source+"\nComposerTools",{location,state:{}});
  const elements=[];
  function make(tag,label) {
    const listeners={};
    const el={tag,label,value:"",open:false,append(){},focus(){},setAttribute(){},
      addEventListener(name,fn){listeners[name]=fn;},listeners,
      showModal(){this.open=true;},close(){this.open=false;}};
    elements.push(el);
    return el;
  }
  let apply;
  const draft=local.scratchpad(input,make,(name,fn)=>{if(name==="插入草稿")apply=fn;});
  draft.open();
  return {draft,input,events,apply,location,text:elements.find(el=>el.tag==="textarea")};
}

test("typing 500 characters in the scratchpad updates the native composer only once on apply",()=>{
  const {draft,input,events,apply,text}=draftFixture();
  input.setSelectionRange(2,2);
  for(let i=0;i<500;i++){
    text.value+="字";
    draft.popup.listeners.input({stopPropagation(){}});
  }
  assert.equal(input.value,"已有草稿");
  assert.equal(events.length,0);
  text.listeners.compositionstart();
  apply();
  assert.equal(events.length,0);
  text.listeners.compositionend();
  apply();
  assert.equal(events.length,1);
  assert.equal(input.value,"已有"+"字".repeat(500)+"草稿");
  assert.equal(text.value,"");
  assert.equal(draft.popup.open,false);
});

test("scratchpad keeps unsent text on an insertion error and refuses another chat or a changed draft",()=>{
  const {draft,input,events,apply,text,location}=draftFixture();
  text.value="暂存";
  input.disabled=true;
  apply();
  assert.equal(draft.popup.open,true);
  assert.equal(text.value,"暂存");
  input.disabled=false;
  input.value="改动";
  apply();
  assert.equal(text.value,"暂存");
  input.value="已有草稿";
  location.pathname="/prompts/other";
  apply();
  assert.equal(events.length,0);
  draft.reset();
  assert.equal(text.value,"");
  assert.equal(draft.popup.open,false);
});
