    const InPlaceCompaction = (() => {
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
            if (turn[scanned]) return false;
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

        function taskIdFromText(text) {
            return text.match(/\[\[SUJIU_SCOPE_V2:([a-z0-9-]{8,80})\]\]/i)?.[1].toLowerCase() || null;
        }

        function protection(turn, role) {
            if (role !== "user" && role !== "model" && role !== "toolTrace") {
                return { protected: false, taskId: null };
            }
            const text = String(turn.textContent || "");
            const taskId = role === "user" ? taskIdFromText(text) : null;
            return { protected: !taskId && CompactionTask.isProtectedMessage(text), taskId };
        }

        function isProtectedTurn(turn) {
            return turn[scanned] ? turn.protected : protection(turn, normalizeType(turn)).protected;
        }
        function isArchiveRequest(turn) {
            return Boolean(temporaryTaskId(turn));
        }
        function isArchiveGroup(group) {
            return group?.kind === "round" &&
                (group.turns.some(isProtectedTurn) ||
                    isArchiveRequest(group.turns[0]));
        }

        // A scope marker pins the entire task, even if the reply is truncated.
        function temporaryTaskId(turn) {
            if (turn[scanned]) return turn.taskId;
            if (normalizeType(turn) !== "user") return null;
            return taskIdFromText(String(turn.textContent || ""));
        }

        function pairedArchiveIds(turns) {
            const ids = new Set();
            let inArchive = false;
            for (const turn of turns) {
                if (normalizeType(turn) === "user") inArchive = isArchiveRequest(turn);
                else if (inArchive) ids.add(turnKey(turn));
            }
            return ids;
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

        async function readSavedArchiveInventory(promptId) {
            const capture = await fetchResolvedPromptThread(promptId);
            if (!capture?.entries?.length) {
                throw new Error("无法读取 Google 云端完整历史，拒绝清理");
            }
            const turns = extractResolvedTurns(capture.entries);
            assertSupportedEntries(capture.entries, turns);
            return archiveInventory(turns,
                turn => turn.role === "model" && isThoughtOnlyTurn(turn) ?
                    "thought" : turn.role,
                turn => turn.text);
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
        function hoverTurn(turn) {
            const target = turn.querySelector(".chat-turn-container") || turn;
            target.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
            turn.dispatchEvent(new MouseEvent("mouseenter"));
            if (target !== turn) target.dispatchEvent(new MouseEvent("mouseenter"));
        }

        // Use the next paint while the tab is active. A hidden tab can suspend
        // animation frames, so a pending scan must also be able to advance by timer.
        function scanFrame() {
            if (typeof requestAnimationFrame !== "function" || document.hidden) return sleep(16);
            return new Promise(resolve => {
                const fallback = setTimeout(resolve, 80);
                requestAnimationFrame(() => {
                    clearTimeout(fallback);
                    resolve();
                });
            });
        }

        // Angular can rebuild the entire turn while moving its virtual window.
        // Keep compact facts keyed by the native ID (or the original node if id-less).
        let activeScan = null;

        function describeTurn(turn, menu) {
            const role = normalizeType(turn);
            return { [scanned]: true, id: turnKey(turn), role, menu, ...protection(turn, role) };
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

        // Scroll can unmount both the menu and its owner. Resolve the current
        // node after each await, never click an old control or use a row number.
        async function loadTurn(key, promptId, index) {
            let scrolled = false;
            const scanning = Boolean(activeScan);
            for (let attempt = 0; attempt < 50; attempt++) {
                checkSession(promptId);
                const turn = liveTurn(key);
                if (turn && !isPlaceholder(turn)) {
                    if (!scrolled) return turn;
                    if (scanning) await scanFrame();
                    else await sleep(40);
                    checkSession(promptId);
                    const mounted = liveTurn(key);
                    if (mounted && !isPlaceholder(mounted)) return mounted;
                } else if (turn && (!scrolled || attempt % 10 === 0)) {
                    // Put the first unread message at the top to mount more upcoming turns.
                    turn.scrollIntoView?.({ block: scanning && !scrolled ? "start" : "center",
                        inline: "nearest", behavior: "instant" });
                    scrolled = true;
                }
                if (scanning && attempt < 5) await scanFrame();
                else await sleep(50);
            }
            throw new Error("第 " + (index + 1) + " 条消息仍未加载，无法核对 sujiu，已停止");
        }

        // Hover once per missing menu. Pick up synchronous controls immediately,
        // and give deferred controls a single shared wait for this batch.
        async function revealScanMenus(missing, records, promptId) {
            const pending = [];
            for (const i of missing) {
                const turn = liveTurn(records[i].id);
                if (!turn || isPlaceholder(turn)) continue;
                hoverTurn(turn);
                if (nativeTrigger(turn)) records[i] = describeTurn(turn, true);
                else pending.push(i);
            }
            if (!pending.length) return;
            await sleep(80);
            checkSession(promptId);
            for (const i of pending) {
                const turn = liveTurn(records[i].id);
                if (turn && !isPlaceholder(turn)) {
                    records[i] = describeTurn(turn, Boolean(nativeTrigger(turn)));
                }
            }
        }

        async function scanTurns(promptId) {
            const turns = readTurns();
            const keys = turns.map(turnKey);
            const restore = rememberPosition(turns[0]);
            const records = [];
            activeScan = { stopped: false };
            try {
                while (records.length < keys.length) {
                    const start = records.length;
                    await loadTurn(keys[start], promptId, start);
                    checkSession(promptId);
                    // Read the whole mounted range before another scroll can
                    // evict it. Menus that require hovering share one wait.
                    const missing = [];
                    const end = Math.min(keys.length, start + 64);
                    for (let i = start; i < end; i++) {
                        const turn = liveTurn(keys[i]);
                        if (!turn || isPlaceholder(turn)) break;
                        const menu = Boolean(nativeTrigger(turn));
                        if (!menu && turn.dispatchEvent) missing.push(i);
                        records.push(describeTurn(turn, menu));
                    }
                    if (records.length < keys.length || missing.length) {
                        PromptPanel.scanProgress?.("扫描消息 " + records.length + "/" + keys.length);
                    }
                    if (missing.length) await revealScanMenus(missing, records, promptId);
                    // Long, fully mounted conversations still need to process Stop and paint.
                    if (records.length - start === 64 && end < keys.length) await scanFrame();
                }
                checkSession(promptId);
                const current = readTurns();
                if (current.length !== keys.length || current.some((t, i) => turnKey(t) !== keys[i])) {
                    throw new Error("扫描期间聊天消息或顺序发生变化，请重新检查");
                }
                return records;
            } finally {
                activeScan = null;
                PromptPanel.scanProgress?.("");
                if (Branching.getCurrentPromptId() === promptId) restore();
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
                } else if (!group || group.kind === "opaque" || (group.hasModel && isTrace(type))) {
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
            // An activity without an associated exchange is never a cleanup target.
            for (const group of groups) {
                if (!group.hasModel && isTrace(normalizeType(group.turns[0]))) group.kind = "opaque";
            }
            return groups;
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
            if (chatIndices.length <= keepRounds) {
                throw new Error("当前只有 " + chatIndices.length + " 轮普通对话，没有需要清理的旧历史");
            }
            const olderGroupIndices = chatIndices.slice(
                0, Math.max(0, chatIndices.length - keepRounds));
            return {
                promptId, totalRounds: regular.length, olderRounds: olderGroupIndices.length,
                olderGroupIndices, recentRounds: keepRounds, pinnedOlderRounds: archiveIndices,
                // UI may virtualize or reorder chat nodes; never delete a
                // stale selection after the page has changed.
                domIds: turns.map(turnKey)
            };
        }

        function preflightDom(plan) {
            const turns = plan.records || readTurns();
            const groups = collectGroups(turns);
            // Protect recognized summaries by their native DOM nodes and
            // markers below. Cross-surface matching is diagnostic only:
            // Google can serialize a turn differently than it renders it.
            const regular = groups.filter(group =>
                group.kind !== "memory" && group.kind !== "opaque");
            const actual = regular.length;
            if (actual !== plan.totalRounds) {
                throw new Error("网页历史轮次已改变（检测到 " +
                    actual + "，预期 " + plan.totalRounds + "），请重新操作");
            }
            if (turns.length !== plan.domIds.length ||
                turns.some((turn, index) => turnKey(turn) !== plan.domIds[index])) {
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
            const targetTurns = [];
            const targetRounds = new Map();
            const ignoredOldThoughts = new Set();
            const olderIndices = plan.olderGroupIndices;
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
                        targetRounds.set(turnKey(turn), round);
                    }
                }
            }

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
                throw new Error(skippedRounds + " 轮旧历史均缺少可确认的消息菜单，未删除。请等页面加载完成后重试。");
            }
            const deletedUserCount = targetTurns.filter(turn => getRole(turn) === "user").length;
            const deletedOldRounds = olderIndices.filter(i => !pinned.has(i)).length - skippedRounds;
            return {
                targetIds, targetRounds, toolCount: targetTurns.filter(t => getRole(t) === "toolTrace").length,
                protectedIds: protectedTurns.map(turnKey),
                deletedUserCount, deletedOldRounds, skippedRounds, pinnedCount: pinned.size,
                protectedSummaryCount: turns.filter(isProtectedTurn).length,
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

        // Recheck mounted members of this round. The scan already checked
        // virtualized members and pinned their identity before confirmation.
        function roundChanged(round, originals) {
            return round.some(record => {
                const id = turnKey(record);
                const node = liveTurn(id);
                if (!node) return false; // An earlier step may have removed it.
                const original = originals.get(id);
                if (isPlaceholder(node)) return false;
                return normalizeType(node) !== original.role || isArchiveRequest(node) || isProtectedTurn(node);
            });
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
                if (!original || original.index <= last) return false;
                last = original.index;
            }
            return true;
        }

        async function deleteOne(id, originals, round, promptId) {
            // Auto-scroll can leave a rendered message without its hover menu.
            // Bring that same ID back, then reacquire the live controls once.
            let turn = await loadTurn(id, promptId, originals.get(id).index);
            if (!nativeTrigger(turn)) {
                turn.scrollIntoView?.({ block: "center", behavior: "instant" });
                if (turn.dispatchEvent && !nativeTrigger(turn)) {
                    hoverTurn(turn);
                    await sleep(80);
                }
                turn = await loadTurn(id, promptId, originals.get(id).index);
            }
            checkSession(promptId);
            if (!turn.isConnected) {
                return { deleted: false, reason: "目标消息已不在页面" };
            }
            const type = normalizeType(turn);
            if (isPlaceholder(turn)) return { deleted: false, reason: "原文未加载，无法核对 sujiu" };
            if (type === "unknown" || type !== originals.get(id).role) {
                return { deleted: false, reason: "消息类型不明确或已改变" };
            }
            if (isArchiveRequest(turn)) return { deleted: false, reason: "保留摘要指令" };
            if (isProtectedTurn(turn)) {
                return { deleted: false, reason: "消息包含 sujiu 保护标记" };
            }
            const liveTurns = readTurns();
            if (!sameOrder(liveTurns, originals)) {
                return { deleted: false, reason: "消息列表或顺序发生变化", halt: true };
            }
            if (roundChanged(round, originals)) {
                return { deleted: false, reason: "本轮出现保护标记或消息变化" };
            }
            // An old USER can become adjacent to a standalone summary after
            // its own MODEL has gone. Never ask Google to cascade into it.
            if (type === "user" && hasFollowingReply(liveTurns, turn)) {
                return { deleted: false, reason: "输入后仍有记录，避免连带删除" };
            }
            const button = nativeTrigger(turn);
            if (!button || liveTurn(id) !== turn) {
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
                isPlaceholder(turn) || normalizeType(turn) !== type || isArchiveRequest(turn) || isProtectedTurn(turn) ||
                (type === "user" && hasFollowingReply(currentTurns, turn)) ||
                roundChanged(round, originals) ||
                (turn.contains && !turn.contains(button)) || linkedMenu(button) !== panel ||
                (panel.contains && !panel.contains(item))) {
                return { deleted: false, reason: "菜单打开后消息或操作目标已变化" };
            }
            item.click();
            for (let i = 0; i < 100; i++) {
                checkSession(promptId);
                if (!liveTurn(id)) {
                    // A transient gap during a redraw is not a successful deletion.
                    await sleep(50);
                    if (!liveTurn(id)) return { deleted: true };
                }
                await sleep(100);
            }
            return { deleted: false, reason: "原生删除后消息尚未消失" };
        }

        function confirmHistoryCleanup(plan, preview) {
            if (!preview.items) {
                PromptPanel.status("没有可清理的旧历史。");
                return false;
            }
            const prompt = "将删除 " + preview.deletedOldRounds + " 轮旧历史，共 " +
                preview.items + " 条消息（含这些轮次的活动记录）。\n" +
                "保留最近 " + plan.recentRounds + " 轮普通对话、摘要和带 sujiu 标记的整轮对话。" +
                (preview.skippedRounds ? "另有 " + preview.skippedRounds + " 轮缺少菜单，整轮保留。" : "") +
                "\nAI Studio 将自动保存，删除不可撤销。继续吗？";
            if (confirm(prompt)) return true;
            PromptPanel.status("已取消，未删除任何消息。");
            return false;
        }

        async function manualCleanup() {
            if (deleting) return;
            const promptId = Branching.getCurrentPromptId();
            if (!promptId || promptId === "new_chat") throw new Error("请先保存当前聊天");
            const keepRounds = Number(userSettings.keepRounds) || 8;
            // Lock both actions before the first asynchronous read.
            deleting = true;
            state.branchInProgress = true;
            try {
                await cleanHistory(promptId, keepRounds);
            } finally {
                deleting = false;
                state.branchInProgress = false;
            }
        }

        async function cleanHistory(promptId, keepRounds) {
            // A cloud snapshot is useful for post-delete diagnostics, but
            // cannot be required for deletion: Google may render different
            // archive markers or omit tool/error entries in its saved form.
            // Native deletion targets are selected and protected in the DOM.
            const baseline = readSavedArchiveInventory(promptId).catch(error => {
                log.ui("Cloud archive baseline unavailable; continuing with " +
                    "native DOM protections", String(error?.message || error));
                return null;
            });
            const [records, savedInventory] = await Promise.all([scanTurns(promptId), baseline]);
            checkSession(promptId);
            const plan = planManualCleanup(keepRounds, records);
            const preview = preflightDom({ ...plan, records });
            const originals = new Map(records.map(({id, role}, index) => [id, {index, role}]));
            if (!confirmHistoryCleanup(plan, preview)) return;
            checkSession(promptId);
            const restore = rememberPosition(readTurns()[0]);
            let processed = 0;
            let removedTogether = 0;
            const saveBaseline = SaveMonitor.attempts;
            let lastDeletionStartedAt = 0;
            try {
                let skipped = 0;
                let firstReason = "";
                let failedRound = null;
                let lastDeletedRound = null;
                for (const id of preview.targetIds) {
                    const round = preview.targetRounds.get(id);
                    if (failedRound === round) {
                        skipped++;
                        continue;
                    }
                    checkSession(promptId);
                    // A native reply deletion can remove its own activity too.
                    // Only skip an absent sibling of the last confirmed deletion.
                    if (lastDeletedRound === round && !liveTurn(id)) {
                        await sleep(100);
                        checkSession(promptId);
                        if (!liveTurn(id)) {
                            removedTogether++;
                            continue;
                        }
                    }
                    const attemptStartedAt = Date.now();
                    let result;
                    try {
                        result = await deleteOne(id, originals, round, promptId);
                    } catch (error) {
                        result = { deleted: false,
                            reason: String(error?.message || error) };
                    }
                    if (result?.halt) throw new Error(result.reason);
                    if (result?.deleted) {
                        lastDeletedRound = round;
                        processed++;
                        lastDeletionStartedAt = attemptStartedAt;
                    } else {
                        skipped++;
                        failedRound = round;
                        firstReason ||= result?.reason || "无法确认删除";
                        log.ui("Skipping undeletable native turn",
                            result?.reason || "unknown");
                    }
                    await waitForProtectedTurns(preview.protectedIds, promptId);
                    PromptPanel.status("批量清理中：" + (processed + removedTogether) + " 条已删除，" +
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
                        const afterInventory = await readSavedArchiveInventory(promptId);
                        try {
                            verifyArchiveInventory(savedInventory, afterInventory);
                        } catch (error) {
                            verificationNotice = " 云端保存记录发生变化，请刷新核对：" +
                                String(error?.message || error);
                        }
                    } catch (error) {
                        verificationNotice = " 未能重新读取云端记录，请刷新核对。";
                    }
                }
                PromptPanel.status("已清理 " + (processed + removedTogether) + " 条，Google 自动保存已响应。" +
                    (preview.skippedRounds ? "另有 " + preview.skippedRounds + " 轮缺少菜单，整轮保留。" : "") +
                    (skipped ? " 已跳过 " + skipped + " 条。首个原因：" + firstReason : "") +
                    verificationNotice);
            } catch (error) {
                PromptPanel.status("批量清理处理了 " + (processed + removedTogether) + "/" + preview.items +
                    " 个页面消息后停止：" + String(error?.message || error) +
                    "。请刷新检查服务器实际状态");
                throw error;
            } finally {
                if (restore && Branching.getCurrentPromptId() === promptId) restore();
            }
        }

        async function waitForProtectedTurns(ids, promptId) {
            for (let attempt = 0; attempt < 20; attempt++) {
                checkSession(promptId);
                if (ids.every(id => liveTurn(id))) return;
                await sleep(50);
            }
            throw new Error("受保护消息未能重新加载，已停止清理，请核对摘要");
        }

        return Object.freeze({
            manualCleanup, stopScan, planManualCleanup, collectGroups, preflightDom,
            archiveInventory, verifyArchiveInventory
        });
    })();
