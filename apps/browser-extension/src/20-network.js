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

            setInterval(() => {
                if (!document.hidden && window.frames.length) hookChildFrames("poll");
            }, 2000);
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
            const url = typeof input === "string" ? input : input?.url || input?.href;
            const shouldLogGenerate = isTargetRequest(url, "GENERATE");
            const shouldMonitorSave = isTargetRequest(url, "UPDATE");
            if (shouldLogGenerate || shouldMonitorSave || isTargetRequest(url, "RESOLVE")) {
                // The on-demand reader needs account headers, not a second
                // copy of the complete conversation or streamed response.
                try {
                    const headers = new Headers(init?.headers ?? input?.headers);
                    rememberGoogleApiKey(Object.fromEntries(headers.entries()), url);
                } catch {}
            }
            if (shouldMonitorSave) {
                const result = await originalFetch(input, init);
                SaveMonitor.record(result.status, url);
                return result;
            }
            if (!shouldLogGenerate || !state.compressionInProgress || !state.activeCompressionTask) {
                return originalFetch(input, init);
            }
            try {
                if (typeof init?.body?.getReader === "function") {
                    throw new Error("无法在不消耗请求流的情况下核对摘要");
                }
                const bodyText = typeof init?.body === "string" ? init.body :
                    init?.body != null ? await new Response(init.body).text() : await input.clone().text();
                const summary = RequestScope.prepare(bodyText,
                    state.activeCompressionTask.marker, state.activeCompressionTask.keepRounds);
                if (!summary) throw new Error("本次请求未包含有效的摘要任务标识");
                recordSummaryRequest(url, summary);
            } catch (error) {
                PromptPanel.status("摘要请求已阻止：" + String(error?.message || error));
                Compression.finalizeRun();
                throw error;
            }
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

            if (state.compressionInProgress) void logResponsePayload(url, response.clone());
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

    function recordSummaryRequest(url, summary) {
        CompactionTask.confirmFullHistory(Branching.getCurrentPromptId(),
            state.activeCompressionTask, summary);
        PromptPanel.status("摘要请求包含全部 " + summary.transmittedRounds +
            " 轮；最近 " + summary.recentRounds + " 轮原文仅在清理时保留");
        emitNetworkEvent(Config.EVENTS.REQUEST, { url, bodyText: summary.bodyText });
    }

    async function logResponsePayload(url, response) {
        try {
            const bodyText = await response.text();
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
            let summaryRequest = false;
            let requestUrl = null;
            const requestHeaders = {};

            const originalOpen = realXHR.open;
            realXHR.open = function (...args) {
                const [, url] = args;
                requestUrl = url || null;
                summaryRequest = false;
                for (const name of Object.keys(requestHeaders)) delete requestHeaders[name];
                monitored = Boolean(url) && (isTargetRequest(url, "GENERATE") ||
                    isTargetRequest(url, "RESOLVE") || isTargetRequest(url, "UPDATE"));
                if (monitored) {
                    log.net("Monitored XHR detected in", label, url);
                }
                return originalOpen.apply(this, args);
            };

            const originalSetRequestHeader = realXHR.setRequestHeader;
            realXHR.setRequestHeader = function (name, value) {
                if (typeof name === "string" && /^x-goog-(?:api-key|authuser)$/i.test(name)) {
                    requestHeaders[name.toLowerCase()] = value;
                    rememberGoogleApiKey(requestHeaders, resolveUrl(requestUrl));
                }
                return originalSetRequestHeader.apply(this, arguments);
            };

            const originalSend = realXHR.send;
            realXHR.send = function (body) {
                if (monitored) {
                    const absoluteUrl = resolveUrl(requestUrl);
                    rememberGoogleApiKey(requestHeaders, absoluteUrl);
                    if (isTargetRequest(absoluteUrl, "GENERATE") &&
                        state.compressionInProgress && state.activeCompressionTask) {
                        try {
                            const summary = RequestScope.prepare(bodyToText(body),
                                state.activeCompressionTask.marker, state.activeCompressionTask.keepRounds);
                            if (!summary) throw new Error("本次请求缺少有效的摘要任务标识");
                            recordSummaryRequest(absoluteUrl, summary);
                            summaryRequest = true;
                        } catch (error) {
                            PromptPanel.status("摘要请求已阻止：" + String(error?.message || error));
                            Compression.finalizeRun();
                            throw error;
                        }
                    }
                }
                return originalSend.apply(this, arguments);
            };

            for (const eventName of ["error", "abort", "timeout"]) {
                realXHR.addEventListener(eventName, () => {
                    if (summaryRequest &&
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
                if (!summaryRequest || !state.compressionInProgress) return;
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
                return new TextDecoder().decode(body);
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
