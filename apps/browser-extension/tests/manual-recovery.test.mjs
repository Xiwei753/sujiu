import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const history = await readFile(new URL("../src/40-history.js", import.meta.url), "utf8");
const taskSource = await readFile(new URL("../src/25-compaction-task.js", import.meta.url), "utf8");
const roundSource = await readFile(new URL("../src/35-rounds.js", import.meta.url), "utf8");
const stateSource = await readFile(new URL("../src/00-state.js", import.meta.url), "utf8");
const recoveryCode = history.slice(0, history.indexOf("    function extractStateSnapshot("));
const marker = "[[SUJIU_SCOPE_V2:abcd1234-0000]]";
const memory = "[[SUJIU_MEMORY_V1:abcd1234-0000]]";
const pairs = count => Array.from({ length: count }, (_, i) =>
  [{ role: "user", text: "u" + i }, { role: "model", text: "m" + i }]).flat();

function setup(turns, storageState = {}) {
  const staged = [];
  const context = {
    localStorage: {
      getItem: () => JSON.stringify(storageState),
      setItem() {}
    },
    Branching: { getCurrentPromptId: () => "chat-1" },
    fetchResolvedPromptThread: async () => ({ entries: turns }),
    extractResolvedTurns: entries => entries,
    assertSupportedEntries() {},
    UI: { findSendButton: () => null },
    isStopControl: () => false,
    isThoughtOnlyTurn: turn => Boolean(turn?.thought),
    InPlaceCompaction: { stage: (...args) => staged.push(args) },
    log: { ui() {} },
  };
  context.CompactionTask = vm.runInNewContext(taskSource + "\nCompactionTask", context);
  context.RoundSplitter = vm.runInNewContext(roundSource + "\nRoundSplitter", context);
  const recover = vm.runInNewContext(recoveryCode + "\nrecoverLatestCompletedSummary", context);
  return { recover, staged, task: context.CompactionTask };
}

test("reads full-history model summary while protecting the recent original rounds", async () => {
  const turns = [...pairs(3), { role: "user", text: "Summarize\n" + marker },
    { role: "model", text: memory + "\nPast scenes are complete." },
    { role: "model", text: "hidden reasoning", thought: true }];
  const x = setup(turns, { promptId: "chat-1", marker, keepRounds: 2, totalRounds: 3,
    olderRounds: 1, fullHistoryVerified: true });
  await x.recover();
  assert.equal(x.staged.length, 1);
  assert.equal(x.staged[0][0], memory + "\nPast scenes are complete.");
  assert.equal(x.staged[0][1].olderRounds, 1);
  assert.equal(x.staged[0][1].recentRounds, 2);
});

test("refuses to recognize a model summary without verified full history", async () => {
  const turns = [...pairs(3), { role: "user", text: marker }, { role: "model", text: memory + "\nsummary" }];
  const x = setup(turns, { promptId: "chat-1", marker, keepRounds: 2, totalRounds: 3 });
  await assert.rejects(x.recover(), /无法确认本次摘要请求包含全部历史/);
  assert.equal(x.staged.length, 0);
});

test("detects changed cloud history instead of deleting old records", async () => {
  const turns = [...pairs(2), { role: "user", text: marker }, { role: "model", text: memory + "\nsummary" }];
  const x = setup(turns, { promptId: "chat-1", marker, keepRounds: 1, totalRounds: 3,
    fullHistoryVerified: true });
  await assert.rejects(x.recover(), /Google 保存的聊天轮数与摘要生成时不一致/);
  assert.equal(x.staged.length, 0);
});

test("rejects a normal question after the summary", async () => {
  const turns = [...pairs(3), { role: "user", text: marker }, { role: "model", text: "summary" },
    { role: "user", text: "next story event" }, { role: "model", text: "new event" }];
  const x = setup(turns, { promptId: "chat-1", marker, keepRounds: 2, totalRounds: 3,
    fullHistoryVerified: true });
  await assert.rejects(x.recover(), /最新用户消息没有素酒摘要任务标识/);
});

test("summary command contains neither protected count nor last-round instructions", () => {
  const x = setup([]);
  const task = x.task.create("chat-1", 20);
  const prompt = x.task.compose("仅总结收到的历史", task);
  assert.equal(x.task.parsePrompt(prompt)?.marker, task.marker);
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

test("folded model reply stays byte-identical during recovery, with clean display text",async()=>{
  const body="已经定下两项需求。\n下一步核对兼容性。";
  const snapshot="<details>\n<summary>sujiu · 对话摘要</summary>\n\n"+memory+"\n\n"+body+"\n\n</details>";
  const turns=[...pairs(3),{role:"user",text:marker},{role:"model",text:snapshot}];
  const x=setup(turns,{promptId:"chat-1",marker,keepRounds:1,totalRounds:3,fullHistoryVerified:true});
  await x.recover();
  assert.equal(x.staged[0][0],snapshot);
  assert.equal(x.staged[0][2].pinnedMarker,memory);
  assert.equal(x.task.previewText(snapshot),body);
  assert.equal(x.task.previewText(memory+"\nold"),memory+"\nold");
  assert.ok(x.task.isProtectedMessage(snapshot));
});

test("missing, truncated or placeholder-only HTML summaries cannot stage cleanup",async()=>{
  const start="<details>\n<summary>sujiu · 对话摘要</summary>\n"+memory+"\n";
  for (const text of [start+"partial",start+"</details>",start+"（摘要正文）\n</details>",start.replace(memory,"")+"text</details>"]){
    const turns=[...pairs(3),{role:"user",text:marker},{role:"model",text}];
    const x=setup(turns,{promptId:"chat-1",marker,keepRounds:1,totalRounds:3,fullHistoryVerified:true});
    await assert.rejects(x.recover(),/折叠摘要|永久记忆标识/);
    assert.equal(x.staged.length,0);
  }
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
  const x=setup([]);
  const custom=x.task.compose("只保留关键数字",{marker});
  assert.ok(custom.startsWith("只保留关键数字"));
  assert.ok(custom.includes("<summary>sujiu · 对话摘要</summary>"));
  assert.doesNotMatch(custom,/剧情|角色|伏笔/);
});
