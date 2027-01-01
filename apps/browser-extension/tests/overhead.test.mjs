import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = async name => readFile(new URL("../src/"+name+".js",import.meta.url),"utf8");
const network = await source("20-network"), toolbar = await source("60-native-ui");
const history = await source("40-history");
function monitor(compressionInProgress=false) {
  const calls=[], events=[], saves=[], reads=[], headers=[];
  const state = {compressionInProgress,activeCompressionTask:{marker:"MARK",keepRounds:1,promptId:"test"}};
  const response = {status:200,clone(){
    reads.push("clone");
    return {status:200,async text(){reads.push("reply");return "answer";}};
  }};
  const win = {
    async fetch(input, init){calls.push([input,init]);return response;},
    XMLHttpRequest:class {
      handlers={};
      open(){}
      setRequestHeader(){}
      addEventListener(k,v){this.handlers[k]=v;}
      send(body){
        calls.push(body);
        this.readyState=4;
        this.status=200;
        this.handlers.readystatechange();
      }
      get responseText(){reads.push("reply");return "answer";}
    }
  };
  const sandbox={state,URL,Headers,Response,TextDecoder,unsafeWindow:win,location:{origin:"https://example.org"},
    Config:{TARGETS:{RESOLVE:"/Resolve",GENERATE:"/Generate",UPDATE:"/Update"},EVENTS:{REQUEST:"request",RESPONSE:"response"}},
    log:{net(){}},SaveMonitor:{record:status=>saves.push(status)},
    rememberGoogleApiKey:h=>headers.push({...h}),emitNetworkEvent:(name,data)=>events.push([name,data]),
    Branching:{getCurrentPromptId:()=>"test"},PromptPanel:{status(){}},
    Compression:{finalizeRun(){state.compressionInProgress=false;}},
    RequestScope:{prepare(bodyText,marker){
      reads.push("validate");
      if(!bodyText.includes(marker))return null;
      return {bodyText,transmittedRounds:2,recentRounds:1};
    }},
    CompactionTask:{confirmFullHistory(){reads.push("verify");}}
  };
  vm.runInNewContext(network+"\ninstallFetchHook(unsafeWindow,'test');installXHRHook(unsafeWindow,'test');",sandbox);
  return {win,calls,events,reads,saves,headers,response,state};
}

test("normal fetch traffic passes through without duplicating a request, a reply or a saved thread",async()=>{
  const x=monitor();
  for(const endpoint of ["Generate","Resolve","Update"]){
    const request={url:"https://example.org/"+endpoint,headers:{"x-goog-authuser":"1"},
      clone(){assert.fail("must not clone the request");}};
    const init={get body(){assert.fail("must not read any payload");}};
    const result=await x.win.fetch(request,init);
    assert.equal(result,x.response);
    assert.equal(x.calls.at(-1)[0],request);
    assert.equal(x.calls.at(-1)[1],init);
  }
  assert.equal(x.calls.length,3);
  assert.equal(x.headers[0]["x-goog-authuser"],"1");
  assert.deepEqual(x.reads,[]);
  assert.deepEqual(x.events,[]);
  assert.deepEqual(x.saves,[200]);
});

test("ordinary XHR never inspects the body or emits full-history events, even on reuse",()=>{
  const x=monitor();
  const req=new x.win.XMLHttpRequest();
  const body=new Uint8Array(1024*1024);
  for(const endpoint of ["Generate","Resolve","Update"]){
    req.open("POST","/"+endpoint);
    req.setRequestHeader("x-goog-authuser","1");
    req.send(body);
    assert.equal(x.calls.at(-1),body);
  }
  assert.equal(x.calls.length,3);
  assert.deepEqual(x.reads,[]);
  assert.deepEqual(x.events,[]);
  assert.deepEqual(x.saves,[200]);
});

test("only active summary fetch and XHR validate the full body and read the answer exactly once",async()=>{
  for(const kind of ["fetch","xhr"]){
    const x=monitor(true);
    const body="entire conversation MARK";
    if(kind==="fetch"){
      const init={method:"POST",body};
      await x.win.fetch("/Generate",init);
      await new Promise(resolve=>setImmediate(resolve));
      assert.equal(x.calls[0][1],init);
    }else{
      const req=new x.win.XMLHttpRequest();
      req.open("POST","/Generate");
      req.send(body);
      assert.equal(x.calls[0],body);
    }
    assert.deepEqual(x.reads.filter(c=>c!=="clone"),["validate","verify","reply"]);
    assert.deepEqual(x.events.map(([name,data])=>[name,data.bodyText]),[["request",body],["response","answer"]]);
    assert.equal(x.calls.length,1);
  }
});

test("unmarked requests during summary fail before send and release the lock",async()=>{
  const x=monitor(true);
  await assert.rejects(x.win.fetch("/Generate",{body:"ordinary"}),/摘要任务标识/);
  assert.equal(x.calls.length,0);
  assert.equal(x.state.compressionInProgress,false);
});

test("on-demand reader reuses its own parse instead of deep copying a 285-message thread",()=>{
  const entries=Array.from({length:285},(_,i)=>{const row=["text "+i]; row[8]=i%3===0?"user":"model";return Object.freeze(row);});
  const root=[];
  root[13]=[Object.freeze(entries)];
  const reader=vm.runInNewContext(history+"\n({extractResolvedPromptThread,extractResolvedTurns})",{
    document:{title:"test",querySelector:()=>null},extractMutationPromptId:()=>"id",log:{net(){}}
  });
  const capture=reader.extractResolvedPromptThread([Object.freeze(root)]);
  assert.equal(capture.root,root);
  const turns=reader.extractResolvedTurns(capture.entries);
  assert.equal(turns.length,285);
  assert.equal(turns.at(-1).entry,entries.at(-1));
});

test("streamed DOM changes never trigger toolbar searches and background tabs do no polling work",()=>{
  let tick, searches=0, mounted=false;
  const document={hidden:false,getElementById:()=>mounted?{}:null,querySelector(){return null;},
    querySelectorAll(){searches++;return [];}};
  vm.runInNewContext(toolbar+"\nUI.init()",{
    document,window:{location:{href:"/prompts/x"},addEventListener(){}},
    Config:{UI:{TARGET_PATH:"/prompts/",TOOLBAR_SELECTORS:[".toolbar-right"]}},
    log:{ui(){}},setInterval(fn){tick=fn;},
    MutationObserver:class {constructor(){assert.fail("no document-wide observer");}}
  });
  assert.equal(searches,1);
  tick();
  assert.equal(searches,2);
  mounted=true;
  tick();
  mounted=false;
  document.hidden=true;
  tick();
  assert.equal(searches,2);
});
