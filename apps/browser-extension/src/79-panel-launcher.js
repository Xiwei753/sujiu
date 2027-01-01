function attachPanelLauncher(host, panel, launcher, render) {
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
    if (typeof ResizeObserver === "function") {
        new ResizeObserver(positionPanel).observe(panel);
    }
    return { closePanel, viewportSize, restoreLauncherPosition };
}
