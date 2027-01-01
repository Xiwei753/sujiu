    // Some renderers print the tags literally or strip them. Keep the original
    // native chunk in place for editing, copy, and the cleanup marker checks.
    const SummaryFold = (() => {
        const controls = new Map();
        const styleId = "sujiu-summary-style";
        const rawHeader = /^<details>\s*<summary>\s*sujiu\s*·\s*对话摘要\s*<\/summary>/i;
        const plainHeader = /^sujiu\s*·\s*对话摘要/i;
        function isSummary(text) {
            const raw = rawHeader.test(text);
            if (!raw && !plainHeader.test(text)) return false;
            if (raw && !/<\/details>$/i.test(text)) return false;
            const body = text.replace(raw ? rawHeader : plainHeader, "").trimStart();
            return /^\[\[SUJIU_MEMORY_V1:[a-z0-9-]{8,80}\]\]/i.test(body) &&
                !CompactionTask.markerPattern.test(body);
        }

        function eligible(chunk) {
            // Check only the first nonblank text node before reading a body.
            const walker = document.createTreeWalker(chunk, NodeFilter.SHOW_TEXT);
            let node;
            while ((node = walker.nextNode())) {
                const start = node.data.slice(0, 64).trimStart();
                if (!start) continue;
                if (!/^(?:<details>|sujiu)/i.test(start)) return false;
                break;
            }
            if (!node || !chunk.closest('.model-prompt-container, [data-turn-role="model" i], .chat-turn-container.model') ||
                chunk.closest(".user-turn, .chat-turn-container.user, .thought-activity-host, ms-agent-activity-steps") ||
                chunk.querySelector('details, textarea, [contenteditable="true"]')) return false;
            return isSummary(chunk.textContent.trim());
        }

        function refresh() {
            if (document.hidden || state.branchInProgress || state.compressionInProgress) return;
            for (const [chunk, control] of controls) {
                if (!chunk.isConnected || control.nextElementSibling !== chunk || !eligible(chunk)) {
                    chunk.removeAttribute("data-sujiu-summary");
                    control.remove();
                    controls.delete(chunk);
                }
            }
            for (const chunk of document.getElementsByTagName("ms-text-chunk")) {
                if (controls.has(chunk) || !eligible(chunk)) continue;
                if (!document.getElementById(styleId)) {
                    const style = document.createElement("style");
                    style.id = styleId;
                    style.textContent = "details[data-sujiu-fold] > summary { cursor:pointer; padding:6px 0 }" +
                        "details[data-sujiu-fold]:not([open]) + ms-text-chunk[data-sujiu-summary]:not(:focus-within) { display:none!important }";
                    document.head.appendChild(style);
                }
                const control = document.createElement("details");
                control.setAttribute("data-sujiu-fold", "");
                const title = document.createElement("summary");
                title.textContent = CompactionTask.foldTitle;
                control.appendChild(title);
                chunk.parentElement.insertBefore(control, chunk);
                chunk.setAttribute("data-sujiu-summary", "");
                controls.set(chunk, control);
            }
        }
        function init() {
            // No whole-page mutation observer or layout reads while streaming.
            setInterval(refresh, 2000);
        }
        return Object.freeze({ init, refresh });
    })();
