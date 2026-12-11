import { renderPortfolioHtml } from '../engines/portfolio-engine.js';
import { renderCvHtml } from '../engines/cv-engine.js';
import { isProfileDemoMode } from '../security/demo-lock.js';

export const VIEWPORT_PRESETS = {
  laptop: { width: '1440px', label: 'Laptop (1440px)', icon: 'fa-solid fa-laptop' },
  tablet: { width: '980px', label: 'Phone Desktop (980px)', icon: 'fa-solid fa-tablet-screen-button' },
  mobile: { width: '390px', label: 'Mobile (390px)', icon: 'fa-solid fa-mobile-screen' },
  a4: { width: '794px', label: 'CV A4 (210mm × 297mm)', icon: 'fa-solid fa-file-invoice' }
};

export class LivePreviewController {
  constructor(options = {}) {
    this.iframe = options.iframe || null;
    this.wrapper = options.wrapper || null;
    this.viewport = options.viewport || 'laptop';
    this.mode = options.mode || 'portfolio'; // 'portfolio' | 'cv'
    this.templateId = options.templateId || 'acad-flagship';
    this.cvTemplateId = options.cvTemplateId || 'cv-acad-flagship';
    this.theme = options.theme || 'dark';
    this.showQr = options.showQr !== false;
    this.showPhoto = options.showPhoto !== false;
    this.includedSections = options.includedSections || null;
    this.isDemoMode = options.isDemoMode;
    this.profile = options.profile || null;
    this.popoutWindow = null;
    this.renderDebounceTimer = null;
    this.debounceMs = options.debounceMs || 40;
    this.pendingFocusSection = null;
    this.onRenderComplete = typeof options.onRenderComplete === 'function' ? options.onRenderComplete : () => {};
  }

  setFocusSection(sectionId, { immediate = true } = {}) {
    this.pendingFocusSection = sectionId || null;
    if (immediate && sectionId && this.iframe?.contentDocument) {
      try {
        const doc = this.iframe.contentDocument;
        const el = sectionId === 'home'
          ? doc.body
          : (doc.getElementById(sectionId) || (sectionId === 'contact' ? doc.getElementById('location') : null));
        if (sectionId === 'home') {
          this.iframe.contentWindow?.scrollTo({ top: 0, behavior: 'smooth' });
        } else if (el && typeof el.scrollIntoView === 'function') {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      } catch {}
    }
  }

  setProfile(profile, options = {}) {
    this.profile = profile;
    if (typeof options.isDemoMode === 'boolean') {
      this.isDemoMode = options.isDemoMode;
    } else if (profile?.meta?.isCustomWorkspace) {
      this.isDemoMode = false;
    }
    this.scheduleUpdate();
  }

  setDemoMode(isDemo) {
    this.isDemoMode = Boolean(isDemo);
    this.scheduleUpdate();
  }

  setMode(mode) {
    this.mode = mode === 'cv' ? 'cv' : 'portfolio';
    this.scheduleUpdate();
  }

  setTemplateId(templateId) {
    if (this.mode === 'cv') {
      this.cvTemplateId = templateId;
    }
    this.templateId = templateId;
    this.scheduleUpdate();
  }

  setCvTemplateId(cvTemplateId) {
    this.cvTemplateId = cvTemplateId;
    if (this.mode === 'cv') {
      this.templateId = cvTemplateId;
    }
    this.scheduleUpdate();
  }

  setIncludedSections(sections) {
    this.includedSections = Array.isArray(sections) ? sections : null;
    this.scheduleUpdate();
  }

  setTheme(theme) {
    this.theme = theme;
    this.scheduleUpdate();
  }

  setShowQr(showQr) {
    this.showQr = showQr;
    this.scheduleUpdate();
  }

  setShowPhoto(showPhoto) {
    this.showPhoto = showPhoto;
    this.scheduleUpdate();
  }

  setViewport(viewportKey) {
    if (!VIEWPORT_PRESETS[viewportKey]) return;
    this.viewport = viewportKey;

    if (this.wrapper) {
      this.wrapper.setAttribute('data-viewport', viewportKey);
      const width = VIEWPORT_PRESETS[viewportKey].width;
      this.wrapper.style.maxWidth = '100%';
      this.wrapper.style.width = viewportKey === 'laptop' ? '100%' : `min(${width}, 100%)`;
    }
    if (this.mode === 'cv') {
      this.scheduleUpdate();
    }
  }

  generateHtml() {
    if (!this.profile) return '<!DOCTYPE html><html><body><p>No profile loaded.</p></body></html>';
    const resolvedDemo = isProfileDemoMode(this.profile, { isDemoMode: this.isDemoMode });

    if (this.mode === 'cv') {
      const targetCvTpl = this.profile?.displayConfig?.cvTemplateId || this.cvTemplateId || this.templateId || 'cv-acad-flagship';
      return renderCvHtml(this.profile, {
        templateId: targetCvTpl,
        theme: this.theme,
        showQr: this.showQr,
        showPhoto: this.showPhoto,
        previewViewport: this.viewport,
        includedSections: this.includedSections || undefined,
        isDemoMode: resolvedDemo
      });
    }

    const targetPortTpl = this.profile?.displayConfig?.portfolioTemplateId || this.templateId || 'acad-flagship';
    return renderPortfolioHtml(this.profile, {
      templateId: targetPortTpl,
      theme: this.theme,
      isDemoMode: resolvedDemo
    });
  }

  updateNow() {
    if (this.renderDebounceTimer) {
      clearTimeout(this.renderDebounceTimer);
      this.renderDebounceTimer = null;
    }
    const html = this.generateHtml();

    if (this.iframe) {
      let prevScrollY = 0;
      try {
        prevScrollY = this.iframe.contentWindow?.scrollY || 0;
      } catch {}
      const focusTarget = this.pendingFocusSection;
      if (typeof this.iframe.addEventListener === 'function') {
        const onLoad = () => {
          this.iframe.removeEventListener('load', onLoad);
          try {
            const win = this.iframe.contentWindow;
            const doc = this.iframe.contentDocument;
            if (!win || !doc) return;
            if (focusTarget) {
              if (focusTarget === 'home') {
                win.scrollTo(0, 0);
              } else {
                const targetEl = doc.getElementById(focusTarget) || (focusTarget === 'contact' ? doc.getElementById('location') : null);
                if (targetEl && typeof targetEl.scrollIntoView === 'function') {
                  targetEl.scrollIntoView({ behavior: 'auto', block: 'start' });
                } else if (prevScrollY > 0) {
                  win.scrollTo(0, prevScrollY);
                }
              }
            } else if (prevScrollY > 0) {
              win.scrollTo(0, prevScrollY);
            }
          } catch {}
        };
        this.iframe.addEventListener('load', onLoad);
      }
      this.pendingFocusSection = null;
      this.iframe.srcdoc = html;
    }

    if (this.popoutWindow && !this.popoutWindow.closed) {
      try {
        this.popoutWindow.document.open();
        this.popoutWindow.document.write(html);
        this.popoutWindow.document.close();
      } catch (err) {
        this.popoutWindow = null;
      }
    }

    this.onRenderComplete({
      mode: this.mode,
      templateId: this.templateId,
      viewport: this.viewport,
      theme: this.theme
    });
  }

  scheduleUpdate() {
    if (this.renderDebounceTimer) {
      clearTimeout(this.renderDebounceTimer);
    }
    this.renderDebounceTimer = setTimeout(() => {
      this.updateNow();
    }, this.debounceMs);
  }

  openPopoutWindow() {
    if (this.popoutWindow && !this.popoutWindow.closed) {
      this.popoutWindow.focus();
      return this.popoutWindow;
    }

    const features = 'width=1200,height=900,menubar=no,toolbar=no,location=no,status=no';
    this.popoutWindow = window.open('about:blank', 'zundeck-live-popout', features);

    if (this.popoutWindow) {
      this.updateNow();
    }
    return this.popoutWindow;
  }
}
