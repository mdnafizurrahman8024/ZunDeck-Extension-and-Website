export const DEMO_LOCK_MESSAGE =
  "🔒 Read-Only Live Demo — Click 'Use & Edit This Design' to create your own editable workspace.";

export function isProfileDemoMode(profile, options = {}) {
  if (typeof options.isDemoMode === 'boolean') {
    return options.isDemoMode;
  }
  if (!profile || typeof profile !== 'object') return true;
  if (profile.meta?.isCustomWorkspace === true && profile.meta?.isDemoMode !== true) {
    return false;
  }
  if (profile.meta?.isDemoMode === true) return true;
  return !profile.meta?.isCustomWorkspace;
}

export function getDemoLockHeadCss() {
  return `
    /* Strict View-Only Anti-Copy & Anti-Print Protection in Demo Mode */
    body.demo-view-only, body.demo-view-only * {
      -webkit-user-select: none !important;
      -moz-user-select: none !important;
      -ms-user-select: none !important;
      user-select: none !important;
      -webkit-user-drag: none !important;
    }
    body.demo-view-only img, body.demo-view-only a, body.demo-view-only button, body.demo-view-only svg {
      -webkit-user-drag: none !important;
    }
    .demo-sandbox-shield {
      position: fixed;
      inset: 0;
      z-index: 99990;
      pointer-events: none;
      background: transparent;
    }
    .demo-readonly-ribbon {
      position: fixed;
      top: 10px;
      left: 50%;
      transform: translateX(-50%);
      z-index: 99998;
      display: inline-flex;
      align-items: center;
      gap: 8px;
      padding: 6px 14px;
      border-radius: 9999px;
      background: rgba(15, 23, 42, 0.92);
      color: #f8fafc;
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 11.5px;
      font-weight: 600;
      border: 1px solid rgba(13, 148, 136, 0.45);
      box-shadow: 0 6px 18px rgba(0, 0, 0, 0.35);
      pointer-events: none;
      white-space: nowrap;
      max-width: calc(100vw - 24px);
      overflow: hidden;
      text-overflow: ellipsis;
    }
    .demo-anti-copy-toast {
      position: fixed;
      bottom: 24px;
      left: 50%;
      transform: translateX(-50%) translateY(20px);
      background: rgba(15, 23, 42, 0.96);
      color: #f8fafc;
      padding: 10px 22px;
      border-radius: 9999px;
      font-family: 'Inter', system-ui, sans-serif;
      font-size: 0.8rem;
      font-weight: 500;
      border: 1px solid rgba(13, 148, 136, 0.45);
      box-shadow: 0 10px 25px -5px rgba(0, 0, 0, 0.5), 0 0 15px rgba(13, 148, 136, 0.25);
      pointer-events: none;
      opacity: 0;
      visibility: hidden;
      transition: opacity 0.2s ease, transform 0.2s ease, visibility 0.2s ease;
      z-index: 99999;
      text-align: center;
      white-space: nowrap;
    }
    .demo-anti-copy-toast.visible {
      opacity: 1;
      visibility: visible;
      transform: translateX(-50%) translateY(0);
    }
    @media print {
      body.demo-view-only > * {
        display: none !important;
      }
      body.demo-view-only::before {
        content: "Read-Only Live Demo — Printing and PDF export are disabled. Click 'Use & Edit This Design' to create your own editable workspace.";
        display: block !important;
        padding: 48px 24px;
        text-align: center;
        font-family: sans-serif;
        font-size: 14pt;
        font-weight: 600;
        color: #0f172a;
      }
    }
  `;
}

export function getDemoLockOverlayHtml() {
  return `
    <div class="demo-sandbox-shield" aria-hidden="true"></div>
    <div class="demo-readonly-ribbon" aria-hidden="true">${DEMO_LOCK_MESSAGE}</div>
  `;
}

export function getDemoLockScript() {
  return `
    (function() {
      var lockMsg = "Demo Preview Only — Click 'Use & Edit This Design' to build your own portfolio & CV";
      function showDemoToast(msg) {
        var toast = document.getElementById('demo-anti-copy-toast');
        if (!toast) {
          toast = document.createElement('div');
          toast.id = 'demo-anti-copy-toast';
          toast.className = 'demo-anti-copy-toast';
          document.body.appendChild(toast);
        }
        toast.textContent = msg || lockMsg;
        toast.classList.add('visible');
        clearTimeout(window.__demoToastTimer);
        window.__demoToastTimer = setTimeout(function() {
          toast.classList.remove('visible');
        }, 2800);
      }

      function notifyParentBlocked(action) {
        try {
          window.parent.postMessage({ type: 'DEMO_ACTION_BLOCKED', action: action }, '*');
        } catch (_) {}
      }

      function blockEvent(actionName) {
        return function(e) {
          e.preventDefault();
          e.stopPropagation();
          try { window.getSelection && window.getSelection().removeAllRanges(); } catch (_) {}
          showDemoToast(lockMsg);
          notifyParentBlocked(actionName || e.type);
          return false;
        };
      }

      ['copy', 'cut', 'contextmenu', 'dragstart', 'selectstart', 'beforeprint'].forEach(function(evt) {
        document.addEventListener(evt, blockEvent(evt), true);
      });
      window.addEventListener('beforeprint', blockEvent('beforeprint'), true);

      try {
        window.print = function() {
          showDemoToast(lockMsg);
          notifyParentBlocked('print');
          return false;
        };
      } catch (_) {}

      document.addEventListener('keydown', function(e) {
        var k = (e.key || '').toLowerCase();
        var isMod = e.ctrlKey || e.metaKey;
        var blockedCombo = isMod && ['c', 's', 'u', 'p', 'a', 'x'].indexOf(k) !== -1;
        var blockedDevTools = (isMod && e.shiftKey && ['i', 'j', 'c'].indexOf(k) !== -1) || e.key === 'F12';
        if (blockedCombo || blockedDevTools) {
          e.preventDefault();
          e.stopPropagation();
          showDemoToast(lockMsg);
          notifyParentBlocked('shortcut_' + k);
          return false;
        }
      }, true);

      document.addEventListener('click', function(e) {
        var cvBtn = e.target.closest('a[download], a[href*=".pdf"], .floating-cv-pill, .btn-download-cv');
        if (cvBtn) {
          e.preventDefault();
          e.stopPropagation();
          showDemoToast(lockMsg);
          notifyParentBlocked('download_cv');
          return false;
        }
      }, true);
    })();
  `;
}
