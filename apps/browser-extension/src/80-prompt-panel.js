const PromptPanel = (() => {
    let root = null;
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
        root.querySelector('[data-role="snapshot-preview"]').value = CompactionTask.previewText(plan.snapshot);
        status("已读取摘要，请核对内容。可复制到新会话，原对话仍保留。");
        container.scrollIntoView?.({ block: "nearest" });
      } else {
        root.querySelector('[data-role="snapshot-preview"]').value = "";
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
    function setTracking(active) {
      if (!root) return;
      root.querySelector('[data-action="stop-tracking"]').hidden = !active;
      root.querySelector('[data-action="compress"]').disabled = active;
      root.querySelector('[data-action="cleanup-history"]').disabled = active;
    }
    async function copySummary() {
      const preview = root.querySelector('[data-role="snapshot-preview"]');
      if (!preview.value || root.getElementById("inplace-review").hidden) return;
      try {
        await navigator.clipboard.writeText(preview.value);
        status("已复制摘要正文，可粘贴到新会话。");
      } catch {
        preview.focus();
        preview.select();
        status("浏览器未允许复制。已选中正文，请手动复制。");
      }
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
      const style = make("style", { text: PANEL_CSS });
      const line = (...children) => make("div", { className: "line" }, children);
      const block = (...children) => make("div", { className: "block" }, children);
      const action = (text, name, hidden = false) =>
        make("button", { type: "button", "data-action": name, text, hidden });
      const role = (name, tag, attributes) => make(tag, { ...attributes, "data-role": name });
      const hint = text => make("p", { text });

      const summary = block(
        make("h3", { text: "对话摘要" }),
        hint("生成后，等模型回复完成再读取。原聊天会保留。"),
        line(action("生成摘要", "compress"), action("读取摘要", "recover-summary")),
        action("停止监听", "stop-tracking", true),
        make("div", { id: "inplace-review", hidden: true }, [
          role("snapshot-preview", "textarea", { "aria-label": "摘要正文", rows: "5", readonly: "readonly" }),
          line(action("复制摘要", "copy-summary"), action("收起预览", "cancel-delete"))
        ])
      );
      const history = block(
        make("div", { className: "row" }, [
          make("h3", { text: "旧历史" }),
          make("label", { className: "row" }, [
            document.createTextNode("保留最近"),
            role("keep", "input", { type: "number", min: "1", max: "100", step: "1", inputmode: "numeric" }),
            document.createTextNode("轮")
          ])
        ]),
        hint("摘要和含 sujiu 的对话整轮保留。清理前会确认，删除后无法撤销。"),
        line(action("检查会话", "inspect-cleanup"), action("清理旧历史", "cleanup-history"))
      );
      const settings = make("details", { id: "settings" }, [
        make("summary", { text: "摘要提示词与性能设置" }),
        block(
          make("label", { className: "row" }, [
            document.createTextNode("减少模糊效果与平滑滚动"),
            role("reduce-visual-effects", "input", { type: "checkbox" })
          ]),
          make("div", { className: "row" }, [
            make("label", { for: "prompt", text: "摘要提示词" }),
            action("恢复默认", "reset-prompt")
          ]),
          role("summary-prompt", "textarea", { id: "prompt", rows: "6" }),
          hint("自动保存。发送时会附上 HTML 折叠格式和 sujiu 标记。")
        )
      ]);
      const pane = make("section", { id: "pane", hidden: true, "aria-label": "素酒 AI Studio 工具" }, [
        make("header", { className: "panel-header" }, [
          make("h2", { text: "素酒 · AI Studio" }),
          action("收起 ×", "close-panel")
        ]),
        summary, history, settings,
        make("footer", {}, [
          action("停止扫描", "stop-scan", true),
          role("status", "div", { id: "status", role: "status", "aria-live": "polite" })
        ])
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
      toggle.style.position = "relative";
      toggle.style.zIndex = "3";
      toggle.style.cursor = "grab";
      toggle.style.touchAction = "none";
      toggle.title = "点击展开，按住拖动";
      root = shadow;
      const panel = pane;
      const { closePanel, viewportSize, restoreLauncherPosition } =
        attachPanelLauncher(host, pane, toggle, render);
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
            status("摘要提示词已保存");
          } else {
            el.value = getCompressPrompt();
            status("提示词不能为空，已恢复上次内容。");
          }
        }
      });
      shadow.addEventListener("click", async event => {
        const action = event.target?.dataset?.action;
        if (!action) return;
        if (action === "close-panel") { closePanel(); return; }
        if (action === "compress") Compression.run();
        if (action === "copy-summary") await copySummary();
        if (action === "reset-prompt" && confirm("恢复默认摘要提示词？当前自定义内容将被替换。")) {
          updateUserSettings({ compressPrompt: Config.PROMPTS.FULL });
          refreshActivePromptFromSettings();
          render();
          status("已恢复默认摘要提示词。");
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
    return { mount, status, scanProgress, setTracking, showCompactionReview };
})();
