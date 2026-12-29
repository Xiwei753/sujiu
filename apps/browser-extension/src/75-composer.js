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

    // A fixed-size local textarea keeps typing and IME updates out of the
    // site's reactive composer. Only an explicit commit touches the draft.
    function scratchpad(input, make, button) {
        const popup = make("dialog");
        popup.setAttribute("aria-label", "流畅输入");
        const text = make("textarea");
        text.setAttribute("aria-label", "待插入文字");
        text.placeholder = "在这里输入，写完再一次性插入原草稿";
        text.rows = 9;
        text.spellcheck = false;
        const note = make("p");
        note.setAttribute("role", "status");
        let route, before, composingText = false;
        text.addEventListener("compositionstart", () => { composingText = true; });
        text.addEventListener("compositionend", () => { composingText = false; });
        for (const type of ["input","beforeinput","keydown","keypress","keyup","change","paste",
            "compositionstart","compositionupdate","compositionend","click"]) {
            popup.addEventListener(type, e => e.stopPropagation());
        }
        function reset() {
            if (popup.open) popup.close();
            text.value = "";
            route = before = null;
            composingText = false;
        }
        function open() {
            if (route !== location.pathname) reset();
            route = location.pathname;
            before = input.value;
            note.textContent = "插入到原草稿光标处，不自动发送。关闭可暂留，刷新或切换对话会清空。";
            popup.showModal();
            text.focus();
        }
        function apply() {
            if (composingText || !text.value) return;
            if (route !== location.pathname || before !== input.value) {
                note.textContent = "会话或原草稿已变化，请先复制这里的文字。";
                return;
            }
            // Restore the native focus before applying the one input event.
            popup.close();
            try {
                insert(input, text.value);
                reset();
            } catch (error) {
                note.textContent = String(error.message || error);
                popup.showModal();
                text.focus();
            }
        }
        const actions = make("div", "", "actions");
        actions.append(button("插入草稿", apply, "accent"), button("关闭", () => popup.close()));
        popup.append(make("h2", "流畅输入"), text, note, actions);
        return { popup, open, reset };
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
        const draft = scratchpad(input, make, button);
        bar.append(search,open,button("流畅输入", draft.open),quick);
        root.append(css,bar,notice,dialog,draft.popup);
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
            host,input,ticks:0,
            refresh() {
                if (location.pathname !== path) {
                    if (!path.endsWith("/new_chat")) watch = null;
                    path = location.pathname;
                    if (dialog.open) dialog.close();
                    draft.reset();
                    notice.textContent = "";
                }
                syncSearch();
                if (!watch || input.value || dialog.open || draft.popup.open) return;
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
                draft.reset();
                input.removeEventListener("input",onInput);
                host.remove();
            }
        };
    }

    function refresh() {
        if (!document.body || document.hidden) return;
        const inChat = /\/prompts\//.test(location.pathname);
        if (!inChat) watch = null;
        // On a stable page avoid a whole-document selector and synchronous
        // layout read every second. Revalidate at insertion and periodically
        // in case another extension swaps the visible composer in place.
        if (inChat && mounted?.host.isConnected && mounted.input.isConnected &&
            mounted.input.closest(".prompt-box-container, ms-prompt-box, ms-prompt-input-wrapper") === mounted.host.parentNode &&
            ++mounted.ticks < 10) {
            mounted.refresh();
            return;
        }
        if (mounted) mounted.ticks = 0;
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
    return Object.freeze({init, findInput, insert, searchStatus, scratchpad, SEARCH});
})();
