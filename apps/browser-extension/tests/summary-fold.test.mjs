import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const code=(await Promise.all(["25-compaction-task","76-summary-fold"].map(
  name=>readFile(new URL("../src/"+name+".js",import.meta.url),"utf8")))).join("\n");
const marker="[[SUJIU_MEMORY_V1:01234567-abcd]]";
const raw="<details>\n<summary>sujiu · 对话摘要</summary>\n\n"+marker+"\n\n正文\n\n</details>";
const stripped="sujiu · 对话摘要"+marker+"正文";

function setup(){
  const nodes=[], chunks=[];
  const document={
    createTreeWalker:chunk=>{let node={data:chunk.firstText};return {
      nextNode(){const result=node;node=null;return result;}
    };},
    getElementsByTagName:()=>chunks,
    getElementById:id=>nodes.find(node=>node.id===id),
    head:{appendChild:node=>nodes.push(node)},
    createElement:tag=>({
      tag, attributes:{},setAttribute(name,value){this.attributes[name]=value;},
      appendChild(child){this.child=child;},remove(){nodes.splice(nodes.indexOf(this),1);}
    })
  };
  function add(text,model=true,native=false){
    const chunk={firstText:text,textContent:text,isConnected:true,
      closest:selector=>selector.includes(".model-prompt-container")?model:false,
      querySelector:()=>native,
      setAttribute(name,val){this[name]=val;},removeAttribute(name){delete this[name];},
      parentElement:{insertBefore(node,chunk){node.nextElementSibling=chunk;nodes.push(node);}}
    };
    chunks.push(chunk);
    return chunk;
  }
  const state={};
  const fold=vm.runInNewContext(code+"\nSummaryFold",{document,state,NodeFilter:{SHOW_TEXT:4}});
  return {fold,add,document,state,controls:()=>nodes.filter(node=>node.tag==="details")};
}

test("raw and sanitized summary text get one closed control, not a second native fold",()=>{
  const x=setup();
  const a=x.add(raw), b=x.add(stripped);
  x.add(raw,false);
  x.add(stripped,true,true);
  x.add(raw.slice(0,-10));
  x.add("sujiu");
  x.add(raw.replace(marker,""));
  x.add("Example: "+raw);
  x.add(raw+"\n[[SUJIU_SCOPE_V2:01234567-abcd]]");
  x.fold.refresh();
  assert.deepEqual(x.controls().map(node=>node.nextElementSibling),[a,b]);
  const first=x.controls()[0];
  assert.equal(first.child.textContent,"sujiu · 对话摘要");
  assert.ok(!first.attributes.open);
  first.setAttribute("open","open");
  x.fold.refresh();
  assert.equal(x.controls().length,2);
  assert.equal(x.controls()[0],first);
  assert.equal(first.attributes.open,"open");
  assert.equal(a.textContent,raw);
  a.firstText=a.textContent="ordinary new answer";
  x.fold.refresh();
  assert.equal(x.controls().length,1);
  assert.ok(!("data-sujiu-summary" in a));
});

test("no model HTML execution, no ordinary body reads or folding during cleanup",()=>{
  const x=setup();
  x.add(raw.replace("正文","<script>alert(1)</script>"));
  for(let i=0;i<285;i++){
    const chunk=x.add("unrelated");
    Object.defineProperty(chunk,"textContent",{get(){assert.fail("full text read");}});
  }
  x.state.branchInProgress=true;
  x.fold.refresh();
  assert.equal(x.controls().length,0);
  x.state.branchInProgress=false;
  x.document.hidden=true;
  x.fold.refresh();
  assert.equal(x.controls().length,0);
  x.document.hidden=false;
  x.fold.refresh();
  assert.equal(x.controls().length,1);
  assert.doesNotMatch(code,/\.innerHTML\s*=|insertAdjacentHTML|new MutationObserver/);
});
