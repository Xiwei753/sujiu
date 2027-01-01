    const CompactionTask = Object.freeze({
        markerPattern: /\[\[SUJIU_SCOPE_V2:([a-z0-9-]{8,80})\]\]/i,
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
        foldTitle: "sujiu · 对话摘要",
        compose(basePrompt, task) {
            // The model sees the full history. The keep count is strictly local.
            return [
                basePrompt.trim(), "",
                "只输出下面这一个 HTML 折叠块，不要加代码围栏或前后说明。保持标题和标识原样，用摘要替换占位文字。不要复制旧摘要的标签和标识。",
                "<details>",
                "<summary>" + this.foldTitle + "</summary>", "",
                this.memoryMarker(task.marker), "",
                "（摘要正文）", "",
                "</details>", "",
                "[客户端任务] " + task.marker
            ].join("\n");
        },
        confirmFullHistory(promptId, task, stats) {
            if (!task || task.promptId !== promptId ||
                stats?.recentRounds !== task.keepRounds ||
                stats?.transmittedRounds !== stats?.totalRounds ||
                !Number.isSafeInteger(stats.olderRounds) || stats.olderRounds < 1) {
                throw new Error("摘要请求未包含全部历史，或保留轮数不一致");
            }
        }
    });
