import { PORTFOLIO_CATALOG, getTemplateById } from '../templates/portfolio-catalog.js';
import { CV_CATALOG, getCvTemplateById } from '../templates/cv-catalog.js';
import { escapeHtml } from '../security/index.js';
import { createAutoSaveController } from '../storage/auto-save-engine.js';
import { updatePrivateVault, updateWorkspace } from '../storage/vault-storage.js';
import { BADGE_PRESETS, renderBadgePill } from './badge-picker.js';
import { renderLinksEditorHtml } from './links-manager.js';
import {
  renderLocationContactEditorHtml,
  updateProfileLocation,
  updateProfileContactConfig,
  searchNominatimLocation,
  reverseNominatimLocation
} from './location-contact-editor.js';
import { InteractivePinMapController } from './pin-map-widget.js';
import { fetchPublicationByDoi, fetchWorksByOrcid } from '../parsers/doi-orcid-fetcher.js';
import { renderMediaManagerHtml, MediaManagerController } from './media-manager.js';
import { renderDocsManagerHtml, DocsManagerController } from './docs-manager.js';
import { setupDragAndDrop, moveItemUp, moveItemDown, moveItem } from './drag-reorder.js';
import { getCvProfiles } from '../engines/cv-profile-manager.js';

const DEFAULT_SECTION_ORDER = [
  'about', 'education', 'updates', 'research', 'projects', 'skills',
  'publications', 'certifications', 'leadership', 'gallery', 'references', 'documents', 'contact'
];

const CV_TOGGLE_SECTIONS = [
  { key: 'education', label: 'Education' },
  { key: 'experience', label: 'Work Experience' },
  { key: 'research', label: 'Research' },
  { key: 'publications', label: 'Publications' },
  { key: 'projects', label: 'Projects' },
  { key: 'training', label: 'Training & Certifications' },
  { key: 'awards', label: 'Awards & Honors' },
  { key: 'leadership', label: 'Leadership & Impact' },
  { key: 'references', label: 'References' }
];

const CEFR_LEVEL_OPTIONS = [
  { value: 'A1', label: 'A1 - Basic user' },
  { value: 'A2', label: 'A2 - Basic user' },
  { value: 'B1', label: 'B1 - Independent user' },
  { value: 'B2', label: 'B2 - Independent user' },
  { value: 'C1', label: 'C1 - Proficient user' },
  { value: 'C2', label: 'C2 - Proficient user' }
];

function renderBadgeSelectHtml(collection, idx, currentBadge) {
  const options = BADGE_PRESETS.map((p) => {
    const selected = currentBadge === p.label ? 'selected' : '';
    return `<option value="${escapeHtml(p.label)}" ${selected}>${escapeHtml(p.label)}</option>`;
  }).join('');
  const hasPreset = BADGE_PRESETS.some((p) => p.label === currentBadge);
  return `
    <select class="form-select ve-inline-select" data-edit-collection="${collection}" data-index="${idx}" data-field="badge" style="font-size:0.74rem;padding:4px 8px;">
      <option value="">No Badge</option>
      ${!hasPreset && currentBadge ? `<option value="${escapeHtml(currentBadge)}" selected>${escapeHtml(currentBadge)}</option>` : ''}
      ${options}
    </select>
  `;
}

export class VisualEditorController {
  constructor(options = {}) {
    this.profile = options.profile || {};
    this.container = options.container || null;
    this.onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
    this.onStatusChange = typeof options.onStatusChange === 'function' ? options.onStatusChange : () => {};
    this.onSelectTemplate = typeof options.onSelectTemplate === 'function' ? options.onSelectTemplate : null;
    this.onRequestCloneToBlank = typeof options.onRequestCloneToBlank === 'function' ? options.onRequestCloneToBlank : null;
    this.onSwitchPreviewMode = typeof options.onSwitchPreviewMode === 'function' ? options.onSwitchPreviewMode : null;
    this.onFocusSection = typeof options.onFocusSection === 'function' ? options.onFocusSection : null;
    this.onBack = typeof options.onBack === 'function' ? options.onBack : null;
    this.onRequestResetDemo = typeof options.onRequestResetDemo === 'function' ? options.onRequestResetDemo : null;
    this.activeTab = options.activeTab || 'identity';
    this.isDemoMode = typeof options.isDemoMode === 'boolean' ? options.isDemoMode : !this.profile?.meta?.isCustomWorkspace;
    this.activeCvProfileId = options.activeCvProfileId || null;
    this.activePortfolioTemplateId = options.activePortfolioTemplateId || this.profile?.displayConfig?.portfolioTemplateId || 'acad-flagship';
    this.activeCvTemplateId = options.activeCvTemplateId || this.profile?.displayConfig?.cvTemplateId || 'cv-acad-flagship';
    this._isInternalUpdate = false;
    this._dndDestroyers = [];
    this._undoStack = [];
    this._redoStack = [];
    this._lastUndoCommitAt = 0;

    this.autoSave = createAutoSaveController({
      delay: 800,
      onSave: async (profileToSave) => {
        await updateWorkspace({ activeProfile: profileToSave });
        await updatePrivateVault({
          profile: profileToSave,
          isCustom: Boolean(profileToSave?.meta?.isCustomWorkspace && profileToSave?.meta?.isDemoMode !== true)
        });
      },
      onStatusChange: (statusObj) => {
        const normalized = typeof statusObj === 'string' ? statusObj : (statusObj?.status || 'saved');
        this.onStatusChange(normalized);
      }
    });
  }

  setProfile(profile, options = {}) {
    this.profile = profile || {};
    if (typeof options.isDemoMode === 'boolean') {
      this.isDemoMode = options.isDemoMode;
    } else if (this.profile?.meta?.isCustomWorkspace) {
      this.isDemoMode = false;
    } else if (this.profile?.meta?.isDemoMode === true) {
      this.isDemoMode = true;
    }
    if (options.activePortfolioTemplateId) {
      this.activePortfolioTemplateId = options.activePortfolioTemplateId;
    } else if (this.profile?.displayConfig?.portfolioTemplateId) {
      this.activePortfolioTemplateId = this.profile.displayConfig.portfolioTemplateId;
    }
    if (options.activeCvTemplateId) {
      this.activeCvTemplateId = options.activeCvTemplateId;
    } else if (this.profile?.displayConfig?.cvTemplateId) {
      this.activeCvTemplateId = this.profile.displayConfig.cvTemplateId;
    }
    if (options.activeCvProfileId) {
      this.activeCvProfileId = options.activeCvProfileId;
    }
    if (this._isInternalUpdate) return;
    this.render();
  }

  syncTemplates({ portfolioTemplateId, cvTemplateId, cvProfileId, isDemoMode, profile } = {}) {
    if (profile && typeof profile === 'object') {
      this.profile = profile;
    }
    let changed = false;
    if (portfolioTemplateId && portfolioTemplateId !== this.activePortfolioTemplateId) {
      this.activePortfolioTemplateId = portfolioTemplateId;
      this.profile.displayConfig = this.profile.displayConfig || {};
      this.profile.displayConfig.portfolioTemplateId = portfolioTemplateId;
      changed = true;
    }
    if (cvTemplateId && cvTemplateId !== this.activeCvTemplateId) {
      this.activeCvTemplateId = cvTemplateId;
      this.profile.displayConfig = this.profile.displayConfig || {};
      this.profile.displayConfig.cvTemplateId = cvTemplateId;
      changed = true;
    }
    if (cvProfileId && cvProfileId !== this.activeCvProfileId) {
      this.activeCvProfileId = cvProfileId;
      changed = true;
    }
    if (typeof isDemoMode === 'boolean' && isDemoMode !== this.isDemoMode) {
      this.isDemoMode = isDemoMode;
      changed = true;
    }
    if (changed && !this._isInternalUpdate) {
      this.render();
    }
  }

  _cloneProfileObj(obj) {
    try {
      return JSON.parse(JSON.stringify(obj || {}));
    } catch {
      return obj;
    }
  }

  recordUndoSnapshot({ force = true } = {}) {
    if (this.isDemoMode || !this.profile) return;
    const now = Date.now();
    if (!force && now - this._lastUndoCommitAt < 650) return;
    const snapJson = JSON.stringify(this.profile);
    const prevTop = this._undoStack[this._undoStack.length - 1];
    if (prevTop && JSON.stringify(prevTop) === snapJson) return;
    this._undoStack.push(JSON.parse(snapJson));
    if (this._undoStack.length > 35) this._undoStack.shift();
    this._redoStack = [];
    this._lastUndoCommitAt = now;
  }

  canUndo() {
    return !this.isDemoMode && this._undoStack.length > 0;
  }

  canRedo() {
    return !this.isDemoMode && this._redoStack.length > 0;
  }

  undo() {
    if (!this.canUndo()) return false;
    const current = this._cloneProfileObj(this.profile);
    const prev = this._undoStack.pop();
    if (!prev) return false;
    this._redoStack.push(current);
    this.profile = prev;
    this.notifyChange({ skipHistory: true });
    this.render();
    return true;
  }

  redo() {
    if (!this.canRedo()) return false;
    const current = this._cloneProfileObj(this.profile);
    const next = this._redoStack.pop();
    if (!next) return false;
    this._undoStack.push(current);
    this.profile = next;
    this.notifyChange({ skipHistory: true });
    this.render();
    return true;
  }

  notifyChange(_opts = {}) {
    this.profile.meta = this.profile.meta || {};
    this.profile.meta.lastModified = new Date().toISOString();
    this._isInternalUpdate = true;
    try {
      this.onChange(this.profile);
    } finally {
      this._isInternalUpdate = false;
    }
    this.autoSave?.markDirty(() => this.profile);
    this._updateHistoryButtonsUi();
  }

  _updateHistoryButtonsUi() {
    if (!this.container) return;
    const undoBtn = this.container.querySelector('#btn-ve-undo');
    const redoBtn = this.container.querySelector('#btn-ve-redo');
    if (undoBtn) {
      undoBtn.disabled = !this.canUndo();
      undoBtn.title = this.canUndo() ? `Undo (${this._undoStack.length} available)` : 'Nothing to undo';
    }
    if (redoBtn) {
      redoBtn.disabled = !this.canRedo();
      redoBtn.title = this.canRedo() ? `Redo (${this._redoStack.length} available)` : 'Nothing to redo';
    }
  }

  _guardDemoEdit() {
    if (this.isDemoMode && this.onRequestCloneToBlank) {
      this.onRequestCloneToBlank();
      return true;
    }
    return false;
  }

  render() {
    if (!this.container) return;
    this._dndDestroyers.forEach((destroy) => destroy());
    this._dndDestroyers = [];
    this.container.innerHTML = this.generateEditorHtml();
    this.bindEvents();
  }

  generateEditorHtml() {
    const portTpl = getTemplateById(this.activePortfolioTemplateId);
    const cvTpl = getCvTemplateById(this.activeCvTemplateId);

    return `
      <div class="visual-editor-root">
        <div class="ve-binding-bar" style="display:flex;align-items:center;justify-content:space-between;flex-wrap:wrap;gap:8px;padding:8px 12px;border-bottom:1px solid var(--border-subtle);background:var(--bg-surface-elevated);font-size:0.74rem;">
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn-sm btn-outline" id="btn-ve-back" title="Back to Studio Gallery &amp; Templates" style="padding:4px 9px;font-size:0.72rem;">
              <i class="fa-solid fa-arrow-left"></i> Back
            </button>
            <span class="pill-badge pill-info" id="ve-active-portfolio-badge" title="Active Portfolio Template">
              <i class="fa-solid fa-layer-group"></i> Portfolio: ${escapeHtml(portTpl.name)}
            </span>
            <span class="pill-badge pill-success" id="ve-active-cv-badge" title="Active CV Template">
              <i class="fa-solid fa-file-invoice"></i> CV: ${escapeHtml(cvTpl.name)}
            </span>
          </div>
          <div style="display:flex;align-items:center;gap:6px;flex-wrap:wrap;">
            <button type="button" class="btn-sm btn-outline" id="btn-ve-undo" ${this.canUndo() ? '' : 'disabled'} title="Undo last edit" style="padding:4px 8px;font-size:0.72rem;">
              <i class="fa-solid fa-rotate-left"></i> Undo
            </button>
            <button type="button" class="btn-sm btn-outline" id="btn-ve-redo" ${this.canRedo() ? '' : 'disabled'} title="Redo edit" style="padding:4px 8px;font-size:0.72rem;">
              <i class="fa-solid fa-rotate-right"></i> Redo
            </button>
            ${this.isDemoMode ? `
              <button type="button" class="btn-sm btn-primary" id="btn-ve-clone-edit" title="Clone selected template design into your own blank workspace">
                <i class="fa-solid fa-clone"></i> Use &amp; Edit This Design
              </button>
            ` : `
              <span class="pill-badge" style="background:rgba(16,185,129,0.14);color:#10b981;border:1px solid rgba(16,185,129,0.35);">
                <i class="fa-solid fa-unlock"></i> Unlocked
              </span>
              <button type="button" class="btn-sm btn-outline" id="btn-ve-reset-demo" title="Return to Read-Only Live Demo Blueprint" style="padding:4px 8px;font-size:0.72rem;">
                <i class="fa-solid fa-house-laptop"></i> Demo
              </button>
            `}
          </div>
        </div>

        <div class="rich-text-toolbar ve-rich-text-toolbar" role="toolbar" aria-label="Document text formatting" data-rich-toolbar>
          <span>Selected text:</span>
          <button type="button" data-rich-format="bold" title="Bold"><strong>B</strong></button>
          <button type="button" data-rich-format="italic" title="Italic"><em>I</em></button>
          <button type="button" data-rich-format="underline" title="Underline"><u>U</u></button>
          <label title="Text color">Color <input type="color" value="#0d9488" data-rich-color></label>
          <label title="Text size">Size <select data-rich-size><option value="10">10</option><option value="12" selected>12</option><option value="14">14</option><option value="16">16</option><option value="18">18</option><option value="24">24</option></select> pt</label>
        </div>

        <div class="ve-tabs-nav" role="tablist">
          <button type="button" class="ve-tab-btn ${this.activeTab === 'identity' ? 'active' : ''}" data-ve-tab="identity">
            <i class="fa-solid fa-user"></i> <span>Identity</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'links' ? 'active' : ''}" data-ve-tab="links">
            <i class="fa-solid fa-share-nodes"></i> <span>Links Hub</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'updates' ? 'active' : ''}" data-ve-tab="updates">
            <i class="fa-solid fa-bolt"></i> <span>Updates</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'education' ? 'active' : ''}" data-ve-tab="education">
            <i class="fa-solid fa-graduation-cap"></i> <span>Education</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'experience' ? 'active' : ''}" data-ve-tab="experience">
            <i class="fa-solid fa-briefcase"></i> <span>Work Experience</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'languages' ? 'active' : ''}" data-ve-tab="languages">
            <i class="fa-solid fa-language"></i> <span>Languages</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'research' ? 'active' : ''}" data-ve-tab="research">
            <i class="fa-solid fa-flask-vial"></i> <span>Research</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'projects' ? 'active' : ''}" data-ve-tab="projects">
            <i class="fa-solid fa-laptop-code"></i> <span>Projects</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'skills' ? 'active' : ''}" data-ve-tab="skills">
            <i class="fa-solid fa-screwdriver-wrench"></i> <span>Skills</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'publications' ? 'active' : ''}" data-ve-tab="publications">
            <i class="fa-solid fa-book-journal-whills"></i> <span>Publications &amp; DOI</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'certifications' ? 'active' : ''}" data-ve-tab="certifications">
            <i class="fa-solid fa-award"></i> <span>Certificates</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'leadership' ? 'active' : ''}" data-ve-tab="leadership">
            <i class="fa-solid fa-users"></i> <span>Leadership &amp; Refs</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'media' ? 'active' : ''}" data-ve-tab="media">
            <i class="fa-solid fa-photo-film"></i> <span>Media &amp; Gallery</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'documents' ? 'active' : ''}" data-ve-tab="documents">
            <i class="fa-solid fa-folder-open"></i> <span>Documents &amp; Slides</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'sections' ? 'active' : ''}" data-ve-tab="sections">
            <i class="fa-solid fa-layer-group"></i> <span>Sections &amp; Order</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'contact' ? 'active' : ''}" data-ve-tab="contact">
            <i class="fa-solid fa-map-location-dot"></i> <span>Map &amp; Contact</span>
          </button>
          <button type="button" class="ve-tab-btn ${this.activeTab === 'customizer' ? 'active' : ''}" data-ve-tab="customizer">
            <i class="fa-solid fa-sliders"></i> <span>Customizer</span>
          </button>
        </div>

        <div class="ve-content-pane">
          ${this.renderActiveTabContent()}
        </div>
      </div>
    `;
  }

  renderActiveTabContent() {
    switch (this.activeTab) {
      case 'identity':
        return this.renderIdentityPane();
      case 'links':
        return renderLinksEditorHtml(this.profile.links || {}, this.profile.displayConfig?.linksVisibility || {});
      case 'updates':
        return this.renderUpdatesPane();
      case 'skills':
        return this.renderSkillsPane();
      case 'leadership':
        return this.renderLeadershipAndRefsPane();
      case 'publications':
        return this.renderPublicationsPane();
      case 'research':
        return this.renderResearchPane();
      case 'projects':
        return this.renderProjectsPane();
      case 'education':
        return this.renderEducationPane();
      case 'experience':
        return this.renderExperiencePane();
      case 'languages':
        return this.renderLanguagesPane();
      case 'certifications':
        return this.renderCertificationsPane();
      case 'media':
        return this.renderMediaPane();
      case 'documents':
        return this.renderDocumentsPane();
      case 'sections':
        return this.renderSectionsManagerPane();
      case 'contact':
        return renderLocationContactEditorHtml(this.profile);
      case 'customizer':
        return this.renderCustomizerPane();
      default:
        return this.renderIdentityPane();
    }
  }

  renderIdentityPane() {
    const id = this.profile.identity || {};
    const metrics = Array.isArray(this.profile.metrics) ? this.profile.metrics : [];
    const hobbies = Array.isArray(this.profile.hobbies) ? this.profile.hobbies : [];
    const statusPills = Array.isArray(id.statusPills) ? id.statusPills : [];

    const metricsHtml = metrics.map((m, idx) => `
      <div class="ve-item-card" data-drag-item="metrics" data-index="${idx}">
        <div class="form-grid-4" style="display:grid;grid-template-columns:80px 1fr 1fr 34px;gap:6px;align-items:center;">
          <input type="text" class="form-input" data-edit-collection="metrics" data-index="${idx}" data-field="value" value="${escapeHtml(m.value || '')}" placeholder="7+">
          <input type="text" class="form-input" data-edit-collection="metrics" data-index="${idx}" data-field="label" value="${escapeHtml(m.label || '')}" placeholder="Research Studies">
          <input type="text" class="form-input" data-edit-collection="metrics" data-index="${idx}" data-field="sublabel" value="${escapeHtml(m.sublabel || '')}" placeholder="1 Accepted • 4 Field">
          <button type="button" class="btn-icon-danger" data-action="delete-metric" data-index="${idx}" title="Delete Metric"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header">
          <h3>Professional Identity, Photos &amp; KPI Stats</h3>
          <p>Upload your Avatar &amp; Hero Banner, fill bio details, status pills, hobbies, and headline KPI cards.</p>
        </div>

        <!-- Direct Photo Upload Cards inside Identity -->
        <div class="form-grid-2" style="margin-bottom:12px;">
          <div class="editor-subcard" style="margin:0;">
            <label class="form-label" for="ve-avatar">Profile Avatar Photo</label>
            <div style="display:flex;align-items:center;gap:8px;">
              ${id.avatar ? `<img src="${escapeHtml(id.avatar)}" alt="Avatar" class="ve-thumb-preview ve-thumb-avatar" onerror="this.style.display='none'">` : ''}
              <input type="text" id="ve-avatar" class="form-input" value="${escapeHtml(id.avatar || '')}" placeholder="Paste URL or Upload...">
            </div>
            <div class="ve-photo-upload-row">
              <label class="btn-sm btn-primary" style="cursor:pointer;">
                <i class="fa-solid fa-upload"></i> Upload Avatar
                <input type="file" id="ve-id-avatar-file" accept="image/*" style="display:none;">
              </label>
              ${id.avatar ? `<button type="button" class="btn-sm btn-outline" id="btn-clear-id-avatar"><i class="fa-solid fa-trash-can"></i> Remove</button>` : ''}
            </div>
          </div>

          <div class="editor-subcard" style="margin:0;">
            <label class="form-label" for="ve-banner">Hero Cover Banner Photo</label>
            <div style="display:flex;align-items:center;gap:8px;">
              ${id.banner ? `<img src="${escapeHtml(id.banner)}" alt="Banner" class="ve-thumb-preview ve-thumb-banner" onerror="this.style.display='none'">` : ''}
              <input type="text" id="ve-banner" class="form-input" value="${escapeHtml(id.banner || '')}" placeholder="Paste URL or Upload...">
            </div>
            <div class="ve-photo-upload-row">
              <label class="btn-sm btn-primary" style="cursor:pointer;">
                <i class="fa-solid fa-image"></i> Upload Banner
                <input type="file" id="ve-id-banner-file" accept="image/*" style="display:none;">
              </label>
              ${id.banner ? `<button type="button" class="btn-sm btn-outline" id="btn-clear-id-banner"><i class="fa-solid fa-trash-can"></i> Remove</button>` : ''}
            </div>
          </div>
        </div>

        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="ve-fullname">Full Name</label>
            <input type="text" id="ve-fullname" class="form-input" value="${escapeHtml(id.fullName || '')}" placeholder="e.g. Dr. Alex Mercer, PhD">
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-shortname">Short / Display Name</label>
            <input type="text" id="ve-shortname" class="form-input" value="${escapeHtml(id.shortName || '')}" placeholder="e.g. Alex">
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="ve-rolebadge">Role Badge / Degree</label>
            <input type="text" id="ve-rolebadge" class="form-input" value="${escapeHtml(id.roleBadge || '')}" placeholder="e.g. Research Fellow / Software Architect">
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-institution">Institution / University</label>
            <input type="text" id="ve-institution" class="form-input" value="${escapeHtml(id.institution || '')}" placeholder="e.g. University of Rajshahi">
          </div>
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="ve-status-pills">Sidebar Status Pills (comma-separated)</label>
            <input type="text" id="ve-status-pills" class="form-input" value="${escapeHtml(statusPills.join(', '))}" placeholder="e.g. DVM Student (L-4, S-2), One Health &amp; AMR">
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-availability">Availability Status</label>
            <input type="text" id="ve-availability" class="form-input" value="${escapeHtml(id.availabilityStatus || '')}" placeholder="e.g. Open for Research Collaborations">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="ve-tagline">Professional Tagline / Headline</label>
          <input type="text" id="ve-tagline" class="form-input" value="${escapeHtml(id.tagline || '')}" placeholder="e.g. Computational Biologist • Full-Stack Engineer">
        </div>
        <div class="form-grid-2">
          <div class="form-group">
            <label class="form-label" for="ve-salutation">About Section Greeting</label>
            <input type="text" id="ve-salutation" class="form-input" value="${escapeHtml(id.salutation || '')}" placeholder="e.g. Hi, This is Alex">
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-quote">Philosophy Quote</label>
            <input type="text" id="ve-quote" class="form-input" value="${escapeHtml(id.quote || '')}" placeholder="e.g. Knowledge. Investigation. Practice. Impact.">
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="ve-bio">Biography Paragraphs (Separate paragraphs with blank lines)</label>
          <textarea id="ve-bio" class="form-textarea" rows="4" placeholder="Write a concise overview of your academic background, research focus, and career milestones...">${escapeHtml((id.bioParagraphs || []).join('\n\n'))}</textarea>
        </div>
        <div class="form-group">
          <label class="form-label" for="ve-hobbies">Interests &amp; Hobbies Pills (comma-separated)</label>
          <input type="text" id="ve-hobbies" class="form-input" value="${escapeHtml(hobbies.map((h) => (typeof h === 'string' ? h : (h.label || h.title || ''))).filter(Boolean).join(', '))}" placeholder="e.g. Wildlife Photography, Culinary Art, Rescue Operations">
        </div>
        <div class="form-grid-3">
          <div class="form-group">
            <label class="form-label" for="ve-email-uni">University / Institutional Email</label>
            <input type="email" id="ve-email-uni" class="form-input" value="${escapeHtml(id.emailUniversity || '')}" placeholder="name@university.edu">
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-phone">Phone Number</label>
            <input type="text" id="ve-phone" class="form-input" value="${escapeHtml(id.phone || '')}" placeholder="+880...">
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-whatsapp">WhatsApp URL</label>
            <input type="text" id="ve-whatsapp" class="form-input" value="${escapeHtml(id.whatsapp || '')}" placeholder="https://wa.me/...">
          </div>
        </div>

        <div class="editor-subcard" style="margin-top:12px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;">
            <div>
              <h4 class="subcard-title" style="margin:0;">KPI Highlight Metric Cards (e.g. 7+ Research Studies)</h4>
              <p class="subcard-sub" style="margin:0;">Appears as crisp clickable metric boxes right below your biography.</p>
            </div>
            <button type="button" class="btn-sm btn-primary" id="btn-add-metric"><i class="fa-solid fa-plus"></i> Add KPI Card</button>
          </div>
          <div id="metrics-list-container" style="margin-top:8px;">
            ${metricsHtml || '<p class="empty-hint" style="margin:4px 0;">No KPI metric cards added yet. Click "+ Add KPI Card".</p>'}
          </div>
        </div>
      </div>
    `;
  }

  renderUpdatesPane() {
    const list = Array.isArray(this.profile.updates) ? this.profile.updates : [];
    const listHtml = list.map((u, idx) => `
      <div class="ve-item-card" data-drag-item="updates" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(u.title || 'Update Milestone')}</span>
            <div class="item-meta">
              <span class="meta-year">${escapeHtml(u.date || '')}</span>
              ${u.badge ? renderBadgePill(u.badge) : ''}
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-update" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="updates" data-index="${idx}" data-field="title" value="${escapeHtml(u.title || '')}" placeholder="Milestone / Announcement headline">
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-input" data-edit-collection="updates" data-index="${idx}" data-field="date" value="${escapeHtml(u.date || '')}" placeholder="2026">
            ${renderBadgeSelectHtml('updates', idx, u.badge)}
          </div>
          <textarea class="form-textarea" style="grid-column:1 / -1;" rows="2" data-edit-collection="updates" data-index="${idx}" data-field="description" placeholder="Brief update summary...">${escapeHtml(u.description || '')}</textarea>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Recent Updates &amp; Auto-Moving Ticker</h3>
            <p>Manage announcements shown inside the scrolling continuous updates ticker.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-update"><i class="fa-solid fa-plus"></i> Add Update</button>
        </div>
        <div class="ve-items-list" id="updates-list-container">
          ${listHtml || '<p class="empty-hint">No updates added yet. Click "+ Add Update" to populate your live scrolling ticker.</p>'}
        </div>
      </div>
    `;
  }

  renderSkillsPane() {
    const skills = this.profile.skills && typeof this.profile.skills === 'object' ? this.profile.skills : {};
    const entries = Object.entries(skills);
    const catsHtml = entries.map(([catKey, cat]) => {
      const tiles = Array.isArray(cat?.skills) ? cat.skills : [];
      const tilesHtml = tiles.map((sk, sIdx) => `
        <div style="display:grid;grid-template-columns:1fr 1.2fr 32px;gap:6px;margin-top:6px;align-items:center;">
          <input type="text" class="form-input ve-skill-field" data-skill-cat="${escapeHtml(catKey)}" data-skill-idx="${sIdx}" data-skill-prop="name" value="${escapeHtml(typeof sk === 'string' ? sk : (sk.name || ''))}" placeholder="Skill name (e.g. Python / PCR)">
          <input type="text" class="form-input ve-skill-field" data-skill-cat="${escapeHtml(catKey)}" data-skill-idx="${sIdx}" data-skill-prop="desc" value="${escapeHtml(typeof sk === 'object' && sk ? (sk.desc || '') : '')}" placeholder="Sub-details (optional)">
          <button type="button" class="btn-icon-danger" data-action="delete-skill-tile" data-skill-cat="${escapeHtml(catKey)}" data-skill-idx="${sIdx}" title="Remove Skill"><i class="fa-solid fa-trash-can"></i></button>
        </div>
      `).join('');

      return `
        <div class="ve-item-card" data-skill-cat-card="${escapeHtml(catKey)}">
          <div class="ve-item-header">
            <div class="item-title-wrap" style="flex:1;">
              <input type="text" class="form-input ve-skill-cat-title" data-skill-cat="${escapeHtml(catKey)}" value="${escapeHtml(cat?.title || catKey)}" placeholder="Skill Category Title">
            </div>
            <div class="item-actions">
              <button type="button" class="btn-sm btn-outline" data-action="add-skill-tile" data-skill-cat="${escapeHtml(catKey)}"><i class="fa-solid fa-plus"></i> Skill</button>
              <button type="button" class="btn-icon-danger" data-action="delete-skill-cat" data-skill-cat="${escapeHtml(catKey)}" title="Delete Category"><i class="fa-solid fa-trash-can"></i></button>
            </div>
          </div>
          <div style="margin-top:6px;">
            ${tilesHtml || '<p class="empty-hint" style="margin:4px 0;">No skills in this category yet. Click "+ Skill".</p>'}
          </div>
        </div>
      `;
    }).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Capabilities &amp; Technical Skills</h3>
            <p>Organize laboratory diagnostics, technical stacks, software, and research domains.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-skill-cat"><i class="fa-solid fa-plus"></i> Add Category</button>
        </div>
        <div class="ve-items-list" id="skills-list-container">
          ${catsHtml || '<p class="empty-hint">No skill categories yet. Click "+ Add Category".</p>'}
        </div>
      </div>
    `;
  }

  renderLeadershipAndRefsPane() {
    const leadership = Array.isArray(this.profile.leadership) ? this.profile.leadership : [];
    const refs = Array.isArray(this.profile.references) ? this.profile.references : [];

    const leadershipHtml = leadership.map((item, idx) => `
      <div class="ve-item-card" data-drag-item="leadership" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(item.title || 'Leadership Role')}</span>
            <div class="item-meta">
              <span class="meta-inst">${escapeHtml(item.organization || '')}</span>
              <span class="meta-year">${escapeHtml(item.period || '')}</span>
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-leadership" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="leadership" data-index="${idx}" data-field="title" value="${escapeHtml(item.title || '')}" placeholder="Role / Position">
          <input type="text" class="form-input" data-edit-collection="leadership" data-index="${idx}" data-field="organization" value="${escapeHtml(item.organization || '')}" placeholder="Organization / Club">
          <input type="text" class="form-input" data-edit-collection="leadership" data-index="${idx}" data-field="period" value="${escapeHtml(item.period || '')}" placeholder="Period">
          ${renderBadgeSelectHtml('leadership', idx, item.badge)}
          <textarea class="form-textarea" style="grid-column:1 / -1;" rows="2" data-edit-collection="leadership" data-index="${idx}" data-field="description" placeholder="Responsibilities &amp; impact...">${escapeHtml(item.description || '')}</textarea>
        </div>
      </div>
    `).join('\n');

    const refsHtml = refs.map((r, idx) => `
      <div class="ve-item-card" data-drag-item="references" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(r.name || 'Academic Referee')}</span>
            <div class="item-meta"><span>${escapeHtml(r.role || '')}</span></div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-reference" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="references" data-index="${idx}" data-field="name" value="${escapeHtml(r.name || '')}" placeholder="Professor / Supervisor Name">
          <input type="text" class="form-input" data-edit-collection="references" data-index="${idx}" data-field="role" value="${escapeHtml(r.role || '')}" placeholder="Title / Department">
          <input type="text" class="form-input" data-edit-collection="references" data-index="${idx}" data-field="institution" value="${escapeHtml(r.institution || '')}" placeholder="University / Institution">
          <input type="text" class="form-input" data-edit-collection="references" data-index="${idx}" data-field="email" value="${escapeHtml(r.email || '')}" placeholder="Email">
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Leadership &amp; Volunteering</h3>
            <p>Institutional leadership roles, student organizations, and community outreach.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-leadership"><i class="fa-solid fa-plus"></i> Add Role</button>
        </div>
        <div class="ve-items-list" id="leadership-list-container" style="margin-bottom:18px;">
          ${leadershipHtml || '<p class="empty-hint">No leadership roles added yet.</p>'}
        </div>

        <div class="pane-header-with-actions">
          <div>
            <h3>Academic &amp; Professional References</h3>
            <p>Departmental mentors, principal investigators, and lab directors.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-reference"><i class="fa-solid fa-plus"></i> Add Reference</button>
        </div>
        <div class="ve-items-list" id="references-list-container">
          ${refsHtml || '<p class="empty-hint">No academic references added yet.</p>'}
        </div>
      </div>
    `;
  }

  renderPublicationsPane() {
    const pubs = Array.isArray(this.profile.publications) ? this.profile.publications : [];
    const listHtml = pubs.map((pub, idx) => `
      <div class="ve-item-card" data-drag-item="publications" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(pub.title || 'Untitled Manuscript')}</span>
            <div class="item-meta">
              ${pub.badge ? renderBadgePill(pub.badge) : ''}
              <span class="meta-year">${escapeHtml(String(pub.year || ''))}</span>
              ${pub.journal ? `<span class="meta-journal">${escapeHtml(pub.journal)}</span>` : ''}
              ${pub.doi ? `<span class="meta-doi">DOI: ${escapeHtml(pub.doi)}</span>` : ''}
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-pub" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="publications" data-index="${idx}" data-field="title" value="${escapeHtml(pub.title || '')}" placeholder="Paper title">
          <input type="text" class="form-input" data-edit-collection="publications" data-index="${idx}" data-field="journal" value="${escapeHtml(pub.journal || '')}" placeholder="Journal / Venue">
          <input type="text" class="form-input" data-edit-collection="publications" data-index="${idx}" data-field="authors" value="${escapeHtml(pub.authors || '')}" placeholder="Authors">
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-input" data-edit-collection="publications" data-index="${idx}" data-field="year" value="${escapeHtml(String(pub.year || ''))}" placeholder="Year" style="max-width:74px;">
            <input type="text" class="form-input" data-edit-collection="publications" data-index="${idx}" data-field="doi" value="${escapeHtml(pub.doi || '')}" placeholder="DOI">
            ${renderBadgeSelectHtml('publications', idx, pub.badge)}
          </div>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Scientific Publications &amp; Auto-Filler</h3>
            <p>1-Click instant fetch via Crossref DOI or ORCID Public Works.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-manual-pub">
            <i class="fa-solid fa-plus"></i> Manual Paper
          </button>
        </div>

        <div class="auto-filler-box">
          <div class="filler-row">
            <div class="filler-input-wrap">
              <label class="form-label" for="input-doi-fetch">1-Click DOI Fetcher (Crossref)</label>
              <div class="input-with-button">
                <input type="text" id="input-doi-fetch" class="form-input" placeholder="e.g. 10.1016/j.onehlt.2024.10042">
                <button type="button" class="btn-primary" id="btn-fetch-doi"><i class="fa-solid fa-bolt"></i> Fetch DOI</button>
              </div>
            </div>
            <div class="filler-input-wrap">
              <label class="form-label" for="input-orcid-fetch">ORCID Import (Public Works)</label>
              <div class="input-with-button">
                <input type="text" id="input-orcid-fetch" class="form-input" placeholder="e.g. 0000-0002-1825-0097">
                <button type="button" class="btn-primary" id="btn-fetch-orcid"><i class="fa-solid fa-cloud-arrow-down"></i> Import Works</button>
              </div>
            </div>
          </div>
          <div id="doi-fetch-status" class="fetch-status-msg" style="display: none;"></div>
        </div>

        <div class="ve-items-list" id="publications-list-container">
          ${listHtml || '<p class="empty-hint">No publications added yet. Paste a DOI or click Manual Paper above.</p>'}
        </div>
      </div>
    `;
  }

  renderResearchPane() {
    const list = Array.isArray(this.profile.research) ? this.profile.research : [];
    const listHtml = list.map((res, idx) => `
      <div class="ve-item-card" data-drag-item="research" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(res.title || 'Untitled Research')}</span>
            <div class="item-meta">
              ${res.badge ? renderBadgePill(res.badge) : ''}
              ${res.category ? `<span class="pill-badge pill-info">${escapeHtml(res.category)}</span>` : ''}
              <span class="meta-year">${escapeHtml(res.period || '')}</span>
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-research" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="research" data-index="${idx}" data-field="title" value="${escapeHtml(res.title || '')}" placeholder="Research title">
          <input type="text" class="form-input" data-edit-collection="research" data-index="${idx}" data-field="role" value="${escapeHtml(res.role || '')}" placeholder="Role (e.g. Principal Investigator)">
          <input type="text" class="form-input" data-edit-collection="research" data-index="${idx}" data-field="institution" value="${escapeHtml(res.institution || '')}" placeholder="Institution / Lab">
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-input" data-edit-collection="research" data-index="${idx}" data-field="period" value="${escapeHtml(res.period || '')}" placeholder="Period">
            ${renderBadgeSelectHtml('research', idx, res.badge)}
          </div>
          <textarea class="form-textarea" style="grid-column:1 / -1;" rows="2" data-edit-collection="research" data-index="${idx}" data-field="summary" placeholder="Summary of methods and findings...">${escapeHtml(res.summary || '')}</textarea>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Scientific Research Studies</h3>
            <p>Peer-reviewed protocols, clinical trials, epidemiology surveillance, and meta-analyses.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-research"><i class="fa-solid fa-plus"></i> Add Research</button>
        </div>
        <div class="ve-items-list" id="research-list-container">
          ${listHtml || '<p class="empty-hint">No research studies added yet. Click "+ Add Research" above.</p>'}
        </div>
      </div>
    `;
  }

  renderProjectsPane() {
    const list = Array.isArray(this.profile.projects) ? this.profile.projects : [];
    const listHtml = list.map((proj, idx) => `
      <div class="ve-item-card" data-drag-item="projects" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(proj.title || 'Untitled Project')}</span>
            <div class="item-meta">
              ${proj.badge ? renderBadgePill(proj.badge) : ''}
              ${proj.category ? `<span class="pill-badge pill-info">${escapeHtml(proj.category)}</span>` : ''}
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-project" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="projects" data-index="${idx}" data-field="title" value="${escapeHtml(proj.title || '')}" placeholder="Project title">
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-input" data-edit-collection="projects" data-index="${idx}" data-field="category" value="${escapeHtml(proj.category || '')}" placeholder="Category">
            ${renderBadgeSelectHtml('projects', idx, proj.badge)}
          </div>
          <input type="text" class="form-input" data-edit-collection="projects" data-index="${idx}" data-field="linkDemo" value="${escapeHtml(proj.linkDemo || '')}" placeholder="Live Demo URL">
          <input type="text" class="form-input" data-edit-collection="projects" data-index="${idx}" data-field="linkCode" value="${escapeHtml(proj.linkCode || '')}" placeholder="Source Code URL">
          <textarea class="form-textarea" style="grid-column:1 / -1;" rows="2" data-edit-collection="projects" data-index="${idx}" data-field="description" placeholder="Project overview and architecture...">${escapeHtml(proj.description || '')}</textarea>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Scientific Platforms &amp; Software Projects</h3>
            <p>Web tools, open-source computational pipelines, and mobile health apps.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-project"><i class="fa-solid fa-plus"></i> Add Project</button>
        </div>
        <div class="ve-items-list" id="projects-list-container">
          ${listHtml || '<p class="empty-hint">No projects added yet. Click "+ Add Project" above.</p>'}
        </div>
      </div>
    `;
  }

  renderEducationPane() {
    const list = Array.isArray(this.profile.education) ? this.profile.education : [];
    const listHtml = list.map((edu, idx) => `
      <div class="ve-item-card" data-drag-item="education" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(edu.degree || 'Degree')}</span>
            <div class="item-meta">
              <span class="meta-inst">${escapeHtml(edu.institution || '')}</span>
              <span class="meta-year">${escapeHtml(edu.period || '')}</span>
              ${edu.badge ? renderBadgePill(edu.badge) : ''}
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-education" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="education" data-index="${idx}" data-field="degree" value="${escapeHtml(edu.degree || '')}" placeholder="Degree (e.g. PhD / MSc / BSc)">
          <input type="text" class="form-input" data-edit-collection="education" data-index="${idx}" data-field="institution" value="${escapeHtml(edu.institution || '')}" placeholder="University / Institution">
          <input type="text" class="form-input" data-edit-collection="education" data-index="${idx}" data-field="period" value="${escapeHtml(edu.period || '')}" placeholder="Period (e.g. 2022 – 2026)">
          ${renderBadgeSelectHtml('education', idx, edu.badge)}
          <textarea class="form-textarea" style="grid-column:1 / -1;" rows="2" data-edit-collection="education" data-index="${idx}" data-field="details" placeholder="Thesis topic or honors...">${escapeHtml(edu.details || '')}</textarea>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Education Timeline</h3>
            <p>Academic degrees, universities, semesters, and clinical milestones.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-education"><i class="fa-solid fa-plus"></i> Add Degree</button>
        </div>
        <div class="ve-items-list" id="education-list-container">
          ${listHtml || '<p class="empty-hint">No education records added yet. Click "+ Add Degree" above.</p>'}
        </div>
      </div>
    `;
  }

  renderExperiencePane() {
    const list = Array.isArray(this.profile.workExperience) ? this.profile.workExperience : [];
    const listHtml = list.map((item, idx) => `
      <div class="ve-item-card" data-drag-item="workExperience" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(item.position || 'Untitled Position')}</span>
            <div class="item-meta">
              <span class="meta-inst">${escapeHtml([item.employer, item.location].filter(Boolean).join(', '))}</span>
              <span class="meta-year">${escapeHtml(item.period || '')}</span>
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-experience" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="workExperience" data-index="${idx}" data-field="position" value="${escapeHtml(item.position || '')}" placeholder="Position / Job title">
          <input type="text" class="form-input" data-edit-collection="workExperience" data-index="${idx}" data-field="employer" value="${escapeHtml(item.employer || '')}" placeholder="Employer">
          <input type="text" class="form-input" data-edit-collection="workExperience" data-index="${idx}" data-field="location" value="${escapeHtml(item.location || '')}" placeholder="City, Country">
          <input type="text" class="form-input" data-edit-collection="workExperience" data-index="${idx}" data-field="period" value="${escapeHtml(item.period || '')}" placeholder="Period (e.g. 2022 – Present)">
          <textarea class="form-textarea" style="grid-column:1 / -1;" rows="3" data-edit-collection="workExperience" data-index="${idx}" data-field="summary" placeholder="Responsibilities and achievements">${escapeHtml(item.summary || '')}</textarea>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Work Experience</h3>
            <p>Add positions, employers, dates, and measurable responsibilities or achievements.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-experience"><i class="fa-solid fa-plus"></i> Add Position</button>
        </div>
        <div class="ve-items-list" id="experience-list-container">
          ${listHtml || '<p class="empty-hint">No work experience added yet. Click "+ Add Position" above.</p>'}
        </div>
      </div>
    `;
  }

  renderLanguagesPane() {
    const languages = Array.isArray(this.profile.languages) ? this.profile.languages : [];
    const proficiencyFields = [
      { field: 'listening', legacyFields: ['listen'], label: 'Listening' },
      { field: 'reading', legacyFields: ['read'], label: 'Reading' },
      { field: 'spokenInteraction', legacyFields: ['speakInteraction', 'speak'], label: 'Spoken interaction' },
      { field: 'spokenProduction', legacyFields: ['speakProduction', 'speak'], label: 'Spoken production' },
      { field: 'writing', legacyFields: ['write'], label: 'Writing' }
    ];
    const renderLevelSelect = (language, idx, field) => {
      const currentLevel = language[field.field]
        || field.legacyFields.map((legacyField) => language[legacyField]).find(Boolean)
        || '';
      const options = CEFR_LEVEL_OPTIONS.map((level) => `
        <option value="${level.value}" ${currentLevel === level.value ? 'selected' : ''}>${level.label}</option>
      `).join('');
      const languageLabel = language.name || `Language ${idx + 1}`;
      return `
        <label class="form-label">
          ${field.label}
          <select class="form-select" data-edit-collection="languages" data-index="${idx}" data-field="${field.field}" aria-label="${escapeHtml(languageLabel)} - ${field.label} level">
            <option value="">Not stated</option>
            ${options}
          </select>
        </label>
      `;
    };
    const listHtml = languages.map((language, idx) => `
      <div class="ve-item-card" data-drag-item="languages" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(language.name || 'Language')}</span>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-danger" data-action="delete-language" data-index="${idx}" title="Delete language">
              <i class="fa-solid fa-trash-can"></i>
            </button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <label class="form-label">
            Language
            <input type="text" class="form-input" data-edit-collection="languages" data-index="${idx}" data-field="name" value="${escapeHtml(language.name || '')}" placeholder="e.g. English">
          </label>
          ${proficiencyFields.map((field) => renderLevelSelect(language, idx, field)).join('')}
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Languages &amp; CEFR Proficiency</h3>
            <p>Enter only levels you can support. Leave any unassessed skill as "Not stated".</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-language"><i class="fa-solid fa-plus"></i> Add language</button>
        </div>
        <div class="ve-items-list" id="languages-list-container">
          ${listHtml || '<p class="empty-hint">No languages added. Add a language and enter its CEFR levels.</p>'}
        </div>
      </div>
    `;
  }

  renderCertificationsPane() {
    const list = Array.isArray(this.profile.certifications) ? this.profile.certifications : [];
    const listHtml = list.map((cert, idx) => `
      <div class="ve-item-card" data-drag-item="certifications" data-index="${idx}" draggable="true">
        <div class="ve-item-header">
          <div class="drag-handle" data-drag-handle="true"><i class="fa-solid fa-grip-vertical"></i></div>
          <div class="item-title-wrap">
            <span class="item-title">${escapeHtml(cert.title || 'Certification')}</span>
            <div class="item-meta">
              <span class="meta-inst">${escapeHtml(cert.issuer || cert.organization || '')}</span>
              <span class="meta-year">${escapeHtml(cert.date || '')}</span>
              ${cert.badge ? renderBadgePill(cert.badge) : ''}
            </div>
          </div>
          <div class="item-actions">
            <button type="button" class="btn-icon-subtle" data-action="move-up" title="Move Up"><i class="fa-solid fa-arrow-up"></i></button>
            <button type="button" class="btn-icon-subtle" data-action="move-down" title="Move Down"><i class="fa-solid fa-arrow-down"></i></button>
            <button type="button" class="btn-icon-danger" data-action="delete-certification" data-index="${idx}" title="Delete"><i class="fa-solid fa-trash-can"></i></button>
          </div>
        </div>
        <div class="form-grid-2" style="margin-top:8px;">
          <input type="text" class="form-input" data-edit-collection="certifications" data-index="${idx}" data-field="title" value="${escapeHtml(cert.title || '')}" placeholder="Certificate title">
          <input type="text" class="form-input" data-edit-collection="certifications" data-index="${idx}" data-field="issuer" value="${escapeHtml(cert.issuer || cert.organization || '')}" placeholder="Issuing organization">
          <input type="text" class="form-input" data-edit-collection="certifications" data-index="${idx}" data-field="date" value="${escapeHtml(cert.date || '')}" placeholder="Issue date">
          <div style="display:flex;gap:6px;">
            <input type="text" class="form-input" data-edit-collection="certifications" data-index="${idx}" data-field="credentialUrl" value="${escapeHtml(cert.credentialUrl || '')}" placeholder="Credential URL">
            ${renderBadgeSelectHtml('certifications', idx, cert.badge)}
          </div>
        </div>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Certifications, Credentials &amp; Training</h3>
            <p>Verified certificates with credential IDs and external verification links.</p>
          </div>
          <button type="button" class="btn-sm btn-primary" id="btn-add-certification"><i class="fa-solid fa-plus"></i> Add Certificate</button>
        </div>
        <div class="ve-items-list" id="certifications-list-container">
          ${listHtml || '<p class="empty-hint">No certifications added yet. Click "+ Add Certificate" above.</p>'}
        </div>
      </div>
    `;
  }

  renderMediaPane() {
    const id = this.profile.identity || {};
    return `
      <div class="ve-section-pane">
        <div class="pane-header">
          <h3>Media, Avatars &amp; Photo Gallery</h3>
          <p>Single &amp; multi-file drag-and-drop uploader with consent-based 24-bit optimization and Undo Original.</p>
        </div>
        <div class="form-grid-2" style="margin-bottom: 20px;">
          <div class="form-group">
            <label class="form-label" for="ve-avatar-media">Profile Avatar (URL or File)</label>
            <div style="display:flex; gap:8px;">
              <input type="text" id="ve-avatar-media" class="form-input" value="${escapeHtml(id.avatar || '')}" placeholder="Paste URL or upload image">
              <label class="btn-sm btn-subtle" style="display:inline-flex; align-items:center; cursor:pointer; white-space:nowrap;">
                <i class="fa-solid fa-upload"></i> Upload
                <input type="file" id="ve-avatar-file" accept="image/*" style="display:none;">
              </label>
            </div>
          </div>
          <div class="form-group">
            <label class="form-label" for="ve-banner-media">Hero Banner (URL or File)</label>
            <div style="display:flex; gap:8px;">
              <input type="text" id="ve-banner-media" class="form-input" value="${escapeHtml(id.banner || '')}" placeholder="Paste URL or upload banner">
              <label class="btn-sm btn-subtle" style="display:inline-flex; align-items:center; cursor:pointer; white-space:nowrap;">
                <i class="fa-solid fa-upload"></i> Upload
                <input type="file" id="ve-banner-file" accept="image/*" style="display:none;">
              </label>
            </div>
          </div>
        </div>
        <div id="ve-gallery-manager-mount">
          ${renderMediaManagerHtml(this.profile.gallery || [], {
            title: 'Portfolio Photo Gallery',
            description: 'Drag & drop photos from explorer. Reorder with handles or arrows.',
            context: 'gallery'
          })}
        </div>
      </div>
    `;
  }

  renderDocumentsPane() {
    return `
      <div class="ve-section-pane">
        <div class="pane-header">
          <h3>Titled Documents, Briefs &amp; Presentations</h3>
          <p>Attach Google Drive slides, presentations, Word docs, and direct PDFs with inline previews.</p>
        </div>
        <div id="ve-docs-manager-mount">
          ${renderDocsManagerHtml(this.profile.documents || [], {
            title: 'Master Portfolio Documents & Presentations',
            description: 'Direct PDFs or Google Drive links with smart embed conversions.',
            sectionTag: 'General'
          })}
        </div>
      </div>
    `;
  }

  renderSectionsManagerPane() {
    const cfg = this.profile.displayConfig || {};
    const visibility = cfg.sectionVisibility || {};
    const currentOrder = Array.isArray(cfg.sectionOrder) && cfg.sectionOrder.length > 0 ? cfg.sectionOrder : DEFAULT_SECTION_ORDER;
    const customSections = Array.isArray(this.profile.customSections) ? this.profile.customSections : [];
    const cvProfiles = getCvProfiles(this.profile);
    const activeCvProf = cvProfiles.find((p) => p.id === this.activeCvProfileId) || cvProfiles[0];
    const includedCvSecs = Array.isArray(activeCvProf?.includedSections) ? activeCvProf.includedSections : CV_TOGGLE_SECTIONS.map((s) => s.key);

    const SECTION_LABELS = {
      banner: { label: 'Hero Cover Banner Card', icon: 'fa-solid fa-panorama', desc: 'Top hero banner image with animated perimeter gradient' },
      about: { label: 'About & Biography', icon: 'fa-solid fa-user', desc: 'Personal bio, institution and KPI stat cards' },
      education: { label: 'Education Timeline', icon: 'fa-solid fa-graduation-cap', desc: 'Degrees, institutions, and clinical milestones' },
      updates: { label: 'Recent Updates (Auto-moving Ticker)', icon: 'fa-solid fa-bullhorn', desc: 'Dynamic continuous scroll feed' },
      research: { label: 'Scientific Research', icon: 'fa-solid fa-flask-vial', desc: 'Protocols, clinical studies, and surveillance' },
      projects: { label: 'Projects & Platforms', icon: 'fa-solid fa-laptop-code', desc: 'Software systems, web platforms, and mobile apps' },
      skills: { label: 'Competencies & Skills', icon: 'fa-solid fa-layer-group', desc: 'Domain and technical capabilities' },
      publications: { label: 'Publications & DOI', icon: 'fa-solid fa-book-journal-whills', desc: 'Peer-reviewed papers with Crossref/ORCID' },
      certifications: { label: 'Certificates & Credentials', icon: 'fa-solid fa-award', desc: 'Verified courses, training, and diagnostics' },
      leadership: { label: 'Leadership & Volunteering', icon: 'fa-solid fa-hand-holding-heart', desc: 'Executive roles, rescue, and social initiatives' },
      gallery: { label: 'Photo Gallery & Field Slideshow', icon: 'fa-solid fa-photo-film', desc: 'Panoramic marquee flow and categorized photos' },
      references: { label: 'Academic References', icon: 'fa-solid fa-user-check', desc: 'Professors, mentors, and lab directors' },
      documents: { label: 'Documents, Briefs & Slides', icon: 'fa-solid fa-folder-open', desc: 'Google Drive slides, PDFs & pitch decks' },
      contact: { label: 'Location Map & Contact', icon: 'fa-solid fa-map-location-dot', desc: 'Interactive pinpoint map and direct reachout' },
      closingCard: { label: 'Closing Appreciation Card', icon: 'fa-solid fa-sparkles', desc: 'Bottom thank-you banner with animated gradient border' }
    };

    const activeSections = currentOrder.filter((s) => SECTION_LABELS[s]);

    const listHtml = activeSections.map((secKey, idx) => {
      const meta = SECTION_LABELS[secKey] || { label: secKey, icon: 'fa-solid fa-layer-group', desc: '' };
      const isVisible = visibility[secKey] !== false;

      return `
        <div class="ve-item-card section-manage-card ${isVisible ? '' : 'section-hidden'}" data-section-key="${secKey}" data-index="${idx}">
          <div class="ve-item-header">
            <div class="item-title-wrap">
              <i class="${meta.icon} section-icon-tag" style="color: var(--primary);"></i>
              <div>
                <strong class="item-title">${escapeHtml(meta.label)}</strong>
                <p class="section-desc-sub">${escapeHtml(meta.desc)}</p>
              </div>
            </div>
            <div class="item-actions">
              <button type="button" class="btn-micro ${isVisible ? 'btn-subtle' : 'btn-outline'}" data-action="toggle-section-visibility" data-section="${secKey}" title="${isVisible ? 'Hide this section' : 'Show this section'}">
                <i class="fa-solid ${isVisible ? 'fa-eye' : 'fa-eye-slash'}"></i> <span>${isVisible ? 'Visible' : 'Hidden'}</span>
              </button>
              <button type="button" class="btn-icon-subtle" data-action="move-section-up" data-index="${idx}" title="Move Up" ${idx === 0 ? 'disabled' : ''}>
                <i class="fa-solid fa-arrow-up"></i>
              </button>
              <button type="button" class="btn-icon-subtle" data-action="move-section-down" data-index="${idx}" title="Move Down" ${idx === activeSections.length - 1 ? 'disabled' : ''}>
                <i class="fa-solid fa-arrow-down"></i>
              </button>
              <button type="button" class="btn-icon-danger" data-action="delete-section" data-section="${secKey}" title="Permanently Delete Section">
                <i class="fa-solid fa-trash-can"></i>
              </button>
            </div>
          </div>
        </div>
      `;
    }).join('\n');

    const customHtml = customSections.map((sec, idx) => `
      <div class="ve-item-card" data-custom-section-index="${idx}">
        <div class="ve-item-header">
          <div class="item-title-wrap">
            <i class="fa-solid fa-layer-group" style="color:var(--primary);"></i>
            <input type="text" class="form-input" data-custom-sec-field="title" data-index="${idx}" value="${escapeHtml(sec.title || '')}" placeholder="Section title">
          </div>
          <button type="button" class="btn-icon-danger" data-action="delete-custom-section" data-index="${idx}" title="Delete Custom Section">
            <i class="fa-solid fa-trash-can"></i>
          </button>
        </div>
        <textarea class="form-textarea" style="margin-top:8px;" rows="2" data-custom-sec-field="content" data-index="${idx}" placeholder="Section content or highlights...">${escapeHtml(sec.content || '')}</textarea>
      </div>
    `).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header-with-actions">
          <div>
            <h3>Sections &amp; Layout Manager</h3>
            <p>Add, reorder, hide, or delete portfolio &amp; CV sections.</p>
          </div>
          <div class="add-section-dropdown-wrap">
            <select id="select-add-section" class="form-select" style="max-width: 240px;">
              <option value="">+ Add Section...</option>
              ${Object.entries(SECTION_LABELS).map(([k, v]) => `
                <option value="${k}">${escapeHtml(v.label)}</option>
              `).join('')}
            </select>
          </div>
        </div>

        <div style="display:flex;gap:8px;margin-bottom:12px;">
          <input type="text" id="input-custom-section-title" class="form-input" placeholder="New custom section title (e.g. Grants &amp; Patents)">
          <button type="button" class="btn-sm btn-primary" id="btn-add-custom-section" style="white-space:nowrap;">
            <i class="fa-solid fa-plus"></i> Add Custom Section
          </button>
        </div>

        <div class="ve-items-list" id="sections-list-container">
          ${listHtml}
          ${customHtml}
        </div>

        <div class="see-all-limits-box" style="margin-top:16px;">
          <h4>CV Section Toggles (${escapeHtml(activeCvProf?.name || 'Active CV')})</h4>
          <p class="sub-hint">Control which sections appear inside the rendered CV &amp; Resume templates.</p>
          <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:8px;">
            ${CV_TOGGLE_SECTIONS.map((s) => {
              const checked = includedCvSecs.includes(s.key);
              return `
                <label class="toggle-pill" style="display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px solid var(--border-subtle);border-radius:6px;cursor:pointer;font-size:0.76rem;">
                  <input type="checkbox" class="ve-cv-section-toggle" data-cv-section="${s.key}" ${checked ? 'checked' : ''}>
                  <span>${escapeHtml(s.label)}</span>
                </label>
              `;
            }).join('')}
          </div>
        </div>
      </div>
    `;
  }

  renderCustomizerPane() {
    const cfg = this.profile.displayConfig || {};
    const themeTokens = cfg.themeTokens || {};
    const rawLimit = cfg.seeAllLimit;
    const seeAllLimit = typeof rawLimit === 'number'
      ? { research: rawLimit, projects: rawLimit, publications: rawLimit, certifications: rawLimit }
      : (rawLimit && typeof rawLimit === 'object' ? rawLimit : { research: 3, projects: 3, publications: 4, certifications: 6 });
    const gridCols = cfg.cardGridColumns || (cfg.gridColumns ? `${cfg.gridColumns}x` : '2x');
    const gradientBorders = cfg.gradientBorders || cfg.perimeterGradient || 'hero';
    const activePortTpl = this.activePortfolioTemplateId || cfg.portfolioTemplateId || 'acad-flagship';
    const activeCvTpl = this.activeCvTemplateId || cfg.cvTemplateId || 'cv-acad-flagship';
    const fontFamily = themeTokens.fontFamily || cfg.fontFamily || 'Plus Jakarta Sans';
    const activeColorTheme = themeTokens.theme || cfg.theme || 'dark';
    const portfolioStyle = cfg.portfolioStyle || {};

    const portTemplatesHtml = PORTFOLIO_CATALOG.map((t) => {
      const isSelected = t.id === activePortTpl;
      return `
        <div class="template-pick-card ${isSelected ? 'selected' : ''}" data-pick-portfolio="${t.id}">
          <div class="pick-card-header">
            <span class="pick-name">${escapeHtml(t.name)}</span>
            ${t.id === 'acad-flagship' ? '<span class="pill-badge pill-gold">#1 Recommended</span>' : ''}
          </div>
          <span class="pick-category">${escapeHtml(t.category)}</span>
        </div>
      `;
    }).join('\n');

    const cvTemplatesHtml = CV_CATALOG.map((t) => {
      const isSelected = t.id === activeCvTpl;
      return `
        <div class="template-pick-card ${isSelected ? 'selected' : ''}" data-pick-cv="${t.id}">
          <div class="pick-card-header">
            <span class="pick-name">${escapeHtml(t.name)}</span>
            ${t.id === 'cv-acad-flagship' ? '<span class="pill-badge pill-gold">#1 Flagship</span>' : ''}
          </div>
          <span class="pick-category">${escapeHtml(t.category)}</span>
        </div>
      `;
    }).join('\n');

    return `
      <div class="ve-section-pane">
        <div class="pane-header">
          <h3>Portfolio &amp; CV Customization Drawer</h3>
          <p>Fine-tune colors, fonts, grid columns, animated gradient borders, and template archetypes.</p>
        </div>

        <div class="editor-subcard portfolio-layout-settings">
          <h4>Portfolio Page Layout</h4>
          <div class="form-grid-3">
            <div class="form-group">
              <label class="form-label" for="ve-portfolio-font-scale">Text size <output id="ve-portfolio-font-scale-value">${portfolioStyle.fontScale || 100}%</output></label>
              <input id="ve-portfolio-font-scale" type="range" min="80" max="120" step="1" value="${portfolioStyle.fontScale || 100}">
            </div>
            <div class="form-group">
              <label class="form-label" for="ve-portfolio-margin">Page side margin <output id="ve-portfolio-margin-value">${portfolioStyle.marginPx || 20} px</output></label>
              <input id="ve-portfolio-margin" type="range" min="8" max="48" step="1" value="${portfolioStyle.marginPx || 20}">
            </div>
            <div class="form-group">
              <label class="form-label" for="ve-portfolio-content-width">Content width <output id="ve-portfolio-content-width-value">${portfolioStyle.contentWidth || 1320} px</output></label>
              <input id="ve-portfolio-content-width" type="range" min="900" max="1500" step="10" value="${portfolioStyle.contentWidth || 1320}">
            </div>
            <div class="form-group">
              <label class="form-label" for="ve-portfolio-avatar-size">Profile image size <output id="ve-portfolio-avatar-size-value">${portfolioStyle.avatarSize || 110} px</output></label>
              <input id="ve-portfolio-avatar-size" type="range" min="70" max="180" step="2" value="${portfolioStyle.avatarSize || 110}">
            </div>
          </div>
          <small>Settings save with your workspace and apply to portfolio preview and export.</small>
        </div>

        <div class="customizer-grid">
          <div class="form-group">
            <label class="form-label">Card Grid Columns (Desktop)</label>
            <div class="segmented-control" id="control-grid-cols">
              <button type="button" class="seg-btn ${gridCols === '1x' ? 'active' : ''}" data-val="1x">1x Wide</button>
              <button type="button" class="seg-btn ${gridCols === '2x' ? 'active' : ''}" data-val="2x">2x Standard</button>
              <button type="button" class="seg-btn ${gridCols === '3x' ? 'active' : ''}" data-val="3x">3x Compact</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Animated Gradient Border Accent</label>
            <div class="segmented-control" id="control-gradient-borders">
              <button type="button" class="seg-btn ${gradientBorders === 'both' || gradientBorders === 'all' || gradientBorders === 'active' ? 'active' : ''}" data-val="both">Both Hero &amp; Closing</button>
              <button type="button" class="seg-btn ${gradientBorders === 'hero' ? 'active' : ''}" data-val="hero">Hero Only</button>
              <button type="button" class="seg-btn ${gradientBorders === 'closing' ? 'active' : ''}" data-val="closing">Closing Only</button>
              <button type="button" class="seg-btn ${gradientBorders === 'off' ? 'active' : ''}" data-val="off">Off</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Primary Accent Color</label>
            <div class="color-picker-row">
              <input type="color" id="ve-primary-color" class="color-input" value="${escapeHtml(themeTokens.primaryColor || cfg.accentColor || '#0d9488')}">
              <input type="text" id="ve-primary-color-text" class="form-input" value="${escapeHtml(themeTokens.primaryColor || cfg.accentColor || '#0d9488')}">
            </div>
          </div>

          <div class="form-group">
            <label class="form-label">Default Color Mode</label>
            <div class="segmented-control" id="control-theme-mode">
              <button type="button" class="seg-btn ${activeColorTheme === 'dark' ? 'active' : ''}" data-val="dark">Dark Theme</button>
              <button type="button" class="seg-btn ${activeColorTheme === 'light' ? 'active' : ''}" data-val="light">Light Theme</button>
            </div>
          </div>

          <div class="form-group">
            <label class="form-label" for="ve-font-family">Typography Pairing</label>
            <select id="ve-font-family" class="form-select">
              <option value="Plus Jakarta Sans" ${fontFamily === 'Plus Jakarta Sans' ? 'selected' : ''}>Plus Jakarta Sans</option>
              <option value="Inter" ${fontFamily === 'Inter' ? 'selected' : ''}>Inter</option>
              <option value="Space Grotesk" ${fontFamily === 'Space Grotesk' ? 'selected' : ''}>Space Grotesk</option>
              <option value="JetBrains Mono" ${fontFamily === 'JetBrains Mono' ? 'selected' : ''}>JetBrains Mono</option>
              <option value="Merriweather" ${fontFamily === 'Merriweather' ? 'selected' : ''}>Merriweather</option>
            </select>
          </div>

          <div class="effects-motion-drawer" style="grid-column: 1 / -1; background: var(--bg-surface-elevated, #f8fafc); border: 1px solid var(--border-subtle, #e2e8f0); border-radius: 10px; padding: 14px; margin-top: 8px;">
            <div style="display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px;">
              <h4 style="font-size: 0.88rem; font-weight: 700; color: var(--text-main); display: flex; align-items: center; gap: 7px; margin: 0;">
                <i class="fa-solid fa-sliders" style="color: var(--primary);"></i>
                Visual Effects &amp; Motion Controls
              </h4>
              <span class="pill-badge pill-info" style="font-size: 0.68rem;">Live Reactive Sync</span>
            </div>
            <div class="form-grid-3">
              <div class="form-group">
                <label class="form-label" for="ve-effect-glow">Border &amp; Radiant Glow</label>
                <select id="ve-effect-glow" class="form-select">
                  <option value="vibrant" ${(cfg.effects?.glow !== 'subtle' && cfg.effects?.glow !== 'off') ? 'selected' : ''}>Vibrant Radiant Glow (Flagship)</option>
                  <option value="subtle" ${cfg.effects?.glow === 'subtle' ? 'selected' : ''}>Subtle Minimal Glow</option>
                  <option value="off" ${cfg.effects?.glow === 'off' ? 'selected' : ''}>Disabled (Clean Flat)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="ve-motion-ticker">Updates Ticker Motion</label>
                <select id="ve-motion-ticker" class="form-select">
                  <option value="22s" ${(cfg.motion?.ticker !== '30s' && cfg.motion?.ticker !== '14s' && cfg.motion?.ticker !== 'off') ? 'selected' : ''}>Continuous Smooth (22s)</option>
                  <option value="30s" ${cfg.motion?.ticker === '30s' ? 'selected' : ''}>Relaxed Slow (30s)</option>
                  <option value="14s" ${cfg.motion?.ticker === '14s' ? 'selected' : ''}>Snappy Fast (14s)</option>
                  <option value="off" ${cfg.motion?.ticker === 'off' ? 'selected' : ''}>Static (No Auto-Scroll)</option>
                </select>
              </div>
              <div class="form-group">
                <label class="form-label" for="ve-motion-marquee">Gallery Marquee Speed</label>
                <select id="ve-motion-marquee" class="form-select">
                  <option value="110s" ${(cfg.motion?.marquee !== '160s' && cfg.motion?.marquee !== '60s' && cfg.motion?.marquee !== 'off') ? 'selected' : ''}>Panoramic Flow (110s)</option>
                  <option value="160s" ${cfg.motion?.marquee === '160s' ? 'selected' : ''}>Gentle Slow (160s)</option>
                  <option value="60s" ${cfg.motion?.marquee === '60s' ? 'selected' : ''}>Active Fast (60s)</option>
                  <option value="off" ${cfg.motion?.marquee === 'off' ? 'selected' : ''}>Static (No Auto-Scroll)</option>
                </select>
              </div>
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:10px;margin-top:12px;padding-top:10px;border-top:1px solid var(--border-subtle);">
              <label class="toggle-pill" style="padding:6px 10px;font-size:0.76rem;">
                <input type="checkbox" id="chk-hero-border" ${cfg.effects?.heroBorder !== false ? 'checked' : ''}>
                <span>Hero Banner Animated Gradient Halo</span>
              </label>
              <label class="toggle-pill" style="padding:6px 10px;font-size:0.76rem;">
                <input type="checkbox" id="chk-closing-border" ${cfg.effects?.closingBorder !== false ? 'checked' : ''}>
                <span>Closing Card Animated Gradient Halo</span>
              </label>
              <label class="toggle-pill" style="padding:6px 10px;font-size:0.76rem;">
                <input type="checkbox" id="chk-show-banner" ${cfg.sectionVisibility?.banner !== false ? 'checked' : ''}>
                <span>Show Hero Cover Banner</span>
              </label>
              <label class="toggle-pill" style="padding:6px 10px;font-size:0.76rem;">
                <input type="checkbox" id="chk-show-closing" ${cfg.sectionVisibility?.closingCard !== false ? 'checked' : ''}>
                <span>Show Closing Card</span>
              </label>
              <label class="toggle-pill" style="padding:6px 10px;font-size:0.76rem;">
                <input type="checkbox" id="chk-show-cv-pill" ${cfg.showFloatingCvPill !== false ? 'checked' : ''}>
                <span>Floating Download CV Pill</span>
              </label>
            </div>
          </div>
        </div>

        <div class="see-all-limits-box">
          <h4>Initial "See All" Item Limits</h4>
          <p class="sub-hint">Set how many items show before the "See All" expander button appears.</p>
          <div class="form-grid-4">
            <div class="form-group">
              <label class="form-label" for="limit-research">Research Studies</label>
              <select id="limit-research" class="form-select">
                <option value="2" ${seeAllLimit.research === 2 ? 'selected' : ''}>2 items</option>
                <option value="3" ${seeAllLimit.research === 3 ? 'selected' : ''}>3 items (Default)</option>
                <option value="4" ${seeAllLimit.research === 4 ? 'selected' : ''}>4 items</option>
                <option value="6" ${seeAllLimit.research === 6 ? 'selected' : ''}>6 items</option>
                <option value="999" ${seeAllLimit.research >= 999 ? 'selected' : ''}>All (No Limit)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="limit-projects">Software Projects</label>
              <select id="limit-projects" class="form-select">
                <option value="2" ${seeAllLimit.projects === 2 ? 'selected' : ''}>2 items</option>
                <option value="3" ${seeAllLimit.projects === 3 ? 'selected' : ''}>3 items (Default)</option>
                <option value="4" ${seeAllLimit.projects === 4 ? 'selected' : ''}>4 items</option>
                <option value="6" ${seeAllLimit.projects === 6 ? 'selected' : ''}>6 items</option>
                <option value="999" ${seeAllLimit.projects >= 999 ? 'selected' : ''}>All (No Limit)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="limit-publications">Publications</label>
              <select id="limit-publications" class="form-select">
                <option value="3" ${seeAllLimit.publications === 3 ? 'selected' : ''}>3 items</option>
                <option value="4" ${seeAllLimit.publications === 4 ? 'selected' : ''}>4 items (Default)</option>
                <option value="6" ${seeAllLimit.publications === 6 ? 'selected' : ''}>6 items</option>
                <option value="8" ${seeAllLimit.publications === 8 ? 'selected' : ''}>8 items</option>
                <option value="999" ${seeAllLimit.publications >= 999 ? 'selected' : ''}>All (No Limit)</option>
              </select>
            </div>
            <div class="form-group">
              <label class="form-label" for="limit-certifications">Certificates</label>
              <select id="limit-certifications" class="form-select">
                <option value="4" ${seeAllLimit.certifications === 4 ? 'selected' : ''}>4 items</option>
                <option value="6" ${seeAllLimit.certifications === 6 ? 'selected' : ''}>6 items (Default)</option>
                <option value="8" ${seeAllLimit.certifications === 8 ? 'selected' : ''}>8 items</option>
                <option value="999" ${seeAllLimit.certifications >= 999 ? 'selected' : ''}>All (No Limit)</option>
              </select>
            </div>
          </div>
        </div>

        <div class="template-picker-section">
          <h4>Switch Active Portfolio Archetype (${PORTFOLIO_CATALOG.length} Templates)</h4>
          <div class="template-picks-grid">${portTemplatesHtml}</div>
        </div>

        <div class="template-picker-section" style="margin-top:16px;">
          <h4>Switch Active CV &amp; Resume Template (${CV_CATALOG.length} Templates)</h4>
          <div class="template-picks-grid">${cvTemplatesHtml}</div>
        </div>
      </div>
    `;
  }

  _bindCollectionEditors(collectionKey, listContainerSelector) {
    // Inline inputs + badge picker inside item cards
    this.container.querySelectorAll(`[data-edit-collection="${collectionKey}"]`).forEach((el) => {
      const handleCollectionEdit = (e) => {
        if (this._guardDemoEdit()) return;
        const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
        const field = e.currentTarget.getAttribute('data-field');
        const list = this.profile[collectionKey];
        if (!Array.isArray(list) || !list[idx] || !field) return;
        this.recordUndoSnapshot({ force: false });
        list[idx][field] = e.currentTarget.value;
        // Keep header preview label in sync without re-rendering DOM and losing focus
        const card = e.currentTarget.closest('.ve-item-card');
        if (card && (field === 'title' || field === 'degree' || field === 'name' || field === 'position')) {
          const titleEl = card.querySelector('.item-title');
          if (titleEl) titleEl.textContent = e.currentTarget.value || 'Untitled';
        }
        this.notifyChange();
      };
      el.addEventListener('input', handleCollectionEdit);
      el.addEventListener('change', handleCollectionEdit);
    });

    // Move Up / Move Down & Drag-and-Drop
    const listContainer = this.container.querySelector(listContainerSelector);
    if (listContainer) {
      listContainer.querySelectorAll('[data-action="move-up"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const card = e.currentTarget.closest(`[data-drag-item="${collectionKey}"]`);
          const idx = parseInt(card?.getAttribute('data-index') ?? e.currentTarget.getAttribute('data-index'), 10);
          const list = this.profile[collectionKey];
          if (!Array.isArray(list) || idx <= 0 || idx >= list.length) return;
          this.recordUndoSnapshot({ force: true });
          this.profile[collectionKey] = moveItemUp(list, idx);
          this.notifyChange();
          this.render();
        });
      });

      listContainer.querySelectorAll('[data-action="move-down"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const card = e.currentTarget.closest(`[data-drag-item="${collectionKey}"]`);
          const idx = parseInt(card?.getAttribute('data-index') ?? e.currentTarget.getAttribute('data-index'), 10);
          const list = this.profile[collectionKey];
          if (!Array.isArray(list) || idx < 0 || idx >= list.length - 1) return;
          this.recordUndoSnapshot({ force: true });
          this.profile[collectionKey] = moveItemDown(list, idx);
          this.notifyChange();
          this.render();
        });
      });

      const dnd = setupDragAndDrop(listContainer, {
        itemSelector: `[data-drag-item="${collectionKey}"]`,
        onReorder: (_items, fromIndex, toIndex) => {
          if (this._guardDemoEdit()) return;
          if (!Array.isArray(this.profile[collectionKey])) return;
          this.recordUndoSnapshot({ force: true });
          this.profile[collectionKey] = moveItem(this.profile[collectionKey], fromIndex, toIndex);
          this.notifyChange();
          this.render();
        }
      });
      this._dndDestroyers.push(dnd.destroy);
    }
  }

  bindEvents() {
    if (!this.container) return;

    if (typeof this.container.addEventListener === 'function') {
      let richTarget = null;
      let richSelection = { start: 0, end: 0 };
      this.container.addEventListener('focusin', (event) => {
      if (event.target instanceof HTMLTextAreaElement) {
        richTarget = event.target;
        richSelection = { start: event.target.selectionStart, end: event.target.selectionEnd };
      }
      });
      this.container.addEventListener('select', (event) => {
      if (event.target === richTarget) richSelection = { start: event.target.selectionStart, end: event.target.selectionEnd };
      }, true);
      this.container.addEventListener('keyup', (event) => {
      if (event.target === richTarget) richSelection = { start: event.target.selectionStart, end: event.target.selectionEnd };
      }, true);
      this.container.addEventListener('mouseup', (event) => {
      if (event.target === richTarget) richSelection = { start: event.target.selectionStart, end: event.target.selectionEnd };
      }, true);
      const applyRichMarkup = (open, close) => {
      if (!richTarget?.isConnected || !this.container.contains(richTarget)) return;
      const start = Math.min(richSelection.start, richTarget.value.length);
      const end = Math.min(richSelection.end, richTarget.value.length);
      const selected = richTarget.value.slice(start, end);
      richTarget.setRangeText(`${open}${selected}${close}`, start, end, 'select');
      const cursor = start + open.length + selected.length + (selected ? close.length : 0);
      richTarget.setSelectionRange(cursor, cursor);
      richSelection = { start: cursor, end: cursor };
      richTarget.dispatchEvent(new Event('input', { bubbles: true }));
      richTarget.focus();
      };
      this.container.querySelectorAll('[data-rich-format]').forEach((button) => {
      button.addEventListener('mousedown', (event) => event.preventDefault());
      button.addEventListener('click', () => {
        const pairs = { bold: ['**', '**'], italic: ['*', '*'], underline: ['__', '__'] };
        const pair = pairs[button.dataset.richFormat];
        if (pair) applyRichMarkup(...pair);
      });
      });
      this.container.querySelectorAll('[data-rich-color]').forEach((input) => {
      input.addEventListener('change', () => applyRichMarkup(`[color=${input.value}]`, '[/color]'));
      });
      this.container.querySelectorAll('[data-rich-size]').forEach((select) => {
      select.addEventListener('change', () => applyRichMarkup(`[size=${select.value}]`, '[/size]'));
      });
    }

    this.container.querySelector('#btn-ve-back')?.addEventListener('click', () => {
      this.onBack?.();
    });
    this.container.querySelector('#btn-ve-undo')?.addEventListener('click', () => {
      this.undo();
    });
    this.container.querySelector('#btn-ve-redo')?.addEventListener('click', () => {
      this.redo();
    });
    this.container.querySelector('#btn-ve-reset-demo')?.addEventListener('click', () => {
      this.onRequestResetDemo?.();
    });

    const btnVeClone = this.container.querySelector('#btn-ve-clone-edit');
    btnVeClone?.addEventListener('click', () => {
      this.onRequestCloneToBlank?.();
    });

    this.container.querySelectorAll('[data-ve-tab]').forEach((btn) => {
      btn.addEventListener('click', (e) => {
        this.activeTab = e.currentTarget.getAttribute('data-ve-tab');
        this.render();
        const sectionMap = {
          identity: 'home',
          links: 'home',
          updates: 'updates',
          skills: 'skills',
          leadership: 'leadership',
          publications: 'publications',
          research: 'research',
          projects: 'projects',
          education: 'education',
          certifications: 'training',
          media: 'gallery',
          documents: 'documents',
          contact: 'contact'
        };
        const targetSection = sectionMap[this.activeTab];
        if (targetSection) {
          this.onFocusSection?.(targetSection);
        }
      });
    });

    const bindInput = (id, setter) => {
      const el = this.container.querySelector(id);
      if (!el) return;
      let lastVal = el.value;
      const syncValue = (val) => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: false });
        lastVal = val;
        setter(val);
        this.notifyChange();
      };
      el.addEventListener('focus', () => {
        this._guardDemoEdit();
      });
      el.addEventListener('input', (e) => {
        syncValue(e.target.value);
      });
      el.addEventListener('change', (e) => {
        syncValue(e.target.value);
      });
      el.addEventListener('blur', (e) => {
        if (!this.isDemoMode && e.target.value !== lastVal) {
          syncValue(e.target.value);
        }
      });
    };

    const setIdentity = (field, val) => {
      this.profile.identity = this.profile.identity || {};
      this.profile.identity[field] = val;
    };

    const bindImageUploadInput = (selector, onLoaded) => {
      this.container.querySelector(selector)?.addEventListener('change', (e) => {
        if (this._guardDemoEdit()) return;
        const file = e.target.files?.[0];
        if (!file || typeof FileReader === 'undefined') return;
        const reader = new FileReader();
        reader.onload = (loadEvt) => {
          this.recordUndoSnapshot({ force: true });
          onLoaded(loadEvt.target.result);
          this.notifyChange();
          this.render();
        };
        reader.readAsDataURL(file);
      });
    };

    if (this.activeTab === 'identity') {
      bindInput('#ve-fullname', (v) => setIdentity('fullName', v));
      bindInput('#ve-shortname', (v) => setIdentity('shortName', v));
      bindInput('#ve-rolebadge', (v) => setIdentity('roleBadge', v));
      bindInput('#ve-institution', (v) => setIdentity('institution', v));
      bindInput('#ve-status-pills', (v) => {
        setIdentity('statusPills', v.split(',').map((s) => s.trim()).filter(Boolean));
      });
      bindInput('#ve-availability', (v) => setIdentity('availabilityStatus', v));
      bindInput('#ve-tagline', (v) => setIdentity('tagline', v));
      bindInput('#ve-salutation', (v) => setIdentity('salutation', v));
      bindInput('#ve-quote', (v) => setIdentity('quote', v));
      bindInput('#ve-bio', (v) => {
        setIdentity('bioParagraphs', v.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean));
      });
      bindInput('#ve-hobbies', (v) => {
        this.profile.hobbies = v.split(',').map((s) => s.trim()).filter(Boolean);
      });
      bindInput('#ve-email-uni', (v) => setIdentity('emailUniversity', v));
      bindInput('#ve-phone', (v) => setIdentity('phone', v));
      bindInput('#ve-whatsapp', (v) => setIdentity('whatsapp', v));
      bindInput('#ve-avatar', (v) => setIdentity('avatar', v));
      bindInput('#ve-banner', (v) => setIdentity('banner', v));

      bindImageUploadInput('#ve-id-avatar-file', (dataUrl) => setIdentity('avatar', dataUrl));
      bindImageUploadInput('#ve-id-banner-file', (dataUrl) => setIdentity('banner', dataUrl));

      this.container.querySelector('#btn-clear-id-avatar')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        setIdentity('avatar', '');
        this.notifyChange();
        this.render();
      });
      this.container.querySelector('#btn-clear-id-banner')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        setIdentity('banner', '');
        this.notifyChange();
        this.render();
      });

      this._bindCollectionEditors('metrics', '#metrics-list-container');
      this.container.querySelector('#btn-add-metric')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        this.profile.metrics = this.profile.metrics || [];
        this.profile.metrics.push({ value: '1+', label: 'New Metric', sublabel: 'Highlight detail', target: '#about' });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-metric"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.metrics) {
            this.recordUndoSnapshot({ force: true });
            this.profile.metrics.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'updates') {
      this._bindCollectionEditors('updates', '#updates-list-container');
      this.container.querySelector('#btn-add-update')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        this.profile.updates = this.profile.updates || [];
        this.profile.updates.unshift({
          id: `upd-${Date.now()}`,
          title: 'New Research / Career Update',
          date: String(new Date().getFullYear()),
          badge: 'Milestone',
          description: ''
        });
        this.notifyChange();
        this.onFocusSection?.('updates');
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-update"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.updates) {
            this.recordUndoSnapshot({ force: true });
            this.profile.updates.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'skills') {
      this.container.querySelector('#btn-add-skill-cat')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        this.profile.skills = this.profile.skills || {};
        const key = `cat_${Date.now()}`;
        this.profile.skills[key] = {
          title: 'New Skill Domain',
          icon: 'fa-solid fa-layer-group',
          skills: [{ name: 'Primary Skill', desc: '' }]
        };
        this.notifyChange();
        this.onFocusSection?.('skills');
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-skill-cat"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const cat = e.currentTarget.getAttribute('data-skill-cat');
          if (this.profile.skills?.[cat]) {
            this.recordUndoSnapshot({ force: true });
            delete this.profile.skills[cat];
            this.notifyChange();
            this.render();
          }
        });
      });
      this.container.querySelectorAll('[data-action="add-skill-tile"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const cat = e.currentTarget.getAttribute('data-skill-cat');
          if (this.profile.skills?.[cat]) {
            this.recordUndoSnapshot({ force: true });
            this.profile.skills[cat].skills = this.profile.skills[cat].skills || [];
            this.profile.skills[cat].skills.push({ name: 'New Capability', desc: '' });
            this.notifyChange();
            this.onFocusSection?.('skills');
            this.render();
          }
        });
      });
      this.container.querySelectorAll('[data-action="delete-skill-tile"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const cat = e.currentTarget.getAttribute('data-skill-cat');
          const idx = parseInt(e.currentTarget.getAttribute('data-skill-idx'), 10);
          if (this.profile.skills?.[cat]?.skills && idx >= 0) {
            this.recordUndoSnapshot({ force: true });
            this.profile.skills[cat].skills.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
      this.container.querySelectorAll('.ve-skill-cat-title').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          if (this._guardDemoEdit()) return;
          const cat = e.currentTarget.getAttribute('data-skill-cat');
          if (this.profile.skills?.[cat]) {
            this.recordUndoSnapshot({ force: false });
            this.profile.skills[cat].title = e.currentTarget.value;
            this.notifyChange();
          }
        });
      });
      this.container.querySelectorAll('.ve-skill-field').forEach((inp) => {
        inp.addEventListener('input', (e) => {
          if (this._guardDemoEdit()) return;
          const cat = e.currentTarget.getAttribute('data-skill-cat');
          const idx = parseInt(e.currentTarget.getAttribute('data-skill-idx'), 10);
          const prop = e.currentTarget.getAttribute('data-skill-prop');
          const list = this.profile.skills?.[cat]?.skills;
          if (Array.isArray(list) && list[idx] !== undefined && prop) {
            this.recordUndoSnapshot({ force: false });
            if (typeof list[idx] === 'string') {
              list[idx] = { name: list[idx], desc: '' };
            }
            list[idx][prop] = e.currentTarget.value;
            this.notifyChange();
          }
        });
      });
    }

    if (this.activeTab === 'leadership') {
      this._bindCollectionEditors('leadership', '#leadership-list-container');
      this._bindCollectionEditors('references', '#references-list-container');
      this.container.querySelector('#btn-add-leadership')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        this.profile.leadership = this.profile.leadership || [];
        this.profile.leadership.unshift({
          id: `lead-${Date.now()}`,
          title: 'Executive / Lead Role',
          organization: '',
          period: `${new Date().getFullYear()} – Present`,
          badge: 'Leadership',
          description: ''
        });
        this.notifyChange();
        this.onFocusSection?.('leadership');
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-leadership"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.leadership) {
            this.recordUndoSnapshot({ force: true });
            this.profile.leadership.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
      this.container.querySelector('#btn-add-reference')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        this.profile.references = this.profile.references || [];
        this.profile.references.unshift({
          id: `ref-${Date.now()}`,
          name: 'Dr. Academic Referee',
          role: 'Professor / Principal Investigator',
          institution: '',
          email: ''
        });
        this.notifyChange();
        this.onFocusSection?.('references');
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-reference"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.references) {
            this.recordUndoSnapshot({ force: true });
            this.profile.references.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'links') {
      this.container.querySelectorAll('.link-url-input').forEach((input) => {
        input.addEventListener('input', (e) => {
          if (this._guardDemoEdit()) return;
          const key = e.target.getAttribute('data-link-field');
          this.profile.links = this.profile.links || {};
          this.profile.links[key] = e.target.value.trim();
          this.notifyChange();
        });
      });

      this.container.querySelectorAll('.toggle-pill input').forEach((chk) => {
        chk.addEventListener('change', (e) => {
          if (this._guardDemoEdit()) return;
          const target = e.target.getAttribute('data-vis-target');
          const key = e.target.getAttribute('data-vis-key');
          this.profile.displayConfig = this.profile.displayConfig || {};
          this.profile.displayConfig.linksVisibility = this.profile.displayConfig.linksVisibility || {};
          this.profile.displayConfig.linksVisibility[`${target}_${key}`] = e.target.checked;
          this.notifyChange();
        });
      });

      this.container.querySelector('#btn-add-custom-link')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.links = this.profile.links || {};
        this.profile.links.custom = this.profile.links.custom || [];
        this.profile.links.custom.push({ label: 'New Link', url: 'https://', icon: 'fa-solid fa-link' });
        this.notifyChange();
        this.render();
      });
    }

    if (this.activeTab === 'publications') {
      this._bindCollectionEditors('publications', '#publications-list-container');

      const btnFetchDoi = this.container.querySelector('#btn-fetch-doi');
      const inputDoi = this.container.querySelector('#input-doi-fetch');
      const statusMsg = this.container.querySelector('#doi-fetch-status');

      btnFetchDoi?.addEventListener('click', async () => {
        if (this._guardDemoEdit()) return;
        const rawDoi = inputDoi?.value?.trim();
        if (!rawDoi) return;
        btnFetchDoi.disabled = true;
        btnFetchDoi.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Fetching...';
        statusMsg.style.display = 'block';
        statusMsg.className = 'fetch-status-msg info';
        statusMsg.textContent = `Connecting to Crossref API for ${rawDoi}...`;
        try {
          const pub = await fetchPublicationByDoi(rawDoi, { fallbackMock: true });
          this.profile.publications = this.profile.publications || [];
          this.profile.publications.unshift(pub);
          this.notifyChange();
          statusMsg.className = 'fetch-status-msg success';
          statusMsg.textContent = `✓ Successfully imported "${pub.title}" (${pub.year})`;
          if (inputDoi) inputDoi.value = '';
          this.render();
        } catch (err) {
          statusMsg.className = 'fetch-status-msg error';
          statusMsg.textContent = `✕ Failed to fetch DOI: ${err.message}`;
        } finally {
          btnFetchDoi.disabled = false;
          btnFetchDoi.innerHTML = '<i class="fa-solid fa-bolt"></i> Fetch DOI';
        }
      });

      const btnFetchOrcid = this.container.querySelector('#btn-fetch-orcid');
      const inputOrcid = this.container.querySelector('#input-orcid-fetch');
      btnFetchOrcid?.addEventListener('click', async () => {
        if (this._guardDemoEdit()) return;
        const rawOrcid = inputOrcid?.value?.trim();
        if (!rawOrcid) return;
        btnFetchOrcid.disabled = true;
        btnFetchOrcid.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Importing...';
        statusMsg.style.display = 'block';
        statusMsg.className = 'fetch-status-msg info';
        statusMsg.textContent = `Connecting to OpenAlex for ORCID ${rawOrcid}...`;
        try {
          const works = await fetchWorksByOrcid(rawOrcid, { fallbackMock: true });
          this.profile.publications = this.profile.publications || [];
          let added = 0;
          works.forEach((w) => {
            if (!this.profile.publications.some((existing) => existing.doi && existing.doi === w.doi)) {
              this.profile.publications.push(w);
              added++;
            }
          });
          this.notifyChange();
          statusMsg.className = 'fetch-status-msg success';
          statusMsg.textContent = `✓ Imported ${added} publications from ORCID!`;
          if (inputOrcid) inputOrcid.value = '';
          this.render();
        } catch (err) {
          statusMsg.className = 'fetch-status-msg error';
          statusMsg.textContent = `✕ Failed to import ORCID: ${err.message}`;
        } finally {
          btnFetchOrcid.disabled = false;
          btnFetchOrcid.innerHTML = '<i class="fa-solid fa-cloud-arrow-down"></i> Import Works';
        }
      });

      this.container.querySelector('#btn-add-manual-pub')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.publications = this.profile.publications || [];
        this.profile.publications.unshift({
          id: `pub-${Date.now()}`,
          title: 'New Publication Manuscript',
          authors: this.profile.identity?.fullName || '',
          year: new Date().getFullYear(),
          journal: '',
          doi: '',
          url: '',
          badge: 'Peer-Reviewed',
          status: 'published'
        });
        this.notifyChange();
        this.render();
      });

      this.container.querySelectorAll('[data-action="delete-pub"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.publications) {
            this.profile.publications.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'research') {
      this._bindCollectionEditors('research', '#research-list-container');
      this.container.querySelector('#btn-add-research')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.research = this.profile.research || [];
        this.profile.research.unshift({
          id: `res-${Date.now()}`,
          title: 'New Research Study',
          role: 'Lead Investigator',
          institution: '',
          period: `${new Date().getFullYear()} – Present`,
          category: 'Research',
          badge: 'Principal Investigator',
          summary: ''
        });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-research"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.research) {
            this.profile.research.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'experience') {
      this._bindCollectionEditors('workExperience', '#experience-list-container');
      this.container.querySelector('#btn-add-experience')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.workExperience = this.profile.workExperience || [];
        this.profile.workExperience.unshift({
          id: `exp-${Date.now()}`,
          position: 'New Position',
          employer: '',
          location: '',
          period: `${new Date().getFullYear()} – Present`,
          summary: ''
        });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-experience"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.workExperience) {
            this.profile.workExperience.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'projects') {
      this._bindCollectionEditors('projects', '#projects-list-container');
      this.container.querySelector('#btn-add-project')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.projects = this.profile.projects || [];
        this.profile.projects.unshift({
          id: `proj-${Date.now()}`,
          title: 'New Platform / Project',
          category: 'Software',
          badge: 'Open Source',
          description: '',
          linkDemo: '',
          linkCode: ''
        });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-project"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.projects) {
            this.profile.projects.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'education') {
      this._bindCollectionEditors('education', '#education-list-container');
      this.container.querySelector('#btn-add-education')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.education = this.profile.education || [];
        this.profile.education.unshift({
          id: `edu-${Date.now()}`,
          degree: 'New Degree Program',
          institution: '',
          period: `${new Date().getFullYear()} – Present`,
          badge: '',
          details: ''
        });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-education"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.education) {
            this.profile.education.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'languages') {
      this._bindCollectionEditors('languages', '#languages-list-container');
      this.container.querySelector('#btn-add-language')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.languages = Array.isArray(this.profile.languages) ? this.profile.languages : [];
        this.profile.languages.push({
          name: '',
          listening: '',
          reading: '',
          spokenInteraction: '',
          spokenProduction: '',
          writing: ''
        });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-language"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.languages) {
            this.profile.languages.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'certifications') {
      this._bindCollectionEditors('certifications', '#certifications-list-container');
      this.container.querySelector('#btn-add-certification')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        this.profile.certifications = this.profile.certifications || [];
        this.profile.certifications.unshift({
          id: `cert-${Date.now()}`,
          title: 'New Professional Certificate',
          issuer: '',
          date: String(new Date().getFullYear()),
          badge: 'Verified',
          credentialUrl: ''
        });
        this.notifyChange();
        this.render();
      });
      this.container.querySelectorAll('[data-action="delete-certification"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && this.profile.certifications) {
            this.profile.certifications.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });
    }

    if (this.activeTab === 'customizer') {
      const bindSegment = (containerId, setter) => {
        const seg = this.container.querySelector(containerId);
        seg?.querySelectorAll('.seg-btn').forEach((btn) => {
          btn.addEventListener('click', (e) => {
            if (this._guardDemoEdit()) return;
            setter(e.currentTarget.getAttribute('data-val'));
            this.notifyChange();
            this.render();
          });
        });
      };

      bindSegment('#control-grid-cols', (val) => {
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.cardGridColumns = val;
        this.profile.displayConfig.gridColumns = parseInt(val, 10) || 2;
      });

      bindSegment('#control-gradient-borders', (val) => {
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.gradientBorders = val;
      });

      bindSegment('#control-theme-mode', (val) => {
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.theme = val;
        this.profile.displayConfig.themeTokens = this.profile.displayConfig.themeTokens || {};
        this.profile.displayConfig.themeTokens.theme = val;
      });

      const primaryColorInput = this.container.querySelector('#ve-primary-color');
      const primaryColorText = this.container.querySelector('#ve-primary-color-text');
      if (primaryColorInput && primaryColorText) {
        const applyColor = (val) => {
          this.profile.displayConfig = this.profile.displayConfig || {};
          this.profile.displayConfig.accentColor = val;
          this.profile.displayConfig.themeTokens = this.profile.displayConfig.themeTokens || {};
          this.profile.displayConfig.themeTokens.primaryColor = val;
          this.notifyChange();
        };
        primaryColorInput.addEventListener('input', (e) => {
          if (this._guardDemoEdit()) return;
          primaryColorText.value = e.target.value;
          applyColor(e.target.value);
        });
        primaryColorText.addEventListener('input', (e) => {
          if (this._guardDemoEdit()) return;
          if (/^#[0-9a-fA-F]{6}$/.test(e.target.value.trim())) {
            primaryColorInput.value = e.target.value.trim();
          }
          applyColor(e.target.value.trim());
        });
      }

      this.container.querySelector('#ve-font-family')?.addEventListener('change', (e) => {
        if (this._guardDemoEdit()) return;
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.fontFamily = e.target.value;
        this.profile.displayConfig.themeTokens = this.profile.displayConfig.themeTokens || {};
        this.profile.displayConfig.themeTokens.fontFamily = e.target.value;
        this.notifyChange();
      });

      const portfolioLayoutControls = [
        ['#ve-portfolio-font-scale', 'fontScale', '%'],
        ['#ve-portfolio-margin', 'marginPx', ' px'],
        ['#ve-portfolio-content-width', 'contentWidth', ' px'],
        ['#ve-portfolio-avatar-size', 'avatarSize', ' px']
      ];
      portfolioLayoutControls.forEach(([selector, key, suffix]) => {
        const input = this.container.querySelector(selector);
        if (!input) return;
        input.addEventListener('input', (event) => {
          if (this._guardDemoEdit()) return;
          const value = Number(event.target.value);
          this.profile.displayConfig = this.profile.displayConfig || {};
          this.profile.displayConfig.portfolioStyle = this.profile.displayConfig.portfolioStyle || {};
          this.profile.displayConfig.portfolioStyle[key] = value;
          const output = this.container.querySelector(`${selector}-value`);
          if (output) output.value = `${value}${suffix}`;
          this.notifyChange();
        });
      });

      this.container.querySelector('#ve-effect-glow')?.addEventListener('change', (e) => {
        if (this._guardDemoEdit()) return;
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.effects = this.profile.displayConfig.effects || {};
        this.profile.displayConfig.effects.glow = e.target.value;
        this.notifyChange();
      });

      this.container.querySelector('#ve-motion-ticker')?.addEventListener('change', (e) => {
        if (this._guardDemoEdit()) return;
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.motion = this.profile.displayConfig.motion || {};
        this.profile.displayConfig.motion.ticker = e.target.value;
        this.notifyChange();
      });

      this.container.querySelector('#ve-motion-marquee')?.addEventListener('change', (e) => {
        if (this._guardDemoEdit()) return;
        this.recordUndoSnapshot({ force: true });
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.motion = this.profile.displayConfig.motion || {};
        this.profile.displayConfig.motion.marquee = e.target.value;
        this.notifyChange();
      });

      const bindEffectCheckbox = (sel, updater) => {
        this.container.querySelector(sel)?.addEventListener('change', (e) => {
          if (this._guardDemoEdit()) return;
          this.recordUndoSnapshot({ force: true });
          this.profile.displayConfig = this.profile.displayConfig || {};
          updater(Boolean(e.target.checked));
          this.notifyChange();
        });
      };

      bindEffectCheckbox('#chk-hero-border', (checked) => {
        this.profile.displayConfig.effects = this.profile.displayConfig.effects || {};
        this.profile.displayConfig.effects.heroBorder = checked;
      });
      bindEffectCheckbox('#chk-closing-border', (checked) => {
        this.profile.displayConfig.effects = this.profile.displayConfig.effects || {};
        this.profile.displayConfig.effects.closingBorder = checked;
      });
      bindEffectCheckbox('#chk-show-banner', (checked) => {
        this.profile.displayConfig.sectionVisibility = this.profile.displayConfig.sectionVisibility || {};
        this.profile.displayConfig.sectionVisibility.banner = checked;
      });
      bindEffectCheckbox('#chk-show-closing', (checked) => {
        this.profile.displayConfig.sectionVisibility = this.profile.displayConfig.sectionVisibility || {};
        this.profile.displayConfig.sectionVisibility.closingCard = checked;
      });
      bindEffectCheckbox('#chk-show-cv-pill', (checked) => {
        this.profile.displayConfig.showFloatingCvPill = checked;
      });

      const bindLimit = (selectId, key) => {
        this.container.querySelector(selectId)?.addEventListener('change', (e) => {
          if (this._guardDemoEdit()) return;
          this.profile.displayConfig = this.profile.displayConfig || {};
          const existing = this.profile.displayConfig.seeAllLimit;
          if (!existing || typeof existing !== 'object') {
            const num = typeof existing === 'number' ? existing : 3;
            this.profile.displayConfig.seeAllLimit = { research: num, projects: num, publications: num, certifications: num };
          }
          this.profile.displayConfig.seeAllLimit[key] = parseInt(e.target.value, 10);
          this.notifyChange();
        });
      };
      bindLimit('#limit-research', 'research');
      bindLimit('#limit-projects', 'projects');
      bindLimit('#limit-publications', 'publications');
      bindLimit('#limit-certifications', 'certifications');

      this.container.querySelectorAll('[data-pick-portfolio]').forEach((card) => {
        card.addEventListener('click', (e) => {
          const tplId = e.currentTarget.getAttribute('data-pick-portfolio');
          this.activePortfolioTemplateId = tplId;
          this.profile.displayConfig = this.profile.displayConfig || {};
          this.profile.displayConfig.portfolioTemplateId = tplId;
          if (this.onSelectTemplate) {
            this.onSelectTemplate({ type: 'portfolio', templateId: tplId });
          } else {
            this.notifyChange();
          }
          this.onSwitchPreviewMode?.('portfolio');
          this.render();
        });
      });

      this.container.querySelectorAll('[data-pick-cv]').forEach((card) => {
        card.addEventListener('click', (e) => {
          const tplId = e.currentTarget.getAttribute('data-pick-cv');
          this.activeCvTemplateId = tplId;
          this.profile.displayConfig = this.profile.displayConfig || {};
          this.profile.displayConfig.cvTemplateId = tplId;
          if (this.onSelectTemplate) {
            this.onSelectTemplate({ type: 'cv', templateId: tplId });
          } else {
            this.notifyChange();
          }
          this.onSwitchPreviewMode?.('cv');
          this.render();
        });
      });
    }

    if (this.activeTab === 'contact') {
      const currentLoc = this.profile?.identity?.location || {};
      const mapMount = this.container.querySelector('#loc-pin-map-container');
      const cityEl = this.container.querySelector('#loc-city');
      const countryEl = this.container.querySelector('#loc-country');
      const latEl = this.container.querySelector('#loc-lat');
      const lngEl = this.container.querySelector('#loc-lng');
      const addrEl = this.container.querySelector('#loc-address');
      const searchInputEl = this.container.querySelector('#loc-search-input');
      const searchBtnEl = this.container.querySelector('#btn-search-loc');
      const resultsEl = this.container.querySelector('#loc-results-container');

      const syncLocInputs = (loc) => {
        if (cityEl && loc.city !== undefined) cityEl.value = loc.city || '';
        if (countryEl && loc.country !== undefined) countryEl.value = loc.country || '';
        if (latEl && typeof loc.lat === 'number' && !Number.isNaN(loc.lat)) latEl.value = String(loc.lat);
        if (lngEl && typeof loc.lng === 'number' && !Number.isNaN(loc.lng)) lngEl.value = String(loc.lng);
        if (addrEl && loc.rawAddress !== undefined) addrEl.value = loc.rawAddress || '';
      };

      const pinMap = mapMount ? new InteractivePinMapController({
        container: mapMount,
        lat: currentLoc.lat,
        lng: currentLoc.lng,
        onPinSelect: async ({ lat, lng }) => {
          if (this._guardDemoEdit()) return;
          this.profile.identity = this.profile.identity || {};
          updateProfileLocation(this.profile, { lat, lng });
          syncLocInputs({ lat, lng });
          this.notifyChange();
          this.onFocusSection?.('contact');

          const rev = await reverseNominatimLocation(lat, lng);
          if (rev && !this.isDemoMode) {
            this.profile.identity = this.profile.identity || {};
            updateProfileLocation(this.profile, {
              city: rev.city || this.profile.identity.location?.city || '',
              country: rev.country || this.profile.identity.location?.country || '',
              lat: rev.lat,
              lng: rev.lng,
              rawAddress: rev.rawAddress || this.profile.identity.location?.rawAddress || ''
            });
            syncLocInputs(this.profile.identity.location);
            if (searchInputEl && rev.city) searchInputEl.value = rev.city;
            this.notifyChange();
            this.onFocusSection?.('contact');
          }
        }
      }) : null;
      pinMap?.render();

      const applyLocationPick = ({ city, country, lat, lng, rawAddress }, { zoom = 15 } = {}) => {
        this.profile.identity = this.profile.identity || {};
        updateProfileLocation(this.profile, {
          city: city || '',
          country: country || '',
          lat,
          lng,
          rawAddress: rawAddress || ''
        });
        syncLocInputs(this.profile.identity.location);
        if (searchInputEl && city) searchInputEl.value = city;
        pinMap?.setView(lat, lng, zoom, { dropPin: true });
        this.notifyChange();
        this.onFocusSection?.('contact');
      };

      const executeLocationSearch = async () => {
        if (this._guardDemoEdit()) return;
        const q = searchInputEl?.value?.trim() || '';
        if (q.length < 2) return;
        if (searchBtnEl) {
          searchBtnEl.disabled = true;
          searchBtnEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i>';
        }
        try {
          const matches = await searchNominatimLocation(q, { fallbackMock: true });
          if (resultsEl) {
            if (!matches.length) {
              resultsEl.style.display = 'block';
              resultsEl.innerHTML = `<div class="loc-result-empty">No results for "${escapeHtml(q)}". Try another city or click directly on the map below to pinpoint.</div>`;
            } else {
              resultsEl.style.display = 'block';
              resultsEl.innerHTML = matches.map((item, idx) => `
                <button type="button" class="loc-result-item ${idx === 0 ? 'selected' : ''}" data-loc-idx="${idx}">
                  <i class="fa-solid fa-location-dot"></i>
                  <div>
                    <div class="loc-result-name">${escapeHtml(item.name || item.rawAddress || '')}</div>
                    <div class="loc-result-coords">${Number(item.lat).toFixed(4)}°, ${Number(item.lng).toFixed(4)}°</div>
                  </div>
                </button>
              `).join('');

              resultsEl.querySelectorAll('.loc-result-item').forEach((btn) => {
                btn.addEventListener('click', () => {
                  const idx = parseInt(btn.getAttribute('data-loc-idx'), 10);
                  const chosen = matches[idx];
                  if (!chosen) return;
                  resultsEl.querySelectorAll('.loc-result-item').forEach((b) => b.classList.remove('selected'));
                  btn.classList.add('selected');
                  applyLocationPick(chosen, { zoom: 14 });
                });
              });

              applyLocationPick(matches[0], { zoom: 14 });
            }
          }
        } finally {
          if (searchBtnEl) {
            searchBtnEl.disabled = false;
            searchBtnEl.innerHTML = '<i class="fa-solid fa-magnifying-glass-location"></i> Search';
          }
        }
      };

      searchBtnEl?.addEventListener('click', executeLocationSearch);
      searchInputEl?.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          executeLocationSearch();
        }
      });

      this.container.querySelectorAll('.loc-preset-pill').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const target = e.currentTarget;
          if (resultsEl) resultsEl.style.display = 'none';
          applyLocationPick({
            city: target.getAttribute('data-preset-city'),
            country: target.getAttribute('data-preset-country'),
            lat: parseFloat(target.getAttribute('data-preset-lat')),
            lng: parseFloat(target.getAttribute('data-preset-lng')),
            rawAddress: target.getAttribute('data-preset-address')
          }, { zoom: 15 });
        });
      });

      this.container.querySelectorAll('input[name="contact-mode"]').forEach((radio) => {
        radio.addEventListener('change', (e) => {
          if (this._guardDemoEdit()) return;
          const mode = e.target.value;
          updateProfileContactConfig(this.profile, {
            mode,
            showForm: mode === 'web3forms' || mode === 'formsubmit'
          });
          this.notifyChange();
          this.onFocusSection?.('contact');
          this.render();
        });
      });

      bindInput('#loc-city', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.location = this.profile.identity.location || {};
        this.profile.identity.location.city = v;
      });
      bindInput('#loc-country', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.location = this.profile.identity.location || {};
        this.profile.identity.location.country = v;
      });
      bindInput('#loc-lat', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.location = this.profile.identity.location || {};
        const parsed = parseFloat(v);
        this.profile.identity.location.lat = Number.isNaN(parsed) ? null : parsed;
        if (!Number.isNaN(parsed) && typeof this.profile.identity.location.lng === 'number') {
          pinMap?.setView(parsed, this.profile.identity.location.lng, 14, { dropPin: true });
        }
      });
      bindInput('#loc-lng', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.location = this.profile.identity.location || {};
        const parsed = parseFloat(v);
        this.profile.identity.location.lng = Number.isNaN(parsed) ? null : parsed;
        if (!Number.isNaN(parsed) && typeof this.profile.identity.location.lat === 'number') {
          pinMap?.setView(this.profile.identity.location.lat, parsed, 14, { dropPin: true });
        }
      });
      bindInput('#loc-address', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.location = this.profile.identity.location || {};
        this.profile.identity.location.rawAddress = v;
      });
      bindInput('#contact-email', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.email = v;
      });
      bindInput('#web3forms-key', (v) => {
        this.profile.displayConfig = this.profile.displayConfig || {};
        this.profile.displayConfig.contactConfig = this.profile.displayConfig.contactConfig || {};
        this.profile.displayConfig.contactConfig.accessKey = v;
      });
    }

    if (this.activeTab === 'media') {
      const mount = this.container.querySelector('#ve-gallery-manager-mount');
      if (mount) {
        new MediaManagerController({
          container: mount,
          mediaList: this.profile.gallery || [],
          title: 'Portfolio Photo Gallery',
          context: 'gallery',
          onChange: (updatedList) => {
            if (this._guardDemoEdit()) return;
            this.profile.gallery = updatedList;
            this.notifyChange();
          }
        }).bindEvents();
      }
      bindInput('#ve-avatar-media', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.avatar = v.trim();
      });
      bindInput('#ve-banner-media', (v) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.banner = v.trim();
      });

      const handleFileUpload = (fileInputEl, onLoaded) => {
        fileInputEl?.addEventListener('change', (e) => {
          if (this._guardDemoEdit()) return;
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = (loadEvt) => {
            onLoaded(loadEvt.target.result);
            this.notifyChange();
            this.render();
          };
          reader.readAsDataURL(file);
        });
      };

      handleFileUpload(this.container.querySelector('#ve-avatar-file'), (dataUrl) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.avatar = dataUrl;
      });
      handleFileUpload(this.container.querySelector('#ve-banner-file'), (dataUrl) => {
        this.profile.identity = this.profile.identity || {};
        this.profile.identity.banner = dataUrl;
      });
    }

    if (this.activeTab === 'sections') {
      const cfg = this.profile.displayConfig = this.profile.displayConfig || {};
      if (!Array.isArray(cfg.sectionOrder) || cfg.sectionOrder.length === 0) {
        cfg.sectionOrder = [...DEFAULT_SECTION_ORDER];
      }
      cfg.sectionVisibility = cfg.sectionVisibility || {};

      this.container.querySelectorAll('[data-action="toggle-section-visibility"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const sec = e.currentTarget.getAttribute('data-section');
          const isCurrentlyVisible = cfg.sectionVisibility[sec] !== false;
          cfg.sectionVisibility[sec] = !isCurrentlyVisible;
          this.notifyChange();
          this.render();
        });
      });

      this.container.querySelectorAll('[data-action="move-section-up"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx > 0 && idx < cfg.sectionOrder.length) {
            cfg.sectionOrder = moveItemUp(cfg.sectionOrder, idx);
            this.notifyChange();
            this.render();
          }
        });
      });

      this.container.querySelectorAll('[data-action="move-section-down"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && idx < cfg.sectionOrder.length - 1) {
            cfg.sectionOrder = moveItemDown(cfg.sectionOrder, idx);
            this.notifyChange();
            this.render();
          }
        });
      });

      this.container.querySelectorAll('[data-action="delete-section"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const sec = e.currentTarget.getAttribute('data-section');
          cfg.sectionOrder = cfg.sectionOrder.filter((s) => s !== sec);
          cfg.sectionVisibility[sec] = false;
          this.notifyChange();
          this.render();
        });
      });

      this.container.querySelector('#select-add-section')?.addEventListener('change', (e) => {
        if (this._guardDemoEdit()) return;
        const sec = e.target.value;
        if (sec) {
          if (!cfg.sectionOrder.includes(sec)) {
            cfg.sectionOrder.push(sec);
          }
          cfg.sectionVisibility[sec] = true;
          this.notifyChange();
          this.render();
        }
      });

      this.container.querySelector('#btn-add-custom-section')?.addEventListener('click', () => {
        if (this._guardDemoEdit()) return;
        const titleInp = this.container.querySelector('#input-custom-section-title');
        const title = titleInp?.value?.trim() || 'Custom Section';
        this.profile.customSections = Array.isArray(this.profile.customSections) ? this.profile.customSections : [];
        this.profile.customSections.push({
          id: `custom-sec-${Date.now()}`,
          title,
          content: '',
          items: []
        });
        if (titleInp) titleInp.value = '';
        this.notifyChange();
        this.render();
      });

      this.container.querySelectorAll('[data-custom-sec-field]').forEach((el) => {
        el.addEventListener('input', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          const field = e.currentTarget.getAttribute('data-custom-sec-field');
          if (this.profile.customSections?.[idx]) {
            this.profile.customSections[idx][field] = e.currentTarget.value;
            this.notifyChange();
          }
        });
      });

      this.container.querySelectorAll('[data-action="delete-custom-section"]').forEach((btn) => {
        btn.addEventListener('click', (e) => {
          if (this._guardDemoEdit()) return;
          const idx = parseInt(e.currentTarget.getAttribute('data-index'), 10);
          if (idx >= 0 && Array.isArray(this.profile.customSections)) {
            this.profile.customSections.splice(idx, 1);
            this.notifyChange();
            this.render();
          }
        });
      });

      this.container.querySelectorAll('.ve-cv-section-toggle').forEach((chk) => {
        chk.addEventListener('change', (e) => {
          if (this._guardDemoEdit()) return;
          const secKey = e.currentTarget.getAttribute('data-cv-section');
          const profiles = getCvProfiles(this.profile);
          const targetId = this.activeCvProfileId || profiles[0]?.id;
          this.profile.cvProfiles = profiles.map((p) => {
            if (p.id !== targetId) return p;
            const cur = Array.isArray(p.includedSections) ? [...p.includedSections] : [];
            const nextSecs = e.currentTarget.checked
              ? (cur.includes(secKey) ? cur : [...cur, secKey])
              : cur.filter((s) => s !== secKey);
            return { ...p, includedSections: nextSecs };
          });
          this.notifyChange();
        });
      });
    }

    if (this.activeTab === 'documents') {
      const mount = this.container.querySelector('#ve-docs-manager-mount');
      if (mount) {
        new DocsManagerController({
          container: mount,
          docsList: this.profile.documents || [],
          title: 'Master Portfolio Documents & Presentations',
          sectionTag: 'General',
          onChange: (updatedList) => {
            if (this._guardDemoEdit()) return;
            this.profile.documents = updatedList;
            this.notifyChange();
          }
        }).bindEvents();
      }
    }
  }
}
