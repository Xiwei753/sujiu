import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const taskSource = await readFile(new URL("../src/25-compaction-task.js", import.meta.url), "utf8");
const stateSource = await readFile(new URL("../src/00-state.js", import.meta.url), "utf8");
const taskApi = vm.runInNewContext(taskSource + "\nCompactionTask");
const task = taskApi.create("chat-1", 20);
const marker = task.marker;
const stats = { totalRounds: 24, transmittedRounds: 24, recentRounds: 20, olderRounds: 4 };

test("summary request checks session and full history without needing persisted preview data", () => {
  assert.doesNotThrow(() => taskApi.confirmFullHistory("chat-1", task, stats));
  assert.throws(() => taskApi.confirmFullHistory("chat-2", task, stats));
  for (const bad of [{recentRounds: 3}, {transmittedRounds: 4}, {olderRounds: 0}]) {
    assert.throws(() => taskApi.confirmFullHistory("chat-1", task, {...stats, ...bad}));
  }
});

test("summary command contains neither protected count nor last-round instructions", () => {
  const prompt = taskApi.compose("仅总结收到的历史", task);
  assert.equal(prompt.match(taskApi.markerPattern)?.[0], task.marker);
  assert.ok(!prompt.replaceAll(task.id, "").includes("20"));
  assert.doesNotMatch(prompt, /recent|最近.*轮|保留.*轮/i);
});

test("default prompt covers the entire conversation without story-specific sections", () => {
  const m = stateSource.match(/\n            FULL: ("(?:\\.|[^"\\])*"),\n            SNIPPET:/);
  const prompt = JSON.parse(m[1]);
  assert.match(prompt, /完整对话/);
  assert.match(prompt, /目标、偏好和限制/);
  assert.match(prompt, /尚未解决/);
  assert.match(prompt, /旧摘要.*最新/);
  assert.doesNotMatch(prompt, /角色扮演|人物与关系|剧情|伏笔|历史截点|最近保留轮次/);
  assert.ok(prompt.length < 400);
});

test("folded summaries carry their own protection even after the page closes", () => {
  const memory = taskApi.memoryMarker(marker);
  const prompt = taskApi.compose("总结全文", task);
  assert.ok(prompt.includes(memory));
  assert.ok(taskApi.isProtectedMessage(memory));
  assert.ok(taskApi.isProtectedMessage("sujiu · 对话摘要"));
});

test("only the exact previous default migrates, including stored installations",async()=>{
  const settings=await readFile(new URL("../src/10-settings.js",import.meta.url),"utf8");
  const run=compressPrompt=>{
    const window={};
    let value=JSON.stringify({compressPrompt,keepRounds:17});
    const cfg=vm.runInNewContext(stateSource+"\n"+settings+"\n({prompts:Config.PROMPTS,userSettings})",{
      window,unsafeWindow:window,navigator:{platform:"Linux"},location:{pathname:"/prompts/test"},
      localStorage:{getItem:()=>value,setItem:(_key,v)=>{value=v;}}
    });
    return {...cfg,saved:JSON.parse(value)};
  };
  const prompts=run("test").prompts;
  const upgraded=run(prompts.PRIOR_V419_FULL);
  assert.equal(upgraded.userSettings.compressPrompt,prompts.FULL);
  assert.equal(upgraded.saved.compressPrompt,prompts.FULL);
  assert.equal(upgraded.saved.keepRounds,17);
  const edited=prompts.PRIOR_V419_FULL+"\n我修改过。";
  assert.equal(run(edited).userSettings.compressPrompt,edited);
  const custom=taskApi.compose("只保留关键数字",{marker});
  assert.ok(custom.startsWith("只保留关键数字"));
  assert.ok(custom.includes("<summary>sujiu · 对话摘要</summary>"));
  assert.doesNotMatch(custom,/剧情|角色|伏笔/);
});
