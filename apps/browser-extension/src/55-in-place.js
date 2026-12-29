    const InPlaceCompaction = (() => {
        let pending = null;
        let deleting = false;
        const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

        // Keep an exact node reference when Google omits the HTML id. Never
        // use the message index or text as identity after another deletion.
        const turnKey = turn => turn.id || turn;
        const liveTurn = key => typeof key === "string"
            ? document.getElementById(key) : key?.isConnected ? key : null;
        const scanned = Symbol("scanned turn");
        const activity = "ms-thought-chunk, .thought-panel, ms-agent-activity-steps";
        const answerContent = "ms-text-chunk, ms-code-block, ms-cmark-node, .cmark-node, " +
            "ms-conversation-markdown, .markdown-content, ms-file-chunk, ms-image-chunk, " +
            "ms-audio-chunk, ms-video-chunk";

        function isPlaceholder(turn) {
            if (turn[scanned]) return turn.unloaded;
            const spacer = turn.querySelector('.virtual-scroll-container > div[style*="height"]:empty');
            return spacer?.nodeType === 1 && !turn.querySelector(answerContent) && !turn.querySelector(activity);
        }

        // Only traces in their own turn qualify. Never treat an opaque RPC
        // entry, an error or a tool embedded in an answer as a standalone log.
        const isTrace = role => role === "thought" || role === "toolTrace";
        function isThoughtStep(step) {
            const icons = [...step.querySelectorAll(".step-icon")];
            if (icons.length) return icons.every(icon => icon.textContent?.trim() === "psychology");
            return Boolean(step.querySelector(".thought-detail-text"));
        }

        function readTurns() {
            const turns = [...document.querySelectorAll("ms-chat-turn")];
            if (!turns.length) throw new Error("未识别到聊天消息，请等页面加载完成后重试");
            if (new Set(turns.map(turnKey)).size !== turns.length ||
                turns.some(turn => turn.id && liveTurn(turn.id) !== turn)) {
                throw new Error("页面消息 ID 重复或已失效，已停止清理");
            }
            return turns;
        }

        function normalizeType(turn) {
            if (turn[scanned]) return turn.role;
            const container = turn.querySelector(".chat-turn-container");
            const raw = (turn.getAttribute("data-turn-type") ||
                turn.getAttribute("data-turn-role") ||
                turn.dataset?.turnType || turn.dataset?.turnRole ||
                container?.getAttribute?.("data-turn-role") || "").toLowerCase();
            if (raw === "user" || raw === "prompt" || container?.classList?.contains("user") ||
                turn.querySelector('[data-turn-role="user" i], .user-chunk')?.nodeType === 1) return "user";
            if (raw === "error") return "unknown";
            const host = turn.classList?.contains("thought-activity-host");
            if (host || raw === "thought" || turn.querySelector(activity)) {
                // The expanded trace can itself render Markdown. Only content
                // outside that trace is evidence of a co-located answer.
                const hasAnswer = [...(turn.querySelectorAll?.(answerContent) || [])]
                    .some(node => !node.closest(activity));
                if (hasAnswer) return "model";
                // A folded answer may no longer have a text-chunk wrapper.
                // Keep any sujiu outside the thought block itself.
                if (turn.ownerDocument && CompactionTask.isProtectedMessage(turn.textContent)) {
                    const walker = turn.ownerDocument.createTreeWalker(turn, NodeFilter.SHOW_TEXT);
                    let outside = "";
                    while (walker.nextNode()) {
                        const text = walker.currentNode;
                        if (!text.parentElement?.closest(activity)) outside += text.data;
                    }
                    if (CompactionTask.isProtectedMessage(outside)) return "model";
                }
                if (isPlaceholder(turn) || turn.querySelector("loading-indicator, " +
                    ".loading-indicator-container, .status-running, .animate-shimmer")?.nodeType === 1) return "unknown";
                const steps = [...(turn.querySelectorAll?.("ms-agent-activity-steps .step-item") || [])];
                const tool = turn.querySelector("ms-tool-call, ms-tool-result, ms-function-call-chunk, " +
                    "ms-function-response-chunk, ms-search-grounding")?.nodeType === 1;
                if (tool && (host || turn.querySelector(activity))) return "toolTrace";
                const rows = [...(turn.querySelectorAll?.(".tool-summary-row") || [])];
                if (rows.some(row => !steps.includes(row.closest(".step-item")))) return "unknown";
                if (steps.length) {
                    const others = steps.filter(step => !isThoughtStep(step));
                    if (!others.length) return "thought";
                    return others.every(step => [...step.querySelectorAll(".step-icon")].some(icon =>
                        icon.textContent?.trim() && icon.textContent.trim() !== "psychology"))
                        ? "toolTrace" : "unknown";
                }
                const header = turn.querySelector("ms-agent-activity-steps .steps-header");
                const title = header?.getAttribute?.("aria-label") || header?.textContent || "";
                if ((host && turn.querySelector(activity)) || raw === "thought" ||
                    /(?:\bthoughts?\b|\bthinking\b|思考|思维链)/i.test(title) ||
                    turn.querySelector("ms-thought-chunk, .thought-panel, " +
                        "ms-agent-activity-steps .thought-detail-text, ms-agent-activity-steps .thought-step")) {
                    return "thought";
                }
                // A generic agent activity can also be a tool or search log.
                return "unknown";
            }
            if (["tool", "search", "function"].includes(raw)) return "unknown";
            if (raw === "model" || raw === "text" || raw === "response") return "model";
            if (container?.classList?.contains("model") ||
                container?.classList?.contains("render") ||
                turn.querySelector('.turn-content, .virtual-scroll-container, [data-turn-role="model" i]')) return "model";
            return "unknown";
        }

        // Explicit protection is independent of round-level archive guards.
        function isProtectedTurn(turn) {
            if (turn[scanned]) return turn.protected;
            const role = normalizeType(turn);
            // Scope-tagged USER messages are the plugin's own temporary
            // inputs. They are never protected by their internal "sujiu"
            // token (or by archived history quoted in their body).
            if (role === "user" && temporaryTaskId(turn)) return false;
            return (role === "user" || role === "model" || role === "toolTrace") &&
                CompactionTask.isProtectedMessage(String(turn.textContent || ""));
        }
        function isArchiveReply(turn) {
            return normalizeType(turn) === "model" && isProtectedTurn(turn);
        }
        function isArchiveRequest(turn) {
            return Boolean(temporaryTaskId(turn));
        }
        function isArchiveGroup(group) {
            return group?.kind === "round" &&
                (group.turns.some(isProtectedTurn) ||
                    isArchiveRequest(group.turns[0]));
        }

        // The USER scope marker is a disposable plugin-generated task.
        // Only the MODEL memory marker denotes a persistent summary.
        function temporaryTaskId(turn) {
            if (turn[scanned]) return turn.taskId;
            if (normalizeType(turn) !== "user") return null;
            const match = String(turn.textContent || "").match(
                /\[\[SUJIU_SCOPE_V2:([a-z0-9-]{8,80})\]\]/i);
            return match ? match[1].toLowerCase() : null;
        }

        function temporaryTasks(turns) {
            const tasks = [];
            for (let index = 0; index < turns.length; index++) {
                const prompt = turns[index];
                const id = temporaryTaskId(prompt);
                if (!id) continue;
                const replies = [];
                for (let next = index + 1; next < turns.length; next++) {
                    const candidate = turns[next];
                    const type = normalizeType(candidate);
                    if (type === "user") break;
                    if (!isTrace(type) || isProtectedTurn(candidate)) replies.push(candidate);
                }
                // Any MODEL response following the explicit script task is
                // potentially a precious summary, even when its marker was
                // stripped by rendering. Never gamble with its native delete.
                tasks.push({ prompt, replies, reply: replies[0] || null });
            }
            return tasks;
        }

        function pairedArchiveIds(turns) {
            return new Set(temporaryTasks(turns)
                .flatMap(task => task.replies.map(turnKey)));
        }

        function safeDisposablePrompts(turns) {
            return temporaryTasks(turns)
                // Google native USER deletion has destroyed its paired MODEL
                // reply in real use. An associated MODEL makes the scope USER
                // unsafe to remove with the native menu: preserve for now.
                .filter(task => task.replies.length === 0)
                .filter(task => hasIndependentDeleteMenu(task.prompt))
                .map(task => task.prompt);
        }

        // Stable memory markers live in Google-saved message text. We cannot
        // assume AI Studio persists custom private message metadata. Build a
        // full archive inventory from the saved transcript, not just the
        // newest compression task kept in localStorage.
        function archiveInventory(turns, roleOf, textOf) {
            const markers = new Map();
            let protectedCount = 0;
            let compressionRequests = 0;
            for (const turn of turns) {
                const role = roleOf(turn);
                const text = String(textOf(turn) || "");
                if (role !== "user" && role !== "model") continue;
                if (role === "user" &&
                    RoundSplitter.isCompressionPrompt({ role, text })) {
                    compressionRequests++;
                }
                if (!(role === "user" &&
                    RoundSplitter.isCompressionPrompt({ role, text })) &&
                    CompactionTask.isProtectedMessage(text)) protectedCount++;
                if (role === "model") {
                    const ids = new Set(CompactionTask.getMemoryMarkers(text)
                        .map(marker => marker.toLowerCase()));
                    for (const marker of ids) {
                        markers.set(marker, (markers.get(marker) || 0) + 1);
                    }
                }
            }
            return { markers, protectedCount, legacyReplies: 0,
                compressionRequests };
        }

        function verifyArchiveInventory(expected, actual) {
            const allMarkersMatch = expected.markers.size === actual.markers.size &&
                [...expected.markers].every(([marker, count]) =>
                    actual.markers.get(marker) === count);
            // Disposable task markers may disappear, protection may not.
            if (!allMarkersMatch ||
                expected.protectedCount !== actual.protectedCount) {
                throw new Error("Google 保存的历史压缩摘要记录与此前读取结果不一致");
            }
        }

        async function readSavedArchiveInventory(promptId, allowOpaque = false) {
            const capture = await fetchResolvedPromptThread(promptId);
            if (!capture?.entries?.length) {
                throw new Error("无法读取 Google 云端完整历史，拒绝清理");
            }
            const turns = extractResolvedTurns(capture.entries);
            // Native search/grounding and failed tool calls can contribute
            // opaque entries. Requiring a two-role transcript here would
            // block valid chats. Keep them for post-save diagnostics.
            if (!allowOpaque) assertSupportedEntries(capture.entries, turns);
            const inventory = archiveInventory(turns,
                turn => turn.role === "model" && isThoughtOnlyTurn(turn) ?
                    "thought" : turn.role,
                turn => turn.text);
            // A thought-only cleanup must not silently lose a normal reply
            // that happens to lack a Sujiu-specific memory marker.
            inventory.protectedMessages = allowOpaque
                ? capture.entries
                    .filter(entry => Array.isArray(entry) && entry.length >= 9)
                    .filter(entry => !isThoughtOnlyTurn({
                        role: entry[8], entry
                    }))
                    .filter(entry => !(entry[8] === "user" &&
                        /\[\[SUJIU_SCOPE_V2:[a-z0-9-]{8,80}\]\]/i.test(
                            String(extractResolvedEntryText(entry) || ""))))
                    .map(entry => {
                        const text = extractResolvedEntryText(entry);
                        // Preserve unrecognized tool messages and error
                        // artifacts as opaque records, not as deletable turns.
                        return [String(entry[8] ?? "unknown"),
                            text || JSON.stringify(entry)];
                    })
                : turns
                    .filter(turn => !isThoughtOnlyTurn(turn))
                    .map(turn => [turn.role, String(turn.text || "")]);
            return inventory;
        }

        function verifyProtectedMessages(before, after, removedTools = false) {
            // Only relax the comparison for explicit tool roles after a
            // confirmed tool deletion. Retain opaque rows and all dialogue.
            const retained = inventory => inventory.protectedMessages.filter(([role, text]) =>
                !removedTools || !["tool", "function", "search"].includes(role) ||
                CompactionTask.isProtectedMessage(text));
            if (JSON.stringify(retained(before)) !== JSON.stringify(retained(after))) {
                throw new Error("Google 保存的普通对话或摘要记录与此前读取结果不一致");
            }
        }

        const actionArea = "ms-chat-turn-options, .turn-footer, .turn-header, .actions-container, .hover-or-edit";
        function nativeTrigger(turn) {
            // Only consider controls owned by this message. A code block,
            // attachment or tool result can have its own overflow menu.
            const selector = "ms-chat-turn-options button, button, [role=button], " +
                "ms-chat-turn-options [aria-haspopup=menu]";
            const controls = turn.querySelectorAll ? [...turn.querySelectorAll(selector)]
                : [turn.querySelector(selector)].filter(Boolean);
            const fallback = [];
            const named = controls.filter(button => {
                if (!button.closest) return true;
                if (button.closest("ms-chat-turn") !== turn ||
                    button.closest("ms-code-block, ms-file-chunk, ms-tool-call, .tool-summary-row, " +
                        "ms-text-chunk, .markdown-content, ms-image-chunk, .thought-detail-text")) return false;
                const label = button.getAttribute("aria-label") || button.title || "";
                const icon = button.getAttribute("iconname") ||
                    button.querySelector("[fonticon]")?.getAttribute("fonticon") ||
                    button.querySelector("mat-icon, .ms-button-icon-symbol, .material-symbols-outlined")?.textContent;
                if (button.closest(actionArea) &&
                    button.matches(".mat-mdc-menu-trigger, .mat-menu-trigger, [aria-haspopup=menu], [popovertarget]")) {
                    fallback.push(button);
                }
                return /^(?:(?:open|more|view more|show more) (?:options|actions)|更多操作|更多选项|更多選項|更多)$/i.test(label.trim()) ||
                    /^more_(?:vert|horiz)$/.test((icon || button.textContent || "").trim());
            });
            const candidates = named.length ? named : fallback;
            if (candidates.length !== 1) return null;
            const [button] = candidates;
            return button.disabled || button.getAttribute?.("aria-disabled") === "true" ? null : button;
        }

        // Some layouts only mount controls while the turn is hovered.
        // Request rendering without clicking or scrolling to a different turn.
        async function revealMenus(turns) {
            const missing = turns.filter(turn => turn.dispatchEvent && !nativeTrigger(turn));
            if (!missing.length) return;
            for (const turn of missing) {
                const target = turn.querySelector(".chat-turn-container") || turn;
                target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
                turn.dispatchEvent(new MouseEvent("mouseenter"));
                if (target !== turn) target.dispatchEvent(new MouseEvent("mouseenter"));
            }
            await sleep(80);
        }

        // The outer turn survives virtual scrolling. Its children (including
        // the message menu) can disappear as soon as the next turn loads.
        // Keep only classification facts, scoped to this single operation.
        let activeScan = null;

        function describeTurn(turn, plan = {}) {
            const unloaded = isPlaceholder(turn);
            const role = normalizeType(turn);
            const trace = Boolean(turn.classList?.contains("thought-activity-host") ||
                turn.querySelector(activity) || isTrace(role));
            return {
                [scanned]: true, id: turnKey(turn), node: turn, role, trace, unloaded,
                menu: !unloaded && hasIndependentDeleteMenu(turn),
                protected: !unloaded && isProtectedTurn(turn),
                taskId: unloaded ? null : temporaryTaskId(turn),
                request: Boolean(plan.marker && turn.textContent?.includes(plan.marker)),
                memory: Boolean(plan.memoryMarker && turn.textContent?.includes(plan.memoryMarker))
            };
        }

        function stopScan() {
            if (activeScan) activeScan.stopped = true;
        }

        function checkSession(promptId) {
            if (activeScan?.stopped) throw new Error("已停止扫描，未删除消息");
            if (Branching.getCurrentPromptId() !== promptId) throw new Error("会话已切换");
        }

        function rememberPosition(turn) {
            let box = turn.parentElement;
            while (box && !(box.scrollHeight > box.clientHeight &&
                /auto|scroll/.test(getComputedStyle(box).overflowY))) box = box.parentElement;
            box ||= document.scrollingElement;
            if (!box) return () => {};
            const top = box.scrollTop;
            const bottom = box.scrollHeight - box.clientHeight - top < 4;
            return () => { box.scrollTop = bottom ? box.scrollHeight : top; };
        }

        async function loadTurn(turn, key, promptId, index) {
            if (!isPlaceholder(turn)) return;
            for (let i = 0; i < 50 && turn.scrollIntoView; i++) {
                checkSession(promptId);
                if (liveTurn(key) !== turn || turnKey(turn) !== key) {
                    throw new Error("扫描时消息节点已变化，请重新检查");
                }
                if (i === 0 || i === 20) {
                    turn.scrollIntoView({ block: i ? "start" : "center", inline: "nearest", behavior: "instant" });
                }
                await sleep(50);
                checkSession(promptId);
                if (!isPlaceholder(turn)) {
                    // Let Angular finish mounting the text and hover controls.
                    await sleep(40);
                    checkSession(promptId);
                    if (!isPlaceholder(turn) && liveTurn(key) === turn) return;
                }
            }
            throw new Error("第 " + (index + 1) + " 条消息仍未加载，无法核对 sujiu，已停止");
        }

        async function scanTurns(plan, inspect = false) {
            const turns = readTurns();
            if (!turns.some(isPlaceholder)) {
                if (!inspect) await revealMenus(turns);
                checkSession(plan.promptId);
                if (!turns.some(isPlaceholder)) return null;
            }
            const keys = turns.map(turnKey);
            const restore = rememberPosition(turns[0]);
            const records = [];
            activeScan = { stopped: false };
            try {
                for (let i = 0; i < turns.length; i++) {
                    checkSession(plan.promptId);
                    const turn = turns[i];
                    if (i === 0 || isPlaceholder(turn)) {
                        const progress = "正在加载并检查消息 " + (i + 1) + "/" + turns.length;
                        PromptPanel.scanProgress?.(progress);
                        PromptPanel.status(progress);
                        await loadTurn(turn, keys[i], plan.promptId, i);
                    }
                    if (!inspect && !nativeTrigger(turn)) await revealMenus([turn]);
                    checkSession(plan.promptId);
                    const record = describeTurn(turn, plan);
                    if (record.unloaded || record.id !== keys[i]) {
                        throw new Error("第 " + (i + 1) + " 条消息在检查时发生变化，已停止");
                    }
                    records.push(record);
                }
                const current = readTurns();
                if (current.length !== turns.length || current.some((t, i) =>
                    t !== turns[i] || turnKey(t) !== keys[i])) {
                    throw new Error("扫描期间聊天消息或顺序发生变化，请重新检查");
                }
                return records;
            } finally {
                activeScan = null;
                PromptPanel.scanProgress?.("");
                if (Branching.getCurrentPromptId() === plan.promptId) restore();
            }
        }

        async function inspectAll() {
            if (deleting) throw new Error("已有检查或清理操作正在进行");
            deleting = true;
            try {
                const records = await scanTurns({ promptId: Branching.getCurrentPromptId() }, true);
                return inspectCleanup(records);
            } finally {
                deleting = false;
            }
        }

        function hasIndependentDeleteMenu(turn) {
            if (turn[scanned]) return turn.menu;
            return Boolean(nativeTrigger(turn));
        }

        // Use every rendered native turn, including thought blocks. An
        // incomplete / virtualized DOM is never safe for destructive changes.
        function collectGroups(turns) {
            const groups = [];
            for (const turn of turns) {
                const type = normalizeType(turn);
                if (type === "unknown") {
                    // A tool between input and answer must not split one
                    // exchange into two rounds or detach its protection.
                    const previous = groups.at(-1);
                    if (previous?.kind === "round" && !previous.hasModel) continue;
                    groups.push({ turns: [turn], hasModel: false, kind: "opaque" });
                    continue;
                }
                if (type === "user") {
                    groups.push({ turns: [turn], hasModel: false, kind: "round" });
                    continue;
                }
                const group = groups[groups.length - 1];
                const isModel = type === "model";
                const separateModel = isModel && (!group ||
                    (group.hasModel && !isArchiveRequest(group.turns[0])));
                if (separateModel) {
                    // A separate MODEL turn is protected only if it has a marker.
                    groups.push({ turns: [turn], hasModel: true,
                        kind: isProtectedTurn(turn) ? "memory" : "round" });
                } else if (!group || group.kind === "opaque") {
                    groups.push({ turns: [turn], hasModel: isModel,
                        kind: "round" });
                } else {
                    group.turns.push(turn);
                    if (isModel) {
                        group.hasModel = true;
                        if (group.turns[0] &&
                            isTrace(normalizeType(group.turns[0])) &&
                            isProtectedTurn(turn)) {
                            group.kind = "memory";
                        }
                    }
                }
            }
            // Incomplete turns from tool errors are legitimate history.
            return groups;
        }

        function stage(snapshot, split, task = null) {
            const id = Branching.getCurrentPromptId();
            if (!id || id === "new_chat") throw new Error("保存会话后才能原地压缩");
            if (!snapshot?.trim()) throw new Error("摘要为空，无法压缩");
            // Previously generated memories are pinned. Never select
            // their own model replies for deletion in a later compression.
            // Archive classification is verified against the live DOM during
            // preflight. A serialized user index is not a safe deletion index
            // when previous compression exchanges are excluded from N rounds.
            const pinnedOlderRounds = [];
            const pinnedMemoryTexts = (split.older || [])
                .filter(turn => turn.role === "model" &&
                    CompactionTask.isPinnedSummary(String(turn.text || "")))
                .map(turn => String(turn.text).trim());
            pending = {
                pinnedOlderRounds,
                pinnedMemoryTexts,
                promptId: id,
                snapshot: snapshot.trim(),
                olderRounds: split.olderRounds,
                recentRounds: split.recentRounds,
                totalRounds: split.totalRounds,
                marker: task?.marker || null,
                memoryMarker: task?.pinnedMarker || (task?.marker ?
                    CompactionTask.memoryMarker(task.marker) : null),
                legacy: Boolean(task?.legacy),
                createdAt: Date.now()
            };
            PromptPanel.showCompactionReview(pending);
            return pending;
        }

        function planManualCleanup(keepRounds = Number(userSettings.keepRounds) || 8, turns = readTurns()) {
            const promptId = Branching.getCurrentPromptId();
            if (!promptId || promptId === "new_chat") {
                throw new Error("请先保存当前聊天");
            }
            if (!Number.isSafeInteger(keepRounds) || keepRounds < 1 || keepRounds > 100) {
                throw new Error("保留轮数必须是 1 到 100 的整数");
            }
            const groups = collectGroups(turns);
            const regular = groups.filter(group =>
                group.kind !== "memory" && group.kind !== "opaque");
            // Historical compression requests and their replies never count
            // towards the user's recent N normal dialogue rounds. This holds
            // even if the model forgot to emit the memory marker.
            const archiveIndices = regular.flatMap((group, index) =>
                isArchiveGroup(group) ? [index] : []);
            const chatIndices = regular.flatMap((group, index) =>
                isArchiveGroup(group) ? [] : [index]);
            const hasOldArchiveThoughts = groups.some(group =>
                (group.kind === "memory" || isArchiveGroup(group)) && group.turns.some(turn =>
                    isTrace(normalizeType(turn)) && !isProtectedTurn(turn) && hasIndependentDeleteMenu(turn)));
            const hasTemporaryTasks = safeDisposablePrompts(turns).length > 0;
            if (chatIndices.length <= keepRounds &&
                !hasOldArchiveThoughts && !hasTemporaryTasks) {
                throw new Error("当前只有 " + chatIndices.length +
                    " 轮普通对话，没有超出保留范围的历史，也没有可独立清理的压缩思考块");
            }
            const olderGroupIndices = chatIndices.slice(
                0, Math.max(0, chatIndices.length - keepRounds));
            const pinnedOlderRounds = archiveIndices;
            const plan = {
                manual: true,
                promptId, snapshot: "", marker: null, memoryMarker: null,
                totalRounds: regular.length, olderRounds: olderGroupIndices.length,
                olderGroupIndices, recentRounds: keepRounds,
                pinnedOlderRounds, pinnedMemoryTexts: [], legacy: false,
                // UI may virtualize or reorder chat nodes; never delete a
                // stale selection after the page has changed.
                domIds: turns.map(turnKey)
            };
            return plan;
        }

        async function manualCleanup() {
            if (deleting) return;
            // This path is independent of compression / task markers.
            // A user may clear old history without producing any summary.
            return commit({ manual: true, prepareHistory: true,
                promptId: Branching.getCurrentPromptId(), recentRounds: Number(userSettings.keepRounds) || 8 });
        }

        // Standalone thought and tool activities are eligible in all rounds.
        // Unknown nodes remain opaque even if a menu is present.
        function planThoughtCleanup() {
            const promptId = Branching.getCurrentPromptId();
            if (!promptId || promptId === "new_chat") {
                throw new Error("请先保存当前聊天");
            }
            const turns = readTurns();
            return {
                thoughtOnly: true, manual: true, promptId,
                domIds: turns.map(turnKey)
            };
        }

        async function cleanupThoughts() {
            if (deleting) {
                PromptPanel.status("已有清理操作正在进行");
                return;
            }
            return commit(planThoughtCleanup());
        }

        async function verifyPersistedSummary(plan) {
            const capture = await fetchResolvedPromptThread(plan.promptId);
            if (!capture?.entries?.length) throw new Error("未能读取最新会话，停止删除");
            assertSupportedEntries(capture.entries, extractResolvedTurns(capture.entries));
            const turns = extractResolvedTurns(capture.entries);
            const users = turns.filter(turn => turn.role === "user");
            if (users.length < plan.totalRounds + 1) {
                throw new Error("会话轮数与生成摘要前不一致，请刷新后重新生成摘要");
            }
            const latest = findSavedSummary(turns, plan.promptId);
            if (latest.marker !== plan.marker ||
                latest.keepRounds !== plan.recentRounds ||
                latest.snapshot.trim() !== plan.snapshot.trim() ) {
                throw new Error("Google 端摘要或保留轮数与预览不一致，拒绝删除");
            }
            const previous = turns.slice(0, latest.lastUserIndex);
            const split = RoundSplitter.partition(previous, plan.recentRounds);
            if (split.totalRounds !== plan.totalRounds || split.olderRounds !== plan.olderRounds) {
                throw new Error("原聊天已经变化，请重新读取摘要再清理");
            }
            return { capture, turns };
        }

        function preflightDom(plan, savedInventory = null) {
            const turns = plan.records || readTurns();
            // Activity cleanup is independent of the dialogue structure:
            // include standalone tool traces, never answers or unclassified rows.
            if (plan.thoughtOnly) {
                if (turns.length !== plan.domIds.length ||
                    turns.some((turn, index) =>
                        turnKey(turn) !== plan.domIds[index])) {
                    throw new Error("网页聊天节点在准备期间发生变化，请重新点击清理");
                }
                // The Google saved transcript and rendered UI expose
                // different structures. Never gate a native Thinking delete
                // on an exact archive-list comparison between them.
                const deletable = [];
                let skippedThoughts = 0;
                for (const turn of turns) {
                    if (!isTrace(normalizeType(turn)) || isProtectedTurn(turn)) continue;
                    if (hasIndependentDeleteMenu(turn)) deletable.push(turn);
                    else skippedThoughts++;
                }
                const toolCount = deletable.filter(t => normalizeType(t) === "toolTrace").length;
                const temporary = temporaryTasks(turns);
                const disposablePrompts = safeDisposablePrompts(turns);
                // Delete standalone activities and only truly orphaned
                // plugin USER requests. A paired MODEL is never targeted.
                deletable.push(...disposablePrompts);
                const targetIds = deletable.map(turnKey);
                if (targetIds.some(id => !id) ||
                    new Set(targetIds).size !== targetIds.length) {
                    throw new Error("待清理思维链缺少稳定 ID，已停止");
                }
                const targets = new Set(targetIds);
                return {
                    thoughtOnly: true, targetIds, toolCount,
                    protectedIds: turns.filter(turn => !targets.has(turnKey(turn)))
                        .map(turnKey),
                    protectedSummaryCount: turns.filter(isProtectedTurn).length,
                    skippedThoughts,
                    skippedPrompts: temporary.length - disposablePrompts.length,
                    items: targetIds.length,
                    deletedOldRounds: 0,
                    deletedUserCount: disposablePrompts.length
                };
            }

            const groups = collectGroups(turns);
            // Protect recognized summaries by their native DOM nodes and
            // markers below. Cross-surface matching is diagnostic only:
            // Google can serialize a turn differently than it renders it.
            const regular = groups.filter(group =>
                group.kind !== "memory" && group.kind !== "opaque");
            const dialogueIndices = regular.flatMap((group, index) =>
                isArchiveGroup(group) ? [] : [index]);
            const actual = plan.manual ? regular.length : dialogueIndices.length;
            if (actual !== plan.totalRounds) {
                throw new Error("网页历史轮次已改变（检测到 " +
                    actual + "，预期 " + plan.totalRounds + "），请重新操作");
            }
            if (plan.manual && (turns.length !== plan.domIds.length ||
                turns.some((turn, index) => turnKey(turn) !== plan.domIds[index]))) {
                throw new Error("网页聊天节点在准备期间发生变化，请重新点击清理");
            }
            const getRole = turn => normalizeType(turn);
            const inferredArchiveIndices = regular.flatMap((group, index) =>
                isArchiveGroup(group) ? [index] : []);
            const pinned = new Set([
                ...(plan.pinnedOlderRounds || []),
                ...inferredArchiveIndices
            ]);
            for (const index of plan.pinnedOlderRounds || []) {
                if (index < 0 || index >= regular.length ||
                    !isArchiveGroup(regular[index])) {
                    throw new Error("历史压缩记忆与网页消息位置不一致，拒绝删除");
                }
            }
            if (plan.marker && plan.memoryMarker) {
                const latest = regular[regular.length - 1];
                if (!latest || !isArchiveRequest(latest.turns[0]) ||
                    !(latest.turns[0][scanned] ? latest.turns[0].request :
                        String(latest.turns[0].textContent || "").includes(plan.marker)) ||
                    !latest.turns.some(turn => getRole(turn) === "model" &&
                        (turn[scanned] ? turn.memory : String(turn.textContent || "").includes(plan.memoryMarker)))) {
                    throw new Error("最新摘要的永久记忆标识缺失，已拒绝任何删除");
                }
            }

            const targetTurns = [];
            const ignoredOldThoughts = new Set();
            const olderIndices = plan.manual ? plan.olderGroupIndices :
                dialogueIndices.slice(0, Math.max(0, dialogueIndices.length - plan.recentRounds));
            if (olderIndices.length !== plan.olderRounds) {
                throw new Error("普通对话与压缩记录的轮次边界不一致，已停止删除");
            }
            let skippedRounds = 0;
            for (const i of olderIndices) {
                if (pinned.has(i)) continue;
                const round = regular[i].turns;
                if (round.some(isPlaceholder)) {
                    throw new Error("部分旧消息只加载了占位区域，无法核对 sujiu，请先加载原文");
                }
                // Do not turn an unavailable reply menu into a request to
                // delete just its input. Keep the entire affected exchange.
                if (round.some(t => getRole(t) !== "thought" && !hasIndependentDeleteMenu(t))) {
                    skippedRounds++;
                    continue;
                }
                for (const turn of [...round].reverse()) {
                    if (getRole(turn) === "thought" && !hasIndependentDeleteMenu(turn)) {
                        // It may disappear with its parent response; avoid
                        // independently targeting an unclickable thought node.
                        ignoredOldThoughts.add(turnKey(turn));
                    } else {
                        targetTurns.push(turn);
                    }
                }
            }

            // Archived MODEL replies are never deletion candidates. A
            // temporary USER request with an existing MODEL is also retained
            // until an independently verified, non-cascading way to remove
            // that request exists. Its Thinking can still be removed.
            let skippedThoughts = 0;
            for (const group of groups) {
                if (!isArchiveGroup(group) && group.kind !== "memory") continue;
                for (const turn of group.turns) {
                    if (!isTrace(getRole(turn)) || isProtectedTurn(turn)) continue;
                    if (hasIndependentDeleteMenu(turn)) {
                        targetTurns.push(turn);
                    } else {
                        skippedThoughts++;
                    }
                }
            }

            const temporary = temporaryTasks(turns);
            const disposablePrompts = safeDisposablePrompts(turns);
            // Remove thinking first, then temporary auto-generated prompts.
            targetTurns.push(...disposablePrompts);
            const targetIds = targetTurns.map(turnKey);
            if (targetIds.some(id => !id) || new Set(targetIds).size !== targetIds.length) {
                throw new Error("待删除消息缺少稳定 ID，拒绝执行");
            }
            const targetSet = new Set(targetIds);
            const protectedTurns = turns.filter(turn =>
                !targetSet.has(turnKey(turn)) && !ignoredOldThoughts.has(turnKey(turn)));
            const pairedIds = pairedArchiveIds(turns);
            if (targetTurns.some(isProtectedTurn) || targetTurns.some(turn => pairedIds.has(turnKey(turn)))) {
                throw new Error("保护内容与删除范围发生冲突");
            }
            if (!targetTurns.length && skippedRounds) {
                throw new Error(skippedRounds + " 轮旧历史均缺少可确认的消息菜单，未删除。请点「检查清理功能」");
            }
            const deletedUserCount = targetTurns.filter(turn => getRole(turn) === "user").length;
            const deletedOldRounds = olderIndices.filter(i => !pinned.has(i)).length - skippedRounds;
            return {
                targetIds, toolCount: targetTurns.filter(t => getRole(t) === "toolTrace").length,
                protectedIds: protectedTurns.map(turnKey),
                deletedUserCount, deletedOldRounds, skippedRounds, pinnedCount: pinned.size,
                protectedSummaryCount: turns.filter(isProtectedTurn).length,
                skippedThoughts,
                skippedPrompts: temporary.length - disposablePrompts.length,
                groups: groups.length, items: targetIds.length
            };
        }

        function linkedMenu(trigger) {
            const expanded = trigger?.getAttribute?.("aria-expanded");
            if (expanded === "false" || trigger?.isConnected === false) return null;
            const menuId = trigger?.getAttribute?.("aria-controls") ||
                trigger?.getAttribute?.("aria-owns") || trigger?.getAttribute?.("popovertarget");
            if (menuId && !/\s/.test(menuId)) {
                const panel = document.getElementById(menuId);
                if (!panel?.isConnected || panel.hidden || panel.getAttribute?.("aria-hidden") === "true") return null;
                if (expanded === "true" || (panel.hasAttribute?.("popover") && panel.matches(":popover-open")) ||
                    (expanded == null && panel.matches?.('[role="menu"]') && panel.getClientRects().length)) return panel;
            }
            if (!menuId && expanded === "true" && trigger.id &&
                document.getElementById(trigger.id) === trigger) {
                const owned = [...document.querySelectorAll('[role="menu"][aria-labelledby]')]
                    .filter(panel => panel.getAttribute("aria-labelledby") === trigger.id &&
                        panel.getAttribute("aria-hidden") !== "true" && panel.getClientRects().length);
                if (owned.length === 1) return owned[0];
            }
            return null;
        }

        async function findNativeDeleteItem(trigger) {
            // Never pick a global overlay by recency or position.
            for (let attempt = 0; attempt < 15; attempt++) {
                const panel = linkedMenu(trigger);
                if (panel) {
                    const items = [...panel.querySelectorAll('[role="menuitem"], button, .mat-mdc-menu-item')];
                    const matched = items.filter(item => {
                        if (item.disabled || item.hidden || item.getAttribute?.("aria-disabled") === "true" ||
                            item.getAttribute?.("aria-hidden") === "true") return false;
                        const icon = item.querySelector?.("mat-icon, .ms-button-icon-symbol, " +
                            ".material-symbols-outlined, [data-mat-icon-name], [fonticon]");
                        const label = (item.getAttribute?.("aria-label") || item.textContent || "")
                            .replace(/^\s*(?:delete(?:_outline|_forever)?|trash)\s*(?=delete|remove|删除|移除|刪除)/i, "").trim();
                        if (!label) return /^(delete|delete_outline|trash)$/i.test(
                            icon?.getAttribute?.("fonticon") || icon?.textContent?.trim() || "");
                        return /^(?:(?:delete|remove)(?: (?:this )?(?:message|turn|response|prompt|thoughts?))?|delete_outline|trash|(?:删除|移除|刪除)(?:此条|这条|此|该|這則)?(?:消息|訊息|回复|回覆|思考)?)$/i.test(label);
                    });
                    if (matched.length === 1) return { item: matched[0], panel };
                    if (matched.length > 1) return null;
                }
                await sleep(80);
            }
            return null;
        }

        // Only the nearest preceding input can own this reply. Rebuilding
        // the archive inventory here twice per deletion rereads the entire
        // conversation and loses markers on virtualized inputs.
        function belongsToTask(turns, reply, originals) {
            const index = turns.indexOf(reply);
            if (index < 0) return true;
            for (let i = index - 1; i >= 0; i--) {
                const candidate = turns[i];
                const saved = originals.get(turnKey(candidate));
                if (isPlaceholder(candidate)) {
                    if (saved.role === "user") return Boolean(saved.taskId);
                    continue;
                }
                const role = normalizeType(candidate);
                if (role !== saved.role) return true;
                if (role === "user") return Boolean(saved.taskId || temporaryTaskId(candidate));
            }
            return false;
        }

        function hasFollowingReply(turns, turn) {
            const index = turns.indexOf(turn);
            if (index < 0) return true;
            for (let i = index + 1; i < turns.length; i++) {
                const role = normalizeType(turns[i]);
                if (role === "user") return false;
                if (role !== "thought") return true;
            }
            return false;
        }

        function sameOrder(turns, originals) {
            let last = -1;
            for (const turn of turns) {
                const original = originals.get(turnKey(turn));
                if (original?.turn !== turn || original.index <= last) return false;
                last = original.index;
            }
            return true;
        }

        async function deleteOne(id, thoughtOnly, originals) {
            const turn = liveTurn(id);
            if (!turn || !turn.isConnected) {
                return { deleted: false, reason: "目标消息已不在页面" };
            }
            const type = normalizeType(turn);
            if (isPlaceholder(turn)) return { deleted: false, reason: "原文未加载，无法核对 sujiu" };
            if (type === "unknown") return { deleted: false, reason: "消息类型不明确" };
            const isTask = Boolean(temporaryTaskId(turn));
            if (thoughtOnly && !isTrace(type) && !isTask) {
                return { deleted: false, reason: "目标已变为其他消息类型" };
            }
            // Pure thoughts are disposable. Search/tool logs may carry a marker.
            if (type !== "thought" && isProtectedTurn(turn)) {
                return { deleted: false, reason: "消息包含 sujiu 保护标记" };
            }
            const liveTurns = readTurns();
            if (!sameOrder(liveTurns, originals)) {
                return { deleted: false, reason: "消息列表或顺序发生变化", halt: true };
            }
            if (type === "model" && belongsToTask(liveTurns, turn, originals)) {
                return { deleted: false, reason: "该模型回复属于插件压缩结果" };
            }
            if (isTask && temporaryTasks(liveTurns).some(task =>
                turnKey(task.prompt) === id && task.replies.length > 0)) {
                return { deleted: false,
                    reason: "原生删除该指令可能连带删除模型摘要，暂时保留" };
            }
            // An old USER can become adjacent to a standalone summary after
            // its own MODEL has gone. Never ask Google to cascade into it.
            if (type === "user" && hasFollowingReply(liveTurns, turn)) {
                return { deleted: false, reason: "输入后仍有记录，避免连带删除" };
            }
            const promptId = Branching.getCurrentPromptId();
            let button = nativeTrigger(turn);
            if (!button) {
                await revealMenus([turn]);
                button = nativeTrigger(turn);
            }
            if (!button || !turn.isConnected || liveTurn(id) !== turn ||
                Branching.getCurrentPromptId() !== promptId) {
                return { deleted: false, reason: "没有独立删除菜单" };
            }
            button.click();
            const match = await findNativeDeleteItem(button);
            if (!match) return { deleted: false, reason: "无法确认原生菜单或唯一的单条删除选项" };
            const { item, panel } = match;
            const currentTurns = readTurns();
            if (!sameOrder(currentTurns, originals)) {
                return { deleted: false, reason: "菜单打开后消息列表或顺序发生变化", halt: true };
            }
            if (Branching.getCurrentPromptId() !== promptId || liveTurn(id) !== turn ||
                isPlaceholder(turn) || normalizeType(turn) !== type || (type !== "thought" && isProtectedTurn(turn)) ||
                (type === "user" && hasFollowingReply(currentTurns, turn)) ||
                (type === "model" && belongsToTask(currentTurns, turn, originals)) ||
                (turn.contains && !turn.contains(button)) || linkedMenu(button) !== panel ||
                (panel.contains && !panel.contains(item))) {
                return { deleted: false, reason: "菜单打开后消息或操作目标已变化" };
            }
            item.click();
            for (let i = 0; i < 100; i++) {
                if (!liveTurn(id)) return { deleted: true };
                await sleep(100);
            }
            return { deleted: false, reason: "原生删除后消息尚未消失" };
        }

        async function commit(selectedPlan = null) {
            if (deleting) {
                PromptPanel.status("已有清理操作正在进行");
                return;
            }
            let plan = selectedPlan || pending;
            if (!plan) throw new Error("请先读取摘要或使用「直接清理旧历史」");
            if (!plan.promptId || plan.promptId === "new_chat") throw new Error("请先保存当前聊天");
            let restore;
            // Acquire before *any* asynchronous preflight. All failures,
            // cancelled confirmations, and unknown tool records release it.
            deleting = true;
            state.branchInProgress = true;
            try {
            if (Branching.getCurrentPromptId() !== plan.promptId) {
                throw new Error("会话已切换，请重新读取摘要");
            }
            // Preflight still verifies the staged summary and protected
            // boundary; only post-deletion server polling is removed.
            if (!plan.manual) await verifyPersistedSummary(plan);
            // A cloud snapshot is useful for post-delete diagnostics, but
            // cannot be required for deletion: Google may render different
            // archive markers or omit tool/error entries in its saved form.
            // Native deletion targets are selected and protected in the DOM.
            let savedInventory = null;
            try {
                savedInventory = await readSavedArchiveInventory(
                    plan.promptId, Boolean(plan.thoughtOnly));
            } catch (error) {
                log.ui("Cloud archive baseline unavailable; continuing with " +
                    "native DOM protections", String(error?.message || error));
            }
            if (Branching.getCurrentPromptId() !== plan.promptId) throw new Error("会话已切换");
            const records = await scanTurns(plan);
            checkSession(plan.promptId);
            if (plan.prepareHistory) plan = planManualCleanup(plan.recentRounds, records || readTurns());
            if (records) plan = { ...plan, records };
            const preview = preflightDom(plan);
            const prompt = plan.thoughtOnly
                ? "准备删除 " + (preview.items - preview.toolCount - preview.deletedUserCount) +
                    " 条纯思考、" + preview.toolCount + " 条含搜索或工具记录的独立活动、" +
                    preview.deletedUserCount + " 条孤立临时指令。普通对话、模型回复、" +
                    preview.protectedSummaryCount + " 条带保护标识的消息都会保留。" +
                    (preview.skippedThoughts ? "另有 " + preview.skippedThoughts +
                        " 个没有独立删除菜单的思考块将跳过。" : "") +
                    (preview.skippedPrompts ? "另有 " + preview.skippedPrompts +
                        " 条带模型回复或无删除菜单的临时输入会保留。" : "") +
                    "原生删除不可撤销，继续？"
                : (plan.manual ? "手动清理（无需摘要）：准备删除 " : "准备一次性清理 ") +
                preview.deletedOldRounds + " 轮旧历史" +
                "，保护 " + preview.protectedSummaryCount + " 条带保护标识的消息" +
                "，清理压缩思维链及没有模型回复的临时指令。含搜索或工具记录的独立活动共删除 " +
                preview.toolCount + " 条。" +
                (preview.skippedPrompts ? "另有 " + preview.skippedPrompts +
                    " 条带模型回复或无删除菜单的临时输入会保留。" : "") +
                (preview.skippedRounds ? "有 " + preview.skippedRounds +
                    " 轮缺少独立菜单，整轮保留。" : "") +
                "最近 " + plan.recentRounds + " 轮普通对话会保留。" +
                "无法识别的历史摘要仍需人工核对。" +
                (preview.skippedThoughts ? "另有 " + preview.skippedThoughts +
                    " 个无法独立删除的思考块会保留。" : "") +
                "删除操作使用 AI Studio 原生消息菜单，Google 会自行自动保存。全部删除后统一等待保存响应。该操作不可撤销，继续？";
            if (!preview.items) {
                PromptPanel.status(plan.thoughtOnly ?
                    (preview.skippedThoughts ? "识别到 " + preview.skippedThoughts +
                        " 个独立思考块，但未找到可确认的消息菜单。" : "没有可单独清理的活动块，含正文或保护标记的记录会保留。") +
                        "可点「检查清理功能」查看详情。" :
                    "没有可删除的旧对话或独立思考块。带保护标识的消息均已保留。");
                return;
            }
            const originals = new Map((records || readTurns()).map((turn, index) =>
                [turnKey(turn), { turn: turn[scanned] ? turn.node : turn, index,
                    role: normalizeType(turn), taskId: temporaryTaskId(turn) }]));
            if (records) PromptPanel.status("已检查全部 " + records.length + " 条消息，尚未删除。");
            if (!confirm(prompt)) return;
            checkSession(plan.promptId);
            restore = rememberPosition(readTurns()[0]);
            let processed = 0, removedTools = false;
            const saveBaseline = SaveMonitor.attempts;
            let lastDeletionStartedAt = 0;
            try {
                const protectedSet = new Set(preview.protectedIds);
                let skipped = 0;
                let firstReason = "";
                for (const id of preview.targetIds) {
                    if (Branching.getCurrentPromptId() !== plan.promptId) {
                        throw new Error("清理过程中会话已经切换");
                    }
                    const original = originals.get(id);
                    const current = liveTurn(id);
                    if (current && original?.turn === current && isPlaceholder(current)) {
                        await loadTurn(current, id, plan.promptId, original.index);
                    }
                    checkSession(plan.promptId);
                    if (current && (original?.turn !== current || liveTurn(id) !== current ||
                        normalizeType(current) !== original.role)) {
                        throw new Error("消息节点或类型发生变化，已停止清理");
                    }
                    const attemptStartedAt = Date.now();
                    let result;
                    try {
                        result = await deleteOne(id, Boolean(plan.thoughtOnly), originals);
                    } catch (error) {
                        result = { deleted: false,
                            reason: String(error?.message || error) };
                    }
                    if (result?.halt) throw new Error(result.reason);
                    if (result?.deleted) {
                        processed++;
                        if (original.role === "toolTrace") removedTools = true;
                        lastDeletionStartedAt = attemptStartedAt;
                    } else {
                        skipped++;
                        firstReason ||= result?.reason || "无法确认删除";
                        log.ui("Skipping undeletable native turn",
                            result?.reason || "unknown");
                    }
                    // An Angular cascading delete may remove the summary
                    // alongside its temporary user prompt. Stop immediately
                    // if that happens, instead of deleting the rest blindly.
                    for (const protectedId of protectedSet) {
                        if (liveTurn(protectedId) !== originals.get(protectedId)?.turn) {
                            throw new Error("受保护消息已消失或被替换，已停止清理，请核对摘要");
                        }
                    }
                    PromptPanel.status("批量清理中：" + processed + " 条已删除，" +
                        skipped + " 条跳过，共 " + preview.items + " 条目标");
                }
                // The old per-turn path never invoked Save explicitly.
                // AI Studio's native delete action triggers UpdatePrompt
                // automatically. Observe one quiet period after the batch.
                if (!processed) {
                    PromptPanel.status("没有成功删除的消息，跳过 " + skipped +
                        " 项。首个原因：" + firstReason);
                    return;
                }
                // Once the staged synthetic USER prompt has been removed,
                // its review plan is no longer actionable. Clear only that
                // stale plan; the MODEL archive remains in the conversation.
                if (pending?.marker && ![...document.querySelectorAll("ms-chat-turn")]
                    .some(turn => isPlaceholder(turn) || (normalizeType(turn) === "user" &&
                        String(turn.textContent || "").includes(pending.marker)))) {
                    pending = null;
                    PromptPanel.showCompactionReview(null);
                }
                PromptPanel.status("批量删除完成，等待 Google 原生自动保存请求结束……");
                const autosave = await SaveMonitor.waitForNativeSave(saveBaseline, lastDeletionStartedAt);
                if (!autosave.observed) {
                    PromptPanel.status("页面删除已完成，但未观察到 UpdatePrompt 自动保存。" +
                        "请确认 Google 页面已同步，保存前不要刷新。");
                    return;
                }
                if (!autosave.ok) {
                    PromptPanel.status("Google 原生自动保存返回 " + autosave.status +
                        "，请检查网络和页面状态，暂勿刷新。");
                    return;
                }
                // Re-read after the native save when available. Differences
                // in Google's serialization are reported, not used to lock
                // future cleanup or retroactively claim an undo is possible.
                let verificationNotice = "";
                if (savedInventory) {
                    try {
                        const afterInventory = await readSavedArchiveInventory(
                            plan.promptId, Boolean(plan.thoughtOnly));
                        try {
                            verifyArchiveInventory(savedInventory, afterInventory);
                            if (plan.thoughtOnly) {
                                verifyProtectedMessages(savedInventory, afterInventory, removedTools);
                            }
                        } catch (error) {
                            verificationNotice = " 云端保存记录发生变化，请刷新核对：" +
                                String(error?.message || error);
                        }
                    } catch (error) {
                        verificationNotice = " 未能重新读取云端记录，请刷新核对。";
                    }
                }
                if (!selectedPlan) {
                    pending = null;
                    PromptPanel.showCompactionReview(null);
                }
                PromptPanel.status("批量删除已完成；观察到 " + autosave.attempts +
                    " 次原生 UpdatePrompt 响应，最后状态 " + autosave.status +
                    "。这表示保存请求有成功响应，刷新后可核对实际云端历史。" +
                    (preview.skippedThoughts ? "部分无法独立删除的思考块已保留。" : "") +
                    (preview.skippedRounds ? "另有 " + preview.skippedRounds + " 轮缺少菜单，整轮保留。" : "") +
                    (skipped ? " 已跳过 " + skipped + " 条。首个原因：" + firstReason : "") +
                    (preview.skippedPrompts ? " 另有 " + preview.skippedPrompts +
                        " 条临时输入未删除，以防连带清除模型摘要。" : "") +
                    verificationNotice);
            } catch (error) {
                PromptPanel.status("批量清理处理了 " + processed + "/" + preview.items +
                    " 个页面消息后停止：" + String(error?.message || error) +
                    "。请刷新检查服务器实际状态");
                throw error;
            } finally {
                deleting = false;
                state.branchInProgress = false;
            }
            } finally {
                // Outer guard also runs if cloud inspection or DOM preflight
                // fails before the user sees a confirmation dialog.
                deleting = false;
                state.branchInProgress = false;
                if (restore && Branching.getCurrentPromptId() === plan.promptId) restore();
            }
        }

        function inspectCleanup(records = null) {
            const turns = records || [...document.querySelectorAll("ms-chat-turn")].map(t => describeTurn(t));
            const counts = { user: 0, model: 0, thought: 0, toolTrace: 0, unknown: 0 };
            let menus = 0, thoughtMenus = 0, activities = 0, marked = 0, placeholders = 0, mixed = 0;
            const missing = { user: 0, model: 0 };
            for (const turn of turns) {
                const { role, trace, menu, unloaded } = turn;
                if (trace) activities++;
                if (unloaded) { placeholders++; continue; }
                if (trace && !isTrace(role)) mixed++;
                if (role !== "unknown" || !trace) counts[role]++;
                if (turn.protected) marked++;
                if (menu) {
                    menus++;
                    if (isTrace(role)) thoughtMenus++;
                } else if (role === "user" || role === "model") missing[role]++;
            }
            return "页面消息 " + turns.length + "，输入 " + counts.user + "，回复 " + counts.model +
                "，独立思考 " + counts.thought + "，其他 " + counts.unknown +
                "。活动块 " + activities + "，含工具活动 " + counts.toolTrace + "，含正文或类型不明 " + mixed +
                "，消息菜单 " + menus + "，活动菜单 " + thoughtMenus +
                "，sujiu 保护 " + marked + "。缺菜单的输入 " + missing.user + "，回复 " + missing.model +
                "，未加载原文 " + placeholders + "。仅检查当前页面，未操作菜单。";
        }

        function cancel() {
            if (deleting) return;
            pending = null;
            PromptPanel.showCompactionReview(null);
            PromptPanel.status("已取消清理。摘要已生成在当前聊天中，原始历史仍在。");
        }

        return Object.freeze({
            stage, commit, manualCleanup, planManualCleanup,
            cleanupThoughts, planThoughtCleanup, inspectCleanup, inspectAll, stopScan, cancel,
            collectGroups, preflightDom, archiveInventory,
            verifyArchiveInventory, verifyProtectedMessages,
            get pending() { return pending; }
        });
    })();
