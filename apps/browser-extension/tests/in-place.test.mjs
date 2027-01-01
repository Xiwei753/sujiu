import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const source = await readFile(new URL("../src/55-in-place.js", import.meta.url), "utf8");
const roundsSource = await readFile(new URL("../src/35-rounds.js", import.meta.url), "utf8");
function mockTurn(id, type) {
  return {
    id,
    isConnected: true,
    textContent: id,
    getAttribute(key) { return key === "data-turn-type" ? type : ""; },
    querySelector(selector) { return selector.includes("ms-chat-turn-options") ? { click() {} } : null; },
    classList: { contains() { return false; } }
  };
}
function context(turns, overrides = {}) {
  let confirmationCalls = 0;
  const statuses = [];
  const ctx = {
    document: overrides.document || {
      querySelectorAll: selector => selector === "ms-chat-turn" ? turns : [],
      getElementById: id => turns.find(turn => turn.id === id) || null
    },
    Branching: { getCurrentPromptId: overrides.getPromptId || (() => "chat-test") },
    CompactionTask: {
      isProtectedMessage: text => String(text).toLowerCase().includes("sujiu"),
      getMemoryMarkers: text => [...String(text).matchAll(/\[\[SUJIU_MEMORY_V1:[a-z0-9-]{8,80}\]\]/gi)]
        .map(match => match[0])
    },
    log: { ui() {}, net() {} },
    SaveMonitor: overrides.SaveMonitor || { attempts: 0, latest: null },
    PromptPanel: {
      status(message) { statuses.push(String(message)); }
    },
    state: { branchInProgress: false },
    userSettings: { keepRounds: 1 },
    fetchResolvedPromptThread: overrides.fetchResolvedPromptThread ||
      (async () => ({ entries: [] })),
    extractResolvedTurns: overrides.extractResolvedTurns || (() => []),
    extractResolvedEntryText: entry => entry[0] || "",
    isThoughtOnlyTurn: turn => turn?.role === "model" && turn?.entry?.[19] === 1,
    assertSupportedEntries() {},
    confirm(prompt) {
      confirmationCalls++;
      overrides.onConfirm?.(prompt);
      return Boolean(overrides.confirmResult);
    },
    PointerEvent: class { constructor() {} },
    MouseEvent: class { constructor() {} },
    requestAnimationFrame: overrides.requestAnimationFrame,
    clearTimeout,
    setTimeout: overrides.setTimeout || setTimeout,
    Promise
  };
  ctx.RoundSplitter = vm.runInNewContext(roundsSource + "\nRoundSplitter", {});
  const compactor = vm.runInNewContext(source + "\nInPlaceCompaction", ctx);
  return { compactor, state: ctx.state, settings: ctx.userSettings,
    get statuses() { return statuses; },
    get confirmationCalls() { return confirmationCalls; }
  };
}
test("keeps the newest exchange and snapshot while selecting old thoughts for deletion", () => {
  const turns = [
    mockTurn("u1", "user"), mockTurn("t1", "thought"), mockTurn("m1", "text"),
    mockTurn("u2", "user"), mockTurn("m2", "model"),
    mockTurn("summary-prompt", "user"), mockTurn("summary-model", "model")
  ];
  const marker = "[[SUJIU_SCOPE_V2:12345678-0000]]";
  turns[5].textContent = marker;
  turns[6].textContent = "[[SUJIU_MEMORY_V1:12345678-0000]] Remember these events";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const selection = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(selection.targetIds), ["m1", "t1", "u1"]);
  assert.equal(selection.groups, 3)
  assert.ok(selection.protectedIds.includes("summary-model"));
  assert.ok(selection.protectedIds.includes("summary-prompt"));;
  assert.equal(selection.items, 3);
  assert.equal(x.confirmationCalls, 0);
});
test("never deletes when older messages are not fully rendered", () => {
  const x = context([mockTurn("u1","user"),mockTurn("m1","model")]);
  assert.throws(() => x.compactor.preflightDom({
    totalRounds: 2, olderRounds: 1, recentRounds: 1
  }), /历史轮次已改变/);
});
test("unknown and incomplete messages can be preserved without blocking cleanup", () => {
  const x = context([]);
  assert.doesNotThrow(() => x.compactor.collectGroups([mockTurn("u", "user"),mockTurn("x", "other")]));
  assert.doesNotThrow(() => x.compactor.collectGroups([mockTurn("u", "user")]));
});
test("cancelling the native history confirmation preserves all messages", async () => {
  const x = longChat({ count: 6, confirmResult: false });
  await x.compactor.manualCleanup();
  assert.equal(x.turns.length, 18);
  assert.deepEqual(x.actions, []);
  assert.equal(x.prompts.length, 1);
  assert.equal(x.state.branchInProgress, false);
});

test("recognizes AI Studio user and model turns without invented data-turn-type attributes", () => {
  const user = { id: "userA", getAttribute() { return ""; }, querySelector(sel) {
    if (sel === ".chat-turn-container") return { classList: { contains: name => name === "user" } };
    return {};
  }, classList: { contains: () => false } };
  const thought = { id: "thoughtA", getAttribute() { return ""; }, querySelector(sel) {
    if (sel === ".chat-turn-container") return null;
    if (sel === "ms-thought-chunk, .thought-panel") return {};
    if (sel === ".turn-content ms-text-chunk, .turn-content ms-code-block, .turn-content .cmark-node") return null;
    return {};
  }, classList: { contains: name => name === "thought-activity-host" } };
  const model = { id: "modelA", getAttribute() { return ""; }, querySelector(sel) {
    if (sel === ".chat-turn-container") return { classList: { contains: name => name === "render" } };
    return {};
  }, classList: { contains: () => false } };
  const x = context([]);
  const grouped = x.compactor.collectGroups([user, thought, model]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].turns.length, 3);
});

test("previously compressed summary rounds are pinned and never enter the deletion list", () => {
  const turns = [
    mockTurn("u1", "user"), mockTurn("m1", "model"),
    mockTurn("u2", "user"), mockTurn("m2", "model"),
    mockTurn("u3", "user"), mockTurn("m3", "model"),
    mockTurn("u4", "user"), mockTurn("m4", "model"),
    mockTurn("ut", "user"), mockTurn("mt", "model")
  ];
  turns[8].textContent = "[[SUJIU_SCOPE_V2:87654321-abcd]]";
  turns[9].textContent = "[[SUJIU_MEMORY_V1:87654321-abcd]] New memory";
  turns[3].textContent = "[[SUJIU_MEMORY_V1:12345678-1234]] Archived memory";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const selection = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(selection.targetIds), ["m1", "u1", "m3", "u3"]);
  assert.equal(selection.protectedSummaryCount, 2);
  assert.equal(selection.deletedUserCount, 2);
});

test("native deletion autosaves without a separate Save click or cloud polling", () => {
  const loopStart = source.indexOf("for (const id of preview.targetIds)");
  const wait = source.indexOf("SaveMonitor.waitForNativeSave(", loopStart);
  assert.ok(wait > loopStart);
  const loop = source.slice(loopStart, wait);
  assert.doesNotMatch(loop, /fetchResolvedPromptThread|awaitCloudPersistence|NativeSave\.triggerOnce/);
  assert.equal((source.match(/SaveMonitor\.waitForNativeSave\(/g) || []).length, 1);
  assert.match(source, /lastDeletionStartedAt = attemptStartedAt/);
  assert.match(source, /waitForNativeSave\(saveBaseline, lastDeletionStartedAt\)/);
});

test("paired temporary task waits for independently safe removal, with its entire response and activity", () => {
  const turn = (id, type, content) => {
    const t = mockTurn(id, type);
    t.textContent = content;
    return t;
  };
  const marker = "[[SUJIU_SCOPE_V2:12345678-1234]]";
  const pinned = "[[SUJIU_MEMORY_V1:12345678-1234]]";
  const turns = [
    turn("u1", "user", "old"), turn("m1", "model", "old model"),
    turn("u2", "user", "recent"), turn("m2", "model", "recent model"),
    turn("tool", "user", "Summarize " + marker),
    turn("thought", "thought", "hidden"),
    turn("memory", "model", pinned + " persistent summary")
  ];
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1", "u1"]);
  assert.ok(preview.protectedIds.includes("tool"), "native deletion of a paired task may destroy model output");
  assert.ok(preview.protectedIds.includes("memory"));
  assert.ok(preview.protectedIds.includes("u2"));
  assert.equal(preview.deletedUserCount, 1);
});

test("an embedded thought without an independent menu stays protected", () => {
  const marker = "[[SUJIU_SCOPE_V2:12345678-1234]]";
  const pinned = "[[SUJIU_MEMORY_V1:12345678-1234]]";
  const turns = [
    mockTurn("u1", "user"), mockTurn("m1", "model"),
    mockTurn("u2", "user"), mockTurn("m2", "model"),
    mockTurn("tool", "user"), mockTurn("thought", "thought"), mockTurn("memory", "model")
  ];
  turns[4].textContent = marker;
  turns[6].textContent = pinned;
  turns[5].querySelector = () => null;
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview = x.compactor.preflightDom(plan);
  assert.ok(!preview.targetIds.includes("thought"));
  assert.ok(preview.protectedIds.includes("memory"));
});

test("standalone pinned memories survive future compression without protecting unrelated old rounds", () => {
  const pinned = "[[SUJIU_MEMORY_V1:12345678-abcd]]";
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("memory-old","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
    mockTurn("u3","user"), mockTurn("m3","model"),
    mockTurn("tool","user"), mockTurn("new-memory","model")
  ];
  turns[7].textContent = "[[SUJIU_SCOPE_V2:87654321-abcd]]";
  turns[8].textContent = "[[SUJIU_MEMORY_V1:87654321-abcd]] New memory";
  turns[2].textContent = pinned + " old archive";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const selection = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(selection.targetIds), ["m1", "u1", "m2", "u2"]);
  assert.ok(!selection.protectedIds.includes("u1"), "unmarked preceding user is not protected");
  assert.ok(!selection.protectedIds.includes("m1"));
  assert.ok(selection.protectedIds.includes("memory-old"));
  assert.ok(!selection.targetIds.includes("memory-old"));
});


test("manual cleanup can target old complete rounds without any generated summary or task marker", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("t1","thought"), mockTurn("m1","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
    mockTurn("u3","user"), mockTurn("m3","model"),
  ];
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  assert.equal(plan.totalRounds, 3);
  assert.equal(plan.olderRounds, 2);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","t1","u1","m2","u2"]);
  assert.ok(preview.protectedIds.includes("u3"));
  assert.ok(preview.protectedIds.includes("m3"));
});

test("manual cleanup always pins older marked compression memories", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("task","user"), mockTurn("archive","model"),
    mockTurn("u3","user"), mockTurn("m3","model"),
  ];
  turns[3].textContent = "[[SUJIU_MEMORY_V1:12345678-abcd]] Historical archive";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  assert.deepEqual(Array.from(plan.pinnedOlderRounds), [1]);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1"]);
  assert.ok(preview.protectedIds.includes("archive"));
  assert.equal(preview.pinnedCount, 1);
});

test("manual plan becomes invalid if chat DOM changes before deletion starts", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
  ];
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  turns[0].id = "unexpected-id";
  assert.throws(() => x.compactor.preflightDom(plan), /节点在准备期间发生变化/);
});

test("manual cleanup path skips generated-summary verification, but still requires confirmation", () => {
  const code = source.slice(source.indexOf("async function manualCleanup("), source.indexOf("async function waitForProtectedTurns("));
  assert.match(code, /scanTurns\(promptId\)/);
  assert.match(code, /if \(!confirmHistoryCleanup\(plan, preview\)\) return/);
  assert.match(code, /const preview = preflightDom\(\{ \.\.\.plan, records \}\)/);
  assert.match(source, /async function manualCleanup\(\)/);
});


test("marked summary/tool exchange does not consume one of the protected recent chat rounds", () => {
  const turns = [
    mockTurn("u1", "user"), mockTurn("m1", "model"),
    mockTurn("task", "user"), mockTurn("archive", "model"),
    mockTurn("u2", "user"), mockTurn("m2", "model"),
    mockTurn("u3", "user"), mockTurn("m3", "model")
  ];
  turns[2].textContent = "summary command [[SUJIU_SCOPE_V2:12345678-abcd]]";
  turns[3].textContent = "[[SUJIU_MEMORY_V1:12345678-abcd]] Archived memory";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(2);
  assert.equal(plan.totalRounds, 4);
  assert.equal(plan.olderRounds, 1);
  assert.equal(plan.recentRounds, 2);
  assert.deepEqual(Array.from(plan.olderGroupIndices), [0]);
  const selection = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(selection.targetIds), ["m1","u1"]);
  assert.ok(selection.protectedIds.includes("task"));
  assert.ok(selection.protectedIds.includes("archive"));
  assert.ok(selection.protectedIds.includes("u2"));
  assert.ok(selection.protectedIds.includes("u3"));
});


test("manual cleanup protects only explicitly marked old model summaries", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("old-task","user"), mockTurn("old-thought","thought"), mockTurn("old-result","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
    mockTurn("u3","user"), mockTurn("m3","model")
  ];
  turns[2].textContent = "Summarize history [[SUJIU_SCOPE_V2:12345678-abcd]]";
  turns[4].textContent = "[[SUJIU_MEMORY_V1:12345678-abcd]] Old summary";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  assert.deepEqual(Array.from(plan.olderGroupIndices), [0, 2]);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1","m2","u2"]);
  assert.ok(preview.protectedIds.includes("old-result"), "old summary reply is retained");
  assert.ok(preview.protectedIds.includes("old-task"), "paired summary requires preserving the task until a safe removal route exists");
  assert.equal(preview.protectedSummaryCount, 1);
});

test("user-supplied protection marker pins their own message and its associated reply", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("old-ask","user"), mockTurn("old-summary","model"),
    mockTurn("u2","user"), mockTurn("m2","model")
  ];
  turns[2].textContent = "[[SUJIU_PROTECT_V1]] 帮我概括一下吧";
  turns[3].textContent = "【历史范围与时间锚点】\n前情\n【关键事件时间线】\n初遇和结盟";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1"]);
  assert.ok(preview.protectedIds.includes("old-summary"));
  assert.ok(preview.protectedIds.includes("old-ask"));
  assert.equal(plan.olderRounds, 1);
});

test("native summary and its user task remain with their entire activity", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("task","user"), mockTurn("think","thought"), mockTurn("memory","model"),
    mockTurn("u2","user"), mockTurn("m2","model")
  ];
  turns[2].textContent = "[[SUJIU_SCOPE_V2:12345678-1111]] Summarize";
  turns[4].textContent = "[[SUJIU_MEMORY_V1:12345678-1111]] Narrative memory";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1"]);
  assert.ok(preview.protectedIds.includes("memory"));
  assert.ok(preview.protectedIds.includes("task"));
  assert.equal(preview.protectedSummaryCount, 1);
});

test("a new compression keeps old unmarked summaries and the newest result", () => {
  const marker = "[[SUJIU_SCOPE_V2:12345678-2222]]";
  const latestMemory = "[[SUJIU_MEMORY_V1:12345678-2222]]";
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("old-task","user"), mockTurn("old-summary","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
    mockTurn("recent","user"), mockTurn("recent-model","model"),
    mockTurn("new-task","user"), mockTurn("new-thought","thought"), mockTurn("new-summary","model")
  ];
  turns[2].textContent = "历史整理 [[SUJIU_SCOPE_V2:12345678-1111]]";
  turns[3].textContent = "Old content without memory marker";
  turns[8].textContent = marker;
  turns[10].textContent = latestMemory + " Latest scene";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1","m2","u2"]);
  assert.ok(preview.protectedIds.includes("old-summary"));
  assert.ok(preview.protectedIds.includes("new-summary"));
  assert.ok(preview.protectedIds.includes("old-task"));
  assert.ok(preview.protectedIds.includes("new-task"));
});

test("a summary lacking a standalone thought delete menu keeps the thought", () => {
  const marker = "[[SUJIU_SCOPE_V2:12345678-1111]]";
  const turns = [
    mockTurn("u1","user"),mockTurn("m1","model"),
    mockTurn("task","user"),mockTurn("think","thought"),mockTurn("memory","model"),
    mockTurn("u2","user"),mockTurn("m2","model")
  ];
  turns[2].textContent = marker;
  turns[4].textContent = "[[SUJIU_MEMORY_V1:12345678-1111]] content";
  turns[3].querySelector = () => null;
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1"]);
  assert.ok(preview.protectedIds.includes("think"), "unremovable thought stays protected");
});


test("manual cleanup leaves all activity in a chat with only an archive and a recent round", () => {
  const turns = [
    mockTurn("task","user"), mockTurn("think","thought"), mockTurn("memory","model"),
    mockTurn("recent","user"), mockTurn("reply","model")
  ];
  turns[0].textContent = "Summarize [[SUJIU_SCOPE_V2:12345678-aaaa]]";
  turns[2].textContent = "[[SUJIU_MEMORY_V1:12345678-aaaa]] Summary kept";
  const x = context(turns);
  assert.throws(() => x.compactor.planManualCleanup(1), /没有需要清理/);
});


test("repeated compression excludes earlier archive requests when counting protected recent rounds", () => {
  const last = "[[SUJIU_SCOPE_V2:12345678-9999]]";
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("old-tool","user"),mockTurn("old-archive","model"),
    mockTurn("u2","user"),mockTurn("m2","model"),
    mockTurn("u3","user"),mockTurn("m3","model"),
    mockTurn("new-tool","user"),mockTurn("new-archive","model")
  ];
  turns[2].textContent="[[SUJIU_SCOPE_V2:12345678-aaaa]]";
  turns[3].textContent="[[SUJIU_MEMORY_V1:12345678-aaaa]] First memory";
  turns[8].textContent=last;
  turns[9].textContent="[[SUJIU_MEMORY_V1:12345678-9999]] Second memory";
  const x=context(turns);
  const plan = x.compactor.planManualCleanup(2);
  const preview=x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds),["m1","u1"]);
  for(const id of ["old-archive","u2","m2","u3","m3","new-archive"])
    assert.ok(preview.protectedIds.includes(id),id+" must remain");
});

test("legacy XML wording has no effect, explicit memory marker protects archive", () => {
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("legacy-prompt","user"), mockTurn("legacy-archive","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
    mockTurn("u3","user"), mockTurn("m3","model")
  ];
  turns[2].textContent = "Summarize the earlier role-play conversation. Return only: <state_snapshot>";
  turns[3].textContent = "[[SUJIU_MEMORY_V1:12345678-cafe]] <state_snapshot>Old events and relationships</state_snapshot>";
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  assert.equal(plan.olderRounds, 2);
  const preview = x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1","m2","u2"]);
  for (const id of ["legacy-prompt","legacy-archive","u3","m3"]) {
    assert.ok(preview.protectedIds.includes(id), id + " must stay");
  }
  assert.equal(preview.protectedSummaryCount, 1);
});

test("marked orphan memory remains protected but unmarked predecessor follows normal cleanup", () => {
  const marker = "[[SUJIU_SCOPE_V2:12345678-1111]]";
  const turns = [
    mockTurn("u1","user"), mockTurn("m1","model"),
    mockTurn("old-memory","model"),
    mockTurn("u2","user"), mockTurn("m2","model"),
    mockTurn("latest-task","user"),mockTurn("latest-memory","model")
  ];
  turns[2].textContent = "[[SUJIU_MEMORY_V1:12345678-ffff]] <state_snapshot>Earliest events</state_snapshot>";
  turns[5].textContent = marker;
  turns[6].textContent = "[[SUJIU_MEMORY_V1:12345678-1111]] Updated story";
  const x=context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const preview=x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds), ["m1","u1"]);
  for (const id of ["old-memory","u2","m2","latest-memory"]) {
    assert.ok(preview.protectedIds.includes(id),id+" must survive");
  }
});

test("three archived model summaries and their paired inputs are protected from native cascade", () => {
  const turns = [
    mockTurn("old-u", "user"), mockTurn("old-m", "model"),
    mockTurn("task-a", "user"), mockTurn("memory-a", "model"),
    mockTurn("middle-u", "user"), mockTurn("middle-m", "model"),
    mockTurn("task-b", "user"), mockTurn("memory-b", "model"),
    mockTurn("recent-u", "user"), mockTurn("recent-m", "model"),
    mockTurn("task-c", "user"), mockTurn("memory-c", "model")
  ];
  for (const [i, suffix] of ["aaaa", "bbbb", "cccc"].entries()) {
    turns[[2, 6, 10][i]].textContent = "[[SUJIU_SCOPE_V2:12345678-" + suffix + "]]";
    turns[[3, 7, 11][i]].textContent = "[[SUJIU_MEMORY_V1:12345678-" + suffix + "]] Memory " + suffix;
  }
  const x = context(turns);
  const plan = x.compactor.planManualCleanup(1);
  const inventory = x.compactor.archiveInventory(turns,
    turn => turn.getAttribute("data-turn-type"), turn => turn.textContent);
  assert.equal(inventory.markers.size, 3);
  const selection = x.compactor.preflightDom(plan, inventory);
  for (const id of ["memory-a", "memory-b", "memory-c"]) {
    assert.ok(selection.protectedIds.includes(id), id + " remains pinned");
  }
  assert.equal(selection.protectedSummaryCount, 3);
  assert.deepEqual(Array.from(selection.targetIds), ["old-m","old-u","middle-m","middle-u"]);
});

test("cloud and rendered archive counts can differ without blocking native cleanup", () => {
  const turns = [
    mockTurn("old-u", "user"), mockTurn("old-m", "model"),
    mockTurn("task-a", "user"), mockTurn("memory-a", "model"),
    mockTurn("recent-u", "user"), mockTurn("recent-m", "model")
  ];
  turns[2].textContent = "[[SUJIU_SCOPE_V2:12345678-aaaa]]";
  turns[3].textContent = "[[SUJIU_MEMORY_V1:12345678-aaaa]] Old summary";
  const x = context(turns);
  const expected = x.compactor.archiveInventory([
    ...turns,
    {role:"model", text:"[[SUJIU_MEMORY_V1:12345678-bbbb]] Hidden old summary"}
  ], turn => turn.role || turn.getAttribute("data-turn-type"),
    turn => turn.text || turn.textContent);
  assert.equal(expected.markers.size, 2);
  const selection = x.compactor.preflightDom(x.compactor.planManualCleanup(1), expected);
  assert.deepEqual(Array.from(selection.targetIds), ["old-m", "old-u"]);
  assert.ok(selection.protectedIds.includes("memory-a"));
  assert.ok(selection.protectedIds.includes("task-a"));
});

test("a marker quoted in a user message cannot fake a protected model result", () => {
  const x = context([]);
  const user = {role:"user",text:"[[SUJIU_MEMORY_V1:12345678-aaaa]]"};
  const a = x.compactor.archiveInventory([user], turn=>turn.role,turn=>turn.text);
  assert.equal(a.markers.size, 0);
  const model = {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-aaaa]]"};
  const b = x.compactor.archiveInventory([user,model],turn=>turn.role,turn=>turn.text);
  assert.equal(b.markers.size, 1);
});

test("unmarked text differences are not treated as loss of protected messages", () => {
  const x = context([]);
  const cloud = x.compactor.archiveInventory([
    {role:"user",text:"Summarize earlier conversation"},
    {role:"model",text:"【稳定设定】A\n【已发生的关键事件】B"}
  ], turn=>turn.role, turn=>turn.text);
  const page = x.compactor.archiveInventory([
    {role:"user",text:"Summarize earlier conversation"},
    {role:"model",text:"unmarked plain reply"}
  ], turn=>turn.role, turn=>turn.text);
  assert.doesNotThrow(()=>x.compactor.verifyArchiveInventory(cloud,page));
});

test("autosave completion must be followed by cloud archive verification", () => {
  const code = source.slice(source.indexOf("async function manualCleanup("),source.indexOf("async function waitForProtectedTurns("));
  assert.match(code,/baseline = readSavedArchiveInventory\(\s*promptId\)/);
  assert.match(code,/preflightDom\(\{ \.\.\.plan, records \}\)/);
  assert.match(code,/const afterInventory = await readSavedArchiveInventory\(\s*promptId\)/);
  assert.match(code,/verifyArchiveInventory\(savedInventory, afterInventory\)/);
});

test("cloud preflight and DOM failures are covered by unconditional lock release", () => {
  const body=source.slice(source.indexOf("async function manualCleanup("), source.indexOf("async function waitForProtectedTurns("));
  const acquire=body.indexOf("deleting = true;");
  const call=body.indexOf("await cleanHistory(promptId, keepRounds)");
  const release=body.lastIndexOf("deleting = false;");
  assert.ok(acquire >= 0 && acquire < call && release > call);
});

test("legacy dialogue cleanup still requires strict validation of cloud entries", () => {
  const body=source.slice(source.indexOf("async function manualCleanup("),source.indexOf("async function waitForProtectedTurns("));
  assert.match(body,/promptId/);
  assert.match(source,/assertSupportedEntries\(capture.entries, turns\)/);
});

test("cloud preflight failures do not block retries or leave the lock held", async () => {
  const x = context([mockTurn("u","user"), mockTurn("t","thought"), mockTurn("m","model"),
    mockTurn("recent","user"),mockTurn("latest","model")]);
  for (let attempt = 0; attempt < 2; attempt++) {
    await x.compactor.manualCleanup();
    assert.equal(x.state.branchInProgress, false);
  }
  assert.equal(x.confirmationCalls, 2);
});

test("native deletion checks literal sujiu marker and rechecks live protection", () => {
  const code=source.slice(source.indexOf("async function deleteOne("),
    source.indexOf("async function manualCleanup("));
  assert.match(code,/isProtectedTurn\(turn\)/);
  assert.match(code,/消息包含 sujiu 保护标记/);
});

test("cloud-vs-DOM archive inventory mismatch is never a deletion gate", () => {
  const code=source.slice(source.indexOf("function preflightDom("),
    source.indexOf("async function findNativeDeleteItem("));
  assert.doesNotMatch(code,/verifyArchiveInventory\(/);
  const commit=source.slice(source.indexOf("async function manualCleanup("),
    source.indexOf("async function waitForProtectedTurns("));
  assert.match(commit,/baseline = readSavedArchiveInventory\(promptId\)\.catch/);
  assert.match(commit,/const preview = preflightDom\(\{ \.\.\.plan, records \}\)/);
  assert.match(commit,/let verificationNotice = ""/);
});

test("cloud summary marker inventory ignores disposal of temporary scope requests", () => {
  const x = context([]);
  const before = x.compactor.archiveInventory([
    {role:"user",text:"[[SUJIU_SCOPE_V2:12345678-aaaa]]"},
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-aaaa]] Summary"}
  ],turn=>turn.role,turn=>turn.text);
  const after = x.compactor.archiveInventory([
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-aaaa]] Summary"}
  ],turn=>turn.role,turn=>turn.text);
  assert.equal(before.compressionRequests, 1);
  assert.equal(after.compressionRequests, 0);
  assert.doesNotThrow(()=>x.compactor.verifyArchiveInventory(before,after));
});

test("last deletion save timestamp ignores targets skipped after preflight", () => {
  const sourceLoop = source.slice(source.indexOf("for (const id of preview.targetIds)"),
    source.indexOf("SaveMonitor.waitForNativeSave("));
  assert.match(sourceLoop,/const attemptStartedAt = Date.now\(\)/);
  assert.match(sourceLoop,/if \(result\?\.deleted\) \{[\s\S]*?lastDeletionStartedAt = attemptStartedAt/);
  assert.doesNotMatch(sourceLoop,/lastDeletionStartedAt = Date.now\(\)/);
});

test("cleanup accepts a saved conversation beginning with a marked orphaned model summary", () => {
  const turns = [
    mockTurn("summary","model"),
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("middle-u","user"),mockTurn("middle-m","model"),
    mockTurn("latest-u","user"),mockTurn("latest-m","model")
  ];
  turns[0].textContent = "[[SUJIU_MEMORY_V1:12345678-aaaa]] Earlier conversation";
  const x=context(turns);
  const groups=x.compactor.collectGroups(turns);
  assert.equal(groups[0].kind,"memory");
  assert.equal(groups[0].hasModel,true);
  const plan=x.compactor.planManualCleanup(1);
  assert.equal(plan.totalRounds,3);
  assert.equal(plan.olderRounds,2);
  const chosen=x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(chosen.targetIds),["old-m","old-u","middle-m","middle-u"]);
  assert.ok(chosen.protectedIds.includes("summary"));
  assert.ok(chosen.protectedIds.includes("latest-u"));
  assert.ok(chosen.protectedIds.includes("latest-m"));
});

test("first orphan model with explicit memory marker remains pinned", () => {
  const turns=[
    mockTurn("legacy-model","model"),
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("latest-u","user"),mockTurn("latest-m","model")
  ];
  turns[0].textContent="[[SUJIU_MEMORY_V1:12345678-abcd]] Old summary";
  const x=context(turns);
  const groups=x.compactor.collectGroups(turns);
  assert.equal(groups[0].kind,"memory");
  assert.equal(groups[0].hasModel,true);
  const preview=x.compactor.preflightDom(x.compactor.planManualCleanup(1));
  assert.deepEqual(Array.from(preview.targetIds),["old-m","old-u"]);
  assert.ok(preview.protectedIds.includes("legacy-model"));
});

test("leading thinking with marked model summary forms protected archive group", () => {
  const turns=[
    mockTurn("orphan-thought","thought"),
    mockTurn("orphan-summary","model"),
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("latest-u","user"),mockTurn("latest-m","model")
  ];
  turns[1].textContent="[[SUJIU_MEMORY_V1:12345678-abcd]] Pinned summary";
  const x=context(turns);
  const groups=x.compactor.collectGroups(turns);
  assert.equal(groups[0].kind,"memory");
  assert.equal(groups[0].hasModel,true);
  assert.deepEqual(Array.from(groups[0].turns.map(turn=>turn.id)),
    ["orphan-thought","orphan-summary"]);
  const preview=x.compactor.preflightDom(x.compactor.planManualCleanup(1));
  assert.deepEqual(Array.from(preview.targetIds),["old-m","old-u"]);
  assert.ok(preview.protectedIds.includes("orphan-summary"));
});

test("RoundSplitter uses explicit marker to preserve first orphan model summary", () => {
  const rounds=vm.runInNewContext(roundsSource+"\nRoundSplitter",{});
  const turns=[
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-abcd]] Previous summary"},
    {role:"user",text:"A"},{role:"model",text:"Reply A"},
    {role:"user",text:"B"},{role:"model",text:"Reply B"},
    {role:"user",text:"C"},{role:"model",text:"Reply C"}
  ];
  const result=rounds.partition(turns,1);
  assert.equal(result.totalRounds,3);
  assert.equal(result.olderRounds,2);
  assert.equal(result.pinnedMemories,1);
  assert.equal(result.older[0].text,turns[0].text);
  assert.equal(result.recent[0].text,"C");
});

test("all consecutive explicitly marked summaries survive cleanup", () => {
  const turns=[
    mockTurn("pre-u","user"),mockTurn("pre-m","model"),
    mockTurn("older-u","user"),mockTurn("older-m","model"),
    mockTurn("archive-1","model"),mockTurn("archive-2","model"),
    mockTurn("archive-3","model"),
    mockTurn("current-u","user"),mockTurn("current-m","model")
  ];
  turns[4].textContent="[[SUJIU_MEMORY_V1:12345678-aaaa]] First compressed memory";
  turns[5].textContent="[[SUJIU_MEMORY_V1:12345678-bbbb]] Second summary";
  turns[6].textContent="[[SUJIU_MEMORY_V1:12345678-cccc]] Third summary";
  const x=context(turns);
  const groups=x.compactor.collectGroups(turns);
  assert.equal(groups.filter(group=>group.kind==="memory").length,3);
  const plan=x.compactor.planManualCleanup(1);
  assert.equal(plan.totalRounds,3);
  assert.equal(plan.olderRounds,2);
  const preview=x.compactor.preflightDom(plan);
  assert.equal(preview.protectedSummaryCount,3);
  assert.deepEqual(Array.from(preview.targetIds),["pre-m","pre-u","older-m","older-u"]);
  for(const id of ["archive-1","archive-2","archive-3","current-u","current-m"])
    assert.ok(preview.protectedIds.includes(id),id+" must survive");
});

test("all marked archives interspersed with rounds remain pinned", () => {
  const turns=[
    mockTurn("archive-first","model"),
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("archive-middle","model"),
    mockTurn("next-u","user"),mockTurn("next-m","model"),
    mockTurn("archive-last-a","model"),mockTurn("archive-last-b","model"),
    mockTurn("recent-u","user"),mockTurn("recent-m","model")
  ];
  turns[0].textContent="[[SUJIU_MEMORY_V1:12345678-aaaa]] A";
  turns[3].textContent="[[SUJIU_MEMORY_V1:12345678-bbbb]] B";
  turns[6].textContent="[[SUJIU_MEMORY_V1:12345678-cccc]] C";
  turns[7].textContent="[[SUJIU_MEMORY_V1:12345678-dddd]] D";
  const x=context(turns);
  const groups=x.compactor.collectGroups(turns);
  assert.equal(groups.filter(group=>group.kind==="memory").length,4);
  const plan=x.compactor.planManualCleanup(1);
  assert.equal(plan.totalRounds,3);
  const preview=x.compactor.preflightDom(plan);
  assert.equal(preview.protectedSummaryCount,4);
  assert.deepEqual(Array.from(preview.targetIds),["old-m","old-u","next-m","next-u"]);
  for(const id of ["archive-first","archive-middle","archive-last-a","archive-last-b"])
    assert.ok(preview.protectedIds.includes(id),id+" must survive");
});

test("all explicitly marked model archives are excluded from recent N rounds", () => {
  const rounds=vm.runInNewContext(roundsSource+"\nRoundSplitter",{});
  const turns=[
    {role:"user",text:"Old user"},{role:"model",text:"Old reply"},
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-aaaa]] A"},
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-bbbb]] B"},
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-cccc]] C"},
    {role:"user",text:"Middle user"},{role:"model",text:"Middle reply"},
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-dddd]] D"},
    {role:"user",text:"Recent user"},{role:"model",text:"Recent reply"}
  ];
  const split=rounds.partition(turns,1);
  assert.equal(split.totalRounds,3);
  assert.equal(split.olderRounds,2);
  assert.equal(split.pinnedMemories,4);
  for (const text of ["[[SUJIU_MEMORY_V1:12345678-aaaa]] A",
    "[[SUJIU_MEMORY_V1:12345678-bbbb]] B","[[SUJIU_MEMORY_V1:12345678-cccc]] C","[[SUJIU_MEMORY_V1:12345678-dddd]] D"])
    assert.ok(split.older.some(t=>t.text===text),text+" must be included in old history context");
  assert.equal(split.recent[0].text,"Recent user");
});

test("marked standalone model summaries are protected at every position", () => {
  const turns=[
    mockTurn("u1","user"),mockTurn("m1","model"),
    mockTurn("archive-1","model"),
    mockTurn("u2","user"),mockTurn("m2","model"),
    mockTurn("archive-2","model"),
    mockTurn("archive-3","model"),
    mockTurn("u3","user"),mockTurn("m3","model")
  ];
  turns[2].textContent="[[SUJIU_MEMORY_V1:12345678-aaaa]] A";
  turns[3].textContent="Just a normal user question";
  turns[5].textContent="[[SUJIU_MEMORY_V1:12345678-bbbb]] B";
  turns[6].textContent="[[SUJIU_MEMORY_V1:12345678-cccc]] C";
  const x=context(turns);
  const plan=x.compactor.planManualCleanup(1);
  const p=x.compactor.preflightDom(plan);
  for(const id of ["archive-1","archive-2","archive-3"])
    assert.ok(!p.targetIds.includes(id),id+" cannot be deleted");
  assert.equal(p.protectedSummaryCount,3);
});

test("explicitly marked model archives survive even with intervening thought chunks", () => {
  const turns=[
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("archive-think-1","thought"),mockTurn("archive-a","model"),
    mockTurn("archive-think-2","thought"),mockTurn("archive-b","model"),
    mockTurn("latest-u","user"),mockTurn("latest-m","model")
  ];
  turns[3].textContent="[[SUJIU_MEMORY_V1:12345678-aaaa]] Model archive one";
  turns[5].textContent="[[SUJIU_MEMORY_V1:12345678-bbbb]] Model archive two";
  const x=context(turns);
  const groups=x.compactor.collectGroups(turns);
  const preview=x.compactor.preflightDom(x.compactor.planManualCleanup(1));
  assert.equal(groups.filter(g=>g.kind==="memory").length,2);
  assert.equal(preview.protectedSummaryCount,2);
  assert.ok(preview.protectedIds.includes("archive-a"));
  assert.ok(preview.protectedIds.includes("archive-b"));
  assert.ok(!preview.targetIds.includes("archive-a"));
  assert.ok(!preview.targetIds.includes("archive-b"));
});

test("native deletion checks marker instead of inferring protection from position", () => {
  const code=source.slice(source.indexOf("async function deleteOne("),
    source.indexOf("async function manualCleanup("));
  assert.match(code,/isProtectedTurn\(turn\)/);
  assert.doesNotMatch(code,/previous !== "user"/);
});

test("a user-written SUJIU_PROTECT_V1 marker keeps that message through old-history cleanup", () => {
  const turns=[
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("protected-u","user"),mockTurn("protected-thought","thought"),
    mockTurn("protected-answer","model"),
    mockTurn("new-u","user"),mockTurn("new-m","model")
  ];
  turns[2].textContent="[[SUJIU_PROTECT_V1]] My custom character card";
  const x=context(turns);
  const plan=x.compactor.planManualCleanup(1);
  assert.equal(plan.olderRounds,1);
  const preview=x.compactor.preflightDom(plan);
  assert.deepEqual(Array.from(preview.targetIds),
    ["old-m","old-u"]);
  for(const id of ["protected-u","protected-thought","protected-answer","new-u","new-m"])
    assert.ok(preview.protectedIds.includes(id),id+" must survive");
  assert.equal(preview.protectedSummaryCount,1);
});

test("verbose unmarked summary-like prose and XML are never automatically pinned", () => {
  const turns=[
    mockTurn("old-u","user"),mockTurn("old-model","model"),
    mockTurn("xml-u","user"),mockTurn("xml-model","model"),
    mockTurn("recent-u","user"),mockTurn("recent-m","model")
  ];
  turns[2].textContent="请总结之前发生的故事和人物关系";
  turns[3].textContent="<state_snapshot>【稳定设定】<escape>【已发生的关键事件】";
  const x=context(turns);
  const preview=x.compactor.preflightDom(x.compactor.planManualCleanup(1));
  assert.deepEqual(Array.from(preview.targetIds),
    ["old-model","old-u","xml-model","xml-u"]);
  assert.equal(preview.protectedSummaryCount,0);
});

test("cloud inventory tracks explicit user protection and never treats unmarked prose as a memory", () => {
  const x=context([]);
  const before=x.compactor.archiveInventory([
    {role:"user",text:"[[SUJIU_PROTECT_V1]] important"},
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-abcd]] summary"},
    {role:"model",text:"【稳定设定】 A\n【已发生的关键事件】 B"}
  ],turn=>turn.role,turn=>turn.text);
  const after=x.compactor.archiveInventory([
    {role:"model",text:"[[SUJIU_MEMORY_V1:12345678-abcd]] summary"},
    {role:"model",text:"【稳定设定】 A\n【已发生的关键事件】 B"}
  ],turn=>turn.role,turn=>turn.text);
  assert.equal(before.protectedCount,2);
  assert.equal(before.legacyReplies,0);
  assert.throws(()=>x.compactor.verifyArchiveInventory(before,after),
    /保存的历史压缩摘要记录与此前读取结果不一致/);
});

test("literal five-letter sujiu protects a user's message together with its activity", () => {
  const turns = [
    mockTurn("old-u","user"),mockTurn("old-m","model"),
    mockTurn("my-user","user"),mockTurn("my-thought","thought"),
    mockTurn("my-answer","model"),mockTurn("recent-u","user"),
    mockTurn("recent-m","model")
  ];
  turns[2].textContent="Please keep this: sujiu";
  const x=context(turns);
  const normal=x.compactor.preflightDom(x.compactor.planManualCleanup(1));
  assert.deepEqual(Array.from(normal.targetIds),
    ["old-m","old-u"]);
  for(const id of ["my-user","my-answer","recent-u","recent-m"])
    assert.ok(normal.protectedIds.includes(id));
  assert.ok(normal.protectedIds.includes("my-thought"));
});

test("plugin USER scope marker is never considered sujiu-protected or deletable when model output exists", () => {
  const turns = [
    mockTurn("task","user"),mockTurn("thought","thought"),
    mockTurn("model","model")
  ];
  turns[0].textContent="[[SUJIU_SCOPE_V2:12345678-aaaa]] sujiu quoted in history";
  turns[2].textContent="Summary with no marker because generation truncated";
  const x=context(turns);
  assert.throws(() => x.compactor.planManualCleanup(1), /没有需要清理/);
  const cloud=x.compactor.archiveInventory([
    {role:"user",text:turns[0].textContent},
    {role:"model",text:turns[2].textContent}
  ],turn=>turn.role,turn=>turn.text);
  assert.equal(cloud.protectedCount,0);
  assert.equal(cloud.compressionRequests,1);
});

function layoutTurn(id, role, { thought = false, mixed = false, tool = false, labels = ["Open options"] } = {}) {
  const t = mockTurn(id, "");
  const controls = labels.map(label => ({
    closest(selector) { return selector === "ms-chat-turn" ? t : null; },
    getAttribute(key) { return key === "aria-label" ? label : null; },
    querySelector() { return null; },
    click() { throw new Error("preflight must not click"); }
  }));
  t.querySelectorAll = selector => {
    if (selector === ".tool-summary-row" && tool) return [{closest: () => null}];
    if (selector.includes("button")) return controls;
    if (selector.includes("ms-text-chunk") && thought) {
      return [{ closest: () => ({}) }, ...(mixed ? [{ closest: () => null }] : [])];
    }
    return [];
  };
  t.querySelector = selector => {
    if (selector.includes('[data-turn-role="user"') && role === "user") return { nodeType: 1 };
    if (selector.includes('[data-turn-role="model"') && role === "model") return { nodeType: 1 };
    if (selector.includes(".tool-summary-row") && tool) return { nodeType: 1 };
    if (selector.endsWith("ms-agent-activity-steps") && thought) return { nodeType: 1 };
    if (selector.includes(".steps-header") && thought) return { textContent: "Thought for 5 seconds" };
    return null;
  };
  return t;
}

test("new role attributes, collapsed thinking and overflow controls outside the old wrapper", () => {
  const turns = [
    layoutTurn("u","user"), layoutTurn("t","model",{thought:true, labels:["More actions"]}),
    layoutTurn("m","model",{labels:["更多选项"]}),
    layoutTurn("u2","user"),layoutTurn("m2","model")
  ];
  const { compactor:c } = context(turns);
  assert.deepEqual(Array.from(c.preflightDom(c.planManualCleanup(1)).targetIds),["m","t","u"]);
  turns[2].textContent = "private text SuJiU previous memory";
  assert.throws(()=>c.planManualCleanup(1), /没有需要清理/);
  assert.equal(c.inspectAll, undefined);
});

test("id-less turns must remain the same nodes and duplicate HTML IDs are refused", () => {
  const turns=[layoutTurn("","user"),layoutTurn("","model"),layoutTurn("u2","user"),layoutTurn("m2","model")];
  const {compactor:c}=context(turns);
  const plan=c.planManualCleanup(1);
  assert.equal(c.preflightDom(plan).targetIds[0],turns[1]);
  turns[1]=layoutTurn("","model");
  assert.throws(()=>c.preflightDom(plan),/变化/);
  turns[0].id=turns[1].id="duplicate";
  assert.throws(()=>c.planManualCleanup(1),/重复/);
});

test("only the literal sujiu pins standalone replies, including earlier generations", () => {
  const turns=[mockTurn("a","model"),mockTurn("b","model"),mockTurn("c","model"),
    mockTurn("u","user"),mockTurn("m","model")];
  turns[0].textContent="sujiu old";
  turns[1].textContent="a long summary without the protection word";
  turns[2].textContent="SUJIU newer";
  const {compactor:c}=context(turns);
  const preview=c.preflightDom(c.planManualCleanup(1));
  assert.deepEqual(Array.from(preview.targetIds),["b"]);
});

test("an old USER never cascades into a now-adjacent sujiu reply, even with aria-owns", async () => {
  const turns=[mockTurn("u","user"),mockTurn("m","model"),mockTurn("archive","model"),
    mockTurn("u2","user"),mockTurn("m2","model")];
  turns[2].textContent="sUjIu old memory";
  const actions=[];
  let active;
  const panel={isConnected:true,querySelectorAll:()=>[
    {textContent:"Delete all",click(){actions.push("bulk");}},
    {textContent:"Delete message",click(){
      actions.push(active.id);
      turns.splice(turns.indexOf(active),1);
    }}
  ]};
  for (const t of turns) {
    const button={
      click(){active=t;},
      getAttribute(k){return k==="aria-owns"?"linked":k==="aria-expanded"&&active===t?"true":null;}
    };
    t.querySelector=selector=>selector.includes("ms-chat-turn-options")?button:null;
  }
  const x=context(turns,{confirmResult:true,
    document:{
      querySelectorAll:selector=>selector==="ms-chat-turn"?turns:[],
      getElementById:id=>id==="linked"?panel:turns.find(t=>t.id===id)
    },
    SaveMonitor:{attempts:0,async waitForNativeSave(){return {ok:true,observed:true,status:200,attempts:1};}}
  });
  await x.compactor.manualCleanup();
  assert.deepEqual(actions,["m"]);
  assert.equal(turns[1].id,"archive");
  assert.ok(x.statuses.at(-1).includes("避免连带删除"));
});

test("a sujiu marker rendered as the menu opens vetoes the native deletion", async () => {
  const turns=[mockTurn("input","user"),mockTurn("answer","model"),
    mockTurn("new-u","user"),mockTurn("new-m","model")];
  let clicks=0;
  const panel={isConnected:true,querySelectorAll:()=>[
    {textContent:"Delete",click(){clicks++;}}
  ]};
  const button={
    click(){turns[1].textContent="sujiu loaded after preview";},
    getAttribute(k){return k==="aria-controls"?"linked":k==="aria-expanded"?"true":null;}
  };
  turns[1].querySelector=selector=>selector.includes("ms-chat-turn-options")?button:null;
  const x=context(turns,{confirmResult:true,document:{
    querySelectorAll:selector=>selector==="ms-chat-turn"?turns:[],
    getElementById:id=>id==="linked"?panel:turns.find(t=>t.id===id)
  }});
  await x.compactor.manualCleanup();
  assert.equal(clicks,0);
  assert.match(x.statuses.at(-1),/操作目标已变化/);
});

test("hover-only menus can be discovered before confirmation without a destructive click", async () => {
  const turns=[layoutTurn("u","user"),layoutTurn("thought","model",{thought:true,labels:[]}),
    layoutTurn("m","model"),layoutTurn("u2","user"),layoutTurn("m2","model")];
  let mounted=false;
  const thought=turns[1];
  const original=thought.querySelectorAll;
  thought.dispatchEvent=()=>{mounted=true;};
  thought.querySelectorAll=selector=>mounted && selector.includes("button") ?
    [{click(){throw new Error("no click before confirmation");}}] : original(selector);
  const x=context(turns);
  await x.compactor.manualCleanup();
  assert.equal(x.confirmationCalls,1);
  assert.equal(turns.length,5);
});

// The December UI uses tool-summary-row for both thoughts and searches.
// These fixtures describe structure only, without any real chat content.
function activityTurn(id, descriptors) {
  const t = layoutTurn(id,"model",{thought:true});
  const steps = descriptors.map(({ icons, detail }) => ({
    querySelectorAll(sel) {
      return sel === ".step-icon" ? icons.map(textContent => ({textContent})) : [];
    },
    querySelector(sel) {
      return detail && sel === ".thought-detail-text" ? {nodeType:1} : null;
    }
  }));
  const find = t.querySelectorAll;
  t.querySelectorAll = sel => {
    if (sel === "ms-agent-activity-steps .step-item") return steps;
    if (sel === ".tool-summary-row") return steps.map(step => ({
      closest: name => name === ".step-item" ? step : null
    }));
    return find(sel);
  };
  const one = t.querySelector;
  t.querySelector = sel => sel.includes(".tool-summary-row") ? {nodeType:1} : one(sel);
  return t;
}

test("December summary rows with only psychology icons or thought details are deletable", () => {
  const turns = [mockTurn("u","user"),
    activityTurn("collapsed",[{icons:[" psychology "]}]),
    activityTurn("expanded",[{icons:["psychology"]},{icons:[],detail:true}]),
    mockTurn("answer","model"),mockTurn("u2","user"),mockTurn("m2","model")];
  const {compactor:c}=context(turns);
  assert.deepEqual(Array.from(c.preflightDom(c.planManualCleanup(1)).targetIds),
    ["answer","expanded","collapsed","u"]);
  turns[3].textContent="SuJiu archive";
  assert.throws(()=>c.planManualCleanup(1), /没有需要清理/);
});

test("tool and mixed activities in an old dialogue are included, unidentified steps are not", () => {
  const turns = [mockTurn("u","user"),
    activityTurn("search",[{icons:["search"],detail:true}]),
    activityTurn("mixed",[{icons:["psychology"]},{icons:["travel_explore"]}]),
    activityTurn("two-icons",[{icons:["psychology","search"]}]),
    activityTurn("unknown",[{icons:[]}]),
    mockTurn("answer","model"),mockTurn("u2","user"),mockTurn("m2","model")];
  const {compactor:c}=context(turns);
  const preview = c.preflightDom(c.planManualCleanup(1));
  assert.deepEqual(Array.from(preview.targetIds),["answer","two-icons","mixed","search","u"]);
  assert.equal(preview.toolCount,3);
  turns[1].textContent="sUjIu";
  assert.throws(()=>c.planManualCleanup(1), /没有需要清理/);
});

test("a missing input or reply menu preserves the entire affected round without shifting recent N", () => {
  for (const which of [0,2]) {
    const turns = [mockTurn("u","user"),mockTurn("t","thought"),mockTurn("m","model"),
      mockTurn("u2","user"),mockTurn("m2","model"),mockTurn("u3","user"),mockTurn("m3","model")];
    turns[which].querySelector=()=>null;
    const {compactor:c}=context(turns);
    const preview=c.preflightDom(c.planManualCleanup(1));
    assert.equal(preview.deletedOldRounds,1);
    assert.equal(preview.skippedRounds,1);
    assert.deepEqual(Array.from(preview.targetIds),["m2","u2"]);
    assert.deepEqual(Array.from(preview.protectedIds),["u","t","m","u3","m3"]);
  }
});

test("no confirmation or clicking when no complete old round has a usable menu", async () => {
  const turns = [mockTurn("u","user"),mockTurn("m","model"),
    mockTurn("new-u","user"),mockTurn("new-m","model")];
  turns[1].querySelector=()=>null;
  const x=context(turns);
  await assert.rejects(x.compactor.manualCleanup(),/均缺少可确认的消息菜单/);
  assert.equal(x.confirmationCalls,0);
  assert.equal(turns.length,4);
});

test("a virtualized thought host with no rendered content is never clicked", () => {
  const turn = mockTurn("unloaded","thought");
  const one=turn.querySelector;
  turn.querySelector=sel=>sel.includes(":empty") ? {nodeType:1} : one(sel);
  const {compactor:c}=context([turn]);
  assert.throws(()=>c.planManualCleanup(1), /没有需要清理/);
  assert.equal(c.inspectCleanup,undefined);
});

// A stable outer node for every message, but only eight sets of children.
// Moving the viewport removes text AND the native menu from the old ones.
function longChat({ count = 95, onScroll, onConfirm, onDelete, getPromptId, confirmResult = true, runtime = {} } = {}) {
  const turns = [], actions = [], prompts = [];
  const box = {scrollTop: 400, clientHeight: 100, scrollHeight: 2000};
  let active, scrolls = 0;
  const panel = {isConnected:true, querySelectorAll:()=>[{
    textContent:"Delete message", click() {
      assert.ok(active.visible);
      actions.push(active.id);
      active.isConnected = false;
      turns.splice(turns.indexOf(active),1);
      onDelete?.(turns, actions, remount);
    }
  }]};
  for (let i = 0; i < count; i++) {
    const u = mockTurn("u"+i,"user"), m = mockTurn("m"+i,"model");
    const a = activityTurn("a"+i, i % 2 === 0 ? [{icons:["psychology"]}] :
      [{icons:["psychology"]},{icons:["search"]}]);
    a.classList.contains = name => name === "thought-activity-host";
    if (i === 1) m.textContent = "archived SuJiU";
    turns.push(u,a,m);
  }
  const start = new Set(turns.slice(-12).filter(t=>t.id.startsWith("a")).concat(
    turns.filter(t=>t.id.startsWith("u")).slice(-3),turns.at(-1)));
  function remount(i) {
    const old = turns[i];
    const t = old.id.startsWith("a") ? activityTurn(old.id, Number(old.id.slice(1)) % 2 ?
      [{icons:["psychology"]},{icons:["search"]}] : [{icons:["psychology"]}]) :
      mockTurn(old.id, old.id.startsWith("u") ? "user" : "model");
    t.textContent = old.body;
    old.isConnected = false;
    turns[i] = t;
    mount(t);
  }
  function mount(t) {
    t.visible = start.has(t);
    t.body = t.textContent;
    Object.defineProperty(t,"textContent",{get:()=>t.visible ? t.body : ""});
    const button = {
      click() { assert.ok(t.visible); active=t; },
      getAttribute(key) {
        return key==="aria-label" ? "Open options" : key==="aria-controls" ? "panel" :
          key==="aria-expanded" && active===t ? "true" : null;
      }
    };
    const one=t.querySelector, all=t.querySelectorAll;
    t.querySelector = s => !t.visible ? (s.includes(":empty") ? {nodeType:1} : null) :
      s.includes("ms-chat-turn-options") ? button : one(s);
    t.querySelectorAll = s => !t.visible ? [] :
      s.includes("button") ? [button] : all?.(s) || [];
    t.scrollIntoView = () => {
      scrolls++;
      box.scrollTop = turns.indexOf(t) * 10;
      const offset = Math.max(0,turns.indexOf(t)-2);
      turns.forEach((v,i)=>{v.visible=i>=offset && i<offset+8;});
      onScroll?.(t,turns,scrolls);
    };
  }
  turns.forEach(mount);
  const x = context(turns,{confirmResult,getPromptId,setTimeout: fn=>queueMicrotask(fn),...runtime,
    onConfirm: prompt => { prompts.push(prompt); onConfirm?.(turns); },
    document:{
      scrollingElement:box,
      querySelectorAll:s=>s==="ms-chat-turn"?turns:[],
      getElementById:id=>id==="panel"?panel:turns.find(t=>t.id===id)
    },
    SaveMonitor:{attempts:0,async waitForNativeSave(){return {ok:true,observed:true,status:200,attempts:1};}}
  });
  return {...x,turns,actions,prompts,box,get scrolls(){return scrolls;}};
}

test("285 slots, eight mounted menus: scan all without opening menus and restore the viewport", async () => {
  const x=longChat({confirmResult:false});
  assert.equal(x.turns.filter(t=>t.visible).length,8);
  await x.compactor.manualCleanup();
  assert.equal(x.box.scrollTop,400);
  assert.deepEqual(x.actions,[]);
  assert.equal(x.prompts.length,1);
  assert.match(x.prompts[0],/93 轮旧历史，共 279 条消息/);
  assert.ok(x.scrolls>1 && x.scrolls<95);
});

test("long history uses loaded sujiu metadata and recent N even after their nodes unload", async () => {
  const x=longChat();
  await x.compactor.manualCleanup();
  assert.deepEqual(x.turns.map(t=>t.id),["u1","a1","m1","u94","a94","m94"]);
  assert.equal(x.actions.length,279);
  assert.match(x.prompts[0],/93 轮旧历史，共 279 条消息/);
  assert.equal(x.state.branchInProgress,false);
});

test("cancel, reorder and never-loaded placeholders all stop before confirmation and release the lock", async () => {
  const x=longChat({onScroll:(_t,_turns,n)=>{if(n===1)x.compactor.stopScan();}});
  await assert.rejects(x.compactor.manualCleanup(),/停止扫描/);
  assert.equal(x.state.branchInProgress,false);
  assert.equal(x.box.scrollTop,400);
  const y=longChat({onScroll:(_t,turns,n)=>{if(n===1)turns.reverse();}});
  await assert.rejects(y.compactor.manualCleanup(),/变化/);
  const z=longChat({onScroll:t=>{t.visible=false;}});
  await assert.rejects(z.compactor.manualCleanup(),/第 1 条消息仍未加载/);
  for(const app of [x,y,z]){
    assert.deepEqual(app.actions,[]);
    assert.deepEqual(app.prompts,[]);
    assert.equal(app.state.branchInProgress,false);
  }
});

test("a new sujiu marker after scanning is checked again on remount before clicking", async () => {
  const x=longChat({count:8,onConfirm:turns=>{turns[2].body="new SUJIU";}});
  await x.compactor.manualCleanup();
  assert.ok(!x.actions.some(id => ["m0", "a0", "u0"].includes(id)));
  assert.ok(x.actions.includes("m2"));
});

test("a reorder after confirmation stops before opening any destructive menu", async () => {
  const x=longChat({count:6,onConfirm:turns=>turns.reverse()});
  await assert.rejects(x.compactor.manualCleanup(),/顺序发生变化/);
  assert.deepEqual(x.actions,[]);
});

test("a task marker added after confirmation protects an unmarked model response", async () => {
  const x=longChat({count:8,onConfirm:turns=>{
    turns[0].body="[[SUJIU_SCOPE_V2:abcd1234-0000]]";
  }});
  await x.compactor.manualCleanup();
  assert.ok(!x.actions.some(id => ["m0", "a0", "u0"].includes(id)));
  assert.ok(x.actions.includes("m2"));
});

test("a virtualized temporary prompt still protects an unmarked model response", async () => {
  const x=longChat({count:15});
  x.turns[0].body="[[SUJIU_SCOPE_V2:abcd1234-0000]]";
  await x.compactor.manualCleanup();
  assert.ok(!x.actions.includes("u0") && !x.actions.includes("m0"));
  assert.ok(x.actions.includes("m3"));
});

test("no standalone cleanup API or history fallback for orphan activities or tasks", async () => {
  const turns = [mockTurn("orphan", "thought"), mockTurn("task", "user"),
    mockTurn("u","user"), mockTurn("t","thought"), mockTurn("m","model")];
  turns[1].textContent = "[[SUJIU_SCOPE_V2:12345678-aaaa]]";
  const x = context(turns);
  assert.equal(x.compactor.cleanupThoughts, undefined);
  assert.equal(x.compactor.planThoughtCleanup, undefined);
  await assert.rejects(x.compactor.manualCleanup(), /没有需要清理/);
  assert.equal(x.confirmationCalls, 0);
  assert.equal(x.state.branchInProgress, false);
});

test("a user adding sujiu after confirmation protects the remounted answer and activity too", async () => {
  const x = longChat({count: 12, onConfirm: turns => { turns[0].body = "sujiu"; }});
  await x.compactor.manualCleanup();
  assert.ok(!x.actions.some(id => ["m0", "a0", "u0"].includes(id)));
  assert.ok(x.actions.includes("m2"));
});

test("multiple sujiu rounds survive two virtualized cleanups without consuming the recent window", async () => {
  const x = longChat();
  const original = [...x.turns];
  const pinned = [0, 1, 2, 4, 31, 32, 33, 64, 90, 94];
  const input = i => original[3 * i];
  const reply = i => original[3 * i + 2];
  input(0).body = "sujiu";
  // Round 1 already has a mixed-case marker in the reply.
  input(2).body = "sujiu";
  reply(2).body = "SUJIU sujiu";
  reply(4).body = "remember SuJiU";
  for (const i of [31, 32, 33]) {
    input(i).body = "[[SUJIU_SCOPE_V2:12345678-00" + i + "]]";
    reply(i).body = "<details><summary>sujiu · 对话摘要</summary>\n" +
      "[[SUJIU_MEMORY_V1:12345678-00" + i + "]]\nsummary " + i + "\n</details>";
  }
  reply(64).body = "[[SUJIU_MEMORY_V1:12345678-0064]] legacy";
  reply(90).body = "SuJiu";
  input(94).body = "SUJIU";
  const saved = original.map(t => t.body);

  for (const [keep, recent, deleted] of [[8, [85, 86, 87, 88, 89, 91, 92, 93], 77], [1, [93], 7]]) {
    x.settings.keepRounds = keep;
    await x.compactor.manualCleanup();
    const preserved = new Set([...pinned, ...recent]);
    const indices = original.flatMap((_, i) => preserved.has(Math.floor(i / 3)) ? [i] : []);
    assert.deepEqual(x.turns.map(t => t.id), indices.map(i => original[i].id));
    assert.deepEqual(x.turns.map(t => t.body), indices.map(i => saved[i]));
    assert.equal(x.actions.length, original.length - indices.length);
    assert.ok(x.prompts.at(-1).includes(deleted + " 轮旧历史"));
    const confirmations = x.prompts.length;
    await assert.rejects(x.compactor.manualCleanup(), /没有需要清理/);
    assert.equal(x.prompts.length, confirmations);
    assert.equal(x.actions.length, original.length - indices.length);
  }
});

test("a fully protected conversation has no cleanup targets or confirmation", async () => {
  const x = longChat({ count: 12 });
  x.turns.forEach((t, i) => {
    if (i % 3 === 0) t.body = "sujiu " + i;
  });
  await assert.rejects(x.compactor.manualCleanup(), /没有需要清理/);
  assert.equal(x.turns.length, 36);
  assert.deepEqual(x.prompts, []);
  assert.deepEqual(x.actions, []);
  assert.equal(x.state.branchInProgress, false);
});

test("automatic scroll and same-ID remount after each native delete do not end the batch", async () => {
  const x=longChat({count:12, onDelete(turns, actions, remount){
    turns.forEach((_, i) => remount(i));
    turns.slice(-4).forEach(t => t.visible = true);
  }});
  await x.compactor.manualCleanup();
  assert.equal(x.actions.length,30);
  assert.equal(new Set(x.actions).size,30);
  assert.deepEqual(x.turns.map(t=>t.id),["u1","a1","m1","u11","a11","m11"]);
  assert.equal(x.prompts.length,1);
  assert.equal(x.box.scrollTop,400);
});

test("a transient missing protected node during an automatic jump is allowed to remount", async () => {
  const x=longChat({count:8, onDelete(turns, actions, remount){
    if (actions.length !== 1) return;
    const last=turns.pop();
    queueMicrotask(()=>queueMicrotask(()=>{ turns.push(last); remount(turns.length-1); }));
  }});
  await x.compactor.manualCleanup();
  assert.equal(x.actions.length,18);
  assert.equal(x.prompts.length,1);
});

test("permanent loss of a protected reply stops before the second native deletion", async () => {
  const x=longChat({count:8, onDelete(turns){ turns.pop(); }});
  await assert.rejects(x.compactor.manualCleanup(), /受保护消息/);
  assert.deepEqual(x.actions,["m0"]);
  assert.equal(x.state.branchInProgress,false);
});

test("native reply deletion can consume the activity and jump to the bottom", async () => {
  const x = longChat({count:8, onDelete(turns, actions){
    const last = actions.at(-1);
    if (last.startsWith("m")) {
      const idx = turns.findIndex(t => t.id === "a" + last.slice(1));
      turns.splice(idx, 1)[0].isConnected = false;
    }
    turns.forEach((t,i) => t.visible = i >= turns.length - 3);
  }});
  await x.compactor.manualCleanup();
  assert.equal(x.actions.length,12);
  assert.ok(x.actions.every(id=>!id.startsWith("a")));
  assert.deepEqual(x.turns.map(t=>t.id),["u1","a1","m1","u7","a7","m7"]);
  assert.match(x.statuses.at(-1),/已清理 18 条/);
});

test("switching chats during auto-scroll never resumes deletion in the new chat", async () => {
  let promptId = "first";
  const x = longChat({count:8, getPromptId:()=>promptId, onDelete(){promptId="second";}});
  await assert.rejects(x.compactor.manualCleanup(), /会话已切换/);
  assert.deepEqual(x.actions,["m0"]);
  assert.equal(x.state.branchInProgress, false);
});

test("a new user marker on a redrawn round protects all its members", async () => {
  const x = longChat({count:8, onDelete(turns, actions, remount){
    if (actions.length !== 1) return;
    const i = turns.findIndex(t => t.id === "u2");
    remount(i);
    turns[i].body = "now SuJiu";
  }});
  await x.compactor.manualCleanup();
  assert.ok(x.actions.includes("m3"));
  assert.ok(!x.actions.some(id => ["u2","a2","m2"].includes(id)));
});

test("285 slots scan with no duplicate menu queries and no fixed per-scroll delay", async () => {
  const delays = [];
  const x = longChat({confirmResult:false, runtime:{setTimeout(fn,ms) {
    delays.push(ms);
    queueMicrotask(fn);
  }}});
  let queries = 0;
  for (const t of x.turns) {
    const find = t.querySelectorAll;
    t.querySelectorAll = selector => {
      if (selector.includes("button")) queries++;
      return find(selector);
    };
  }
  await x.compactor.manualCleanup();
  assert.equal(queries,285);
  assert.ok(delays.reduce((total, ms) => total + ms, 0) < 2000);
  assert.equal(x.prompts.length,1);
  assert.deepEqual(x.actions,[]);
});

test("page loading overlaps the read-only cloud request, but deletion waits for confirmation", async () => {
  let finishCloud;
  const cloud = new Promise(resolve => { finishCloud = resolve; });
  const x = longChat({count:8,confirmResult:false,runtime:{fetchResolvedPromptThread:()=>cloud}});
  const scan = x.compactor.manualCleanup();
  await new Promise(resolve=>setImmediate(resolve));
  assert.ok(x.scrolls > 0);
  assert.equal(x.prompts.length,0);
  assert.deepEqual(x.actions,[]);
  finishCloud({entries:[]});
  await scan;
  assert.equal(x.prompts.length,1);
  assert.deepEqual(x.actions,[]);
});

test("deferred hover menus share one wait and late sujiu text protects its round", async () => {
  const turns = Array.from({length:12}, (_,i)=>mockTurn("id"+i, i%2?"model":"user"));
  let waits=0, prompt;
  for (const turn of turns) {
    const query = turn.querySelector;
    turn.querySelector = sel => turn.ready ? query(sel) : null;
    turn.dispatchEvent = () => {turn.hovered = true;};
  }
  const x = context(turns, {
    onConfirm: message => {prompt = message;},
    setTimeout(fn, ms) {
      waits++;
      for (const t of turns) t.ready=t.hovered;
      turns[1].textContent = "late SUJIU";
      queueMicrotask(fn);
    }
  });
  await x.compactor.manualCleanup();
  assert.equal(waits,1);
  assert.match(prompt,/4 轮旧历史，共 8 条/);
});

test("slow virtual mounts can span multiple frames and still protect the right round", async () => {
  let frames=0, pending, revealed=0;
  const x=longChat({count:12, confirmResult:false,
    onScroll(turn) {
      turn.visible=false;
      pending={turn, after:frames+3};
    },
    runtime:{setTimeout, requestAnimationFrame(cb){
      queueMicrotask(()=>{
        frames++;
        if (pending?.after === frames) {
          pending.turn.visible=true;
          if (!revealed++) pending.turn.body="sujiu";
        }
        cb();
      });
    }}
  });
  await x.compactor.manualCleanup();
  assert.equal(revealed,x.scrolls);
  assert.match(x.prompts[0],/9 轮旧历史，共 27 条/);
  assert.deepEqual(x.actions,[]);
});
