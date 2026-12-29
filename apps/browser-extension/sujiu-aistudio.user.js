// ==UserScript==
// @name         Sujiu AI Studio Tools
// @namespace    https://github.com/Xiwei753/sujiu
// @version      0.4.18
// @updateURL    https://raw.githubusercontent.com/Xiwei753/sujiu/main/apps/browser-extension/sujiu-aistudio.user.js
// @downloadURL  https://raw.githubusercontent.com/Xiwei753/sujiu/main/apps/browser-extension/sujiu-aistudio.user.js
// @description  AI Studio manual context compaction and history cleanup
// @match        https://aistudio.google.com/*
// @noframes
// @sandbox      raw
// @run-at       document-start
// @grant        none
// ==/UserScript==
(function () {
"use strict";
const bootstrapStatus = { version: "0.4.18", phase: "loaded", loadedAt: new Date().toISOString() };
window.__SUJIU_AISTUDIO_BOOT__ = bootstrapStatus;
console.info("[Sujiu AI Studio] injected", bootstrapStatus.version, location.href);
try {
const unsafeWindow = window;
// Adapted from lxchx/aistudio-compressor v0.3.2 (MIT); see THIRD_PARTY_NOTICES.md.
    const Config = {
        TAGS: {
            UI: "[Compressor UI]",
            NET: "[Compressor Monitor]"
        },
        TARGETS: {
            GENERATE: "/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/GenerateContent",
            RESOLVE: "/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/ResolveDriveResource",
            UPDATE: "/$rpc/google.internal.alkali.applications.makersuite.v1.MakerSuiteService/UpdatePrompt"
        },
        NETWORK: {
            RPC_ORIGIN: "https://alkalimakersuite-pa.clients6.google.com"
        },
        EVENTS: {
            REQUEST: "aistudio-compressor:generatecontent-request",
            RESPONSE: "aistudio-compressor:generatecontent-response"
        },
        UI: {
            BUTTON_ID: "compressor-button-hybrid",
            TOOLBAR_SELECTORS: [
                "ms-toolbar .toolbar-right",
                "ms-playground-toolbar .toolbar-right",
                "ms-playground-toolbar .toolbar-container .toolbar-right",
                ".toolbar-right"
            ],
            TARGET_PATH: "/prompts/",
            INPUT_SELECTORS: [
                "ms-autosize-textarea textarea",
                'textarea[aria-label="Start typing a prompt"]',
                'textarea[formcontrolname="promptText"]'
            ],
            SEND_BUTTON_SELECTORS: [
                "ms-run-button button",
                "ms-run-button button.run-button",
                'button[aria-label="Run"]',
                'button[aria-label^="Run"]',
                'button[description*="Send prompt"]',
                'button[aria-label*="keyboard_return"]',
                'button[type="submit"]'
            ]
        },
        PROMPTS: {
            LEGACY_FULL: "Summarize the earlier role-play conversation as a compact, accurate memory snapshot.\nOnly summarize the history BEFORE the most recent completed exchanges identified in the final instruction. Preserve established characters, relationships, identity, world rules, important events, state changes, promises, possessions, unresolved conflicts, and the current situation before those exchanges. Avoid adding fictional details or overriding established facts.\nReturn only:\n<state_snapshot>\n[Concise, structured summary in the language of the conversation]\n</state_snapshot>",
            PREVIOUS_FULL: "请为这段长期对话制作按剧情时间线整理的精炼记忆，用于之后继续对话。仅总结后附说明指定的较早轮次。\n\n按以下顺序组织：\n【稳定设定】人物身份、关系、世界规则、持续有效的约定。\n【已发生的关键事件】按先后顺序记录重要行动、变化和结果；已结束的事件使用完成时态，标明结局和后续影响。\n【截至压缩截点的状态】只描述待删除历史结束时已经确立的状态、尚未解决的矛盾和后续伏笔，明确这是“压缩截点”而非整段对话的现在。\n【时间线衔接】说明最近保留轮次将接在什么事件之后。真正正在发生的剧情、地点和时间，应由保留的最近轮次决定。\n\n优先保留后续会影响人物决策和剧情因果的细节；输出应清晰、紧凑、忠于原文。仅返回上述结构化记忆，使用原对话语言。",
            PRIOR_V3_FULL: "请只根据本次请求中实际提供的历史记录，制作供后续剧情使用的准确记忆摘要。按照事件发生顺序记录已完成的行动及后果、持续有效的人物关系和世界规则，以及记录末尾仍未解决的矛盾和伏笔。明确区分“已经结束的事件”和“在这些记录的末尾仍持续的状态”。所有状态都只截至本次提供的最后一条历史记录，不要推测未提供的后续剧情，也不要把过去情节描述成此刻正在发生。保留时间、地点、因果和重要关系的变化，忠实于原文，使用原对话语言，尽可能精炼。",
            PRIOR_V35_FULL: "你是负责长期会话连续性的记忆整理员。当前输入包含一段即将被归档的历史对话或故事记录。请把它整理成一份可供后续模型准确接续的长期记忆。以输入中真正提供的内容为全部证据，优先确保事实、时间先后、人物关系和状态变更准确。后续模型将另行取得更近的完整消息，因此这份记忆的时间终点仅是本次输入历史的最后一条记录。\n\n工作原则：\n- 区分「稳定不变的设定」「已经发生且结束的事实」「截至本段结尾仍持续的状态」「角色的打算或猜测」。角色说过的话、想象、谎言、误会、传闻与客观发生的事件分别归档。\n- 按发生顺序梳理事件，保持原因、经过、结果和后果。重点保留推动关系、目标、能力、资源、地点、时间、知识与权力状态改变的事实。历史上某个阶段正在进行的事情，应记录该阶段及其随后发生的结果；整段历史最后的状态只标注为「本段历史截点」，不代表整个会话此刻。\n- 遇到多个版本或互相冲突的叙述，列明出现过的版本和最后被明确确认或修正的版本，说明谁知道真相。无法确定的细节标记「未确定」，保留原文的相对时间顺序。\n- 既有压缩记忆如果已包含在输入中，把它当作更早时间段的历史索引；结合后续实际事件更新已变化的事实，避免将旧摘要的「当时」误读为现在，也避免把未经后续证实的推断升级为事实。\n- 按重要性分配篇幅：主要剧情、关键决策、角色心理与关系变化、长期约定、尚未兑现的伏笔可以写得细；重复闲聊和对后续没有影响的细节高度合并。可以使用较长摘要，完整性优先于固定字数。\n- 这是一项记录整理任务。输出内容应该是可检索的事实与状态，使用原会话的语言及惯用专名，不续写剧情、不代替人物作决定，也不推测尚未提供的后续情节。\n\n请以以下结构输出。没有依据的栏目可写「未提及」，无需填充猜想：\n\n【历史范围与时间锚点】\n明确本次输入所覆盖的时间段、起点和终点（仅在有依据时填写具体时间）。指出这份记录截至哪个场景或事件；此后发生的事情不在本摘要覆盖范围内。\n\n【稳定设定与约束】\n人物身份、称谓、外貌或能力中持续有效的关键特征；世界规则、地理、组织、限制、技术或魔法机制；用户明确约定的互动方式、目标、禁忌或长期偏好。区别固定设定和后来改动的设定。\n\n【人物与关系】\n逐个记录重要人物的身份、立场、已知信息、目标、心理倾向、相互关系；重点写清关系如何演变、谁向谁透露了什么、谁误解了什么、重要信任与矛盾的根源。区分人物私下想法与公开行动。\n\n【关键事件时间线】\n按先后顺序用具体事件作为条目。每项尽量包含「时间/地点（如明确）—相关人物—起因—行动/决定—结果—对后续的影响」。明确已结束事件的结局、尚在推进的过程及各个转折点；保留能解释后来行为的必要细节。\n\n【重要状态变化】\n概括已经发生的身份、关系、伤病与体能、所在地、装备与资源、持有物、权限、立场、任务进度等变化；写明变化前后，避免使用脱离时间点的“现在”“目前”指代过去。\n\n【约定、目标与待办】\n列出仍然有效的承诺、计划、交易、期限、责任归属和条件；已完成或已作废者注明处理结果。区分角色希望发生的事情与已经完成的事情。\n\n【未解决线索与悬而未决的信息】\n保留未解的疑问、秘密、伏笔、冲突、危险、尚未兑现的安排及各方知情范围。对于猜测或缺乏证据之处明确标记其不确定性。\n\n【本段历史截点】\n严格以本次输入最后已经确认的消息为边界，记录那一刻的人物位置、正在执行的动作、即时情绪或对话、仍在进行的事件及下一步可能需要衔接的事项。这里仅描述本段历史结束时的情形；整个长会话的实际最新状态应由另行保留的后续消息确定。\n\n【连续性校验】\n列出最容易被误记、混淆时间顺序或推翻设定的关键事实；尤其标注看似矛盾但有合理先后关系的情节，以及需保持原文一致的人名、日期、物品和规则。\n\n直接输出结构化记忆正文。事实准确、因果完整和时间线清晰优先。",
            FULL: "你是负责长期会话连续性的记忆整理员。当前输入包含截至这次摘要生成前的全部历史对话或故事记录。请把它整理成一份可供后续模型准确接续的长期记忆。以输入中真正提供的内容为全部证据，优先确保事实、时间先后、人物关系和状态变更准确。本次摘要应涵盖整段历史，包括最后的近期对话；它们的原文也会在后续清理时保留，以确保剧情衔接。\n\n工作原则：\n- 区分「稳定不变的设定」「已经发生且结束的事实」「截至本段结尾仍持续的状态」「角色的打算或猜测」。角色说过的话、想象、谎言、误会、传闻与客观发生的事件分别归档。\n- 按发生顺序梳理事件，保持原因、经过、结果和后果。重点保留推动关系、目标、能力、资源、地点、时间、知识与权力状态改变的事实。历史上某个阶段正在进行的事情，应记录该阶段及其随后发生的结果；整段历史最后的状态只标注为「本段历史截点」，不代表整个会话此刻。\n- 遇到多个版本或互相冲突的叙述，列明出现过的版本和最后被明确确认或修正的版本，说明谁知道真相。无法确定的细节标记「未确定」，保留原文的相对时间顺序。\n- 既有压缩记忆如果已包含在输入中，把它当作更早时间段的历史索引；结合后续实际事件更新已变化的事实，避免将旧摘要的「当时」误读为现在，也避免把未经后续证实的推断升级为事实。\n- 按重要性分配篇幅：主要剧情、关键决策、角色心理与关系变化、长期约定、尚未兑现的伏笔可以写得细；重复闲聊和对后续没有影响的细节高度合并。可以使用较长摘要，完整性优先于固定字数。\n- 这是一项记录整理任务。输出内容应该是可检索的事实与状态，使用原会话的语言及惯用专名，不续写剧情、不代替人物作决定，也不推测尚未提供的后续情节。\n\n请以以下结构输出。没有依据的栏目可写「未提及」，无需填充猜想：\n\n【历史范围与时间锚点】\n明确本次输入所覆盖的时间段、起点和终点（仅在有依据时填写具体时间）。指出这份记录截至哪个场景或事件；确认输入中最后的剧情发展与结局，避免误将早期事件判为最新事件。\n\n【稳定设定与约束】\n人物身份、称谓、外貌或能力中持续有效的关键特征；世界规则、地理、组织、限制、技术或魔法机制；用户明确约定的互动方式、目标、禁忌或长期偏好。区别固定设定和后来改动的设定。\n\n【人物与关系】\n逐个记录重要人物的身份、立场、已知信息、目标、心理倾向、相互关系；重点写清关系如何演变、谁向谁透露了什么、谁误解了什么、重要信任与矛盾的根源。区分人物私下想法与公开行动。\n\n【关键事件时间线】\n按先后顺序用具体事件作为条目。每项尽量包含「时间/地点（如明确）—相关人物—起因—行动/决定—结果—对后续的影响」。明确已结束事件的结局、尚在推进的过程及各个转折点；保留能解释后来行为的必要细节。\n\n【重要状态变化】\n概括已经发生的身份、关系、伤病与体能、所在地、装备与资源、持有物、权限、立场、任务进度等变化；写明变化前后，避免使用脱离时间点的“现在”“目前”指代过去。\n\n【约定、目标与待办】\n列出仍然有效的承诺、计划、交易、期限、责任归属和条件；已完成或已作废者注明处理结果。区分角色希望发生的事情与已经完成的事情。\n\n【未解决线索与悬而未决的信息】\n保留未解的疑问、秘密、伏笔、冲突、危险、尚未兑现的安排及各方知情范围。对于猜测或缺乏证据之处明确标记其不确定性。\n\n【本段历史截点】\n严格以本次输入最后已经确认的消息为边界，记录那一刻的人物位置、正在执行的动作、即时情绪或对话、仍在进行的事件及下一步可能需要衔接的事项。这里应准确描述截至本次摘要请求前的最新状态；后续保留的近期原文仍然是细节和衔接的优先依据，不要把更早阶段的状态冒充最后阶段。\n\n【连续性校验】\n列出最容易被误记、混淆时间顺序或推翻设定的关键事实；尤其标注看似矛盾但有合理先后关系的情节，以及需保持原文一致的人名、日期、物品和规则。\n\n直接输出结构化记忆正文。事实准确、因果完整和时间线清晰优先。",
            SNIPPET: "你是负责长期会话连续性的记忆整理员"
        }
    };

    const env = {
        isMac: /Mac|iPhone|iPad/.test(navigator.platform),
        isAppContext: location.pathname.startsWith("/app/"),
        topWindow: unsafeWindow?.top || window
    };
    const SCRIPT_VERSION = "0.4.18";

    const state = {
        compressionInProgress: false,
        compressionRequestPending: false,
        compressionResponsePending: false,
        lastPromptHistory: null,
        lastPromptHistoryUpdatedAt: 0,
        lastResolvedPromptThread: null,
        lastResolvedPromptRoot: null,
        lastResolvedPromptId: null,
        lastResolvedPromptUpdatedAt: 0,
        googleApiKey: "",
        googleAuthUser: "0",
        googleApiKeyUpdatedAt: 0,
        historyCapturePending: false,
        branchInProgress: false,
        activeCompressionPrompt: "",
        activeCompressionMarker: "",
        activeCompressionKeepRounds: 0,
        scopedCompression: null,
        activeCompressionSnippet: Config.PROMPTS.SNIPPET
    };

    const log = {
        ui: (...args) => console.log(Config.TAGS.UI, ...args),
        net: (...args) => console.log(Config.TAGS.NET, ...args)
    };

    const STORAGE_KEY = "__aistudio_compressor_settings_v1";
    const DEFAULT_SETTINGS = {
        compressPrompt: Config.PROMPTS.FULL,
        snapshotRegex: "",
        keepRounds: 8
    };
    let userSettings = loadUserSettings();
    refreshActivePromptFromSettings();

    function loadUserSettings() {
        try {
            const raw = localStorage.getItem(STORAGE_KEY);
            if (!raw) {
                return { ...DEFAULT_SETTINGS };
            }
            const parsed = JSON.parse(raw);
            if (parsed && typeof parsed === "object") {
                // Existing installations store the original default as a
                // literal string. Upgrade only that exact default and leave
                // user-edited summary prompts untouched.
                if ([Config.PROMPTS.LEGACY_FULL, Config.PROMPTS.PREVIOUS_FULL,
                    Config.PROMPTS.PRIOR_V3_FULL, Config.PROMPTS.PRIOR_V35_FULL]
                    .includes(parsed.compressPrompt)) {
                    parsed.compressPrompt = Config.PROMPTS.FULL;
                    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(parsed)); }
                    catch {}
                }
                // Ignore obsolete system-instruction autosync state. Prior
                // prompt preset storage remains untouched for manual recovery.
                const { autoInject: obsoleteAutoInject, ...settings } = parsed;
                return { ...DEFAULT_SETTINGS, ...settings };
            }
            return { ...DEFAULT_SETTINGS };
        } catch (err) {
            console.warn(Config.TAGS.NET, "Failed to load compressor settings", err);
            return { ...DEFAULT_SETTINGS };
        }
    }

    function persistUserSettings() {
        try {
            localStorage.setItem(STORAGE_KEY, JSON.stringify(userSettings));
        } catch (err) {
            console.warn(Config.TAGS.NET, "Failed to store compressor settings", err);
        }
    }

    function updateUserSettings(partial) {
        userSettings = { ...userSettings, ...partial };
        persistUserSettings();
    }

    function getCompressPrompt() {
        return userSettings?.compressPrompt || Config.PROMPTS.FULL;
    }

    function getSnapshotRegex() {
        return (userSettings?.snapshotRegex || "").trim();
    }

    function deriveSnippet(prompt) {
        const text = (prompt || "").trim();
        if (!text) {
            return Config.PROMPTS.SNIPPET;
        }
        return text.slice(0, 120);
    }

    function refreshActivePromptFromSettings() {
        state.activeCompressionPrompt = getCompressPrompt();
        state.activeCompressionSnippet = deriveSnippet(state.activeCompressionPrompt);
    }

    function installTopLevelHandlers() {
        if (!env.topWindow.__aistudio_compressor_handlers_installed) {
            env.topWindow.addEventListener(Config.EVENTS.REQUEST, Compression.handleRequestEvent);
            env.topWindow.addEventListener(Config.EVENTS.RESPONSE, Compression.handleResponseEvent);
            env.topWindow.__aistudio_compressor_handlers_installed = true;
        }

        if (!env.topWindow.__aistudio_compressor_request_logger) {
            env.topWindow.addEventListener(Config.EVENTS.REQUEST, event => {
                const detail = event?.detail || {};
                log.net("GenerateContent request observed", { url: detail.url });
            });
            env.topWindow.__aistudio_compressor_request_logger = true;
        }
    }

    function emitNetworkEvent(name, detail) {
        try {
            env.topWindow.dispatchEvent(new CustomEvent(name, { detail }));
        } catch (err) {
            log.net("Failed to dispatch network event", name, err);
        }
    }

    // ---------------------------
    // Network monitor module
    // ---------------------------

    const CompactionTask = Object.freeze({
        markerPattern: /\[\[SUJIU_SCOPE_V2:([a-z0-9-]{8,80})\]\]/i,
        storagePrefix: "sujiu:aistudio:summary-task:v2:",
        memoryPattern: /\[\[SUJIU_MEMORY_V1:([a-z0-9-]{8,80})\]\]/gi,
        memoryMarker(marker) {
            const match = typeof marker === "string" ? marker.match(this.markerPattern) : null;
            if (!match) throw new Error("摘要任务标识无效");
            return "[[SUJIU_MEMORY_V1:" + match[1] + "]]";
        },
        getMemoryMarkers(text) {
            if (typeof text !== "string") return [];
            return [...text.matchAll(this.memoryPattern)].map(match => match[0]);
        },
        isPinnedSummary(text) {
            return this.isProtectedMessage(text);
        },
        // The user-facing protection marker is the five letters "sujiu".
        // Older saved model summaries with SUJIU_MEMORY_V1 keep working too.
        // Callers must exclude native Thinking and exact SUJIU_SCOPE_V2
        // USER tasks before applying this general text predicate.
        isProtectedMessage(text) {
            return typeof text === "string" &&
                text.toLowerCase().includes("sujiu");
        },
        create(promptId, keepRounds) {
            if (!promptId || !Number.isSafeInteger(keepRounds) || keepRounds < 1 || keepRounds > 100) {
                throw new Error("无效的会话 ID 或保留轮数");
            }
            const id = typeof globalThis.crypto?.randomUUID === "function"
                ? globalThis.crypto.randomUUID()
                : Date.now().toString(36) + "-" + Math.random().toString(36).slice(2);
            return {
                promptId,
                id,
                marker: "[[SUJIU_SCOPE_V2:" + id + "]]",
                keepRounds,
                createdAt: Date.now()
            };
        },
        compose(basePrompt, task) {
            // Only old turns are carried in the scoped request. Protected
            // recent-turn counts must never be included in the model input.
            return basePrompt.trim() +
                "\n\n请仅依据本次请求实际提供的历史记录整理摘要。不要推测后续剧情。" +
                "\n\n摘要第一行单独输出这五个字母：sujiu" +
                "\n第二行原样输出任务记忆标识：" + this.memoryMarker(task.marker) +
                "\n然后继续输出完整的摘要正文。以上两行会随模型摘要一起保留。" +
                "\n\n[客户端任务] " + task.marker;
        },
        parsePrompt(prompt) {
            if (typeof prompt !== "string") return null;
            const match = prompt.match(this.markerPattern);
            return match ? { marker: match[0] } : null;
        },
        save(task) {
            try { localStorage.setItem(this.storagePrefix + task.promptId, JSON.stringify(task)); }
            catch {}
        },
        confirmFullHistory(promptId, marker, stats) {
            const previous = this.read(promptId);
            if (!previous || previous.marker !== marker ||
                stats?.recentRounds !== previous.keepRounds ||
                stats?.transmittedRounds !== stats?.totalRounds ||
                !Number.isSafeInteger(stats.olderRounds) || stats.olderRounds < 1) {
                throw new Error("摘要请求未包含全部历史，或保留轮数不一致");
            }
            // The model saw every original turn. keepRounds is deletion-only.
            this.save({ ...previous, fullHistoryVerified: true,
                olderRounds: stats.olderRounds, totalRounds: stats.totalRounds });
        },
        read(promptId) {
            try {
                const raw = localStorage.getItem(this.storagePrefix + promptId);
                const task = raw ? JSON.parse(raw) : null;
                if (task?.promptId !== promptId || typeof task.marker !== "string" ||
                    !Number.isSafeInteger(task.keepRounds)) return null;
                return task;
            } catch { return null; }
        }
    });

    // Validate the marked GenerateContent request without rewriting it.
    // Summaries need the ENTIRE conversation, including recent turns, so
    // the snapshot reflects the actual latest scene. The keepRounds setting
    // controls subsequent deletion only; it never trims the model input.
    const RequestScope = Object.freeze({
        prepare(bodyText, marker, keepRounds) {
            if (typeof bodyText !== "string" || !marker || !bodyText.includes(marker)) {
                return null;
            }
            const payload = safeParseJSON(bodyText);
            if (!Array.isArray(payload) || !Array.isArray(payload[1])) {
                throw new Error("Google 请求历史格式无法验证，拒绝本次摘要");
            }
            const entries = payload[1];
            if (entries.length < 4 || entries.some(item =>
                !Array.isArray(item) ||
                !["user", "model"].includes(item[1]) ||
                !Array.isArray(item[0]))) {
                throw new Error("请求包含无法识别的历史轮次，停止摘要");
            }
            const last = entries[entries.length - 1];
            if (last[1] !== "user" || !JSON.stringify(last).includes(marker)) {
                throw new Error("无法确认请求末尾是本次摘要指令");
            }
            const original = entries.slice(0, -1);
            const split = RoundSplitter.partition(original.map(entry => ({
                role: entry[1], entry
            })), keepRounds);
            if (split.recentRounds !== keepRounds || split.olderRounds < 1) {
                throw new Error("无法准确计算将来清理时的保留轮数");
            }
            // The request body is untouched. Both older and protected recent
            // turns are visible to the summarizing model; only the cleanup
            // operation selects which original turns to delete.
            return {
                bodyText,
                olderRounds: split.olderRounds,
                recentRounds: split.recentRounds,
                totalRounds: split.totalRounds,
                transmittedRounds: split.totalRounds
            };
        }
    });

    const NetworkMonitor = {
        init() {
            const label = env.isAppContext ? "app-window" : "top-window";
            hookContext(window, label);

            window.addEventListener("DOMContentLoaded", () => {
                hookContext(window, `${label} DOMContentLoaded`);
                hookChildFrames("DOMContentLoaded");
            });

            window.addEventListener("load", () => {
                hookContext(window, `${label} load`);
                hookChildFrames("load");
            });

            setInterval(() => hookChildFrames("poll"), 2000);
        }
    };

    function hookChildFrames(reason) {
        if (!document?.querySelectorAll) return;
        for (const frame of document.querySelectorAll("iframe")) {
            const ctx = frame.contentWindow;
            if (!ctx || !canAccessWindow(ctx)) continue;
            try {
                hookContext(ctx, `iframe ${frame.src || frame.name || "unnamed"} via ${reason}`);
            } catch (err) {
                log.net("cannot hook iframe:", err);
            }
        }
    }

    function hookContext(ctx, label) {
        if (!canAccessWindow(ctx)) {
            log.net(`skip hooking for ${label}: cross-origin window`);
            return;
        }
        installFetchHook(ctx, label);
        installXHRHook(ctx, label);
    }

    function canAccessWindow(ctx) {
        try {
            return ctx && ctx.location && ctx.location.origin === location.origin;
        } catch {
            return false;
        }
    }

    function installFetchHook(ctx, label) {
        if (!ctx || typeof ctx.fetch !== "function") {
            log.net(`skip hooking for ${label}: fetch not available`);
            return;
        }
        if (ctx.__aistudio_compressor_fetch_hooked) return;

        const originalFetch = ctx.fetch.bind(ctx);

        ctx.fetch = async function interceptFetch(input, init = {}) {
            const url = typeof input === "string" ? input : input?.url;
            const shouldLogGenerate = isTargetRequest(url, "GENERATE");
            const shouldCaptureResolve = isTargetRequest(url, "RESOLVE");
            const shouldMonitorSave = isTargetRequest(url, "UPDATE");
            if (shouldMonitorSave) {
                const result = await originalFetch(input, init);
                SaveMonitor.record(result.status, url);
                return result;
            }
            if (!shouldLogGenerate && !shouldCaptureResolve) {
                return originalFetch(input, init);
            }
            let request;
            try {
                request = new Request(input, init);
            } catch {
                // Never break the host application because our inspector cannot clone a request.
                return originalFetch(input, init);
            }
            if (shouldLogGenerate && state.compressionInProgress && state.activeCompressionMarker) {
                try {
                    const summary = RequestScope.prepare(await request.clone().text(),
                        state.activeCompressionMarker, state.activeCompressionKeepRounds);
                    if (!summary) throw new Error("本次请求未包含有效的摘要任务标识");
                    state.scopedCompression = summary;
                    CompactionTask.confirmFullHistory(Branching.getCurrentPromptId(),
                        state.activeCompressionMarker, summary);
                    PromptPanel.status("摘要请求包含全部 " + summary.transmittedRounds +
                        " 轮；最近 " + summary.recentRounds + " 轮原文仅在清理时保留");
                } catch (error) {
                    PromptPanel.status("摘要请求已阻止：" + String(error?.message || error));
                    Compression.finalizeRun();
                    throw error;
                }
            }
            // No request reconstruction: preserve Google's exact native
            // payload, including every recent conversation turn.
            if (shouldLogGenerate) await logRequestPayload(request);
            let response;
            try {
                response = await originalFetch(input, init);
            } catch (error) {
                if (shouldLogGenerate && state.compressionInProgress) {
                    Compression.finalizeRun();
                    PromptPanel.status("Google 请求失败，摘要操作状态已释放：" +
                        String(error?.message || error));
                }
                throw error;
            }

            if (shouldLogGenerate || shouldCaptureResolve) {
                void logResponsePayload(request.url, response.clone());
            }

            return response;
        };

        ctx.__aistudio_compressor_fetch_hooked = true;
        log.net(`fetch hooked in ${label}`);

        if (ctx !== unsafeWindow && typeof unsafeWindow.fetch === "function" && !unsafeWindow.__aistudio_compressor_fetch_hooked) {
            unsafeWindow.fetch = ctx.fetch;
            unsafeWindow.__aistudio_compressor_fetch_hooked = true;
            log.net("fetch mirrored to unsafeWindow");
        }
    }

    async function logRequestPayload(request) {
        try {
            const clonedRequest = request.clone();
            const bodyText = await clonedRequest.text();
            const headers = Object.fromEntries(clonedRequest.headers.entries());
            rememberGoogleApiKey(headers, clonedRequest.url);

            // Sensitive headers are never logged.
            try {

            } catch {

            }

            emitNetworkEvent(Config.EVENTS.REQUEST, {
                url: clonedRequest.url,
                headers,
                bodyText
            });
        } catch (err) {
            console.warn(Config.TAGS.NET, "Failed to read request body:", err);
        }
    }

    async function logResponsePayload(url, response) {
        try {
            const bodyText = await response.text();
            const parsed = safeParseJSON(bodyText);
            maybeCaptureResolvedPromptThread(url, bodyText, parsed);


            if (isTargetRequest(url, "RESOLVE")) {

            } else if (parsed) {

            } else {

            }

            emitNetworkEvent(Config.EVENTS.RESPONSE, {
                url,
                status: response.status,
                statusText: response.statusText,
                bodyText
            });
        } catch (err) {
            console.warn(Config.TAGS.NET, "Failed to read response body:", err);
        }
    }

    function installXHRHook(ctx, label) {
        if (!ctx || typeof ctx.XMLHttpRequest !== "function") {
            log.net(`skip hooking XHR for ${label}: XMLHttpRequest not available`);
            return;
        }
        if (ctx.__aistudio_compressor_xhr_hooked) return;

        const OriginalXHR = ctx.XMLHttpRequest;

        function WrappedXHR() {
            const realXHR = new OriginalXHR();
            let monitored = false;
            let requestUrl = null;
            const requestHeaders = {};

            const originalOpen = realXHR.open;
            realXHR.open = function (...args) {
                const [, url] = args;
                requestUrl = url || null;
                monitored = Boolean(url) && (isTargetRequest(url, "GENERATE") ||
                    isTargetRequest(url, "RESOLVE") || isTargetRequest(url, "UPDATE"));
                if (monitored) {
                    log.net("Monitored XHR detected in", label, url);
                }
                return originalOpen.apply(this, args);
            };

            const originalSetRequestHeader = realXHR.setRequestHeader;
            realXHR.setRequestHeader = function (name, value) {
                if (typeof name === "string") {
                    requestHeaders[name] = value;
                    rememberGoogleApiKey(requestHeaders, resolveUrl(requestUrl));
                }
                return originalSetRequestHeader.apply(this, arguments);
            };

            const originalSend = realXHR.send;
            realXHR.send = function (body) {
                if (monitored) {
                    const absoluteUrl = resolveUrl(requestUrl);
                    let bodyText = bodyToText(body);
                    if (isTargetRequest(absoluteUrl, "GENERATE") &&
                        state.compressionInProgress && state.activeCompressionMarker) {
                        try {
                            const summary = RequestScope.prepare(bodyText,
                                state.activeCompressionMarker, state.activeCompressionKeepRounds);
                            if (!summary) throw new Error("本次请求缺少有效的摘要任务标识");
                            state.scopedCompression = summary;
                            CompactionTask.confirmFullHistory(Branching.getCurrentPromptId(),
                                state.activeCompressionMarker, summary);
                            PromptPanel.status("摘要请求包含全部 " + summary.transmittedRounds +
                                " 轮；最近 " + summary.recentRounds + " 轮原文仅在清理时保留");
                        } catch (error) {
                            PromptPanel.status("摘要请求已阻止：" + String(error?.message || error));
                            Compression.finalizeRun();
                            throw error;
                        }
                    }
                    const headers = Object.keys(requestHeaders).length ? { ...requestHeaders } : null;
                    rememberGoogleApiKey(headers, absoluteUrl);


                    if (bodyText) {
                        try {

                        } catch {

                        }
                    } else {

                    }

                    emitNetworkEvent(Config.EVENTS.REQUEST, {
                        url: absoluteUrl,
                        headers,
                        bodyText
                    });
                }
                return originalSend.apply(this, arguments);
            };

            for (const eventName of ["error", "abort", "timeout"]) {
                realXHR.addEventListener(eventName, () => {
                    if (monitored &&
                        isTargetRequest(resolveUrl(requestUrl), "GENERATE") &&
                        state.compressionInProgress) {
                        Compression.finalizeRun();
                        PromptPanel.status("Google 摘要请求中断，插件操作状态已释放");
                    }
                });
            }

            realXHR.addEventListener("readystatechange", function () {
                if (realXHR.readyState !== 4 || !monitored) {
                    return;
                }
                const responseUrl = realXHR.responseURL || resolveUrl(requestUrl);
                if (isTargetRequest(responseUrl, "UPDATE")) {
                    SaveMonitor.record(realXHR.status, responseUrl);
                    return;
                }
                const parsed = safeParseJSON(realXHR.responseText);
                maybeCaptureResolvedPromptThread(responseUrl, realXHR.responseText, parsed);


                if (isTargetRequest(responseUrl, "RESOLVE")) {

                } else if (parsed) {

                } else {

                }

                emitNetworkEvent(Config.EVENTS.RESPONSE, {
                    url: responseUrl,
                    status: realXHR.status,
                    statusText: realXHR.statusText,
                    bodyText: realXHR.responseText
                });
            });

            return realXHR;
        }

        ctx.XMLHttpRequest = WrappedXHR;
        ctx.__aistudio_compressor_xhr_hooked = true;
        log.net(`XMLHttpRequest hooked in ${label}`);

        if (ctx !== unsafeWindow && typeof unsafeWindow.XMLHttpRequest === "function" && !unsafeWindow.__aistudio_compressor_xhr_hooked) {
            unsafeWindow.XMLHttpRequest = WrappedXHR;
            unsafeWindow.__aistudio_compressor_xhr_hooked = true;
            log.net("XMLHttpRequest mirrored to unsafeWindow");
        }
    }

    function resolveUrl(url) {
        if (!url) return "";
        try {
            return new URL(url, location.origin).toString();
        } catch {
            return url;
        }
    }

    function bodyToText(body) {
        if (!body) return null;
        if (typeof body === "string") return body;
        if (body instanceof ArrayBuffer) {
            try {
                return new TextDecoder().decode(body);
            } catch {
                return null;
            }
        }
        if (ArrayBuffer.isView(body)) {
            try {
                return new TextDecoder().decode(body.buffer);
            } catch {
                return null;
            }
        }
        return null;
    }

    function isTargetRequest(url, key = "GENERATE") {
        try {
            const parsed = new URL(url, location.origin);
            return parsed.pathname.endsWith(Config.TARGETS[key]);
        } catch {
            return false;
        }
    }

    // ---------------------------
    // Compression lifecycle
    // ---------------------------

    const Compression = {
        run() {
            if (state.compressionInProgress || state.branchInProgress) {
                log.ui("Compression or deletion already running");
                return;
            }
            if (InPlaceCompaction.pending) {
                PromptPanel.status("请先确认或取消已经生成的摘要");
                return;
            }
            const textarea = UI.findInput();
            if (!textarea) {
                log.ui("Input box not found, cannot run compression");
                return;
            }
            if (textarea.value) {
                PromptPanel.status("输入框仍有草稿，未生成摘要。请先发送或移走草稿。");
                return;
            }
            const promptId = Branching.getCurrentPromptId();
            if (!promptId || promptId === "new_chat") {
                PromptPanel.status("先保存当前聊天，再执行摘要压缩");
                return;
            }
            const task = CompactionTask.create(promptId, Number(userSettings.keepRounds) || 8);
            const prompt = CompactionTask.compose(getCompressPrompt(), task);
            CompactionTask.save(task);
            Compression.prepareRunContext();
            state.activeCompressionPrompt = prompt;
            state.activeCompressionSnippet = deriveSnippet(getCompressPrompt());
            state.activeCompressionMarker = task.marker;
            state.activeCompressionKeepRounds = task.keepRounds;
            state.scopedCompression = null;
            state.compressionInProgress = true;
            state.compressionRequestPending = true;
            state.compressionResponsePending = false;
            UI.setButtonLoading(true);
            setTextareaValue(textarea, prompt);
            textarea.focus();
            textarea.dispatchEvent(new InputEvent("input", { bubbles: true, data: prompt, inputType: "insertText" }));
            textarea.dispatchEvent(new Event("change", { bubbles: true }));
            sendCompressionRequest().then(sent => {
                if (sent) {
                    log.ui("Compression click sent; listening without a time limit");
                    return;
                }
                log.ui("Compression request was not confirmed; no retry attempted");
                PromptPanel.status("未确认摘要请求。为避免误触停止按钮，插件已停止监听；请检查当前聊天是否仍在生成。");
                Compression.finalizeRun();
            }).catch(error => {
                log.ui("Compression single click failed", error);
                PromptPanel.status("摘要发送失败：" + String(error?.message || error));
                Compression.finalizeRun();
            });
        },

        prepareRunContext() {
            state.lastPromptHistory = null;
            state.lastPromptHistoryUpdatedAt = 0;
            state.historyCapturePending = true;
            state.compressionRequestPending = false;
            state.compressionResponsePending = false;
        },

        handleRequestEvent(event) {
            const detail = event?.detail;
            if (!isTargetRequest(detail?.url, "GENERATE") || !detail?.bodyText) return;
            const isCompressionBody = Compression.isCompressionPrompt(detail.bodyText);

            if (!state.historyCapturePending && !state.compressionInProgress) {
                log.net("GenerateContent request observed outside compression run");
                return;
            }

            if (isCompressionBody && state.historyCapturePending) {
                state.historyCapturePending = false;
                const payload = safeParseJSON(detail.bodyText);
                if (payload) {
                    state.lastPromptHistory = payload;
                    state.lastPromptHistoryUpdatedAt = Date.now();
                    log.net("Stored prompt history snapshot for compression", {
                        ...describePromptHistory(payload)
                    });
                } else {
                    log.net("Compression request detected but prompt history parse failed");
                }
            } else if (state.historyCapturePending && !isCompressionBody) {
                log.net("Compression history capture pending, skipping non-compression request");
            }

            if (isCompressionBody && state.compressionInProgress) {
                state.compressionRequestPending = false;
                state.compressionResponsePending = true;
                log.net("Compression GenerateContent request captured");
            } else {
                log.net("Regular GenerateContent request observed");
            }
        },

        handleResponseEvent(event) {
            if (!state.compressionInProgress || !state.compressionResponsePending) {
                log.net("GenerateContent response event ignored", {
                    compressionInProgress: state.compressionInProgress,
                    compressionResponsePending: state.compressionResponsePending
                });
                return;
            }
            const detail = event?.detail;
            if (!isTargetRequest(detail?.url, "GENERATE")) return;
            if (Number(detail?.status) >= 400) {
                PromptPanel.status("Google 摘要请求返回错误 " +
                    detail.status + "，插件操作状态已重置；可重新发起");
                Compression.finalizeRun();
                return;
            }
            if (!detail?.bodyText) {
                log.net("GenerateContent response missing bodyText");
                Compression.finalizeRun();
                return;
            }
            const data = safeParseJSON(detail.bodyText);
            if (!data) {
                log.net("Failed to parse compression response");
                Compression.finalizeRun();
                return;
            }
            let snapshot;
            try {
                snapshot = extractStateSnapshot(data);
            } catch (error) {
                PromptPanel.status("读取摘要响应失败，插件操作状态已重置：" +
                    String(error?.message || error));
                Compression.finalizeRun();
                return;
            }
            if (!snapshot) {
                log.net("No snapshot found in compression response");
                Compression.finalizeRun();
                return;
            }
            log.net("Summary response completed; ready for manual review", { length: snapshot.length });
            PromptPanel.status("AI Studio 已返回摘要。请先确认模型已经完成，再点击「读取已完成摘要」核对并准备清理。");
            Compression.finalizeRun();
        },

        stopTracking() {
            if (!state.compressionInProgress) {
                PromptPanel.status("当前没有正在监听的摘要请求");
                return;
            }
            Compression.finalizeRun();
            PromptPanel.status("已停止插件监听，AI Studio 正在生成的内容不会被中断；完成后可以手动读取摘要。");
        },

        async recover() {
            if (state.branchInProgress) {
                PromptPanel.status("正在清理旧消息，请先完成当前操作");
                return;
            }
            try {
                PromptPanel.status("正在从当前会话重新读取已保存的摘要……");
                await recoverLatestCompletedSummary();
                Compression.finalizeRun();
            } catch (error) {
                PromptPanel.status("尚未取得可用于清理的完整摘要：" + String(error?.message || error));
                log.ui("Manual summary recovery failed", String(error?.message || error));
            }
        },

        finalizeRun() {
            state.compressionRequestPending = false;
            state.compressionResponsePending = false;
            state.compressionInProgress = false;
            state.historyCapturePending = false;
            UI.setButtonLoading(false);
        },

        isCompressionPrompt(bodyText) {
            if (typeof bodyText !== "string") return false;
            if (state.activeCompressionMarker && bodyText.includes(state.activeCompressionMarker)) return true;
            const snippet = state.activeCompressionSnippet || deriveSnippet(getCompressPrompt());
            if (!snippet) {
                return bodyText.includes(Config.PROMPTS.SNIPPET);
            }
            const variants = buildSnippetVariants(snippet);
            for (const candidate of variants) {
                if (candidate && bodyText.includes(candidate)) {
                    return true;
                }
            }
            return false;
        }
    };

    function isStopControl(button) {
        const icon = button.querySelector?.("mat-icon, .material-symbols-outlined");
        const label = [
            button.getAttribute?.("aria-label"),
            button.getAttribute?.("title"),
            button.getAttribute?.("iconname"),
            icon?.textContent,
            button.textContent
        ].filter(Boolean).join(" ").toLowerCase();
        return /(^|[^a-z])(stop|cancel|interrupt|abort)([^a-z]|$)|停止|中断生成|取消生成/.test(label);
    }

    async function sendCompressionRequest() {
        // Wait for the site's reactive input state to update. Never retry
        // a click: the original Run control may turn into Stop.
        await new Promise(resolve => requestAnimationFrame(resolve));
        if (!state.compressionInProgress) return false;
        const button = UI.findSendButton();
        if (!button || button.disabled || button.getAttribute?.("aria-disabled") === "true" || isStopControl(button)) {
            PromptPanel.status("未发送：原生运行按钮尚未就绪或正在生成。请检查输入框里的摘要指令后手动点击一次运行。");
            log.ui("Compression not auto-sent: Run button not ready");
            return false;
        }
        // One native click. No synthetic pointer sequence, force-enabling
        // the button, keyboard fallback, or second click on missed requests.
        button.click();
        log.ui("Compression request: single native Run click");
        PromptPanel.status("已点击运行一次，等待 AI Studio 接收请求；不会自动再次点击");
        // Keep the capture handlers active for as long as the model needs.
        // Recovery is a separate user-initiated step, so no timeout or retry.
        return true;
    }

    function setTextareaValue(textarea, value) {
        if ("value" in textarea) {
            const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value");
            const setter = descriptor?.set;
            if (setter) {
                setter.call(textarea, value);
                return;
            }
            textarea.value = value;
        } else {
            textarea.textContent = value;
        }
    }

    // ---------------------------
    // History processing
    // ---------------------------

const RoundSplitter = Object.freeze({
    // Pinned compaction memories can remain as standalone model messages
    // after their temporary tool prompts are removed. They are never counted
    // as conversational user/model rounds.
    textOf(turn) {
      return typeof turn?.text === "string" ? turn.text :
        JSON.stringify(turn?.entry ?? "");
    },
    hasProtectionMarker(turn) {
      if (!turn || (turn.role !== "user" && turn.role !== "model")) return false;
      // Plugin-created USER commands are disposable regardless of the
      // internal SUJIU_SCOPE_V2 token and copied conversation text.
      if (this.isCompressionPrompt(turn)) return false;
      return this.textOf(turn).toLowerCase().includes("sujiu");
    },
    isMemory(turn) {
      return turn?.role === "model" && this.hasProtectionMarker(turn);
    },
    isCompressionPrompt(turn) {
      return turn?.role === "user" &&
        /\[\[SUJIU_SCOPE_V2:[a-z0-9-]{8,80}\]\]/i.test(this.textOf(turn));
    },
    partition(turns, keepRounds = 8) {
      if (!Array.isArray(turns) || !Number.isSafeInteger(keepRounds) || keepRounds < 1) {
        throw new Error("Invalid conversation history or keepRounds");
      }
      const units = [];
      let current = null;
      function closeRound() {
        if (!current) return;
        if (!current.some(turn => turn.role === "model")) {
          throw new Error("Conversation contains an incomplete response");
        }
        // Tool-generated summary exchanges are archived history, not
        // normal roleplay turns. They must never consume any of the N recent
        // ordinary dialogue rounds kept during a later manual cleanup.
        units.push({ kind: (RoundSplitter.isCompressionPrompt(current[0]) ||
          current.some(turn => RoundSplitter.hasProtectionMarker(turn))) ?
            "memory" : "round",
                     turns: current });
        current = null;
      }
      for (const turn of turns) {
        if (!turn || typeof turn.role !== "string") {
          throw new Error("Conversation contains an invalid turn");
        }
        if (turn.role === "user") {
          closeRound();
          current = [turn];
        } else if (this.isMemory(turn) && (!current ||
          (current.some(item => item.role === "model") &&
           !this.isCompressionPrompt(current[0])))) {
          closeRound();
          units.push({ kind: "memory", turns: [turn] });
        } else if (turn.role === "model" && current?.some(item =>
          item.role === "model") &&
          !this.isCompressionPrompt(current[0])) {
          // Additional MODEL messages are separate turns. Only an
          // explicit marker makes them protected archives.
          closeRound();
          units.push({ kind: this.isMemory(turn) ? "memory" : "round",
            turns: [turn] });
        } else if (!current && turn.role === "model") {
          units.push({ kind: this.isMemory(turn) ? "memory" : "round",
            turns: [turn] });
        } else if (!current) {
          throw new Error("Conversation starts with a non-user turn");
        } else {
          current.push(turn);
        }
      }
      closeRound();
      const regularRounds = units.filter(unit => unit.kind === "round").length;
      if (regularRounds <= keepRounds) {
        throw new Error("Not enough completed rounds to compress");
      }
      let seen = 0;
      let keepIndex = -1;
      for (let i = units.length - 1; i >= 0; i--) {
        if (units[i].kind === "round" && ++seen === keepRounds) {
          keepIndex = i;
          break;
        }
      }
      if (keepIndex < 0) throw new Error("Cannot identify recent turns");
      const older = units.slice(0, keepIndex).flatMap(unit => unit.turns);
      const recent = units.slice(keepIndex).flatMap(unit => unit.turns);
      return {
        older, recent,
        olderRounds: regularRounds - keepRounds,
        recentRounds: keepRounds,
        totalRounds: regularRounds,
        pinnedMemories: units.filter(unit => unit.kind === "memory").length
      };
    }
  });

    function findSavedSummary(turns, promptId) {
        // A thinking model may persist additional model/thought entries after
        // its visible reply. Identify the last USER turn, rather than assuming
        // the last two serialized records are exactly user/model.
        const lastUserIndex = turns.findLastIndex(turn => turn?.role === "user");
        if (lastUserIndex < 0) throw new Error("会话中没有可识别的用户消息");
        const latestUser = turns[lastUserIndex];
        const task = CompactionTask.parsePrompt(latestUser?.text || "");
        if (!task) {
            const trailingRoles = turns.slice(-5).map(turn => turn.role).join(", ");
            log.ui("Summary marker not found on last user turn", {
                trailingRoles,
                lastUserIndex,
                totalEntries: turns.length,
                lastUserLength: latestUser?.text?.length || 0
            });
            throw new Error("最新用户消息没有素酒摘要任务标识（旧版兼容标识也未匹配）。请确认 Google 已保存摘要，并且摘要之后没有发送其他用户消息");
        }
        const stored = CompactionTask.read(promptId);
        if (!stored || !stored.fullHistoryVerified || task.marker !== stored.marker) {
            throw new Error("无法确认本次摘要请求包含全部历史；请重新生成摘要");
        }
        const responses = turns.slice(lastUserIndex + 1);
        if (!responses.length || responses.some(turn => turn.role !== "model")) {
            throw new Error("摘要后尚无完整的模型回复，或会话结构已变更");
        }
        const snapshot = responses
            .filter(turn => !isThoughtOnlyTurn(turn))
            .map(turn => String(turn.text || "").trim())
            .filter(Boolean).join("\n").trim();
        if (!snapshot) throw new Error("Google 端仍未保存可见的模型摘要，请等生成结束后重试");
        const pinnedMarker = CompactionTask.memoryMarker(task.marker);
        if (!snapshot.includes(pinnedMarker)) {
            throw new Error("摘要缺少永久记忆标识，无法确保后续压缩保护它；请重新生成摘要");
        }
        return {
            snapshot,
            pinnedMarker,
            lastUserIndex,
            marker: task.marker,
            keepRounds: stored.keepRounds,
            originalRounds: stored.totalRounds,
            legacy: false
        };
    }

    async function recoverLatestCompletedSummary() {
        const id = Branching.getCurrentPromptId();
        if (!id || id === "new_chat") {
            throw new Error("当前聊天还没有保存为独立会话");
        }
        const button = UI.findSendButton();
        if (button && isStopControl(button)) {
            throw new Error("AI Studio 仍在生成中，请等停止按钮恢复为运行按钮后重试");
        }
        // Read the live server copy, never an older intercepted response.
        const capture = await fetchResolvedPromptThread(id);
        if (!capture?.entries?.length) {
            throw new Error("未能读取 Google 保存的聊天记录，请确认网络与账号状态");
        }
        const turns = extractResolvedTurns(capture.entries);
        assertSupportedEntries(capture.entries, turns);
        if (turns.length < 4) throw new Error("尚无足够的完整聊天轮次");
        const task = findSavedSummary(turns, id);
        const originalTurns = turns.slice(0, task.lastUserIndex);
        const split = RoundSplitter.partition(originalTurns, task.keepRounds);
        if (split.totalRounds !== task.originalRounds) {
            throw new Error("Google 保存的聊天轮数与摘要生成时不一致，请检查是否新增或删除了消息");
        }
        InPlaceCompaction.stage(task.snapshot, split, task);
        log.ui("Saved summary recognized; awaiting explicit confirmation", {
            originalRounds: split.totalRounds,
            olderRounds: split.olderRounds,
            recentRounds: split.recentRounds,
            markerPresent: Boolean(task.marker),
            scopeVerified: true
        });
    }

    function extractStateSnapshot(events) {
        const fullText = collectModelOutputText(events);
        if (!fullText) {
            log.net("collectModelOutputText returned empty string");
            return null;
        }
        const pattern = getSnapshotRegex();
        if (pattern) {
            const matched = matchByRegex(fullText, pattern);
            if (matched) {
                log.net("state_snapshot extracted via custom regex");
                return matched;
            }
            log.net("Custom snapshot regex did not match content");
        }
        log.net("No custom regex provided, returning raw model output as snapshot");
        return fullText.trim();
    }

    function collectModelOutputText(events) {
        const eventList = normalizeEvents(events);
        if (!eventList.length) {
            return "";
        }
        let buffer = "";
        for (const event of eventList) {
            const candidates = Array.isArray(event?.[0]) ? event[0] : null;
            if (!candidates) continue;
            for (const candidate of candidates) {
                if (!Array.isArray(candidate)) continue;
                const contentBlock = Array.isArray(candidate[0]) ? candidate[0] : null;
                if (!contentBlock) continue;
                const parts = Array.isArray(contentBlock[0]) ? contentBlock[0] : null;
                if (!parts) continue;
                for (const part of parts) {
                    if (!Array.isArray(part)) continue;
                    const text = part[1];
                    const isThought = Boolean(part[12]);
                    if (typeof text === "string" && !isThought) {
                        buffer += text;
                    }
                }
            }
        }
        log.net("collectModelOutputText aggregated", {
            eventCount: eventList.length,
            textLength: buffer.length
        });
        return buffer;
    }

    function normalizeEvents(payload) {
        if (!Array.isArray(payload)) {
            return [];
        }
        if (payload.length === 1 && Array.isArray(payload[0])) {
            const inner = payload[0];
            if (inner.every(item => Array.isArray(item))) {
                return inner;
            }
        }
        return payload;
    }

    function extractTurns(payload) {
        try {
            if (!Array.isArray(payload)) {
                log.net("Prompt history payload is not an array");
                return [];
            }
            const rawTurns = payload[1];
            if (!Array.isArray(rawTurns)) {
                log.net("Prompt history array missing turn entries");
                return [];
            }
            const turns = [];
            for (const entry of rawTurns) {
                if (!Array.isArray(entry) || entry.length < 2) continue;
                const role = entry[1];
                const text = extractTurnText(entry[0], role);
                if (typeof role === "string" && text) {
                    turns.push({
                        role,
                        text,
                        entry: deepClone(entry)
                    });
                }
            }
            log.net("Extracted", turns.length, "turns from prompt history");
            return turns;
        } catch (err) {
            log.net("Failed to extract turns", err);
            return [];
        }
    }

    function assertSupportedEntries(entries, turns) {
        const messages = entries.filter(entry => Array.isArray(entry) && typeof entry[8] === "string");
        if (messages.length !== turns.length ||
            turns.some(turn => turn.role !== "user" && turn.role !== "model")) {
            throw new Error("此会话包含尚未支持的工具、多模态或空内容消息，已中止压缩以避免丢失内容");
        }
    }

    async function getRebuildSourceTurns() {
        const currentPromptId = Branching.getCurrentPromptId();
        if (state.lastResolvedPromptThread?.length) {
            if (!currentPromptId || !state.lastResolvedPromptId || state.lastResolvedPromptId === currentPromptId) {
                const resolvedTurns = extractResolvedTurns(state.lastResolvedPromptThread);
                assertSupportedEntries(state.lastResolvedPromptThread, resolvedTurns);
                if (resolvedTurns.length) {
                    log.net("Rebuilding conversation from resolved prompt thread", {
                        promptId: state.lastResolvedPromptId,
                        turnCount: resolvedTurns.length,
                        updatedAt: state.lastResolvedPromptUpdatedAt
                    });
                    return resolvedTurns;
                }
            } else {
                log.net("Resolved prompt thread does not match current prompt, skipping", {
                    currentPromptId,
                    resolvedPromptId: state.lastResolvedPromptId
                });
            }
        }

        const fetchedCapture = await ensureResolvedPromptThread(currentPromptId);
        if (fetchedCapture?.entries?.length) {
            const fetchedTurns = extractResolvedTurns(fetchedCapture.entries);
            assertSupportedEntries(fetchedCapture.entries, fetchedTurns);
            if (fetchedTurns.length) {
                log.net("Rebuilding conversation from on-demand resolved prompt thread", {
                    promptId: fetchedCapture.promptId,
                    turnCount: fetchedTurns.length
                });
                return fetchedTurns;
            }
        }

        if (!state.lastPromptHistory) {
            return [];
        }

        log.net("Rebuilding conversation using stored GenerateContent history", {
            summary: describePromptHistory(state.lastPromptHistory)
        });
        const fallback = extractTurns(state.lastPromptHistory);
        if (fallback.some(turn => turn.role !== "user" && turn.role !== "model")) {
            throw new Error("GenerateContent 历史包含未支持的消息角色");
        }
        return fallback;
    }

    async function ensureResolvedPromptThread(promptId) {
        if (!promptId) {
            return null;
        }
        if (state.lastResolvedPromptThread?.length && (!state.lastResolvedPromptId || state.lastResolvedPromptId === promptId)) {
            return {
                promptId: state.lastResolvedPromptId || promptId,
                title: getResolvedPromptTitle(state.lastResolvedPromptRoot),
                root: state.lastResolvedPromptRoot ? deepClone(state.lastResolvedPromptRoot) : null,
                entries: state.lastResolvedPromptThread.map(entry => deepClone(entry))
            };
        }
        return fetchResolvedPromptThread(promptId);
    }

    async function fetchResolvedPromptThread(promptId) {
        const authHeader = await buildSapisidAuthHeader();
        if (!authHeader) {
            log.net("Unable to build SAPISIDHASH auth header for ResolveDriveResource fetch");
            return null;
        }
        const endpoint = `${Config.NETWORK.RPC_ORIGIN}${Config.TARGETS.RESOLVE}`;
        const apiKey = getGoogleApiKey();
        try {
            const response = await fetch(endpoint, {
                method: "POST",
                credentials: "include",
                headers: {
                    "content-type": "application/json+protobuf",
                    "x-goog-api-key": apiKey,
                    "x-goog-authuser": state.googleAuthUser || "0",
                    authorization: authHeader
                },
                body: JSON.stringify([promptId])
            });
            const bodyText = await response.text();
            if (!response.ok) {
                log.net("ResolveDriveResource fetch failed", {
                    promptId,
                    status: response.status,
                    bodyText
                });
                return null;
            }
            const capture = extractResolvedPromptThread(safeParseJSON(bodyText));
            if (!capture?.entries?.length) {
                log.net("ResolveDriveResource fetch returned no reusable thread", { promptId });
                return null;
            }
            rememberResolvedPromptCapture(capture, "Fetched resolved prompt thread on demand");
            return capture;
        } catch (err) {
            log.net("ResolveDriveResource fetch threw", err);
            return null;
        }
    }

    function getCookieValue(name) {
        const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
        const match = document.cookie.match(new RegExp(`(?:^|; )${escaped}=([^;]*)`));
        return match ? decodeURIComponent(match[1]) : "";
    }

    function getHeaderValue(headers, name) {
        if (!headers || typeof headers !== "object" || !name) {
            return "";
        }
        const normalizedName = String(name).toLowerCase();
        for (const [key, value] of Object.entries(headers)) {
            if (String(key).toLowerCase() === normalizedName && typeof value === "string") {
                return value;
            }
        }
        return "";
    }

    function rememberGoogleApiKey(headers, sourceUrl = "") {
        const candidate = getHeaderValue(headers, "x-goog-api-key").trim();
        if (!candidate) {
            return "";
        }
        if (candidate !== state.googleApiKey) {
            log.net("Captured Google API key from native request headers", {
                sourceUrl,
                length: candidate.length
            });
        }
        state.googleApiKey = candidate;
        const authUser = getHeaderValue(headers, "x-goog-authuser");
        if (/^\d+$/.test(authUser)) state.googleAuthUser = authUser;
        state.googleApiKeyUpdatedAt = Date.now();
        return candidate;
    }

    function getGoogleApiKey() {
        const apiKey = (state.googleApiKey || "").trim();
        if (!apiKey) {
            throw new Error("Google API key has not been captured yet; trigger one native AI Studio request first");
        }
        return apiKey;
    }

    async function buildSapisidAuthHeader() {
        const sapisid = getCookieValue("SAPISID") || getCookieValue("__Secure-3PAPISID") || getCookieValue("APISID");
        if (!sapisid || !globalThis.crypto?.subtle) {
            return null;
        }
        const timestamp = Math.floor(Date.now() / 1000);
        const origin = location.origin;
        const encoder = new TextEncoder();
        const source = `${timestamp} ${sapisid} ${origin}`;
        const digest = await globalThis.crypto.subtle.digest("SHA-1", encoder.encode(source));
        const hash = Array.from(new Uint8Array(digest))
            .map(byte => byte.toString(16).padStart(2, "0"))
            .join("");
        return `SAPISIDHASH ${timestamp}_${hash} SAPISID1PHASH ${timestamp}_${hash} SAPISID3PHASH ${timestamp}_${hash}`;
    }

    function extractResolvedTurns(entries) {
        if (!Array.isArray(entries)) {
            return [];
        }
        const turns = [];
        for (const entry of entries) {
            if (!Array.isArray(entry) || entry.length < 9) continue;
            const role = entry[8];
            const text = extractResolvedEntryText(entry);
            if (typeof role === "string" && text) {
                turns.push({
                    role,
                    text,
                    entry: deepClone(entry)
                });
            }
        }
        log.net("Extracted", turns.length, "turns from resolved prompt thread");
        return turns;
    }

    function extractResolvedEntryText(entry) {
        if (!Array.isArray(entry)) return "";
        if (typeof entry[0] === "string" && entry[0]) {
            return entry[0];
        }
        const parts = Array.isArray(entry[29]) ? entry[29] : null;
        if (!parts) {
            return "";
        }
        let buffer = "";
        for (const part of parts) {
            if (!Array.isArray(part)) continue;
            const chunk = part[1];
            if (typeof chunk === "string") {
                buffer += chunk;
            }
        }
        return buffer;
    }

    function rememberResolvedPromptCapture(capture, label = "Captured resolved prompt thread") {
        if (!capture?.entries?.length) {
            return;
        }
        state.lastResolvedPromptThread = capture.entries.map(entry => deepClone(entry));
        state.lastResolvedPromptRoot = Array.isArray(capture.root) ? deepClone(capture.root) : null;
        state.lastResolvedPromptId = capture.promptId;
        state.lastResolvedPromptUpdatedAt = Date.now();
        log.net(label, describeResolvedPromptCapture(capture));
    }

    function maybeCaptureResolvedPromptThread(url, bodyText, parsed = null) {
        if (!isTargetRequest(url, "RESOLVE") || typeof bodyText !== "string") {
            return;
        }
        const payload = parsed || safeParseJSON(bodyText);
        const capture = extractResolvedPromptThread(payload);
        if (!capture?.entries?.length) {
            return;
        }
        rememberResolvedPromptCapture(capture);
    }

    function collectPromptIds(value, matches = [], seen = new Set()) {
        if (value == null) {
            return matches;
        }
        if (typeof value === "string") {
            const match = value.match(/(?:^|\b)prompts\/([^/?#\s"']+)/);
            if (match && !matches.includes(match[1])) {
                matches.push(match[1]);
            }
            return matches;
        }
        if (typeof value !== "object") {
            return matches;
        }
        if (seen.has(value)) {
            return matches;
        }
        seen.add(value);
        if (Array.isArray(value)) {
            for (const item of value) {
                collectPromptIds(item, matches, seen);
            }
            return matches;
        }
        for (const nested of Object.values(value)) {
            collectPromptIds(nested, matches, seen);
        }
        return matches;
    }

    function extractResolvedPromptThread(payload) {
        if (!Array.isArray(payload) || !Array.isArray(payload[0])) {
            return null;
        }
        const root = payload[0];
        if (!Array.isArray(root) || root.length < 14) {
            return null;
        }
        const threads = Array.isArray(root[13]) ? root[13] : null;
        const primaryThread = Array.isArray(threads?.[0]) ? threads[0] : null;
        if (!primaryThread?.length) {
            return null;
        }
        return {
            promptId: extractMutationPromptId(root),
            title: getResolvedPromptTitle(root),
            root: deepClone(root),
            entries: primaryThread.filter(Array.isArray).map(entry => deepClone(entry))
        };
    }

    function describeResolvedPromptCapture(capture) {
        if (!capture) {
            return { valid: false };
        }
        return {
            valid: true,
            promptId: capture.promptId,
            title: capture.title || "",
            turnCount: capture.entries?.length || 0,
            firstRole: capture.entries?.[0]?.[8]
        };
    }


    function getResolvedPromptTitle(root) {
        const candidate = Array.isArray(root?.[4]) ? root[4][0] : null;
        if (typeof candidate === "string" && candidate.trim()) {
            return candidate.trim();
        }
        const heading = document.querySelector("main h1")?.textContent || document.querySelector("h1")?.textContent || "";
        return heading.trim();
    }

    function describePromptHistory(payload) {
        if (!Array.isArray(payload)) {
            return { valid: false, type: typeof payload };
        }
        const rawTurns = Array.isArray(payload[1]) ? payload[1] : null;
        if (!rawTurns) {
            return { valid: false, reason: "missing turns array" };
        }
        const firstTurn = rawTurns[0];
        return {
            valid: true,
            turnCount: rawTurns.length,
            firstRole: firstTurn?.[1],
            firstChunkType: Array.isArray(firstTurn?.[0]) ? "chunks" : typeof firstTurn?.[0]
        };
    }

    function stripCompressionArtifacts(turns) {
        if (!turns.length) return turns;
        const sanitized = turns.slice();
        let removed = 0;
        let removedSnapshotTurn = false;

        while (sanitized.length) {
            const lastTurn = sanitized[sanitized.length - 1];
            if (isCompressionPromptTurn(lastTurn)) {
                sanitized.pop();
                removed += 1;
                removedSnapshotTurn = false;
                continue;
            }
            if (isCompressionSnapshotTurn(lastTurn)) {
                sanitized.pop();
                removed += 1;
                removedSnapshotTurn = true;
                continue;
            }
            if (removedSnapshotTurn && isThoughtOnlyTurn(lastTurn)) {
                sanitized.pop();
                removed += 1;
                continue;
            }
            break;
        }

        if (removed > 0) {
            log.net("Removed compression artifact turns from tail", {
                removed,
                remaining: sanitized.length
            });
        }
        return sanitized;
    }

    function isCompressionPromptTurn(turn) {
        const snippet = state.activeCompressionSnippet || deriveSnippet(getCompressPrompt());
        return Boolean(
            turn?.role === "user" &&
            typeof turn.text === "string" &&
            snippet &&
            turn.text.includes(snippet)
        );
    }

    function isCompressionSnapshotTurn(turn) {
        if (turn?.role !== "model" || typeof turn.text !== "string" || !turn.text) {
            return false;
        }
        if (/<state_snapshot>[\s\S]*<\/state_snapshot>/i.test(turn.text)) {
            return true;
        }
        const pattern = getSnapshotRegex();
        if (pattern && matchByRegex(turn.text, pattern)) {
            return true;
        }
        return /<scratchpad>/i.test(turn.text) && /state[_ -]?snapshot/i.test(turn.text);
    }

    function isThoughtOnlyTurn(turn) {
        return Boolean(
            turn?.role === "model" &&
            Array.isArray(turn.entry) &&
            turn.entry.length >= 33 &&
            turn.entry[19] === 1
        );
    }

    function extractTurnText(rawContent, role) {
        if (!rawContent) return "";
        if (typeof rawContent === "string") return rawContent;
        if (!Array.isArray(rawContent)) return "";

        let buffer = "";
        const shouldSkipFirstBlock = role === "model";
        let skipThoughtChunk = shouldSkipFirstBlock;
        let skippedChunk = "";
        for (const block of rawContent) {
            if (!Array.isArray(block)) continue;
            const isThought = Boolean(block[12]);
            if (isThought) continue;
            const chunk = block[1];
            if (typeof chunk === "string") {
                if (skipThoughtChunk) {
                    skipThoughtChunk = false;
                    skippedChunk = chunk;
                    continue;
                }
                buffer += chunk;
            }
        }
        if (!buffer && skippedChunk) {
            return skippedChunk;
        }
        return buffer;
    }

    function createTurn(role, text) {
        return { role, text };
    }

    // ---------------------------
    // Branching controls
    // ---------------------------

    // Kept as a stable prompt locator. Compaction never creates a new prompt.
    const Branching = Object.freeze({
        getCurrentPromptId() {
            const match = (location.pathname || "").match(/\/prompts\/([^/?#]+)/);
            return match ? match[1] : null;
        }
    });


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
            if (type === "model" && pairedArchiveIds(liveTurns).has(id)) {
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
                (type === "model" && pairedArchiveIds(currentTurns).has(id)) ||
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
                [turnKey(turn), { turn: turn[scanned] ? turn.node : turn, index, role: normalizeType(turn) }]));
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

    const UI = {
        init() {
            UI.injectButton();

            window.addEventListener("DOMContentLoaded", () => {
                log.ui("DOMContentLoaded");
                UI.injectButton();
            });

            window.addEventListener("load", () => {
                log.ui("window load event");
                UI.injectButton();
            });

            const observer = new MutationObserver(() => {
                UI.injectButton();
            });

            function startObserver() {
                let attached = false;
                for (const doc of UI.getCandidateDocuments()) {
                    if (doc.body) {
                        observer.observe(doc.body, { childList: true, subtree: true });
                        attached = true;
                    }
                }
                if (attached) {
                    log.ui("MutationObserver for button injection started");
                } else {
                    log.ui("Document body not ready for observer");
                }
            }

            if (document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", startObserver, { once: true });
            } else {
                startObserver();
            }

            setInterval(() => UI.injectButton(), 2000);
        },

        injectButton() {
            if (!window.location.href.includes(Config.UI.TARGET_PATH)) return;
            for (const doc of UI.getCandidateDocuments()) {
                if (doc.getElementById(Config.UI.BUTTON_ID)) return;
                const toolbar = UI.findToolbar(doc);
                if (!toolbar) continue;
                UI.toolbarMissingLogged = false;
                const button = UI.createButton(doc);
                const moreButton = toolbar.querySelector(
                    'button[iconname="more_vert"], button[aria-label="View more actions"], button[aria-label="More actions"], button[aria-label="More options"]'
                );
                let referenceNode = null;
                if (moreButton) {
                    if (moreButton.parentElement === toolbar) {
                        referenceNode = moreButton;
                    } else if (moreButton.parentElement && moreButton.parentElement.parentElement === toolbar) {
                        referenceNode = moreButton.parentElement;
                    }
                }
                if (referenceNode) {
                    toolbar.insertBefore(button, referenceNode);
                    log.ui("Compressor button inserted before menu button");
                } else {
                    toolbar.appendChild(button);
                    log.ui("Compressor button appended to toolbar");
                }
                return;
            }
            if (!UI.toolbarMissingLogged) {
                log.ui("Toolbar not found yet; waiting for AI Studio to load");
                UI.toolbarMissingLogged = true;
            }
        },
        findToolbar(doc) {
            const selectors = Array.isArray(Config.UI.TOOLBAR_SELECTORS)
                ? Config.UI.TOOLBAR_SELECTORS
                : [Config.UI.TOOLBAR_SELECTORS || Config.UI.TOOLBAR_SELECTOR].filter(Boolean);
            for (const selector of selectors) {
                const nodes = Array.from(doc.querySelectorAll(selector));
                for (const node of nodes) {
                    if (UI.isToolbarCandidate(node)) return node;
                }
            }
            return null;
        },
        isToolbarCandidate(node) {
            if (!node || typeof node.querySelector !== "function") return false;
            const hasMenuButton = node.querySelector(
                'button[iconname="more_vert"], button[aria-label="View more actions"], button[aria-label="More actions"], button[aria-label="More options"]'
            );
            if (hasMenuButton) return true;
            const hasRunSettings = node.querySelector('button[aria-label="Toggle run settings panel"]');
            if (hasRunSettings) return true;
            const hasNewChat = node.querySelector('button[aria-label="New chat"]');
            if (hasNewChat) return true;
            return false;
        },

        createButton(doc = document) {
            UI.ensureStyles(doc);
            const button = doc.createElement("button");
            button.id = Config.UI.BUTTON_ID;
            button.title = "Compress Chat History";
            button.setAttribute("ms-button", "");
            button.setAttribute("variant", "icon-borderless");
            button.setAttribute("mattooltip", "Compress Chat History");
            button.setAttribute("mattooltipposition", "below");
            button.setAttribute("iconname", "summarize");
            button.className = "mat-mdc-tooltip-trigger ms-button-borderless ms-button-icon";
            button.setAttribute("aria-label", "Compress Chat History");
            button.setAttribute("aria-disabled", "false");
            button.type = "button";
            button.addEventListener("click", Compression.run);

            const iconSpan = doc.createElement("span");
            iconSpan.className = "material-symbols-outlined notranslate ms-button-icon-symbol compressor-icon";
            iconSpan.setAttribute("aria-hidden", "true");
            iconSpan.textContent = "docs";
            button.appendChild(iconSpan);

            const spinnerSpan = doc.createElement("span");
            spinnerSpan.className = "compressor-spinner";
            spinnerSpan.setAttribute("aria-hidden", "true");
            button.appendChild(spinnerSpan);

            return button;
        },

        ensureStyles(doc) {
            const styleId = `${Config.UI.BUTTON_ID}-style`;
            if (doc.getElementById(styleId)) return;
            const style = doc.createElement("style");
            style.id = styleId;
            style.textContent = `@keyframes aistudio-compressor-spin {
    0% { transform: rotate(0deg); }
    100% { transform: rotate(360deg); }
}
#${Config.UI.BUTTON_ID} {
    position: relative;
    width: 36px !important;
    min-width: 36px !important;
    height: 36px !important;
    padding: 6px !important;
    border-radius: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    border: none;
    background: transparent;
}
#${Config.UI.BUTTON_ID} .compressor-spinner {
    box-sizing: border-box;
    width: 20px;
    height: 20px;
    border: 2px solid rgba(0, 0, 0, 0.2);
    border-top-color: currentColor;
    border-radius: 50%;
    animation: aistudio-compressor-spin 0.8s linear infinite;
    display: none;
}
#${Config.UI.BUTTON_ID}.compressor-loading .compressor-spinner {
    display: inline-flex;
    align-items: center;
    justify-content: center;
}
#${Config.UI.BUTTON_ID}.compressor-loading .compressor-icon {
    display: none;
}`;
            const target = doc.head || doc.documentElement || doc.body;
            if (target) {
                target.appendChild(style);
            }
        },

        findInput() {
            const docs = UI.getCandidateDocuments();
            for (const doc of docs) {
                const composer = ComposerTools.findInput(doc);
                if (composer) return composer;
                // Never write a summary into an arbitrary textarea or an
                // invisible transport field when the composer is ambiguous.
                if (doc.querySelector("ms-prompt-box, .prompt-box-container, ms-prompt-input-wrapper")) continue;
                for (const selector of Config.UI.INPUT_SELECTORS) {
                    const el = doc.querySelector(selector);
                    if (el && !el.closest("ms-chat-turn, ms-system-instructions, [aria-hidden=true]") &&
                        el.getClientRects().length) {
                        log.ui("Input box found via selector", selector);
                        return el;
                    }
                }
            }
            return null;
        },

        findSendButton() {
            const docs = UI.getCandidateDocuments();
            for (const doc of docs) {
                for (const selector of Config.UI.SEND_BUTTON_SELECTORS) {
                    const btn = doc.querySelector(selector);
                    if (btn) {
                        log.ui("Send button found via selector", selector);
                        return btn;
                    }
                }
            }
            return null;
        },

        getCandidateDocuments() {
            const docs = [document];
            const frameDoc = document.querySelector('iframe[src*="bscframe"]')?.contentDocument;
            if (frameDoc && frameDoc !== document) {
                docs.push(frameDoc);
            }
            return docs;
        },

        setButtonLoading(isLoading) {
            const button = UI.findButton();
            if (!button) return;
            if (isLoading) {
                button.classList.add("compressor-loading");
                button.setAttribute("disabled", "true");
                button.setAttribute("aria-disabled", "true");
            } else {
                button.classList.remove("compressor-loading");
                button.removeAttribute("disabled");
                button.removeAttribute("aria-disabled");
            }
        },

        findButton() {
            for (const doc of UI.getCandidateDocuments()) {
                const btn = doc.getElementById(Config.UI.BUTTON_ID);
                if (btn) return btn;
            }
            return null;
        }
    };

    // ---------------------------
    // Prompt thread builders
    // ---------------------------

    // CSS-only performance workaround inspired by xgloom/fix-aistudio-lag.
    // No removal, rewriting, or hiding of chat history. Toggle is reversible.
    const PerformanceTuning = (() => {
        const KEY = "sujiu:aistudio:reduce-visual-effects:v1";
        const STYLE_ID = "sujiu-aistudio-performance-style";
        const CSS = [
            "*, *::before, *::after {",
            "  backdrop-filter: none !important;",
            "  -webkit-backdrop-filter: none !important;",
            "  scroll-behavior: auto !important;",
            "}"
        ].join("\n");
        let enabled = true;
        try { enabled = localStorage.getItem(KEY) !== "false"; }
        catch {}

        function apply(doc = document) {
            const existing = doc.getElementById?.(STYLE_ID);
            if (!enabled) {
                existing?.remove();
                return false;
            }
            if (existing) return true;
            if (!doc.head) return false;
            const style = doc.createElement("style");
            style.id = STYLE_ID;
            style.textContent = CSS; // Trusted Types safe.
            doc.head.appendChild(style);
            return true;
        }

        function init() {
            apply();
            if (!document.head && document.readyState === "loading") {
                document.addEventListener("DOMContentLoaded", () => apply(), { once: true });
            }
        }

        function setEnabled(value) {
            enabled = Boolean(value);
            try { localStorage.setItem(KEY, String(enabled)); }
            catch {}
            apply();
            return enabled;
        }

        return Object.freeze({ init, apply, setEnabled, get enabled() { return enabled; } });
    })();

    // Passive observation only. Never replay or synthesize UpdatePrompt:
    // its internal schema changes and an invalid write can corrupt chat data.
    const SaveMonitor = (() => {
        let attempts = 0;
        let successes = 0;
        let last = null;
        function record(status, url = "") {
            if (!isTargetRequest(url, "UPDATE")) return;
            attempts++;
            const ok = Number(status) >= 200 && Number(status) < 300;
            if (ok) successes++;
            last = { ok, status: Number(status) || 0, time: new Date().toISOString() };
            const runtime = window.__SUJIU_AISTUDIO_RUNTIME__;
            if (runtime) runtime.save = { attempts, successes, ...last };
            log.net("Observed native Google UpdatePrompt result", {
                status: last.status, ok: last.ok
            });
        }
        // This does not create any write request. It observes the same
        // native UpdatePrompt completions that already followed message
        // deletion in v0.3.1 and earlier.
        async function waitForNativeSave(sinceAttempts, afterTime = 0, quietMs = 900, maxWaitMs = 10000) {
            const start = Date.now();
            let observed = false;
            let lastSeen = start;
            let lastAttempt = sinceAttempts;
            while (Date.now() - start < maxWaitMs) {
                if (attempts > lastAttempt) {
                    observed = true;
                    lastAttempt = attempts;
                    lastSeen = Date.now();
                }
                // The final deletion must have caused (or preceded) an
                // observed save completion; earlier saves in the batch alone
                // cannot establish that the last mutation was submitted.
                if (observed && Date.parse(last?.time || "") < afterTime) {
                    observed = false;
                }
                if (observed && Date.now() - lastSeen >= quietMs) {
                    return { observed: true, ok: Boolean(last?.ok),
                        status: last?.status || 0, attempts: attempts - sinceAttempts };
                }
                await new Promise(resolve => setTimeout(resolve, 100));
            }
            observed = observed && Date.parse(last?.time || "") >= afterTime;
            return { observed, ok: observed && Boolean(last?.ok),
                status: observed ? last?.status || 0 : 0,
                attempts: Math.max(0, attempts - sinceAttempts) };
        }
        return Object.freeze({
            record,
            waitForNativeSave,
            get latest() { return last; },
            get attempts() { return attempts; }
        });
    })();

    function extractMutationPromptId(root) {
        const resourceName = typeof root?.[0] === "string" ? root[0] : "";
        const match = resourceName.match(/prompts\/([^/?#]+)/);
        return match ? match[1] : null;
    }

    function deepClone(value) {
        return value == null ? value : JSON.parse(JSON.stringify(value));
    }

    function safeParseJSON(text) {
        if (typeof text !== "string") return null;
        try {
            return JSON.parse(text);
        } catch {
            return null;
        }
    }

    function buildSnippetVariants(snippet) {
        if (typeof snippet !== "string" || !snippet) {
            return [];
        }
        const variants = [snippet];
        const escaped = escapeForJSON(snippet);
        if (escaped && escaped !== snippet) {
            variants.push(escaped);
        }
        return variants;
    }

    function escapeForJSON(text) {
        try {
            const encoded = JSON.stringify(text);
            return typeof encoded === "string" ? encoded.slice(1, -1) : text;
        } catch {
            return text;
        }
    }

    function matchByRegex(text, pattern) {
        if (!pattern) return null;
        try {
            const regex = new RegExp(pattern, "s");
            const result = text.match(regex);
            return result ? result[0] : null;
        } catch (err) {
            log.net("Invalid snapshot regex", err);
            return null;
        }
    }

// The native textarea stays in charge of composing, attachments and sending.
const ComposerTools = (() => {
    const KEY = "sujiu:aistudio:snippets:v1";
    const SEARCH = "【本轮要求联网检索】请先调用 Google 搜索核实本轮涉及的事实，再根据搜索结果回答。" +
        "只检索必要的公开关键词，不要把聊天原文发给搜索引擎。若无法搜索，请明确说明，不能假称已核实。";
    const PREFIX = SEARCH + "\n\n";
    const selector = 'ms-prompt-box textarea[formcontrolname="promptText"], ' +
        '.prompt-box-container textarea[formcontrolname="promptText"], ' +
        'ms-prompt-box textarea[aria-label="Enter a prompt"], ms-prompt-box ms-autosize-textarea textarea, ' +
        'ms-prompt-box textarea[aria-label^="Start typing a prompt"], ms-prompt-input-wrapper textarea';
    const composing = new WeakSet();
    let mounted = null;
    let watch = null;

    function findInput(doc) {
        const inputs = [...doc.querySelectorAll(selector)].filter(input =>
            !input.closest('ms-chat-turn, ms-system-instructions, [hidden], [aria-hidden="true"]') &&
            input.getClientRects().length > 0);
        return inputs.length === 1 ? inputs[0] : null;
    }

    function load() {
        const list = JSON.parse(localStorage.getItem(KEY) || "[]");
        if (!Array.isArray(list) || !list.every(v => v && typeof v.name === "string" &&
            typeof v.text === "string")) throw new Error("提示词库格式有误，未覆盖原数据");
        return list;
    }

    function save(list) {
        localStorage.setItem(KEY, JSON.stringify(list));
    }

    function insert(input, text, search = false) {
        const doc = input.ownerDocument;
        if (!input.isConnected || findInput(doc) !== input || input.disabled || input.readOnly ||
            state.compressionInProgress || state.branchInProgress || composing.has(input)) {
            throw new Error("输入框暂不可用，请先完成输入或等待当前操作结束");
        }
        const before = input.value;
        const start = input.selectionStart ?? before.length;
        const end = input.selectionEnd ?? start;
        const remove = search && before.startsWith(PREFIX);
        if (search && !remove && before.includes(SEARCH)) throw new Error("草稿里已有搜索要求");
        // Never overwrite a selection. Insert after it. A search prefix can
        // only be removed verbatim, so hand-edited drafts remain intact.
        const value = search ? (remove ? "" : PREFIX) : text.replace(/\r\n?/g, "\n");
        const at = search ? 0 : end;
        const until = remove ? PREFIX.length : at;
        const next = before.slice(0, at) + value + before.slice(until);
        if (input.maxLength >= 0 && next.length > input.maxLength) throw new Error("超过输入框长度限制");
        input.focus({ preventScroll: true });
        if (input.value !== before || !input.isConnected) throw new Error("输入框已变化，请重新操作");
        input.setRangeText(value, at, until, "end");
        if (search) {
            const offset = remove ? -PREFIX.length : PREFIX.length;
            input.setSelectionRange(Math.max(0, start + offset), Math.max(0, end + offset));
        }
        input.dispatchEvent(new doc.defaultView.InputEvent("input", {
            bubbles: true, composed: true, inputType: remove ? "deleteContentBackward" : "insertText",
            data: remove ? null : value
        }));
        return !remove;
    }

    const userTurn = t => t.classList.contains("user-turn") ||
        t.querySelector('.chat-turn-container.user, [data-turn-role="user" i], .user-chunk');

    // Scope evidence to the last exchange. An earlier search, a link in
    // Markdown, or the model saying it searched is not tool evidence.
    function searchStatus(doc, previousUser) {
        const turns = [...doc.querySelectorAll("ms-chat-turn")];
        const i = turns.findLastIndex(userTurn);
        if (i < 0 || turns[i] === previousUser ||
            (previousUser?.id && turns[i].id === previousUser.id) ||
            !turns[i].textContent.includes(SEARCH)) return "";
        let answer = false, sources = false;
        for (const turn of turns.slice(i + 1)) {
            if (turn.querySelector("ms-search-entry-point, .search-entry-point, ms-search-grounding")) {
                return "已检测到搜索记录";
            }
            for (const step of turn.querySelectorAll("ms-agent-activity-steps .step-item")) {
                const icon = step.querySelector(".step-icon")?.textContent.trim();
                if (["search", "travel_explore"].includes(icon) &&
                    step.querySelector(".step-status-completed")) return "已检测到搜索步骤";
            }
            if (turn.querySelector("ms-grounding-sources a")) sources = true;
            if ([...turn.querySelectorAll("ms-text-chunk, ms-code-block, .markdown-content, ms-cmark-node")]
                .some(el => !el.closest("ms-agent-activity-steps, ms-thought-chunk, .thought-panel"))) answer = true;
        }
        const run = doc.querySelector("ms-run-button button");
        if (run && isStopControl(run)) return "生成中，等待搜索记录";
        if (sources) return "检测到来源，未确认搜索调用";
        return answer ? "本轮未检测到搜索记录" : "暂未检测到本轮回复";
    }

    function mount(input) {
        const doc = input.ownerDocument;
        const container = input.closest(".prompt-box-container, ms-prompt-box, ms-prompt-input-wrapper");
        if (!container) return;
        const make = (tag, label, cls) => {
            const node = doc.createElement(tag);
            if (label) node.textContent = label;
            if (cls) node.className = cls;
            return node;
        };
        const button = (label, click, cls) => {
            const b = make("button", label, cls);
            b.type = "button";
            b.addEventListener("click", click);
            return b;
        };
        const host = make("div");
        host.id = "sujiu-composer-tools";
        host.style.cssText = "display:block;width:100%;min-width:0;flex:none;grid-column:1/-1";
        const root = host.attachShadow({mode:"open"});
        const css = make("style");
        css.textContent = [
            ":host{font:13px/1.45 system-ui,sans-serif;color:inherit}*{box-sizing:border-box}",
            "button,input,textarea{font:inherit;color:inherit}button{border:1px solid color-mix(in srgb,currentColor 22%,transparent);border-radius:20px;background:transparent;padding:5px 11px;cursor:pointer;white-space:nowrap;max-width:13em;text-overflow:ellipsis;overflow:hidden;flex:none}",
            "button:hover{background:#8298a329}button:focus-visible{outline:2px solid #14b8a6;outline-offset:1px}",
            "button[aria-pressed=true],.accent{background:#126b62;color:white;border-color:transparent}",
            ".bar,.actions,.row{display:flex;align-items:center;gap:6px}.bar{overflow-x:auto;padding:5px 4px;scrollbar-width:thin}",
            ".quick{display:contents}.notice{display:block;font-size:12px;padding:0 6px 4px;overflow-wrap:anywhere}.notice:empty,[hidden]{display:none!important}",
            "dialog{width:min(460px,94vw);max-height:80dvh;padding:18px;background:#19232b;color:#ecf3f5;border:1px solid #475561;border-radius:16px;box-shadow:0 12px 44px #0005;overflow:auto}",
            "dialog::backdrop{background:#070f1966}h2{font-size:16px;margin:0 auto 0 0}p{font-size:12px;color:#adc1c4;margin:8px 0 12px}",
            ".row{padding:6px 0;border-bottom:1px solid #93a7bd33}.row button:first-child{text-align:left;flex:1;max-width:none;border:0;border-radius:6px}",
            "input,textarea{display:block;width:100%;border:1px solid #64748b99;background:#101921;border-radius:8px;padding:9px;margin:9px 0}textarea{resize:vertical;min-height:110px}",
            ".actions{flex-wrap:wrap}dialog .notice{color:#99f6e4;margin-top:6px}button.danger{color:#fda4af;margin-left:auto}",
            "@media(max-width:640px){button{min-height:36px}input,textarea{font-size:16px}}"
        ].join("\n");
        const bar = make("div", "", "bar");
        const quick = make("div", "", "quick");
        const notice = make("span", "", "notice");
        notice.setAttribute("role","status");
        const dialog = make("dialog");
        dialog.setAttribute("aria-label","常用提示词");
        const feedback = make("div", "", "notice");
        feedback.setAttribute("role","status");
        let editing = -1, saved = [], path = location.pathname;
        function tell(message) {
            (dialog.open ? feedback : notice).textContent = message;
        }
        function syncSearch() {
            const active = input.value.startsWith(PREFIX);
            if (search.getAttribute("aria-pressed") === String(active)) return;
            search.setAttribute("aria-pressed", String(active));
            search.textContent = active ? "撤掉搜索要求" : "要求搜索";
        }
        function use(text, isSearch = false) {
            if (location.pathname !== path) return tell("会话已切换，请重新选择");
            try {
                if (dialog.open) dialog.close();
                const added = insert(input, text, isSearch);
                if (isSearch) {
                    watch = added ? {
                        path,
                        previous: [...doc.querySelectorAll("ms-chat-turn")].findLast(userTurn),
                        idleChecks: 0
                    } : null;
                    tell(added ? "已加入本轮草稿。请先在 Tools 中开启 Google Search，发送后检查搜索记录。" : "");
                } else tell("");
            } catch (error) { tell(error.message); }
        }
        const search = button("要求搜索", () => use("",true));
        search.title = "本轮要求先搜索再回答，不自动发送或重试";
        const list = make("div");
        const name = make("input");
        name.placeholder = "名称，例如「核对原著」";
        name.setAttribute("aria-label", "提示词名称");
        name.maxLength = 40;
        const body = make("textarea");
        body.placeholder = "输入要插入草稿的文字";
        body.setAttribute("aria-label", "提示词内容");
        body.rows = 5;
        function edit(i) {
            editing = i;
            name.value = saved[i]?.name || "";
            body.value = saved[i]?.text || "";
            remove.hidden = i < 0;
            submit.textContent = i < 0 ? "保存" : "保存修改";
            feedback.textContent = "";
        }
        function render() {
            saved = load();
            list.replaceChildren();
            quick.replaceChildren();
            saved.forEach((item,i) => {
                const shortcut = () => {
                    const b = button(item.name, () => use(item.text));
                    b.title = "插入「" + item.name + "」";
                    return b;
                };
                if (i < 3) quick.append(shortcut());
                const row = make("div", "", "row");
                row.append(shortcut(), button("编辑", () => {edit(i); name.focus();}));
                list.append(row);
            });
        }
        function commit(items) {
            try {
                if (JSON.stringify(load()) !== JSON.stringify(saved)) {
                    return tell("另一标签页改过提示词，请先复制编辑内容，再重新打开");
                }
                save(items);
                render();
                edit(-1);
                tell("已保存到当前浏览器");
            } catch { tell("无法保存，请检查浏览器的站点存储权限和空间"); }
        }
        const submit = button("保存", () => {
            const item = {name:name.value.trim(),text:body.value};
            if (!item.name || !item.text.trim()) return tell("请填写名称和提示词");
            if (saved.some((v,i) => i !== editing && v.name === item.name)) return tell("这个名称已存在");
            const items = saved.slice();
            if (editing < 0) items.unshift(item);
            else items[editing] = item;
            commit(items);
        }, "accent");
        const remove = button("删除", () => {
            if (editing >= 0 && confirm("删除提示词「" + saved[editing].name + "」？")) {
                commit(saved.filter((_,i) => i !== editing));
            }
        }, "danger");
        const heading = make("div","","actions");
        heading.append(make("h2","常用提示词"),button("关闭",()=>dialog.close()));
        const actions = make("div","","actions");
        actions.append(submit,button("插入草稿",()=>body.value.trim() ? use(body.value) : tell("请先输入提示词")),
            button("新建",()=>{edit(-1);name.focus();}),remove);
        dialog.append(heading,make("p","点名称插入，前三条固定显示在输入框上方。仅保存在本浏览器的 AI Studio 站点。"),
            list,name,body,actions,feedback);
        for (const event of ["keydown","keyup","keypress","input","change","paste","click"]) {
            dialog.addEventListener(event,e=>e.stopPropagation());
        }
        const open = button("提示词",()=>{
            try { render(); edit(-1); dialog.showModal(); }
            catch { tell("无法打开提示词库，请检查浏览器存储权限"); }
        });
        bar.addEventListener("mousedown",e=>e.preventDefault());
        for (const event of ["keydown","keyup","keypress","click"]) {
            bar.addEventListener(event,e=>e.stopPropagation());
        }
        bar.append(search,open,quick);
        root.append(css,bar,notice,dialog);
        const row = container.querySelector(".textarea-row");
        container.insertBefore(host, row?.parentNode === container ? row : container.firstChild);
        const onInput = () => {
            syncSearch();
            if (input.value && (!watch || !input.value.includes(SEARCH))) {
                watch = null;
                if (notice.textContent) notice.textContent = "";
            }
        };
        input.addEventListener("input",onInput);
        syncSearch();
        try {render();} catch {tell("常用提示词暂时无法读取");}
        return {
            host,input,
            refresh() {
                if (location.pathname !== path) {
                    if (!path.endsWith("/new_chat")) watch = null;
                    path = location.pathname;
                    if (dialog.open) dialog.close();
                    notice.textContent = "";
                }
                syncSearch();
                if (!watch || input.value || dialog.open) return;
                if (watch.path !== path) {
                    if (!watch.path.endsWith("/new_chat")) { watch = null; return; }
                    watch.path = path;
                }
                const status = searchStatus(doc,watch.previous);
                if (status !== notice.textContent) notice.textContent = status;
                // Stop traversing long histories after the result settles.
                // Never invoke a generation control to fill in missing evidence.
                if (status.startsWith("生成中")) watch.idleChecks = 0;
                else if (status.startsWith("已检测") || ++watch.idleChecks >= 30) watch = null;
            },
            unmount() {
                input.removeEventListener("input",onInput);
                host.remove();
            }
        };
    }

    function refresh() {
        if (!document.body || document.hidden) return;
        const inChat = /\/prompts\//.test(location.pathname);
        if (!inChat) watch = null;
        const input = inChat ? findInput(document) : null;
        if (mounted && (mounted.input !== input || !mounted.host.isConnected)) {
            mounted.unmount();
            mounted = null;
        }
        if (input && !mounted) mounted = mount(input);
        mounted?.refresh();
    }

    function init() {
        document.addEventListener("compositionstart", e => composing.add(e.target), true);
        document.addEventListener("compositionend", e => composing.delete(e.target), true);
        // Long transcripts stream many mutations per token. Reconcile only
        // the composer on a bounded cadence, including SPA navigation.
        setInterval(refresh, 1000);
        if (document.readyState === "loading") document.addEventListener("DOMContentLoaded",refresh,{once:true});
        else refresh();
    }
    return Object.freeze({init, findInput, insert, searchStatus, SEARCH});
})();

const PromptPanel = (() => {
    let root = null;
    let panel = null;
    function render() {
      if (!root) return;
      root.querySelector('[data-role="keep"]').value = String(userSettings.keepRounds || 8);
      root.querySelector('[data-role="reduce-visual-effects"]').checked = PerformanceTuning.enabled;
      root.querySelector('[data-role="summary-prompt"]').value = getCompressPrompt();
    }
    function showCompactionReview(plan) {
      const container = root?.getElementById("inplace-review");
      if (!container) return;
      container.hidden = !plan;
      if (plan) {
        root.querySelector('[data-role="snapshot-preview"]').value = plan.snapshot;
        const warning = plan.legacy
          ? "这是旧版摘要，可能把过去剧情写成当前状态；建议重新生成后再清理。"
          : "请确认已结束事件、最新剧情时间线和摘要内容。";
        status("已读取摘要：" + plan.totalRounds + " 轮中，拟删除旧 " +
          plan.olderRounds + " 轮、保留最近 " + plan.recentRounds + " 轮。" + warning);
      }
    }
    function status(message) {
      const el = root?.querySelector('[data-role="status"]');
      if (el) el.textContent = String(message);
    }
    function scanProgress(message) {
      const button = root?.querySelector('[data-action="stop-scan"]');
      if (!button) return;
      button.hidden = !message;
      button.textContent = message ? message + " · 停止扫描" : "";
    }
    function mount() {
      if (document.getElementById("sujiu-aistudio-host")) return;
      // At document-start the body may not exist yet; wait for it rather
      // than trying to attach a fixed overlay to an incomplete DOM.
      if (!document.body) {
        if (document.readyState === "loading") {
          document.addEventListener("DOMContentLoaded", mount, { once: true });
        }
        if (!mount.retryScheduled) {
          mount.retryScheduled = true;
          const retry = setInterval(() => {
            if (!document.body) return;
            clearInterval(retry);
            mount.retryScheduled = false;
            mount();
          }, 250);
        }
        return;
      }
      const host = document.createElement("div");
      host.id = "sujiu-aistudio-host";
      host.style.cssText = "position:fixed;right:18px;bottom:18px;z-index:2147483000";
      const shadow = host.attachShadow({ mode: "open" });
      // AI Studio enforces Trusted Types; construct the panel with DOM APIs.
      // Do not assign strings to innerHTML / insertAdjacentHTML / document.write.
      const make = (tag, attributes = {}, children = []) => {
        const element = document.createElement(tag);
        for (const [name, value] of Object.entries(attributes)) {
          if (name === "text") element.textContent = String(value);
          else if (name === "className") element.className = String(value);
          else if (name === "hidden") element.hidden = Boolean(value);
          else element.setAttribute(name, String(value));
        }
        element.append(...children);
        return element;
      };
      const style = make("style", { text: "\n          *{box-sizing:border-box} button,input,select,textarea{font:inherit}\n          button{cursor:pointer;border:1px solid #64748b66;border-radius:8px;padding:6px 8px;background:#ffffff12;color:inherit}\n          button:hover{background:#94a3b833}button:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible{outline:2px solid #0d9488}\n          #toggle{position:relative;z-index:3;background:#156f67;color:white;border:0;box-shadow:0 3px 16px #0005}\n          #pane{position:fixed;z-index:1;width:min(405px,calc(100vw - 24px));max-height:min(72dvh,650px,calc(100dvh - 64px));overflow:auto;color:#f1f5f9;background:#1b2029;border:1px solid #64748b55;border-radius:14px;padding:15px;box-shadow:0 6px 40px #0008;font:13px/1.5 system-ui,sans-serif}\n          #pane[hidden]{display:none}.panel-header{position:sticky;top:-15px;z-index:5;display:flex;align-items:center;justify-content:space-between;gap:12px;background:#1b2029;border-bottom:1px solid #64748b55;padding:9px 0;margin:-9px 0 10px}.panel-header button{min-width:56px;min-height:40px;flex-shrink:0;background:#374151;border:1px solid #94a3b888}h2{font-size:15px;margin:0}h3{font-size:13px;margin:16px 0 7px}.line{display:flex;align-items:center;gap:6px;margin:6px 0}.line>*{min-width:0}\n          select,input[type=number],textarea{width:100%;background:#0f172a;color:#f8fafc;border:1px solid #64748b99;border-radius:8px;padding:7px}\n          textarea{display:block;resize:vertical;min-height:62px;margin:5px 0 10px}\n          label{font-size:12px;color:#cbd5e1}\n          #status{color:#99f6e4;min-height:1.5em;font-size:12px;margin-top:10px}\n          .hint{color:#94a3b8;font-size:11px;margin:7px 0}\n          .check-line{display:flex;gap:8px;align-items:center}.check-line input{width:auto}\n          hr{border:0;border-top:1px solid #64748b55;margin:14px 0}\n          #inplace-review[hidden]{display:none}\n        " });
      const line = (...children) => make("div", { className: "line" }, children);
      const action = (label, name) => make("button", { type: "button", "data-action": name, text: label });
      const role = (name, tag = "input", attributes = {}) =>
        make(tag, { ...attributes, "data-role": name });
      const heading = make("div", { className: "panel-header" }, [
        make("h2", { text: "素酒 · AI Studio" }),
        action("收起 ×", "close-panel")
      ]);
      const pane = make("section", { id: "pane", hidden: true, "aria-label": "素酒 AI Studio 工具" }, [
        heading,
        make("h3", { text: "性能" }),
        make("label", { className: "check-line" }, [
          role("reduce-visual-effects", "input", { type: "checkbox" }),
          document.createTextNode(" 减少页面特效（模糊与平滑滚动）")
        ]),
        make("p", { className: "hint", text: "可减少 GPU 重绘引起的卡顿；不会删减消息，也无法解决超长对话的全部 DOM 和 token 计算开销。" }),
        make("h3", { text: "上下文管理" }),
        make("label", { text: "保留最近完整轮数" }),
        role("keep", "input", { type: "number", min: "1", max: "100", step: "1" }),
        make("label", { text: "压缩摘要提示词" }),
        role("summary-prompt", "textarea", { rows: "5" }),
        line(action("生成摘要（当前聊天）", "compress")),
        make("p", { className: "hint", text: "生成没有固定等待时限。模型完成回复后，再点击读取摘要；两项操作相互独立。" }),
        line(action("读取已完成摘要", "recover-summary"), action("停止插件监听", "stop-tracking")),
        line(action("直接清理旧历史", "cleanup-history")),
        line(action("清理全部思维链", "cleanup-thoughts")),
        line(action("检查清理功能", "inspect-cleanup")),
        make("button", { type: "button", "data-action": "stop-scan", hidden: true }),
        make("p", { className: "hint", text: "长会话会自动滚动加载。检查只统计消息，清理需另行确认。清理全部思维链也会删除独立的搜索和工具活动，保留同条正文。" }),
        make("p", { className: "hint", text: "保护消息只需在正文写 sujiu 五个字母（不区分大小写）。模型压缩摘要也会带 sujiu。思维链仍可单独清理。" }),
        make("p", { className: "hint", text: "素酒自动发送的 SUJIU_SCOPE_V2 是临时任务。任务没有模型回复时可以清理；已有模型摘要的任务暂时保留，避免 Google 原生删除连带误删模型摘要。清理旧历史按最近完整轮数计算。" }),
        make("div", { id: "inplace-review", hidden: true }, [
          make("label", { text: "摘要预览（已写入原聊天）" }),
          role("snapshot-preview", "textarea", { rows: "8", readonly: "readonly" }),
          line(action("收起摘要预览", "cancel-delete"))
        ]),
        make("p", { className: "hint", text: "生成摘要不会自动删除历史；独立清理是不可撤销操作，使用 Google 原生删除菜单和自动保存。重要聊天请先备份。" }),
        make("div", { id: "status", "data-role": "status", role: "status", "aria-live": "polite" })
      ]);
      const toggle = make("button", { id: "toggle", type: "button",
        "aria-expanded": "false", "aria-controls": "pane", text: "素酒工具" });
      shadow.append(style, pane, toggle);
      // Inline style fallback if the host blocks injecting a <style> element.
      pane.style.position = "fixed";
      pane.style.width = "min(405px, calc(100vw - 24px))";
      pane.style.maxHeight = "min(72dvh, 650px, calc(100dvh - 64px))";
      pane.style.zIndex = "1";
      pane.style.overflow = "auto";
      pane.style.backgroundColor = "#1b2029";
      pane.style.color = "#f1f5f9";
      pane.style.padding = "15px";
      pane.style.borderRadius = "14px";
      toggle.style.backgroundColor = "#156f67";
      toggle.style.color = "white";
      toggle.style.padding = "8px 12px";
      toggle.style.borderRadius = "9px";
      toggle.style.position = "relative";
      toggle.style.zIndex = "3";
      toggle.style.cursor = "grab";
      toggle.style.touchAction = "none";
      toggle.title = "点击展开；按住并拖动可移动按钮";
      root = shadow;
      panel = shadow.getElementById("pane");
      const launcher = shadow.getElementById("toggle");
      const positionKey = "sujiu:aistudio:launcher-position:v1";
      const edge = 12;
      let pointer = null;
      let suppressClickUntil = 0;
      function closePanel() {
        panel.hidden = true;
        launcher.setAttribute("aria-expanded", "false");
      }

      function viewportSize() {
        const view = typeof window !== "undefined" ? window : null;
        return {
          width: Math.max(1, view?.innerWidth || document.documentElement?.clientWidth || 1024),
          height: Math.max(1, view?.innerHeight || document.documentElement?.clientHeight || 768)
        };
      }
      function clamp(value, min, max) {
        return Math.min(Math.max(value, min), Math.max(min, max));
      }
      function launcherSize() {
        const rect = launcher.getBoundingClientRect?.();
        return { width: rect?.width || 88, height: rect?.height || 36 };
      }
      function positionPanel() {
        if (panel.hidden) return;
        const view = viewportSize();
        const rect = launcher.getBoundingClientRect?.() || { left: 0, top: 0, right: 88, bottom: 36 };
        const paneRect = panel.getBoundingClientRect?.();
        const width = Math.min(paneRect?.width || 405, view.width - edge * 2);
        const height = Math.min(paneRect?.height || view.height * .82, view.height - edge * 2);
        const x = clamp(rect.right - width, edge, view.width - width - edge);
        const desiredY = rect.top > view.height / 2 ? rect.top - height - 8 : rect.bottom + 8;
        panel.style.left = x + "px";
        panel.style.top = clamp(desiredY, edge, view.height - height - edge) + "px";
      }
      function placeLauncher(x, y) {
        const view = viewportSize();
        const size = launcherSize();
        const left = clamp(x, edge, view.width - size.width - edge);
        const top = clamp(y, edge, view.height - size.height - edge);
        host.style.left = left + "px";
        host.style.top = top + "px";
        host.style.right = "auto";
        host.style.bottom = "auto";
        positionPanel();
        return { left, top };
      }
      function saveLauncherPosition() {
        const view = viewportSize();
        const size = launcherSize();
        const rect = launcher.getBoundingClientRect?.();
        if (!rect) return;
        const x = clamp(rect.left / Math.max(1, view.width - size.width), 0, 1);
        const y = clamp(rect.top / Math.max(1, view.height - size.height), 0, 1);
        try { localStorage.setItem(positionKey, JSON.stringify({ x, y })); } catch {}
      }
      function restoreLauncherPosition() {
        const view = viewportSize();
        const size = launcherSize();
        let saved = null;
        try {
          const parsed = JSON.parse(localStorage.getItem(positionKey) || "null");
          if (Number.isFinite(parsed?.x) && Number.isFinite(parsed?.y) &&
              parsed.x >= 0 && parsed.x <= 1 && parsed.y >= 0 && parsed.y <= 1) saved = parsed;
        } catch {}
        if (saved) {
          placeLauncher(saved.x * Math.max(1, view.width - size.width),
                        saved.y * Math.max(1, view.height - size.height));
        } else if (view.width <= 640) {
          // Keep the mobile launcher away from AI Studio's bottom send button.
          placeLauncher(view.width - size.width - edge, 88);
        } else {
          placeLauncher(view.width - size.width - 18, view.height - size.height - 18);
        }
      }
      launcher.addEventListener("pointerdown", event => {
        if (event.button !== undefined && event.button !== 0) return;
        const rect = launcher.getBoundingClientRect?.();
        if (!rect) return;
        pointer = { id: event.pointerId, x: event.clientX, y: event.clientY,
                    left: rect.left, top: rect.top, moved: false };
        try { launcher.setPointerCapture?.(event.pointerId); } catch {}
      });
      launcher.addEventListener("pointermove", event => {
        if (!pointer || event.pointerId !== pointer.id) return;
        const dx = event.clientX - pointer.x;
        const dy = event.clientY - pointer.y;
        if (!pointer.moved && Math.hypot(dx, dy) < 6) return;
        if (!pointer.moved) {
          pointer.moved = true;
          closePanel();
        }
        placeLauncher(pointer.left + dx, pointer.top + dy);
        event.preventDefault?.();
      });
      function finishDrag(event) {
        if (!pointer || event.pointerId !== pointer.id) return;
        if (pointer.moved) {
          saveLauncherPosition();
          suppressClickUntil = Date.now() + 400;
        }
        try { launcher.releasePointerCapture?.(event.pointerId); } catch {}
        pointer = null;
      }
      launcher.addEventListener("pointerup", finishDrag);
      launcher.addEventListener("pointercancel", finishDrag);
      launcher.addEventListener("click", () => {
        if (Date.now() < suppressClickUntil) return;
        if (panel.hidden) {
          panel.hidden = false;
          launcher.setAttribute("aria-expanded", "true");
          render();
          positionPanel();
        } else {
          closePanel();
        }
      });
      // Keep dismissal independent of the launcher: the panel can overlap
      // its previous position on small phones or when the keyboard appears.
      document.addEventListener("pointerdown", event => {
        if (panel.hidden) return;
        const path = event.composedPath?.();
        if (path?.includes(host) || host.contains?.(event.target)) return;
        closePanel();
      }, true);
      document.addEventListener("keydown", event => {
        if (event.key === "Escape" && !panel.hidden) closePanel();
      }, true);
      if (typeof window !== "undefined") {
        window.addEventListener("resize", () => restoreLauncherPosition());
      }
      shadow.addEventListener("change", event => {
        const el = event.target;
        const role = el?.dataset?.role;
        if (role === "reduce-visual-effects") {
          const enabled = PerformanceTuning.setEnabled(el.checked);
          status(enabled ? "已减少页面模糊与平滑滚动，可随时关闭" : "已恢复网页原有视觉效果");
        }
        if (role === "keep") {
          const keep = Number(el.value);
          if (!Number.isSafeInteger(keep) || keep < 1 || keep > 100) {
            status("保留轮数无效：请输入 1–100 之间的整数");
            render();
          } else {
            updateUserSettings({ keepRounds: keep });
            status("清理旧历史时保留最近 " + keep + " 轮完整对话；摘要仍包含全部历史");
          }
        }
        if (role === "summary-prompt") {
          const value = el.value.trim();
          if (value) {
            updateUserSettings({ compressPrompt: value });
            refreshActivePromptFromSettings();
            status("压缩摘要指令已保存");
          }
        }
      });
      shadow.addEventListener("click", async event => {
        const action = event.target?.dataset?.action;
        if (!action) return;
        if (action === "close-panel") { closePanel(); return; }
        if (action === "compress") {
          status("已开始生成摘要。模型完成后请点击「读取已完成摘要」；不会自动删除任何历史消息");
          Compression.run();
        }
        if (action === "recover-summary") await Compression.recover();
        if (action === "stop-tracking") Compression.stopTracking();
        if (action === "stop-scan") InPlaceCompaction.stopScan();
        if (action === "inspect-cleanup") {
          try { status(await InPlaceCompaction.inspectAll()); }
          catch (error) { status("检查未完成：" + String(error?.message || error)); }
        }
        if (action === "cleanup-history") {
          try { await InPlaceCompaction.manualCleanup(); }
          catch (error) {
            const reason = String(error?.message || error);
            status("删除未完成：" + reason);
            console.warn("[Sujiu AI Studio] in-place deletion halted", reason);
          }
        }
        if (action === "cleanup-thoughts") {
          try { await InPlaceCompaction.cleanupThoughts(); }
          catch (error) {
            const reason = String(error?.message || error);
            status("思维链清理未完成：" + reason);
            console.warn("[Sujiu AI Studio] thought cleanup halted", reason);
          }
        }
        if (action === "cancel-delete") InPlaceCompaction.cancel();
      });
      // Open once after a fresh install so users can confirm the tool panel
      // without having to find the small bottom-right launcher.
      try {
        const seenKey = "sujiu:aistudio:panel-opened:v1";
        if (!localStorage.getItem(seenKey)) {
          panel.hidden = viewportSize().width <= 640;
          shadow.getElementById("toggle").setAttribute("aria-expanded", String(!panel.hidden));
          localStorage.setItem(seenKey, "1");
        }
      } catch {
        panel.hidden = viewportSize().width <= 640;
        shadow.getElementById("toggle").setAttribute("aria-expanded", String(!panel.hidden));
      }
      document.body.appendChild(host);
      restoreLauncherPosition();
      console.info("[Sujiu AI Studio] tool panel mounted");
      render();
    }
    return { mount, status, scanProgress, showCompactionReview };
  })();

    function bootstrap() {
        const runtimeInfo = {
            version: SCRIPT_VERSION,
            href: location.href,
            loadedAt: new Date().toISOString(),
            panelInitialized: false,
            networkInitialized: false,
            errors: []
        };
        // Stable diagnostic marker to distinguish a missing userscript permission
        // from a runtime initialization failure in the developer console.
        window.__SUJIU_AISTUDIO_RUNTIME__ = runtimeInfo;
        console.info("[Sujiu AI Studio] userscript started", runtimeInfo.version, runtimeInfo.href);

        function attempt(stage, action) {
            try {
                action();
                return true;
            } catch (error) {
                const message = String(error?.message || error);
                runtimeInfo.errors.push({ stage, message });
                console.error("[Sujiu AI Studio] " + stage + " initialization failed:", error);
                return false;
            }
        }

        // The panel is independent of AI Studio's private RPCs and fragile
        // toolbar selectors; initialize it before any hooks.
        attempt("performance", () => PerformanceTuning.init());
        runtimeInfo.panelInitialized = attempt("panel", () => PromptPanel.mount());
        runtimeInfo.composerInitialized = attempt("composer", () => ComposerTools.init());
        attempt("events", installTopLevelHandlers);
        runtimeInfo.networkInitialized = attempt("network", () => NetworkMonitor.init());
        if (!env.isAppContext) attempt("toolbar", () => UI.init());
    }

    bootstrap();

bootstrapStatus.phase = "ready";
} catch (error) {
  bootstrapStatus.phase = "error";
  bootstrapStatus.error = String(error?.message || error);
  console.error("[Sujiu AI Studio] startup failure", error);
  const renderFailure = () => {
    if (!document.body || document.getElementById("sujiu-startup-error")) return;
    const notice = document.createElement("button");
    notice.id = "sujiu-startup-error";
    notice.type = "button";
    notice.textContent = "素酒启动失败 · 点击查看原因";
    notice.title = bootstrapStatus.error;
    notice.style.cssText = "position:fixed;right:16px;bottom:16px;z-index:2147483647;padding:12px;border:0;border-radius:10px;background:#a52a2a;color:white;cursor:pointer";
    notice.addEventListener("click", () => alert("素酒启动失败：" + bootstrapStatus.error));
    document.body.appendChild(notice);
  };
  if (document.body) renderFailure();
  else document.addEventListener("DOMContentLoaded", renderFailure, { once: true });
}
})();
