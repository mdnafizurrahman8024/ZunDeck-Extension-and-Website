import { PORTFOLIO_CATALOG, getTemplateById } from '../../../core/templates/portfolio-catalog.js';
import { CV_CATALOG, getCvTemplateById } from '../../../core/templates/cv-catalog.js';
import { cloneDesignWithBlankData } from '../../../core/schema/profile-schema.js';
import { fetchLiveMotherShowcase, getMotherShowcaseFallback } from '../../../core/data/mother-showcase.js';
import { renderPortfolioHtml } from '../../../core/engines/portfolio-engine.js';
import { renderCvHtml } from '../../../core/engines/cv-engine.js';
import { generateDocxBlob, generateResumeDocxBlob, buildZip } from '../../../core/exporters/docx-exporter.js';
import { generateStaticPortfolioBundle } from '../../../core/deploy/github-deployer.js';
import { printCv } from '../../../core/exporters/pdf-print-exporter.js';
import { runAtsXRay } from '../../../core/engines/ats-xray.js';
import { getCvProfiles, syncCvToMaster, pullMasterToCv } from '../../../core/engines/cv-profile-manager.js';
import { LETTER_MODES, getLetterModeById } from '../../../core/engines/letter-studio.js';
import { assembleOfflineDraft, verifyLetterAuthenticity } from '../../../core/engines/letter-prompts.js';
import {
  exportLetterDocx,
  exportLetterMarkdown,
  exportLetterPlainText,
  renderLetterHtml
} from '../../../core/exporters/letter-exporter.js';
import {
  getWordCountProgress,
  loadDrafts,
  saveDraft,
  deleteDraft,
  createNewDraft
} from '../../../core/ui/letter-editor.js';
import {
  createNote,
  updateNote,
  deleteNote,
  togglePinNote,
  filterAndSortNotes,
  sendNoteToTarget,
  formatNoteDate
} from '../../../core/ui/notes-scratchpad.js';
import { loadPrivateVault, savePrivateVault, updatePrivateVault, updateWorkspace, workspaceStore } from '../../../core/storage/index.js';
import { DEMO_LOCK_MESSAGE } from '../../../core/security/demo-lock.js';
import { getPreviewPrintBridgeScript, PREVIEW_PRINT_MESSAGE } from '../../../core/security/preview-bridge.js';
import { QR_MAX_BYTES } from '../../../core/utils/qr-generator.js';
import { mountRichTextEditors, richTextPlainText, syncRichTextEditorFromSource } from '../../../core/utils/rich-text.js';
import { VisualEditorController } from '../../../core/ui/visual-editor.js';
import { LivePreviewController } from '../../../core/ui/live-preview.js';
import { CapturePanelController } from '../../../core/ui/capture-panel.js';
import { StagingReviewController } from '../../../core/ui/capture-staging-review.js';
import { VibeStudioController } from '../../../core/ui/vibe-studio-panel.js';
import { MatcherPanelController } from '../../../core/ui/matcher-panel.js';
import { GuideAndPromptsController } from '../../../core/ui/guide-and-prompts.js';
import { DeployPanelController } from '../../../core/ui/deploy-panel.js';

let activeProfile = workspaceStore.getState().profile;
let studioMode = workspaceStore.getState().studioMode; // 'portfolio' | 'cv' | 'letters' | 'notes' | 'editor' | 'capture' | 'vibe' | 'matcher' | 'deploy'
let visualEditor = null;
let editorLivePreview = null;
let vibeLivePreview = null;
let isVibePreviewOpen = false;
let vibePreviewControlsBound = false;
let webCapturePanel = null;
let webVibeStudio = null;
let webMatcherPanel = null;
let webGuidePrompts = null;
let webDeployPanel = null;
let activePortfolioTemplateId = workspaceStore.getState().activePortfolioTemplateId;
let activeCvTemplateId = workspaceStore.getState().activeCvTemplateId;
let activeCvProfileId = workspaceStore.getState().activeCvProfileId;
let activeLetterModeId = 'sop';
let activeLetterDraftId = null;
let webNotes = [];
let activeWebNoteId = null;
let activeWebNoteTag = 'all';
let webNotesSearch = '';
let showQr = true;
let showCvPhoto = true;
let includeLetterhead = true;
let activeViewport = 'laptop';
let cvViewportRenderTimer = null;
let activeCategory = 'all';
let activeTheme = 'dark';
let searchQuery = '';

const dom = {
  templateList: document.getElementById('template-items-container'),
  previewIframe: document.getElementById('preview-iframe'),
  deviceWrapper: document.getElementById('device-wrapper'),
  labelActiveTemplate: document.getElementById('label-active-template'),
  labelActiveSize: document.getElementById('label-active-size'),
  syncLabel: document.getElementById('sync-status-label'),
  searchInput: document.getElementById('catalog-search'),
  categoryTabsContainer: document.getElementById('category-tabs'),
  selectViewport: document.getElementById('select-preview-viewport'),
  iconCurrentViewport: document.getElementById('icon-current-viewport'),
  exportMenuWrap: document.getElementById('export-menu-wrap'),
  btnExportDropdownToggle: document.getElementById('btn-export-dropdown-toggle'),
  exportDropdownMenu: document.getElementById('export-dropdown-menu'),
  exportMenuItems: document.querySelectorAll('.export-menu-item'),
  btnThemeCycle: document.getElementById('btn-theme-cycle'),
  themeCycleIcon: document.getElementById('theme-cycle-icon'),
  themeCycleLabel: document.getElementById('theme-cycle-label'),
  themeSegmentedGroup: document.getElementById('theme-segmented-group'),
  themeSegBtns: document.querySelectorAll('.theme-seg-btn'),
  viewportBtns: document.querySelectorAll('.viewport-btn'),
  btnZoomOut: document.getElementById('btn-zoom-out'),
  btnZoomIn: document.getElementById('btn-zoom-in'),
  btnZoomFit: document.getElementById('btn-zoom-fit'),
  btnZoomReset: document.getElementById('btn-zoom-reset'),
  panelResizer: document.getElementById('panel-resizer'),
  badgeBlueprint: document.getElementById('badge-blueprint'),
  btnCloneBlueprint: document.getElementById('btn-clone-edit-blueprint'),
  btnResetBlueprint: document.getElementById('btn-reset-demo-blueprint'),
  btnThemeToggle: document.getElementById('btn-theme-toggle'),
  btnPopout: document.getElementById('btn-popout'),
  btnExportHtml: document.getElementById('btn-export-html'),
  btnRefresh: document.getElementById('btn-refresh-preview'),
  tabModePortfolio: document.getElementById('tab-mode-portfolio'),
  tabModeCv: document.getElementById('tab-mode-cv'),
  tabModeLetters: document.getElementById('tab-mode-letters'),
  tabModeNotes: document.getElementById('tab-mode-notes'),
  tabModeEditor: document.getElementById('tab-mode-editor'),
  tabModeCapture: document.getElementById('tab-mode-capture'),
  tabModeVibe: document.getElementById('tab-mode-vibe'),
  tabModeMatcher: document.getElementById('tab-mode-matcher'),
  tabModeDeploy: document.getElementById('tab-mode-deploy'),
  captureWorkspace: document.getElementById('capture-workspace'),
  vibeWorkspace: document.getElementById('vibe-workspace'),
  matcherWorkspace: document.getElementById('matcher-workspace'),
  webCapturePanelMount: document.getElementById('web-capture-panel-mount'),
  webVibePanelMount: document.getElementById('web-vibe-panel-mount'),
  webMatcherPanelMount: document.getElementById('web-matcher-panel-mount'),
  deployWorkspace: document.getElementById('deploy-workspace'),
  webDeployPanelMount: document.getElementById('web-deploy-panel-mount'),
  btnOpenGuideModal: document.getElementById('btn-open-guide-modal'),
  btnCloseGuideModal: document.getElementById('btn-close-guide-modal'),
  guidePromptsModal: document.getElementById('guide-prompts-modal'),
  webGuidePanelMount: document.getElementById('web-guide-panel-mount'),
  editorWorkspace: document.getElementById('editor-workspace'),
  visualEditorContainer: document.getElementById('visual-editor-container'),
  editorPreviewIframe: document.getElementById('editor-preview-iframe'),
  editorDeviceFrame: document.getElementById('editor-device-frame'),
  editorAutoSaveStatus: document.getElementById('editor-auto-save-status'),
  btnEditorPopout: document.getElementById('btn-editor-popout'),
  btnToggleEditorForm: document.getElementById('btn-toggle-editor-form'),
  btnToggleEditorPreview: document.getElementById('btn-toggle-editor-preview'),
  editorSidebar: document.getElementById('editor-sidebar'),
  editorPreviewStage: document.getElementById('editor-preview-stage'),
  cvHeaderTools: document.getElementById('cv-header-tools'),
  selectCvProfile: document.getElementById('select-cv-profile'),
  btnToggleQr: document.getElementById('btn-toggle-qr'),
  qrEditor: document.getElementById('cv-qr-editor'),
  qrEditorFields: document.getElementById('cv-qr-editor-fields'),
  qrContent: document.getElementById('cv-qr-content'),
  qrLabel: document.getElementById('cv-qr-label'),
  qrByteCount: document.getElementById('cv-qr-byte-count'),
  qrWorkspaceHint: document.getElementById('cv-qr-workspace-hint'),
  qrSaveStatus: document.getElementById('cv-qr-save-status'),
  btnSaveQrSettings: document.getElementById('btn-save-qr-settings'),
  cvStyleFontScale: document.getElementById('cv-style-font-scale'),
  cvStyleFontScaleValue: document.getElementById('cv-style-font-scale-value'),
  cvStyleMargin: document.getElementById('cv-style-margin'),
  cvStyleMarginValue: document.getElementById('cv-style-margin-value'),
  cvStylePhotoSize: document.getElementById('cv-style-photo-size'),
  cvStylePhotoSizeValue: document.getElementById('cv-style-photo-size-value'),
  cvStyleQrSize: document.getElementById('cv-style-qr-size'),
  cvStyleQrSizeValue: document.getElementById('cv-style-qr-size-value'),
  cvStylePhotoSide: document.getElementById('cv-style-photo-side'),
  cvStyleQrSide: document.getElementById('cv-style-qr-side'),
  btnTogglePhoto: document.getElementById('btn-toggle-photo'),
  btnToggleXray: document.getElementById('btn-toggle-xray'),
  btnPrintPdf: document.getElementById('btn-print-pdf'),
  btnExportDocx: document.getElementById('btn-export-docx'),
  btnSyncToMaster: document.getElementById('btn-sync-to-master'),
  btnPullFromMaster: document.getElementById('btn-pull-from-master'),
  xrayModal: document.getElementById('xray-modal'),
  btnCloseXray: document.getElementById('btn-close-xray'),
  xrayScoreBadge: document.getElementById('xray-score-badge'),
  xrayChecksList: document.getElementById('xray-checks-list'),
  xrayWarningsList: document.getElementById('xray-warnings-list'),
  xrayRawText: document.getElementById('xray-raw-text'),

  // Workspace sections
  catalogSidebar: document.getElementById('catalog-sidebar'),
  workbenchCanvas: document.getElementById('workbench-canvas'),
  lettersWorkspace: document.getElementById('letters-workspace'),
  notesWorkspace: document.getElementById('notes-workspace'),

  // Notes Scratchpad Elements
  btnWebNewNote: document.getElementById('btn-web-new-note'),
  webSearchNotes: document.getElementById('web-search-notes'),
  notesTagChips: document.querySelectorAll('#notes-tag-chips .tag-chip'),
  webNotesList: document.getElementById('web-notes-list'),
  webNoteTitle: document.getElementById('web-note-title'),
  webNoteTag: document.getElementById('web-note-tag'),
  webNoteContent: document.getElementById('web-note-content'),
  btnWebNotePin: document.getElementById('btn-web-note-pin'),
  btnWebNoteSendSop: document.getElementById('btn-web-note-send-sop'),
  btnWebNoteDelete: document.getElementById('btn-web-note-delete'),
  webNoteTimestamp: document.getElementById('web-note-timestamp'),

  // Letters Studio Header Tools
  letterHeaderTools: document.getElementById('letter-header-tools'),
  btnLetterVerify: document.getElementById('btn-letter-verify'),
  btnLetterCopy: document.getElementById('btn-letter-copy'),
  btnLetterExportMd: document.getElementById('btn-letter-export-md'),
  btnLetterPrintPdf: document.getElementById('btn-letter-print-pdf'),
  btnLetterExportDocx: document.getElementById('btn-letter-export-docx'),

  // Letters Sidebar Controls
  letterModeChips: document.querySelectorAll('.mode-chip'),
  letterModeDesc: document.getElementById('letter-mode-desc'),
  targetInst: document.getElementById('target-inst'),
  targetProgram: document.getElementById('target-program'),
  targetProfessor: document.getElementById('target-professor'),
  targetFocus: document.getElementById('target-focus'),
  targetNotes: document.getElementById('target-notes'),
  btnAssembleDraft: document.getElementById('btn-assemble-draft'),
  statsWordCounter: document.getElementById('stats-word-counter'),
  statsReadingTime: document.getElementById('stats-reading-time'),
  statsProgressBar: document.getElementById('stats-progress-bar'),
  statsCharCounter: document.getElementById('stats-char-counter'),
  statsStatusTag: document.getElementById('stats-status-tag'),
  draftsList: document.getElementById('drafts-list'),
  btnNewDraft: document.getElementById('btn-new-draft'),
  btnSaveDraft: document.getElementById('btn-save-draft'),
  checkLetterhead: document.getElementById('check-letterhead'),

  // Letters Canvas & Sheet
  lettersCanvas: document.getElementById('letters-canvas'),
  lettersSidebar: document.getElementById('letters-sidebar'),
  letterActiveBadge: document.getElementById('letter-active-badge'),
  letterSaveIndicator: document.getElementById('letter-save-indicator'),
  sheetLetterhead: document.getElementById('sheet-letterhead'),
  sheetSenderName: document.getElementById('sheet-sender-name'),
  sheetSenderSub: document.getElementById('sheet-sender-sub'),
  sheetSenderContact: document.getElementById('sheet-sender-contact'),
  letterInputDate: document.getElementById('letter-input-date'),
  letterInputRecipient: document.getElementById('letter-input-recipient'),
  letterInputSubject: document.getElementById('letter-input-subject'),
  letterInputBody: document.getElementById('letter-input-body'),
  letterSheetPaper: document.getElementById('letter-sheet-paper'),
  letterMarginPreset: document.getElementById('letter-margin-preset'),
  letterCustomMargins: document.getElementById('letter-custom-margins'),
  letterMarginTop: document.getElementById('letter-margin-top'),
  letterMarginBottom: document.getElementById('letter-margin-bottom'),
  letterMarginLeft: document.getElementById('letter-margin-left'),
  letterMarginRight: document.getElementById('letter-margin-right'),
  letterInputSignoff: document.getElementById('letter-input-signoff'),
  aiChips: document.querySelectorAll('.btn-ai-chip'),

  // Letters Mobile Subnav
  btnSubnavControls: document.getElementById('btn-subnav-controls'),
  btnSubnavEditor: document.getElementById('btn-subnav-editor'),

  // Verification Modal
  letterVerifyModal: document.getElementById('letter-verify-modal'),
  btnCloseLetterVerify: document.getElementById('btn-close-letter-verify'),
  verifyScoreBadge: document.getElementById('verify-score-badge'),
  verifyMentionsList: document.getElementById('verify-mentions-list'),
  verifyWarningsList: document.getElementById('verify-warnings-list'),
  verifyPlaceholdersList: document.getElementById('verify-placeholders-list')
};

const LETTER_MARGIN_PRESETS = {
  normal: { top: 1, right: 1, bottom: 1, left: 1 },
  narrow: { top: 0.5, right: 0.5, bottom: 0.5, left: 0.5 },
  moderate: { top: 1, right: 0.75, bottom: 1, left: 0.75 },
  wide: { top: 1, right: 2, bottom: 1, left: 2 }
};

function renderCategoryTabs() {
  if (studioMode === 'portfolio') {
    dom.categoryTabsContainer.innerHTML = `
      <button type="button" class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-category="all">All (31)</button>
      <button type="button" class="cat-tab ${activeCategory === 'academic' ? 'active' : ''}" data-category="academic">Academic (10)</button>
      <button type="button" class="cat-tab ${activeCategory === 'tech' ? 'active' : ''}" data-category="tech">Tech &amp; AI (10)</button>
      <button type="button" class="cat-tab ${activeCategory === 'corporate' ? 'active' : ''}" data-category="corporate">Corporate (10)</button>
      <button type="button" class="cat-tab ${activeCategory === 'custom' ? 'active' : ''}" data-category="custom">Custom (1)</button>
    `;
  } else if (studioMode === 'cv') {
    dom.categoryTabsContainer.innerHTML = `
      <button type="button" class="cat-tab ${activeCategory === 'all' ? 'active' : ''}" data-category="all">All (30)</button>
      <button type="button" class="cat-tab ${activeCategory === 'academic' ? 'active' : ''}" data-category="academic">Academic CVs (10)</button>
      <button type="button" class="cat-tab ${activeCategory === 'corporate' ? 'active' : ''}" data-category="corporate">Corporate (10)</button>
      <button type="button" class="cat-tab ${activeCategory === 'tech' ? 'active' : ''}" data-category="tech">Tech &amp; Data (10)</button>
    `;
  }

  dom.categoryTabsContainer.querySelectorAll('.cat-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      dom.categoryTabsContainer.querySelectorAll('.cat-tab').forEach((t) => t.classList.remove('active'));
      tab.classList.add('active');
      activeCategory = tab.getAttribute('data-category');
      renderCatalog();
    });
  });
}

function renderCvProfileDropdown() {
  const profiles = getCvProfiles(activeProfile);
  dom.selectCvProfile.innerHTML = profiles.map((p) => `
    <option value="${p.id}" ${p.id === activeCvProfileId ? 'selected' : ''}>
      ${p.name}
    </option>
  `).join('');
}

function renderCatalog() {
  const catalog = studioMode === 'portfolio' ? PORTFOLIO_CATALOG : CV_CATALOG;
  const activeId = studioMode === 'portfolio' ? activePortfolioTemplateId : activeCvTemplateId;

  const filtered = catalog.filter((tpl) => {
    const matchesCat = activeCategory === 'all' || tpl.category === activeCategory;
    const matchesSearch = !searchQuery ||
      tpl.name.toLowerCase().includes(searchQuery) ||
      tpl.badge.toLowerCase().includes(searchQuery) ||
      tpl.description.toLowerCase().includes(searchQuery);
    return matchesCat && matchesSearch;
  });

  dom.templateList.innerHTML = filtered.map((tpl) => {
    const isActive = tpl.id === activeId;
    return `
      <div class="template-card ${isActive ? 'active' : ''}" data-id="${tpl.id}" role="button" tabindex="0">
        <div class="tpl-header">
          <span class="tpl-badge ${tpl.isRecommended ? 'rec' : ''}">${tpl.badge}</span>
          ${tpl.isRecommended ? `<span style="font-size: 0.65rem; color: #f59e0b; font-weight: 700;">★ TOP PICK</span>` : ''}
        </div>
        <div class="tpl-title">${tpl.name}</div>
        <div class="tpl-desc">${tpl.description}</div>
      </div>
    `;
  }).join('');

  dom.templateList.querySelectorAll('.template-card').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-id');
      selectTemplate(id);
    });
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        const id = card.getAttribute('data-id');
        selectTemplate(id);
      }
    });
  });
}

function selectTemplate(templateId) {
  if (studioMode === 'portfolio') {
    workspaceStore.dispatch({ type: 'SELECT_PORTFOLIO_TEMPLATE', templateId, syncTemplateTokens: true });
    const tpl = getTemplateById(templateId);
    if (tpl) dom.labelActiveTemplate.textContent = tpl.name;
  } else {
    workspaceStore.dispatch({ type: 'SELECT_CV_TEMPLATE', templateId });
    const tpl = getCvTemplateById(templateId);
    if (tpl) dom.labelActiveTemplate.textContent = tpl.name;
  }
}

function setViewport(viewport) {
  activeViewport = viewport;
  if (dom.selectViewport && dom.selectViewport.value !== viewport) {
    dom.selectViewport.value = viewport;
  }

  const icons = {
    laptop: 'fa-solid fa-desktop select-icon',
    tablet: 'fa-solid fa-tablet-screen-button select-icon',
    mobile: 'fa-solid fa-mobile-screen select-icon',
    a4: 'fa-solid fa-file-invoice select-icon'
  };
  if (dom.iconCurrentViewport) {
    dom.iconCurrentViewport.className = icons[viewport] || 'fa-solid fa-desktop select-icon';
  }

  dom.viewportBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-viewport') === viewport);
  });
  document.querySelectorAll('.canvas-viewport-pills .viewport-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-viewport') === viewport);
  });

  dom.deviceWrapper.className = `preview-device-wrapper viewport-${viewport}`;
  if (viewport === 'laptop') {
    dom.labelActiveSize.textContent = '1440 × auto';
  } else if (viewport === 'tablet') {
    dom.labelActiveSize.textContent = '980 × auto (Tablet / Phone Desktop)';
  } else if (viewport === 'mobile') {
    dom.labelActiveSize.textContent = '390 × 844 (Mobile)';
  } else if (viewport === 'a4') {
    dom.labelActiveSize.textContent = '794 × 1123 (CV A4)';
  }

  if (editorLivePreview) {
    editorLivePreview.setViewport(viewport);
  }
  if (vibeLivePreview) {
    vibeLivePreview.setViewport(viewport);
  }
  if (studioMode === 'cv') {
    window.clearTimeout(cvViewportRenderTimer);
    cvViewportRenderTimer = window.setTimeout(() => {
      cvViewportRenderTimer = null;
      if (studioMode === 'cv') updatePreview();
    }, 350);
  }
  autoFitPreview();
}

function updatePreview() {
  const state = workspaceStore.getState();
  activeProfile = state.profile;
  if (!activeProfile) return;

  if (studioMode === 'portfolio') {
    const markup = renderPortfolioHtml(activeProfile, {
      templateId: state.activePortfolioTemplateId,
      theme: state.activeTheme,
      isDemoMode: state.isDemoMode
    });
    renderMainPreview(markup);
  } else if (studioMode === 'cv') {
    const cvProfiles = getCvProfiles(activeProfile);
    const activeCvProf = cvProfiles.find((p) => p.id === state.activeCvProfileId) || cvProfiles[0];
    const markup = renderCvHtml(activeProfile, {
      templateId: state.activeCvTemplateId,
      showQr,
      showPhoto: showCvPhoto,
      previewViewport: activeViewport,
      includedSections: activeCvProf?.includedSections,
      isDemoMode: state.isDemoMode
    });
    renderMainPreview(markup);
  }
}

function renderMainPreview(markup) {
  const bridge = `<script>${getPreviewPrintBridgeScript()}</script>`;
  dom.previewIframe.srcdoc = markup.replace(/<\/body\s*>/i, `${bridge}</body>`);
}

function switchStudioMode(mode) {
  studioMode = mode;
  activeCategory = 'all';
  workspaceStore.dispatch({ type: 'SET_STUDIO_MODE', mode });

  dom.tabModePortfolio.classList.toggle('active', mode === 'portfolio');
  dom.tabModeCv.classList.toggle('active', mode === 'cv');
  dom.tabModeLetters.classList.toggle('active', mode === 'letters');
  dom.tabModeNotes.classList.toggle('active', mode === 'notes');
  if (dom.tabModeEditor) dom.tabModeEditor.classList.toggle('active', mode === 'editor');
  if (dom.tabModeCapture) dom.tabModeCapture.classList.toggle('active', mode === 'capture');
  if (dom.tabModeVibe) dom.tabModeVibe.classList.toggle('active', mode === 'vibe');
  if (dom.tabModeMatcher) dom.tabModeMatcher.classList.toggle('active', mode === 'matcher');
  if (dom.tabModeDeploy) dom.tabModeDeploy.classList.toggle('active', mode === 'deploy');

  if (mode === 'portfolio') {
    dom.catalogSidebar.style.display = 'flex';
    dom.workbenchCanvas.style.display = 'flex';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'inline-flex';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'inline-block';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    const tpl = getTemplateById(activePortfolioTemplateId);
    dom.labelActiveTemplate.textContent = tpl.name;
    renderCategoryTabs();
    renderCatalog();
    updatePreview();
  } else if (mode === 'cv') {
    dom.catalogSidebar.style.display = 'flex';
    dom.workbenchCanvas.style.display = 'flex';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'flex';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'inline-block';
    dom.btnSyncToMaster.style.display = 'inline-flex';
    dom.btnPullFromMaster.style.display = 'inline-flex';

    renderCvProfileDropdown();
    const tpl = getCvTemplateById(activeCvTemplateId);
    dom.labelActiveTemplate.textContent = tpl.name;
    renderCategoryTabs();
    renderCatalog();
    updatePreview();
  } else if (mode === 'letters') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'flex';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'flex';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'none';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    syncSenderDetailsFromProfile();
    if (!dom.letterInputBody.value) {
      assembleCurrentLetterDraft();
    }
    updateLetterStats();
    renderDraftsList();
  } else if (mode === 'notes') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'flex';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'none';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    dom.labelActiveTemplate.textContent = 'Idea Scratchpad (Private Vault)';
    loadWebNotesFromVault();
  } else if (mode === 'editor') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'flex';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'inline-block';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    dom.labelActiveTemplate.textContent = 'No-Code Visual Editor & Real-Time Live Preview';
    initVisualEditor();
  } else if (mode === 'capture') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'flex';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'none';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    dom.labelActiveTemplate.textContent = 'Smart CV Importer & Web Harvester';
    initCaptureWorkspace();
  } else if (mode === 'vibe') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'flex';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'none';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    dom.labelActiveTemplate.textContent = 'Safe Vibe Coding AI Agent';
    initVibeWorkspace();
  } else if (mode === 'matcher') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'flex';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'none';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'none';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    dom.labelActiveTemplate.textContent = 'Universal Multimodal Job & PhD Matcher';
    initMatcherWorkspace();
  } else if (mode === 'deploy') {
    dom.catalogSidebar.style.display = 'none';
    dom.workbenchCanvas.style.display = 'none';
    dom.lettersWorkspace.style.display = 'none';
    dom.notesWorkspace.style.display = 'none';
    if (dom.editorWorkspace) dom.editorWorkspace.style.display = 'none';
    if (dom.captureWorkspace) dom.captureWorkspace.style.display = 'none';
    if (dom.vibeWorkspace) dom.vibeWorkspace.style.display = 'none';
    if (dom.matcherWorkspace) dom.matcherWorkspace.style.display = 'none';
    if (dom.deployWorkspace) dom.deployWorkspace.style.display = 'flex';

    dom.cvHeaderTools.style.display = 'none';
    dom.letterHeaderTools.style.display = 'none';
    if (dom.btnExportHtml) dom.btnExportHtml.style.display = 'none';
    if (dom.exportMenuWrap) dom.exportMenuWrap.style.display = 'none';
    dom.btnSyncToMaster.style.display = 'none';
    dom.btnPullFromMaster.style.display = 'none';

    dom.labelActiveTemplate.textContent = '1-Click Free GitHub Pages Auto-Deploy';
    initDeployWorkspace();
  }
}

function initVisualEditor() {
  const state = workspaceStore.getState();
  const previewMode = state.editorPreviewMode || 'portfolio';
  const targetTpl = previewMode === 'cv' ? state.activeCvTemplateId : state.activePortfolioTemplateId;
  const cvProfiles = getCvProfiles(state.profile);
  const activeCvProf = cvProfiles.find((p) => p.id === state.activeCvProfileId) || cvProfiles[0];

  if (!editorLivePreview) {
    editorLivePreview = new LivePreviewController({
      iframe: dom.editorPreviewIframe,
      wrapper: dom.editorDeviceFrame,
      viewport: activeViewport,
      mode: previewMode,
      templateId: targetTpl,
      cvTemplateId: state.activeCvTemplateId,
      includedSections: activeCvProf?.includedSections,
      theme: activeTheme,
      showQr,
      showPhoto: showCvPhoto,
      isDemoMode: state.isDemoMode,
      profile: state.profile
    });
  } else {
    editorLivePreview.mode = previewMode;
    editorLivePreview.templateId = targetTpl;
    editorLivePreview.cvTemplateId = state.activeCvTemplateId;
    editorLivePreview.includedSections = activeCvProf?.includedSections || null;
    editorLivePreview.isDemoMode = state.isDemoMode;
    editorLivePreview.setProfile(state.profile, { isDemoMode: state.isDemoMode });
    editorLivePreview.setViewport(activeViewport);
  }

  const btnEdPort = document.getElementById('btn-editor-mode-portfolio');
  const btnEdCv = document.getElementById('btn-editor-mode-cv');
  if (btnEdPort && btnEdCv) {
    btnEdPort.className = previewMode === 'portfolio' ? 'btn-sm btn-primary active' : 'btn-sm btn-outline';
    btnEdCv.className = previewMode === 'cv' ? 'btn-sm btn-primary active' : 'btn-sm btn-outline';
  }

  if (!visualEditor) {
    visualEditor = new VisualEditorController({
      profile: state.profile,
      isDemoMode: state.isDemoMode,
      activeCvProfileId: state.activeCvProfileId,
      activePortfolioTemplateId: state.activePortfolioTemplateId,
      activeCvTemplateId: state.activeCvTemplateId,
      container: dom.visualEditorContainer,
      onBack: () => {
        const backMode = workspaceStore.getState().editorPreviewMode === 'cv' ? 'cv' : 'portfolio';
        switchStudioMode(backMode);
      },
      onRequestResetDemo: () => resetToOriginalDemo(),
      onRequestCloneToBlank: () => cloneBlueprintIntoWorkspace({ switchToEditor: true }),
      onSelectTemplate: ({ type, templateId }) => {
        if (type === 'cv') {
          workspaceStore.dispatch({ type: 'SELECT_CV_TEMPLATE', templateId });
        } else {
          workspaceStore.dispatch({ type: 'SELECT_PORTFOLIO_TEMPLATE', templateId, syncTemplateTokens: true });
        }
      },
      onSwitchPreviewMode: (mode) => {
        workspaceStore.dispatch({ type: 'SET_EDITOR_PREVIEW_MODE', mode });
      },
      onFocusSection: (secId) => {
        if (editorLivePreview && workspaceStore.getState().editorPreviewMode !== 'cv') {
          editorLivePreview.setFocusSection(secId, { immediate: true });
        }
      },
      onChange: (updatedProfile) => {
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: updatedProfile, isDemoMode: false });
      },
      onStatusChange: (status) => {
        const isPending = status === 'saving' || status === 'dirty';
        if (dom.editorAutoSaveStatus) {
          if (isPending) {
            dom.editorAutoSaveStatus.className = 'auto-save-status-badge saving';
            dom.editorAutoSaveStatus.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Saving...';
          } else {
            dom.editorAutoSaveStatus.className = 'auto-save-status-badge saved';
            dom.editorAutoSaveStatus.innerHTML = '<i class="fa-solid fa-check"></i> Auto-Saved locally';
          }
        }
        if (dom.syncLabel) {
          dom.syncLabel.textContent = isPending ? 'Auto-Saving...' : 'Auto-Saved locally';
        }
      }
    });
    visualEditor.render();
  } else {
    visualEditor.setProfile(state.profile, {
      isDemoMode: state.isDemoMode,
      activeCvProfileId: state.activeCvProfileId,
      activePortfolioTemplateId: state.activePortfolioTemplateId,
      activeCvTemplateId: state.activeCvTemplateId
    });
  }

  if (editorLivePreview) {
    editorLivePreview.updateNow();
  }
}

function initCaptureWorkspace() {
  if (!webCapturePanel && dom.webCapturePanelMount) {
    webCapturePanel = new CapturePanelController({
      container: dom.webCapturePanelMount,
      isExtension: false,
      onStageBatch: (batch) => {
        const review = new StagingReviewController({
          activeProfile: workspaceStore.getState().profile,
          stagedBatch: batch,
          onConfirm: (merged) => {
            merged.meta = merged.meta || {};
            merged.meta.isCustomWorkspace = true;
            merged.meta.isDemoMode = false;
            workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: merged, isDemoMode: false });
            updatePrivateVault({ profile: merged, isCustom: true }).catch(() => {});
          }
        });
        review.show();
      }
    });
    webCapturePanel.render();
  }
}

function updateVibeLivePreviewContent(state, { focusSection = null, immediate = false } = {}) {
  const iframe = document.getElementById('vibe-preview-iframe');
  const frame = document.getElementById('vibe-device-frame');
  if (!iframe || !state) return;

  const cvProfiles = getCvProfiles(state.profile);
  const activeCvProf = cvProfiles.find((p) => p.id === state.activeCvProfileId) || cvProfiles[0];
  const currentMode = vibeLivePreview?.mode || 'portfolio';
  const targetTpl = currentMode === 'cv' ? state.activeCvTemplateId : state.activePortfolioTemplateId;

  if (!vibeLivePreview) {
    vibeLivePreview = new LivePreviewController({
      iframe,
      wrapper: frame,
      viewport: activeViewport,
      mode: currentMode,
      templateId: targetTpl,
      cvTemplateId: state.activeCvTemplateId,
      includedSections: activeCvProf?.includedSections || null,
      theme: state.activeTheme,
      showQr,
      showPhoto: showCvPhoto,
      isDemoMode: state.isDemoMode,
      profile: state.profile
    });
  } else {
    vibeLivePreview.templateId = targetTpl;
    vibeLivePreview.cvTemplateId = state.activeCvTemplateId;
    vibeLivePreview.includedSections = activeCvProf?.includedSections || null;
    vibeLivePreview.theme = state.activeTheme;
    vibeLivePreview.isDemoMode = state.isDemoMode;
    vibeLivePreview.profile = state.profile;
  }

  if (focusSection) {
    vibeLivePreview.setFocusSection(focusSection);
  }
  if (immediate) {
    vibeLivePreview.updateNow();
  } else {
    vibeLivePreview.scheduleUpdate();
  }
}

function setVibeLivePreviewOpen(open, { activityStage = 'idle', activityLabel = '', focusSection = null, previewMode = null } = {}) {
  isVibePreviewOpen = Boolean(open);
  const workspaceEl = document.getElementById('vibe-workspace');
  const resizerEl = document.getElementById('vibe-panel-resizer');
  const stageEl = document.getElementById('vibe-preview-stage');
  const pillEl = document.getElementById('vibe-live-activity-pill');
  const labelEl = document.getElementById('vibe-live-action-label');

  if (workspaceEl) workspaceEl.classList.toggle('has-live-preview', isVibePreviewOpen);
  if (resizerEl) resizerEl.style.display = isVibePreviewOpen ? 'block' : 'none';
  if (stageEl) stageEl.style.display = isVibePreviewOpen ? 'flex' : 'none';
  if (webVibeStudio) webVibeStudio.setPreviewOpenState(isVibePreviewOpen);

  if (pillEl) {
    pillEl.className = 'preview-mode-tag';
    if (activityStage === 'running') {
      pillEl.classList.add('vibe-live-activity-running');
      pillEl.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Vibe Working Live...';
    } else if (activityStage === 'done') {
      pillEl.classList.add('vibe-live-activity-done');
      pillEl.innerHTML = '<i class="fa-solid fa-circle-check"></i> Updated Live';
    } else {
      pillEl.innerHTML = '<i class="fa-solid fa-bolt"></i> Vibe Live Preview';
    }
  }
  if (labelEl && activityLabel) {
    labelEl.textContent = activityLabel;
  }

  if (isVibePreviewOpen) {
    const state = workspaceStore.getState();
    if (previewMode && vibeLivePreview) {
      vibeLivePreview.mode = previewMode === 'cv' ? 'cv' : 'portfolio';
    }
    const btnPort = document.getElementById('btn-vibe-mode-portfolio');
    const btnCv = document.getElementById('btn-vibe-mode-cv');
    const activeM = previewMode || vibeLivePreview?.mode || 'portfolio';
    if (btnPort && btnCv) {
      btnPort.className = activeM === 'portfolio' ? 'btn-sm btn-primary active' : 'btn-sm btn-outline';
      btnCv.className = activeM === 'cv' ? 'btn-sm btn-primary active' : 'btn-sm btn-outline';
    }
    updateVibeLivePreviewContent(state, { focusSection, immediate: true });
  }
}

function bindVibePreviewToolbarControls() {
  if (vibePreviewControlsBound) return;
  vibePreviewControlsBound = true;

  document.getElementById('btn-vibe-mode-portfolio')?.addEventListener('click', () => {
    setVibeLivePreviewOpen(true, { previewMode: 'portfolio', activityLabel: 'Viewing Portfolio live preview' });
  });
  document.getElementById('btn-vibe-mode-cv')?.addEventListener('click', () => {
    setVibeLivePreviewOpen(true, { previewMode: 'cv', activityLabel: 'Viewing CV & Resume live preview' });
  });
  document.getElementById('btn-vibe-popout')?.addEventListener('click', () => {
    if (guardDemoExport()) return;
    if (!vibeLivePreview) updateVibeLivePreviewContent(workspaceStore.getState(), { immediate: true });
    vibeLivePreview?.openPopoutWindow();
  });
  document.getElementById('btn-vibe-close-preview')?.addEventListener('click', () => {
    setVibeLivePreviewOpen(false);
  });
}

function initVibeWorkspace() {
  bindVibePreviewToolbarControls();
  const state = workspaceStore.getState();
  if (!webVibeStudio && dom.webVibePanelMount) {
    webVibeStudio = new VibeStudioController({
      container: dom.webVibePanelMount,
      profile: state.profile,
      isDemoMode: state.isDemoMode,
      isPreviewOpen: isVibePreviewOpen,
      isExtension: false,
      onTogglePreview: (open) => {
        setVibeLivePreviewOpen(open, { activityLabel: open ? 'Side-by-side live preview ready' : '' });
      },
      onActivity: ({ stage, label, focusSection, toolUsed }) => {
        const nextPreviewMode = toolUsed === 'tailor_cv_profile' ? 'cv' : null;
        if (stage === 'running' || stage === 'done') {
          setVibeLivePreviewOpen(true, {
            activityStage: stage,
            activityLabel: label,
            focusSection: focusSection || null,
            previewMode: nextPreviewMode
          });
        } else {
          setVibeLivePreviewOpen(isVibePreviewOpen, { activityStage: stage, activityLabel: label });
        }
      },
      onRequestCloneToBlank: () => cloneBlueprintIntoWorkspace({ switchToEditor: false }),
      onProfileUpdated: (updated, meta = {}) => {
        updated.meta = updated.meta || {};
        updated.meta.isCustomWorkspace = true;
        updated.meta.isDemoMode = false;
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: updated, isDemoMode: false });
        updatePrivateVault({ profile: updated, isCustom: true }).catch(() => {});
        const nextPreviewMode = meta?.toolUsed === 'tailor_cv_profile' ? 'cv' : null;
        setVibeLivePreviewOpen(true, {
          activityStage: 'done',
          activityLabel: meta?.explanation || 'Applied Vibe Coding changes live',
          focusSection: meta?.focusSection || 'home',
          previewMode: nextPreviewMode
        });
      }
    });
    webVibeStudio.init();
  } else if (webVibeStudio) {
    webVibeStudio.setProfile(state.profile, { isDemoMode: state.isDemoMode });
    if (isVibePreviewOpen) {
      updateVibeLivePreviewContent(state, { immediate: true });
    }
  }
}

function initMatcherWorkspace() {
  const state = workspaceStore.getState();
  if (!webMatcherPanel && dom.webMatcherPanelMount) {
    webMatcherPanel = new MatcherPanelController({
      container: dom.webMatcherPanelMount,
      profile: state.profile,
      isExtension: false,
      onTailorCv: (tailoredProfile, updatedProfile) => {
        updatedProfile.meta = updatedProfile.meta || {};
        updatedProfile.meta.isCustomWorkspace = true;
        updatedProfile.meta.isDemoMode = false;
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: updatedProfile, isDemoMode: false });
        workspaceStore.dispatch({ type: 'SELECT_CV_PROFILE', cvProfileId: tailoredProfile.id });
        switchStudioMode('cv');
      },
      onGenerateLetter: (draftScaffold) => {
        if (dom.targetInst) dom.targetInst.value = draftScaffold.targetInstitution;
        if (dom.targetProgram) dom.targetProgram.value = draftScaffold.targetProgram;
        if (dom.targetProfessor) dom.targetProfessor.value = draftScaffold.targetProfessor;
        if (dom.targetFocus) dom.targetFocus.value = draftScaffold.targetFocus;
        if (dom.targetNotes) dom.targetNotes.value = draftScaffold.targetNotes;
        switchStudioMode('letters');
      }
    });
    webMatcherPanel.render();
  } else if (webMatcherPanel) {
    webMatcherPanel.setProfile(state.profile);
  }
}

function initGuideModal() {
  if (!webGuidePrompts && dom.webGuidePanelMount) {
    webGuidePrompts = new GuideAndPromptsController({
      container: dom.webGuidePanelMount,
      onSelectPrompt: (promptText, opts = {}) => {
        if (dom.guidePromptsModal) {
          dom.guidePromptsModal.style.display = 'none';
          dom.guidePromptsModal.setAttribute('aria-hidden', 'true');
        }
        switchStudioMode('vibe');
        const input = document.getElementById('input-vibe-prompt');
        if (input) {
          input.value = promptText;
          input.focus();
        }
        if (opts?.autoRun && webVibeStudio) {
          webVibeStudio.handleUserMessage(promptText);
        }
      }
    });
    webGuidePrompts.render();
  }
  if (dom.guidePromptsModal) {
    dom.guidePromptsModal.style.display = 'flex';
    dom.guidePromptsModal.setAttribute('aria-hidden', 'false');
  }
}

function initDeployWorkspace() {
  const state = workspaceStore.getState();
  if (!webDeployPanel && dom.webDeployPanelMount) {
    webDeployPanel = new DeployPanelController({
      container: dom.webDeployPanelMount,
      getActiveProfile: () => workspaceStore.getState().profile,
      getIsDemoMode: () => workspaceStore.getState().isDemoMode,
      onRequestCloneToBlank: () => cloneBlueprintIntoWorkspace({ switchToEditor: false }),
      onStatusUpdate: () => {}
    });
    webDeployPanel.init();
  } else if (webDeployPanel) {
    webDeployPanel.refreshBundle();
    webDeployPanel.render();
  }
}

async function loadWebNotesFromVault() {
  const vault = await loadPrivateVault();
  webNotes = Array.isArray(vault.ideaNotes) ? vault.ideaNotes : [];
  if (!webNotes.length) {
    const defaultNote = createNote({
      title: 'Nanoparticle Rabies Vaccine Meta-Analysis',
      tag: 'Research',
      pinned: true,
      content: 'OSF Registry DOI: 10.17605/OSF.IO/9AQS3. Focus on comparative immunological titers across chitosan vs liposomal carriers.'
    });
    webNotes.push(defaultNote);
    vault.ideaNotes = webNotes;
    await savePrivateVault(vault);
  }
  if (!activeWebNoteId && webNotes.length) {
    activeWebNoteId = webNotes[0].id;
  }
  renderWebNotesList();
  if (activeWebNoteId) openWebNote(activeWebNoteId);
}

function renderWebNotesList() {
  const filtered = filterAndSortNotes(webNotes, {
    query: webNotesSearch,
    tag: activeWebNoteTag
  });

  if (!filtered.length) {
    dom.webNotesList.innerHTML = `<div style="font-size:0.75rem; color:var(--text-dim); text-align:center; padding:16px 0;">No matching notes found. Click "+ New Note" to start writing.</div>`;
    return;
  }

  dom.webNotesList.innerHTML = filtered.map((n) => `
    <div class="web-note-item ${n.pinned ? 'pinned' : ''} ${n.id === activeWebNoteId ? 'active' : ''}" data-id="${n.id}">
      <div class="web-note-meta">
        <span class="web-note-tag-badge">${n.tag}</span>
        <span>${n.pinned ? '★ Pinned' : formatNoteDate(n.updatedAt)}</span>
      </div>
      <div class="web-note-title-text">${n.title || 'Untitled Note'}</div>
      <div class="web-note-snippet">${n.content ? n.content.replace(/\n/g, ' ') : 'Empty note content...'}</div>
    </div>
  `).join('');

  dom.webNotesList.querySelectorAll('.web-note-item').forEach((item) => {
    item.addEventListener('click', () => {
      const id = item.getAttribute('data-id');
      openWebNote(id);
    });
  });
}

function openWebNote(noteId) {
  activeWebNoteId = noteId;
  const note = webNotes.find((n) => n.id === noteId);
  if (!note) return;

  dom.webNoteTitle.value = note.title;
  dom.webNoteTag.value = note.tag;
  dom.webNoteContent.value = note.content;
  dom.btnWebNotePin.innerHTML = `<i class="fa-solid fa-thumbtack" style="color:${note.pinned ? '#f59e0b' : 'inherit'};"></i> ${note.pinned ? 'Pinned' : 'Pin'}`;
  dom.webNoteTimestamp.textContent = `Last updated: ${formatNoteDate(note.updatedAt)}`;

  dom.webNotesList.querySelectorAll('.web-note-item').forEach((item) => {
    item.classList.toggle('active', item.getAttribute('data-id') === noteId);
  });
}

async function saveActiveWebNote() {
  if (!activeWebNoteId) return;
  const updates = {
    title: dom.webNoteTitle.value.trim() || 'Untitled Note',
    tag: dom.webNoteTag.value,
    content: dom.webNoteContent.value
  };

  webNotes = updateNote(webNotes, activeWebNoteId, updates);
  const vault = await loadPrivateVault();
  vault.ideaNotes = webNotes;
  await savePrivateVault(vault);
  renderWebNotesList();
}

function syncSenderDetailsFromProfile() {
  const state = workspaceStore.getState();
  const identity = state.profile?.identity || {};
  const education = (state.profile?.education || [])[0] || {};

  if (state.isDemoMode) {
    dom.sheetSenderName.textContent = 'Read-Only Demo Locked';
    dom.sheetSenderSub.textContent = 'Click "Use & Edit This Design" to compose your personal letters';
    dom.sheetSenderContact.innerHTML = '<div>Demo Protection Active</div>';
  } else {
    dom.sheetSenderName.textContent = identity.fullName || 'Your Full Name';
    const subParts = [education.degree || identity.roleBadge, education.institution].filter(Boolean);
    dom.sheetSenderSub.textContent = subParts.join(' • ') || 'Degree / Role • Your Institution';
    const loc = [identity.location?.city, identity.location?.country].filter(Boolean).join(', ');
    const webUrl = (state.profile?.links?.personalWebsite || '').replace(/^https?:\/\//, '');
    dom.sheetSenderContact.innerHTML = `
      <div>${identity.email || 'your.email@domain.com'}</div>
      <div>${loc || 'City, Country'}</div>
      <div>${webUrl || 'your-portfolio-url'}</div>
    `;
  }

  if (!dom.letterInputDate.value) {
    dom.letterInputDate.value = new Date().toLocaleDateString('en-US', {
      year: 'numeric',
      month: 'long',
      day: 'numeric'
    });
  }
}

function assembleCurrentLetterDraft() {
  const targetDetails = {
    institution: dom.targetInst.value.trim(),
    program: dom.targetProgram.value.trim(),
    professor: dom.targetProfessor.value.trim(),
    focusArea: dom.targetFocus.value.trim()
  };
  const personalNotes = dom.targetNotes.value.trim();

  const draft = assembleOfflineDraft(activeProfile, activeLetterModeId, targetDetails, personalNotes);

  dom.letterInputSubject.value = draft.subject;
  dom.letterInputRecipient.value = draft.salutation ? draft.salutation.replace('Dear ', '').replace(',', '') : 'Admissions Committee';
  dom.letterInputBody.value = draft.paragraphs.join('\n\n');
  syncRichTextEditorFromSource(dom.letterInputBody);
  dom.letterInputSignoff.value = draft.signoff;
  syncRichTextEditorFromSource(dom.letterInputSignoff);

  updateLetterStats();
}

function updateLetterStats() {
  const text = richTextPlainText(dom.letterInputBody.value);
  const words = text.trim() ? text.trim().split(/\s+/).filter(Boolean).length : 0;
  const chars = text.length;
  const progress = getWordCountProgress(words, activeLetterModeId);

  dom.statsWordCounter.textContent = `${words} words`;
  dom.statsCharCounter.textContent = `${chars} chars`;
  dom.statsReadingTime.textContent = `~${Math.max(1, Math.ceil(words / 200))} min read`;
  dom.statsProgressBar.style.width = `${progress.percentage}%`;
  dom.statsProgressBar.style.backgroundColor = progress.color;
  dom.statsStatusTag.textContent = progress.label;
  dom.statsStatusTag.style.color = progress.color;

  const mode = getLetterModeById(activeLetterModeId);
  dom.letterActiveBadge.textContent = `${mode.name} (${mode.badge})`;
  dom.letterModeDesc.textContent = mode.description;
}

function renderDraftsList() {
  const drafts = loadDrafts();
  if (!drafts.length) {
    dom.draftsList.innerHTML = `<div style="font-size: 0.72rem; color: var(--text-dim); padding: 4px 0;">No saved private drafts yet.</div>`;
    return;
  }

  dom.draftsList.innerHTML = drafts.map((d) => `
    <div class="draft-item ${d.id === activeLetterDraftId ? 'active' : ''}" data-id="${d.id}">
      <span class="draft-title-text" title="${d.title}">${d.title}</span>
      <button type="button" class="btn-delete-draft" data-id="${d.id}" title="Delete Draft">&times;</button>
    </div>
  `).join('');

  dom.draftsList.querySelectorAll('.draft-item').forEach((item) => {
    item.addEventListener('click', (e) => {
      if (e.target.classList.contains('btn-delete-draft')) return;
      const id = item.getAttribute('data-id');
      loadSelectedDraft(id);
    });
  });

  dom.draftsList.querySelectorAll('.btn-delete-draft').forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.getAttribute('data-id');
      deleteDraft(id);
      if (activeLetterDraftId === id) activeLetterDraftId = null;
      renderDraftsList();
    });
  });
}

function getLetterMarginsInches() {
  const fields = {
    top: dom.letterMarginTop,
    right: dom.letterMarginRight,
    bottom: dom.letterMarginBottom,
    left: dom.letterMarginLeft
  };
  return Object.fromEntries(Object.entries(fields).map(([side, input]) => {
    const value = Number(input?.value);
    return [side, Math.max(0, Math.min(3, Number.isFinite(value) ? value : 1))];
  }));
}

function setLetterMarginsInches(inputMargins = {}) {
  const margins = Object.fromEntries(['top', 'right', 'bottom', 'left'].map((side) => {
    const value = Number(inputMargins[side]);
    return [side, Math.max(0, Math.min(3, Number.isFinite(value) ? value : 1))];
  }));
  for (const side of ['top', 'right', 'bottom', 'left']) {
    dom[`letterMargin${side[0].toUpperCase()}${side.slice(1)}`].value = String(margins[side]);
  }
  const preset = Object.entries(LETTER_MARGIN_PRESETS).find(([, values]) =>
    Object.keys(values).every((side) => Math.abs(values[side] - margins[side]) < 0.005)
  )?.[0] || 'custom';
  dom.letterMarginPreset.value = preset;
  dom.letterCustomMargins.hidden = preset !== 'custom';
  updateLetterLayoutPreview();
}

function updateLetterLayoutPreview() {
  const margins = getLetterMarginsInches();
  const cssMargins = `${margins.top * 96}px ${margins.right * 96}px ${margins.bottom * 96}px ${margins.left * 96}px`;
  const editor = dom.letterInputBody?.nextElementSibling?.matches?.('[data-rich-editable]')
    ? dom.letterInputBody.nextElementSibling
    : null;
  if (editor) editor.style.fontSize = '0.92rem';
  if (dom.letterSheetPaper) dom.letterSheetPaper.style.padding = cssMargins;
}

function loadSelectedDraft(id) {
  const drafts = loadDrafts();
  const draft = drafts.find((d) => d.id === id);
  if (!draft) return;

  activeLetterDraftId = draft.id;
  activeLetterModeId = draft.modeId || 'sop';

  dom.letterModeChips.forEach((chip) => {
    chip.classList.toggle('active', chip.getAttribute('data-mode-id') === activeLetterModeId);
  });

  dom.targetInst.value = draft.targetDetails?.institution || '';
  dom.targetProgram.value = draft.targetDetails?.program || '';
  dom.targetProfessor.value = draft.targetDetails?.professor || '';
  dom.targetFocus.value = draft.targetDetails?.focusArea || '';
  dom.targetNotes.value = draft.personalNotes || '';

  dom.letterInputSubject.value = draft.subject || '';
  dom.letterInputBody.value = draft.content || '';
  syncRichTextEditorFromSource(dom.letterInputBody);
  dom.letterInputSignoff.value = draft.signoff || '';
  syncRichTextEditorFromSource(dom.letterInputSignoff);
  const legacyMarginInches = (Number(draft.style?.marginMm) || 25.4) / 25.4;
  const savedMargins = draft.style?.marginsInches || {
    top: legacyMarginInches,
    right: legacyMarginInches,
    bottom: legacyMarginInches,
    left: legacyMarginInches
  };
  setLetterMarginsInches(savedMargins);

  updateLetterStats();
  renderDraftsList();
}

function handleSaveDraft() {
  const title = prompt('Enter a name for this draft:', `${getLetterModeById(activeLetterModeId).badge} Draft — ${dom.targetInst.value || 'General'}`);
  if (!title) return;

  const draft = createNewDraft(activeLetterModeId, title, {
    institution: dom.targetInst.value.trim(),
    program: dom.targetProgram.value.trim(),
    professor: dom.targetProfessor.value.trim(),
    focusArea: dom.targetFocus.value.trim()
  });

  draft.personalNotes = dom.targetNotes.value.trim();
  draft.subject = dom.letterInputSubject.value.trim();
  draft.content = dom.letterInputBody.value;
  draft.signoff = dom.letterInputSignoff.value;
  const marginsInches = getLetterMarginsInches();
  const averageMarginMm = Object.values(marginsInches).reduce((sum, value) => sum + value, 0) / 4 * 25.4;
  draft.style = { fontScale: 100, marginMm: averageMarginMm, marginsInches };

  if (activeLetterDraftId) draft.id = activeLetterDraftId;

  saveDraft(draft);
  activeLetterDraftId = draft.id;
  renderDraftsList();
  dom.letterSaveIndicator.innerHTML = '<i class="fa-solid fa-check"></i> Draft Saved';
}

function getLetterExportData() {
  const state = workspaceStore.getState();
  const identity = state.profile?.identity || {};
  const education = (state.profile?.education || [])[0] || {};

  return {
    sender: {
      name: identity.fullName || 'Your Full Name',
      role: education.degree || identity.roleBadge || '',
      institution: education.institution || '',
      email: identity.email || '',
      phone: identity.phone || '',
      location: [identity.location?.city, identity.location?.country].filter(Boolean).join(', '),
      website: state.profile?.links?.personalWebsite || ''
    },
    recipient: {
      name: dom.letterInputRecipient.value.trim(),
      institution: dom.targetInst.value.trim()
    },
    date: dom.letterInputDate.value.trim(),
    subject: dom.letterInputSubject.value.trim(),
    paragraphs: dom.letterInputBody.value.split('\n\n').filter(Boolean),
    signoff: dom.letterInputSignoff.value.trim(),
    fontScale: 100,
    marginsInches: getLetterMarginsInches(),
    showLetterhead: includeLetterhead,
    modeId: activeLetterModeId
  };
}

function guardDemoExport() {
  if (!workspaceStore.getState().isDemoMode) return false;
  if (dom.btnCloneBlueprint) {
    dom.btnCloneBlueprint.style.transition = 'transform 0.15s ease, box-shadow 0.15s ease';
    dom.btnCloneBlueprint.style.transform = 'scale(1.06)';
    dom.btnCloneBlueprint.style.boxShadow = '0 0 15px rgba(13, 148, 136, 0.6)';
    setTimeout(() => {
      dom.btnCloneBlueprint.style.transform = '';
      dom.btnCloneBlueprint.style.boxShadow = '';
    }, 1000);
  }
  const banner = document.getElementById('demo-lock-banner');
  if (banner) {
    banner.style.boxShadow = '0 0 14px rgba(245, 158, 11, 0.45)';
    setTimeout(() => { banner.style.boxShadow = ''; }, 1000);
  }
  return true;
}

function exportLetterDocxFile() {
  if (guardDemoExport()) return;
  const data = getLetterExportData();
  const buf = exportLetterDocx(data);
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${activeLetterModeId}-${activeProfile.identity?.shortName || 'Document'}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportLetterMarkdownFile() {
  if (guardDemoExport()) return;
  const data = getLetterExportData();
  const md = exportLetterMarkdown(data);
  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${activeLetterModeId}-${activeProfile.identity?.shortName || 'Document'}.md`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function copyLetterTextToClipboard() {
  if (guardDemoExport()) return;
  const data = getLetterExportData();
  const plainText = exportLetterPlainText(data);
  navigator.clipboard.writeText(plainText).then(() => {
    dom.letterSaveIndicator.innerHTML = '<i class="fa-solid fa-copy"></i> Copied to Clipboard!';
    setTimeout(() => {
      dom.letterSaveIndicator.innerHTML = '<i class="fa-solid fa-check"></i> Draft Ready';
    }, 2500);
  });
}

function printLetterPdf() {
  if (guardDemoExport()) return;
  const data = getLetterExportData();
  const html = renderLetterHtml(data);
  const printWin = window.open('', '_blank');
  if (printWin) {
    printWin.document.open();
    printWin.document.write(html);
    printWin.document.close();
    setTimeout(() => {
      printWin.focus();
      printWin.print();
    }, 400);
  }
}

function openLetterVerifyModal() {
  const fullText = `${dom.letterInputSubject.value}\n${richTextPlainText(dom.letterInputBody.value)}\n${richTextPlainText(dom.letterInputSignoff.value)}`;
  const report = verifyLetterAuthenticity(fullText, activeProfile);

  if (report.authentic) {
    dom.verifyScoreBadge.textContent = '100% Authentic';
    dom.verifyScoreBadge.style.color = '#10b981';
    dom.verifyScoreBadge.style.background = 'rgba(16, 185, 129, 0.15)';
    dom.verifyScoreBadge.style.borderColor = 'rgba(16, 185, 129, 0.3)';
  } else {
    dom.verifyScoreBadge.textContent = 'Warning: Review Needed';
    dom.verifyScoreBadge.style.color = '#ef4444';
    dom.verifyScoreBadge.style.background = 'rgba(239, 68, 68, 0.15)';
    dom.verifyScoreBadge.style.borderColor = 'rgba(239, 68, 68, 0.3)';
  }

  dom.verifyMentionsList.innerHTML = report.verifiedMentions.map((m) => `
    <div class="xray-check-row">
      <i class="fa-solid fa-circle-check xray-check-pass xray-check-icon"></i>
      <div><strong>${m}</strong></div>
    </div>
  `).join('');

  if (report.warnings.length) {
    dom.verifyWarningsList.innerHTML = report.warnings.map((w) => `
      <div class="xray-warning-box"><i class="fa-solid fa-triangle-exclamation"></i> ${w}</div>
    `).join('');
  } else {
    dom.verifyWarningsList.innerHTML = `<div style="font-size: 0.75rem; color: #10b981;"><i class="fa-solid fa-check"></i> Zero fabrications detected against verified profile.</div>`;
  }

  if (report.placeholders.length) {
    dom.verifyPlaceholdersList.innerHTML = report.placeholders.map((p) => `
      <div class="verify-placeholder-row">
        <i class="fa-solid fa-pen-to-square"></i>
        <span>${p}</span>
      </div>
    `).join('');
  } else {
    dom.verifyPlaceholdersList.innerHTML = `<div style="font-size: 0.75rem; color: #10b981;"><i class="fa-solid fa-check"></i> All placeholders completed! Document is ready to submit.</div>`;
  }

  dom.letterVerifyModal.style.display = 'flex';
  dom.letterVerifyModal.setAttribute('aria-hidden', 'false');
}

function closeLetterVerifyModal() {
  dom.letterVerifyModal.style.display = 'none';
  dom.letterVerifyModal.setAttribute('aria-hidden', 'true');
}

function exportCurrentDocument() {
  if (guardDemoExport()) return;
  if (studioMode === 'portfolio') {
    exportPortfolioHtml();
  } else if (studioMode === 'cv') {
    exportCvDocx();
  } else {
    exportLetterDocxFile();
  }
}

function exportPortfolioHtml() {
  if (guardDemoExport()) return;
  const state = workspaceStore.getState();
  const markup = renderPortfolioHtml(state.profile, {
    templateId: state.activePortfolioTemplateId,
    theme: state.activeTheme,
    isDemoMode: false
  });
  const blob = new Blob([markup], { type: 'text/html;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.activePortfolioTemplateId}-portfolio.html`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function exportWebsiteZip() {
  if (guardDemoExport()) return;
  try {
    const state = workspaceStore.getState();
    const bundle = generateStaticPortfolioBundle(state.profile, {
      portfolioTemplateId: state.activePortfolioTemplateId,
      cvTemplateId: state.activeCvTemplateId,
      owner: state.profile.identity?.shortName || 'user'
    });
    const zipFiles = bundle.map((f) => ({
      name: f.path,
      data: f.content
    }));
    const zipBuffer = buildZip(zipFiles);
    const blob = new Blob([zipBuffer], { type: 'application/zip' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(state.profile.identity?.shortName || 'zundeck')}-website-bundle.zip`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  } catch (err) {
    alert('Failed to generate website bundle: ' + err.message);
  }
}

function printDocumentPdf(pageSize = 'a4') {
  if (guardDemoExport()) return;
  if (studioMode === 'letters') {
    printLetterPdf();
    return;
  }
  const iframe = dom.previewIframe;
  if (!iframe || !iframe.contentWindow) {
    window.print();
    return;
  }
  if (iframe.hasAttribute('sandbox') && !iframe.sandbox.contains('allow-same-origin')) {
    iframe.contentWindow.postMessage({
      type: PREVIEW_PRINT_MESSAGE,
      pageSize: pageSize === 'letter' ? 'letter' : 'a4'
    }, '*');
    return;
  }
  try {
    const doc = iframe.contentDocument || iframe.contentWindow.document;
    const styleId = 'zd-print-page-style';
    let styleEl = doc.getElementById(styleId);
    if (!styleEl) {
      styleEl = doc.createElement('style');
      styleEl.id = styleId;
      doc.head.appendChild(styleEl);
    }
    styleEl.textContent = `@page { size: ${pageSize === 'a4' ? 'A4 portrait' : 'letter portrait'}; margin: 10mm; }`;
    iframe.contentWindow.focus();
    iframe.contentWindow.print();
  } catch {
    window.print();
  }
}

function exportProfileJson() {
  if (guardDemoExport()) return;
  const sanitized = JSON.parse(JSON.stringify(workspaceStore.getState().profile));
  if (sanitized.identity?.secretKeys) delete sanitized.identity.secretKeys;
  const jsonStr = JSON.stringify(sanitized, null, 2);
  const blob = new Blob([jsonStr], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${sanitized.identity?.shortName || 'profile'}-zundeck.json`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function handleExportAction(action) {
  if (guardDemoExport()) return;
  switch (action) {
    case 'portfolio-html':
      exportPortfolioHtml();
      break;
    case 'website-zip':
      exportWebsiteZip();
      break;
    case 'pdf-a4':
      printDocumentPdf('a4');
      break;
    case 'pdf-letter':
      printDocumentPdf('letter');
      break;
    case 'docx':
      exportCvDocx();
      break;
    case 'json':
      exportProfileJson();
      break;
  }
}

function initExportMenu() {
  if (!dom.btnExportDropdownToggle || !dom.exportMenuWrap) return;

  dom.btnExportDropdownToggle.addEventListener('click', (e) => {
    e.stopPropagation();
    const isOpen = dom.exportMenuWrap.classList.toggle('open');
    dom.btnExportDropdownToggle.setAttribute('aria-expanded', String(isOpen));
  });

  document.addEventListener('click', (e) => {
    if (dom.exportMenuWrap && !dom.exportMenuWrap.contains(e.target)) {
      dom.exportMenuWrap.classList.remove('open');
      dom.btnExportDropdownToggle.setAttribute('aria-expanded', 'false');
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && dom.exportMenuWrap?.classList.contains('open')) {
      dom.exportMenuWrap.classList.remove('open');
      dom.btnExportDropdownToggle.setAttribute('aria-expanded', 'false');
    }
  });

  dom.exportMenuItems.forEach((item) => {
    item.addEventListener('click', () => {
      dom.exportMenuWrap.classList.remove('open');
      dom.btnExportDropdownToggle.setAttribute('aria-expanded', 'false');
      const action = item.getAttribute('data-export-action');
      handleExportAction(action);
    });
  });
}

let currentThemePreference = 'dark';

function applyTheme(pref) {
  currentThemePreference = pref;
  try {
    localStorage.setItem('zundeck_theme_pref', pref);
  } catch {}

  let effectiveTheme = pref;
  if (pref === 'system') {
    effectiveTheme = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }

  activeTheme = effectiveTheme;
  document.documentElement.setAttribute('data-theme', effectiveTheme);

  // Update Single Theme Cycle Button
  if (dom.themeCycleIcon && dom.themeCycleLabel) {
    if (pref === 'dark') {
      dom.themeCycleIcon.className = 'fa-solid fa-moon';
      dom.themeCycleLabel.textContent = 'Dark';
    } else if (pref === 'light') {
      dom.themeCycleIcon.className = 'fa-solid fa-sun';
      dom.themeCycleLabel.textContent = 'Light';
    } else {
      dom.themeCycleIcon.className = 'fa-solid fa-circle-half-stroke';
      dom.themeCycleLabel.textContent = 'System';
    }
  }

  if (dom.themeSegBtns) {
    dom.themeSegBtns.forEach((btn) => {
      const isTarget = btn.getAttribute('data-theme-val') === pref;
      btn.classList.toggle('active', isTarget);
      btn.setAttribute('aria-checked', String(isTarget));
    });
  }

  // Sync theme state to workspace store + all live preview iframes (main, visual editor, vibe live preview)
  const storeState = workspaceStore.getState();
  if (storeState.activeTheme !== effectiveTheme || storeState.profile?.displayConfig?.themeTokens?.theme !== effectiveTheme) {
    workspaceStore.dispatch({ type: 'SET_THEME', theme: effectiveTheme });
  }

  let updatedMain = false;
  [
    dom.previewIframe,
    document.getElementById('editor-preview-iframe'),
    document.getElementById('vibe-preview-iframe')
  ].forEach((iframeEl, idx) => {
    if (!iframeEl) return;
    try {
      const iframeDoc = iframeEl.contentDocument;
      if (iframeDoc && iframeDoc.documentElement) {
        iframeDoc.documentElement.setAttribute('data-theme', effectiveTheme);
        if (idx === 0) updatedMain = true;
      }
    } catch {}
  });

  if (!updatedMain && dom.previewIframe) {
    updatePreview();
  }
}

function cycleTheme() {
  const sequence = ['dark', 'light', 'system'];
  const currentIndex = sequence.indexOf(currentThemePreference);
  const nextIndex = (currentIndex + 1) % sequence.length;
  applyTheme(sequence[nextIndex]);
}

function initThemeMode() {
  let saved = 'dark';
  try {
    saved = localStorage.getItem('zundeck_theme_pref') || 'dark';
  } catch {}

  applyTheme(saved);

  if (dom.btnThemeCycle) {
    dom.btnThemeCycle.addEventListener('click', cycleTheme);
  }

  if (dom.themeSegBtns) {
    dom.themeSegBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = btn.getAttribute('data-theme-val');
        if (val) applyTheme(val);
      });
    });
  }

  if (window.matchMedia) {
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', () => {
      if (currentThemePreference === 'system') {
        applyTheme('system');
      }
    });
  }
}

// --- Preview Zoom & Auto-Fit Controls ---
let currentPreviewZoom = 1.0;

function setPreviewZoom(scale) {
  currentPreviewZoom = Math.max(0.4, Math.min(2.0, Number(scale.toFixed(2))));
  if (dom.deviceWrapper) {
    if (currentPreviewZoom === 1.0) {
      dom.deviceWrapper.style.removeProperty('--preview-zoom');
      dom.deviceWrapper.style.transform = 'none';
    } else {
      dom.deviceWrapper.style.setProperty('--preview-zoom', currentPreviewZoom);
      dom.deviceWrapper.style.transform = `scale(${currentPreviewZoom})`;
    }
  }
  if (dom.btnZoomReset) {
    dom.btnZoomReset.textContent = `${Math.round(currentPreviewZoom * 100)}%`;
  }
}

function autoFitPreview() {
  setPreviewZoom(1.0);
}

function initZoomControls() {
  if (dom.btnZoomOut) dom.btnZoomOut.addEventListener('click', () => setPreviewZoom(currentPreviewZoom - 0.1));
  if (dom.btnZoomIn) dom.btnZoomIn.addEventListener('click', () => setPreviewZoom(currentPreviewZoom + 0.1));
  if (dom.btnZoomReset) dom.btnZoomReset.addEventListener('click', () => setPreviewZoom(1.0));
  if (dom.btnZoomFit) dom.btnZoomFit.addEventListener('click', autoFitPreview);

  window.addEventListener('resize', () => {
    if (activeViewport !== 'laptop' && currentPreviewZoom !== 1.0) {
      autoFitPreview();
    }
  });

  setPreviewZoom(1.0);
}

// --- Draggable Resizable Split Panels ---
function initPanelResizer() {
  const setupResizer = (resizerEl, sidebarEl, storageKey, targetIframes) => {
    if (!resizerEl || !sidebarEl) return;

    try {
      const savedWidth = localStorage.getItem(storageKey);
      if (savedWidth) {
        sidebarEl.style.width = savedWidth;
      }
    } catch {}

    let isDragging = false;

    const onMouseDown = () => {
      isDragging = true;
      resizerEl.classList.add('resizing');
      document.body.style.cursor = 'col-resize';
      document.body.style.userSelect = 'none';
      if (dom.previewIframe) dom.previewIframe.style.pointerEvents = 'none';
      targetIframes.forEach((ifr) => {
        if (ifr) ifr.style.pointerEvents = 'none';
      });
    };

    const onMouseMove = (e) => {
      if (!isDragging) return;
      const minWidth = 260;
      const maxWidth = Math.min(800, window.innerWidth - 300);
      const newWidth = Math.max(minWidth, Math.min(maxWidth, e.clientX));
      sidebarEl.style.width = `${newWidth}px`;
      try {
        localStorage.setItem(storageKey, `${newWidth}px`);
      } catch {}
      if (dom.previewIframe && dom.previewIframe.contentWindow) {
        try {
          dom.previewIframe.contentWindow.dispatchEvent(new Event('resize'));
        } catch (_) {}
      }
      if (dom.editorPreviewIframe && dom.editorPreviewIframe.contentWindow) {
        try {
          dom.editorPreviewIframe.contentWindow.dispatchEvent(new Event('resize'));
        } catch (_) {}
      }
    };

    const onMouseUp = () => {
      if (isDragging) {
        isDragging = false;
        resizerEl.classList.remove('resizing');
        document.body.style.cursor = '';
        document.body.style.userSelect = '';
        if (dom.previewIframe) dom.previewIframe.style.pointerEvents = 'auto';
        targetIframes.forEach((ifr) => {
          if (ifr) ifr.style.pointerEvents = 'auto';
        });
        autoFitPreview();
      }
    };

    resizerEl.addEventListener('mousedown', onMouseDown);
    document.addEventListener('mousemove', onMouseMove);
    document.addEventListener('mouseup', onMouseUp);

    resizerEl.addEventListener('touchstart', () => {
      isDragging = true;
      resizerEl.classList.add('resizing');
      targetIframes.forEach((ifr) => {
        if (ifr) ifr.style.pointerEvents = 'none';
      });
    }, { passive: true });

    document.addEventListener('touchmove', (e) => {
      if (!isDragging || !e.touches[0]) return;
      const clientX = e.touches[0].clientX;
      const minWidth = 260;
      const maxWidth = Math.min(800, window.innerWidth - 300);
      const newWidth = Math.max(minWidth, Math.min(maxWidth, clientX));
      sidebarEl.style.width = `${newWidth}px`;
      try {
        localStorage.setItem(storageKey, `${newWidth}px`);
      } catch {}
      if (dom.previewIframe && dom.previewIframe.contentWindow) {
        try {
          dom.previewIframe.contentWindow.dispatchEvent(new Event('resize'));
        } catch (_) {}
      }
      if (dom.editorPreviewIframe && dom.editorPreviewIframe.contentWindow) {
        try {
          dom.editorPreviewIframe.contentWindow.dispatchEvent(new Event('resize'));
        } catch (_) {}
      }
    }, { passive: true });

    document.addEventListener('touchend', () => {
      if (isDragging) {
        isDragging = false;
        resizerEl.classList.remove('resizing');
        targetIframes.forEach((ifr) => {
          if (ifr) ifr.style.pointerEvents = 'auto';
        });
        autoFitPreview();
      }
    });
  };

  setupResizer(dom.panelResizer, dom.catalogSidebar, 'zundeck_sidebar_w', [dom.previewIframe]);
  setupResizer(document.getElementById('editor-panel-resizer'), document.getElementById('editor-sidebar'), 'zundeck_editor_sidebar_w', [dom.editorPreviewIframe]);
  setupResizer(document.getElementById('vibe-panel-resizer'), document.getElementById('vibe-sidebar-stage'), 'zundeck_vibe_sidebar_w', [document.getElementById('vibe-preview-iframe')]);
}

// --- Mother Showcase Blueprint Clone-on-Edit & Reset Demo ---
let isCustomWorkspace = !workspaceStore.getState().isDemoMode;

function updateBlueprintStatusUi() {
  const state = workspaceStore.getState();
  const isDemo = state.isDemoMode;
  isCustomWorkspace = !isDemo;

  if (dom.badgeBlueprint) dom.badgeBlueprint.style.display = isDemo ? 'inline-flex' : 'none';
  if (dom.btnCloneBlueprint) dom.btnCloneBlueprint.style.display = isDemo ? 'inline-flex' : 'none';
  if (dom.btnResetBlueprint) dom.btnResetBlueprint.style.display = isDemo ? 'none' : 'inline-flex';

  const demoLockBanner = document.getElementById('demo-lock-banner');
  if (demoLockBanner) {
    demoLockBanner.style.display = isDemo ? 'flex' : 'none';
  }

  const lockTargets = [
    dom.btnExportDropdownToggle,
    dom.btnExportHtml,
    dom.btnPrintPdf,
    dom.btnExportDocx,
    dom.btnLetterCopy,
    dom.btnLetterExportMd,
    dom.btnLetterPrintPdf,
    dom.btnLetterExportDocx,
    dom.btnSyncToMaster,
    dom.btnPullFromMaster,
    ...Array.from(dom.exportMenuItems || [])
  ];

  lockTargets.forEach((btn) => {
    if (!btn) return;
    if (isDemo) {
      if (!btn.hasAttribute('data-orig-title')) {
        btn.setAttribute('data-orig-title', btn.getAttribute('title') || '');
      }
      btn.disabled = true;
      btn.classList.add('demo-locked-btn');
      btn.setAttribute('title', DEMO_LOCK_MESSAGE);
      btn.setAttribute('aria-disabled', 'true');
    } else {
      btn.disabled = false;
      btn.classList.remove('demo-locked-btn');
      btn.removeAttribute('aria-disabled');
      const orig = btn.getAttribute('data-orig-title');
      if (orig !== null) btn.setAttribute('title', orig);
    }
  });
}

async function cloneBlueprintIntoWorkspace({ switchToEditor = true } = {}) {
  const state = workspaceStore.dispatch({
    type: 'CLONE_DESIGN_TO_BLANK',
    portfolioTemplateId: activePortfolioTemplateId,
    cvTemplateId: activeCvTemplateId,
    switchToEditor
  });
  activeProfile = state.profile;
  isCustomWorkspace = true;

  if (switchToEditor) {
    switchStudioMode('editor');
  } else {
    initVisualEditor();
  }

  if (dom.syncLabel) dom.syncLabel.textContent = 'Custom Private Workspace';
  const popoverSyncStatus = document.getElementById('popover-sync-status');
  if (popoverSyncStatus) popoverSyncStatus.textContent = 'Custom Workspace Active';
  return activeProfile;
}

async function resetToOriginalDemo() {
  if (!confirm('Reset workspace back to pristine Mother Showcase demo blueprint? Any unsaved edits will be replaced.')) {
    return;
  }
  const state = workspaceStore.dispatch({ type: 'RESET_TO_DEMO' });
  activeProfile = state.profile;
  isCustomWorkspace = false;
  if (dom.syncLabel) dom.syncLabel.textContent = 'Mother Showcase Synced';
  const popoverSyncStatus = document.getElementById('popover-sync-status');
  if (popoverSyncStatus) popoverSyncStatus.textContent = 'Active (Live Mirror)';
}

function initBlueprintControls() {
  if (dom.btnCloneBlueprint) dom.btnCloneBlueprint.addEventListener('click', () => cloneBlueprintIntoWorkspace({ switchToEditor: true }));
  const btnBannerClone = document.getElementById('btn-banner-clone-edit');
  if (btnBannerClone) btnBannerClone.addEventListener('click', () => cloneBlueprintIntoWorkspace({ switchToEditor: true }));
  if (dom.btnResetBlueprint) dom.btnResetBlueprint.addEventListener('click', resetToOriginalDemo);

  const syncIndicator = document.getElementById('sync-status-indicator');
  const syncPopover = document.getElementById('sync-popover');
  const btnCloseSyncPopover = document.getElementById('btn-close-sync-popover');
  const btnResyncNow = document.getElementById('btn-resync-now');
  const btnPopoverCloneEdit = document.getElementById('btn-popover-clone-edit');

  if (syncIndicator && syncPopover) {
    syncIndicator.addEventListener('click', (e) => {
      e.stopPropagation();
      const isVisible = syncPopover.style.display !== 'none';
      syncPopover.style.display = isVisible ? 'none' : 'flex';
    });
    document.addEventListener('click', (e) => {
      if (!syncPopover.contains(e.target) && !syncIndicator.contains(e.target)) {
        syncPopover.style.display = 'none';
      }
    });
  }

  if (btnCloseSyncPopover && syncPopover) {
    btnCloseSyncPopover.addEventListener('click', () => {
      syncPopover.style.display = 'none';
    });
  }

  if (btnResyncNow) {
    btnResyncNow.addEventListener('click', async () => {
      btnResyncNow.disabled = true;
      btnResyncNow.innerHTML = '<i class="fa-solid fa-spinner fa-spin"></i> Syncing...';
      try {
        const liveProfile = await fetchLiveMotherShowcase(5000);
        if (liveProfile) {
          workspaceStore.dispatch({ type: 'RESET_TO_DEMO', profile: liveProfile });
          if (dom.syncLabel) dom.syncLabel.textContent = 'Mother Live Sync Active';
          const popoverSyncStatus = document.getElementById('popover-sync-status');
          if (popoverSyncStatus) popoverSyncStatus.textContent = 'Active (Live Mirror)';
        }
      } catch (err) {
        if (dom.syncLabel) dom.syncLabel.textContent = 'Offline Fallback Snapshot';
      } finally {
        btnResyncNow.disabled = false;
        btnResyncNow.innerHTML = '<i class="fa-solid fa-rotate-right"></i> Re-sync Now';
      }
    });
  }

  if (btnPopoverCloneEdit) {
    btnPopoverCloneEdit.addEventListener('click', () => {
      if (syncPopover) syncPopover.style.display = 'none';
      cloneBlueprintIntoWorkspace({ switchToEditor: true });
    });
  }

  window.addEventListener('message', (e) => {
    if (e.data && e.data.type === 'DEMO_ACTION_BLOCKED') {
      guardDemoExport();
    }
  });

  updateBlueprintStatusUi();
}

function exportCvDocx() {
  if (guardDemoExport()) return;
  const state = workspaceStore.getState();
  const template = getCvTemplateById(state.activeCvTemplateId);
  const isResume = template.category === 'corporate' || template.category === 'tech';
  const buf = isResume
    ? generateResumeDocxBlob(state.profile)
    : generateDocxBlob(state.profile, { templateId: state.activeCvTemplateId });
  const blob = new Blob([buf], {
    type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
  });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${state.activeCvTemplateId}-${(state.profile.identity?.shortName || 'CV')}.docx`;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

function openPopout() {
  const state = workspaceStore.getState();
  if (state.isDemoMode) {
    guardDemoExport();
    return;
  }

  if (studioMode === 'editor' && editorLivePreview) {
    editorLivePreview.openPopoutWindow();
    return;
  }

  if (studioMode === 'letters') {
    printLetterPdf();
    return;
  }

  const markup = studioMode === 'portfolio'
    ? renderPortfolioHtml(state.profile, { templateId: state.activePortfolioTemplateId, theme: state.activeTheme, isDemoMode: false })
    : renderCvHtml(state.profile, { templateId: state.activeCvTemplateId, showQr, showPhoto: showCvPhoto, isDemoMode: false });

  const newWin = window.open('', '_blank');
  if (newWin) {
    newWin.document.open();
    newWin.document.write(markup);
    newWin.document.close();
  }
}

function openAtsXRayModal() {
  const report = runAtsXRay(activeProfile);
  dom.xrayScoreBadge.textContent = `${report.score}/100 ATS Score`;

  dom.xrayChecksList.innerHTML = report.checks.map((chk) => `
    <div class="xray-check-row">
      <i class="fa-solid ${chk.pass ? 'fa-circle-check xray-check-pass' : 'fa-circle-xmark xray-check-fail'} xray-check-icon"></i>
      <div>
        <strong>${chk.label}</strong>
        <div style="font-size: 0.72rem; color: var(--text-muted);">${chk.message}</div>
      </div>
    </div>
  `).join('');

  if (report.warnings.length) {
    dom.xrayWarningsList.innerHTML = report.warnings.map((w) => `
      <div class="xray-warning-box"><i class="fa-solid fa-triangle-exclamation"></i> ${w}</div>
    `).join('');
  } else {
    dom.xrayWarningsList.innerHTML = `
      <div style="font-size: 0.75rem; color: #10b981;"><i class="fa-solid fa-check"></i> Zero structural parsing warnings detected.</div>
    `;
  }

  dom.xrayRawText.textContent = report.rawText;
  dom.xrayModal.style.display = 'flex';
  dom.xrayModal.setAttribute('aria-hidden', 'false');
}

function closeAtsXRayModal() {
  dom.xrayModal.style.display = 'none';
  dom.xrayModal.setAttribute('aria-hidden', 'true');
}

function initEventListeners() {
  initRichTextToolbars();
  document.querySelectorAll('.mode-tab').forEach((tab) => {
    tab.addEventListener('click', () => {
      const mode = tab.getAttribute('data-mode');
      if (mode) switchStudioMode(mode);
    });
  });

  dom.btnOpenGuideModal?.addEventListener('click', initGuideModal);
  dom.btnCloseGuideModal?.addEventListener('click', () => {
    if (dom.guidePromptsModal) {
      dom.guidePromptsModal.style.display = 'none';
      dom.guidePromptsModal.setAttribute('aria-hidden', 'true');
    }
  });
  dom.guidePromptsModal?.addEventListener('click', (e) => {
    if (e.target === dom.guidePromptsModal) {
      dom.guidePromptsModal.style.display = 'none';
      dom.guidePromptsModal.setAttribute('aria-hidden', 'true');
    }
  });

  dom.btnEditorPopout?.addEventListener('click', () => {
    if (guardDemoExport()) return;
    if (editorLivePreview) editorLivePreview.openPopoutWindow();
  });

  document.getElementById('btn-editor-mode-portfolio')?.addEventListener('click', () => {
    workspaceStore.dispatch({ type: 'SET_EDITOR_PREVIEW_MODE', mode: 'portfolio' });
  });
  document.getElementById('btn-editor-mode-cv')?.addEventListener('click', () => {
    workspaceStore.dispatch({ type: 'SET_EDITOR_PREVIEW_MODE', mode: 'cv' });
  });

  dom.btnToggleEditorForm?.addEventListener('click', () => {
    dom.btnToggleEditorForm?.classList.add('active');
    dom.btnToggleEditorPreview?.classList.remove('active');
    dom.editorSidebar?.classList.remove('hidden-mobile');
    dom.editorPreviewStage?.classList.add('hidden-mobile');
  });

  dom.btnToggleEditorPreview?.addEventListener('click', () => {
    dom.btnToggleEditorPreview?.classList.add('active');
    dom.btnToggleEditorForm?.classList.remove('active');
    dom.editorSidebar?.classList.add('hidden-mobile');
    dom.editorPreviewStage?.classList.remove('hidden-mobile');
    if (editorLivePreview) editorLivePreview.updateNow();
  });

  dom.searchInput.addEventListener('input', (e) => {
    searchQuery = e.target.value.trim().toLowerCase();
    renderCatalog();
  });

  if (dom.selectViewport) {
    dom.selectViewport.addEventListener('change', (e) => {
      setViewport(e.target.value);
    });
  }

  dom.viewportBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      setViewport(btn.getAttribute('data-viewport'));
    });
  });

  initExportMenu();
  initThemeMode();

  if (dom.btnThemeToggle) {
    dom.btnThemeToggle.addEventListener('click', () => {
      const nextTheme = activeTheme === 'dark' ? 'light' : 'dark';
      applyTheme(nextTheme);
    });
  }

  if (dom.btnExportHtml) {
    dom.btnExportHtml.addEventListener('click', exportCurrentDocument);
  }
  if (dom.btnPopout) {
    dom.btnPopout.addEventListener('click', openPopout);
  }
  dom.btnRefresh.addEventListener('click', updatePreview);

  // CV Studio tools
  dom.selectCvProfile.addEventListener('change', (e) => {
    workspaceStore.dispatch({ type: 'SELECT_CV_PROFILE', cvProfileId: e.target.value });
    const tpl = getCvTemplateById(workspaceStore.getState().activeCvTemplateId);
    if (tpl) dom.labelActiveTemplate.textContent = tpl.name;
  });

  dom.btnToggleQr.addEventListener('click', () => {
    showQr = !showQr;
    dom.btnToggleQr.classList.toggle('active', showQr);
    updatePreview();
  });

  if (dom.btnTogglePhoto) {
    dom.btnTogglePhoto.classList.toggle('active', showCvPhoto);
    dom.btnTogglePhoto.addEventListener('click', () => {
      showCvPhoto = !showCvPhoto;
      dom.btnTogglePhoto.classList.toggle('active', showCvPhoto);
      updatePreview();
    });
  }

  if (dom.qrEditor && dom.qrEditorFields && dom.qrContent && dom.qrLabel && dom.qrByteCount && dom.btnSaveQrSettings) {
    const cvStyleControls = [
      dom.cvStyleFontScale,
      dom.cvStyleMargin,
      dom.cvStylePhotoSize,
      dom.cvStyleQrSize,
      dom.cvStylePhotoSide,
      dom.cvStyleQrSide
    ].filter(Boolean);

    const syncCvStyleLabels = () => {
      if (dom.cvStyleFontScaleValue) dom.cvStyleFontScaleValue.textContent = `${dom.cvStyleFontScale.value}%`;
      if (dom.cvStyleMarginValue) dom.cvStyleMarginValue.textContent = `${dom.cvStyleMargin.value} mm`;
      if (dom.cvStylePhotoSizeValue) dom.cvStylePhotoSizeValue.textContent = `${dom.cvStylePhotoSize.value} px`;
      if (dom.cvStyleQrSizeValue) dom.cvStyleQrSizeValue.textContent = `${dom.cvStyleQrSize.value} px`;
    };

    const updateQrByteCount = () => {
      const byteLength = new TextEncoder().encode(dom.qrContent.value).length;
      const isTooLong = byteLength > QR_MAX_BYTES;
      dom.qrByteCount.textContent = `${byteLength}/${QR_MAX_BYTES} UTF-8 bytes`;
      dom.qrByteCount.classList.toggle('is-invalid', isTooLong);
      dom.btnSaveQrSettings.disabled = workspaceStore.getState().isDemoMode || isTooLong;
      if (isTooLong) {
        dom.qrSaveStatus.textContent = `QR content exceeds the ${QR_MAX_BYTES}-byte limit.`;
      } else if (dom.qrSaveStatus.textContent.startsWith('QR content exceeds')) {
        dom.qrSaveStatus.textContent = '';
      }
    };

    const syncQrEditor = () => {
      const state = workspaceStore.getState();
      const savedQrSettings = state.profile?.displayConfig?.cvQr;
      const defaultContent = state.profile?.links?.personalWebsite
        || (state.isDemoMode ? 'https://mdnafizurrahman8024.github.io/' : '');

      dom.qrContent.value = !state.isDemoMode && typeof savedQrSettings?.content === 'string'
        ? savedQrSettings.content
        : defaultContent;
      dom.qrLabel.value = !state.isDemoMode && typeof savedQrSettings?.label === 'string'
        ? savedQrSettings.label
        : 'Portfolio';
      const savedCvStyle = state.profile?.displayConfig?.cvStyle || {};
      dom.cvStyleFontScale.value = String(savedCvStyle.fontScale || 100);
      dom.cvStyleMargin.value = String(savedCvStyle.marginMm || 14);
      dom.cvStylePhotoSize.value = String(savedCvStyle.photoSize || 65);
      dom.cvStyleQrSize.value = String(savedCvStyle.qrSize || 76);
      dom.cvStylePhotoSide.value = savedCvStyle.photoSide === 'right' ? 'right' : 'left';
      dom.cvStyleQrSide.value = savedCvStyle.qrSide === 'left' ? 'left' : 'right';
      dom.qrEditorFields.disabled = state.isDemoMode;
      dom.qrWorkspaceHint.textContent = state.isDemoMode
        ? 'The demo QR uses your portfolio. Create an editable workspace to customize it.'
        : 'QR settings are saved with this workspace profile.';
      updateQrByteCount();
      syncCvStyleLabels();
    };

    dom.qrEditor.addEventListener('toggle', () => {
      if (dom.qrEditor.open) {
        dom.qrSaveStatus.textContent = '';
        syncQrEditor();
      }
    });
    dom.qrContent.addEventListener('input', updateQrByteCount);
    cvStyleControls.forEach((control) => control.addEventListener('input', syncCvStyleLabels));
    cvStyleControls.forEach((control) => control.addEventListener('change', syncCvStyleLabels));
    dom.btnSaveQrSettings.addEventListener('click', async () => {
      const state = workspaceStore.getState();
      if (state.isDemoMode) {
        dom.qrSaveStatus.textContent = 'Create an editable workspace before changing QR settings.';
        return;
      }

      const content = dom.qrContent.value;
      const byteLength = new TextEncoder().encode(content).length;
      if (byteLength > QR_MAX_BYTES) {
        dom.qrSaveStatus.textContent = `QR content exceeds the ${QR_MAX_BYTES}-byte limit.`;
        updateQrByteCount();
        return;
      }

      const nextProfile = JSON.parse(JSON.stringify(state.profile));
      nextProfile.displayConfig = {
        ...(nextProfile.displayConfig || {}),
        cvQr: {
          content,
          label: dom.qrLabel.value.trim()
        },
        cvStyle: {
          fontScale: Number(dom.cvStyleFontScale.value),
          marginMm: Number(dom.cvStyleMargin.value),
          photoSize: Number(dom.cvStylePhotoSize.value),
          qrSize: Number(dom.cvStyleQrSize.value),
          photoSide: dom.cvStylePhotoSide.value,
          qrSide: dom.cvStyleQrSide.value
        }
      };
      nextProfile.meta = {
        ...(nextProfile.meta || {}),
        lastModified: new Date().toISOString()
      };

      dom.btnSaveQrSettings.disabled = true;
      dom.qrSaveStatus.textContent = 'Saving QR settings...';
      try {
        await updateWorkspace({ activeProfile: nextProfile });
        await updatePrivateVault({ profile: nextProfile, isCustom: true });
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: nextProfile, isDemoMode: false });
        dom.qrSaveStatus.textContent = 'QR settings saved to this workspace.';
      } catch (error) {
        console.error('[CV QR settings] Unable to save QR settings:', error);
        dom.qrSaveStatus.textContent = 'Save failed. Please retry; your changes were not confirmed.';
      } finally {
        updateQrByteCount();
      }
    });

    syncQrEditor();
  }

  dom.btnToggleXray.addEventListener('click', openAtsXRayModal);
  dom.btnCloseXray.addEventListener('click', closeAtsXRayModal);
  dom.xrayModal.addEventListener('click', (e) => {
    if (e.target === dom.xrayModal) closeAtsXRayModal();
  });

  dom.btnPrintPdf.addEventListener('click', () => {
    if (guardDemoExport()) return;
    printCv(dom.previewIframe);
  });

  dom.btnExportDocx.addEventListener('click', exportCvDocx);

  dom.btnSyncToMaster.addEventListener('click', () => {
    if (guardDemoExport()) return;
    syncCvToMaster(activeProfile, activeCvProfileId);
    alert('Changes synchronized to master portfolio successfully!');
  });

  dom.btnPullFromMaster.addEventListener('click', () => {
    if (guardDemoExport()) return;
    pullMasterToCv(activeProfile, activeCvProfileId);
    updatePreview();
    alert('Latest master portfolio data pulled into CV profile!');
  });

  // Letters Studio tools
  dom.letterModeChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      dom.letterModeChips.forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      activeLetterModeId = chip.getAttribute('data-mode-id');
      assembleCurrentLetterDraft();
    });
  });

  dom.btnAssembleDraft.addEventListener('click', assembleCurrentLetterDraft);

  dom.letterInputBody.addEventListener('input', updateLetterStats);
  dom.letterMarginPreset.addEventListener('change', () => {
    const preset = dom.letterMarginPreset.value;
    if (preset === 'custom') {
      dom.letterCustomMargins.hidden = false;
      updateLetterLayoutPreview();
      return;
    }
    setLetterMarginsInches(LETTER_MARGIN_PRESETS[preset] || LETTER_MARGIN_PRESETS.normal);
  });
  [dom.letterMarginTop, dom.letterMarginRight, dom.letterMarginBottom, dom.letterMarginLeft].forEach((input) => {
    input.addEventListener('input', () => {
      dom.letterMarginPreset.value = 'custom';
      dom.letterCustomMargins.hidden = false;
      updateLetterLayoutPreview();
    });
  });
  dom.letterInputSubject.addEventListener('input', () => {
    dom.letterSaveIndicator.innerHTML = '<i class="fa-solid fa-pen"></i> Editing...';
  });

  dom.checkLetterhead.addEventListener('change', (e) => {
    includeLetterhead = e.target.checked;
    dom.sheetLetterhead.style.display = includeLetterhead ? 'flex' : 'none';
  });

  dom.btnNewDraft.addEventListener('click', () => {
    activeLetterDraftId = null;
    dom.targetInst.value = '';
    dom.targetProgram.value = '';
    dom.targetProfessor.value = '';
    dom.targetFocus.value = '';
    dom.targetNotes.value = '';
    assembleCurrentLetterDraft();
  });

  dom.btnSaveDraft.addEventListener('click', handleSaveDraft);

  dom.btnLetterExportDocx.addEventListener('click', exportLetterDocxFile);
  dom.btnLetterExportMd.addEventListener('click', exportLetterMarkdownFile);
  dom.btnLetterCopy.addEventListener('click', copyLetterTextToClipboard);
  dom.btnLetterPrintPdf.addEventListener('click', printLetterPdf);

  dom.btnLetterVerify.addEventListener('click', openLetterVerifyModal);
  dom.btnCloseLetterVerify.addEventListener('click', closeLetterVerifyModal);
  dom.letterVerifyModal.addEventListener('click', (e) => {
    if (e.target === dom.letterVerifyModal) closeLetterVerifyModal();
  });

  // AI Refine buttons (mock hook ready for Part 8 Gemini BYOK client)
  dom.aiChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const action = chip.getAttribute('data-ai-action');
      const actionLabels = {
        polish: 'Polished academic tone applied.',
        shorten: 'Trimmed length by 25% while preserving facts.',
        formalize: 'Formalized language for scholarship selection committee.'
      };
      dom.letterSaveIndicator.innerHTML = `<i class="fa-solid fa-bolt"></i> ${actionLabels[action] || 'Refined with AI'}`;
      setTimeout(() => {
        dom.letterSaveIndicator.innerHTML = '<i class="fa-solid fa-check"></i> Draft Ready';
      }, 3000);
    });
  });

  // Notes Scratchpad listeners
  dom.btnWebNewNote.addEventListener('click', async () => {
    const newNote = createNote({ title: 'New Idea Note', tag: 'Research' });
    webNotes.unshift(newNote);
    const vault = await loadPrivateVault();
    vault.ideaNotes = webNotes;
    await savePrivateVault(vault);
    activeWebNoteId = newNote.id;
    renderWebNotesList();
    openWebNote(newNote.id);
  });

  dom.webSearchNotes.addEventListener('input', (e) => {
    webNotesSearch = e.target.value.trim().toLowerCase();
    renderWebNotesList();
  });

  dom.notesTagChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      dom.notesTagChips.forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
      activeWebNoteTag = chip.getAttribute('data-tag');
      renderWebNotesList();
    });
  });

  dom.webNoteTitle.addEventListener('input', saveActiveWebNote);
  dom.webNoteTag.addEventListener('change', saveActiveWebNote);
  dom.webNoteContent.addEventListener('input', saveActiveWebNote);

  dom.btnWebNotePin.addEventListener('click', async () => {
    if (!activeWebNoteId) return;
    webNotes = togglePinNote(webNotes, activeWebNoteId);
    const vault = await loadPrivateVault();
    vault.ideaNotes = webNotes;
    await savePrivateVault(vault);
    renderWebNotesList();
    openWebNote(activeWebNoteId);
  });

  dom.btnWebNoteDelete.addEventListener('click', async () => {
    if (!activeWebNoteId) return;
    webNotes = deleteNote(webNotes, activeWebNoteId);
    const vault = await loadPrivateVault();
    vault.ideaNotes = webNotes;
    await savePrivateVault(vault);
    activeWebNoteId = webNotes.length ? webNotes[0].id : null;
    renderWebNotesList();
    if (activeWebNoteId) {
      openWebNote(activeWebNoteId);
    } else {
      dom.webNoteTitle.value = '';
      dom.webNoteContent.value = '';
      dom.webNoteTimestamp.textContent = '';
    }
  });

  dom.btnWebNoteSendSop.addEventListener('click', () => {
    const note = webNotes.find((n) => n.id === activeWebNoteId);
    if (!note) return;
    const payload = sendNoteToTarget(note, 'sop');
    dom.targetNotes.value = `${dom.targetNotes.value}\n\n${payload.text}`.trim();
    switchStudioMode('letters');
    alert(`Note idea "${note.title}" sent to SOP & Letters target story/notes!`);
  });

  // Mobile sub-navigation toggle
  if (dom.btnSubnavControls && dom.btnSubnavEditor) {
    dom.btnSubnavControls.addEventListener('click', () => {
      dom.btnSubnavControls.classList.add('active');
      dom.btnSubnavEditor.classList.remove('active');
      dom.lettersSidebar.style.display = 'flex';
      dom.lettersCanvas.style.display = 'none';
    });

    dom.btnSubnavEditor.addEventListener('click', () => {
      dom.btnSubnavEditor.classList.add('active');
      dom.btnSubnavControls.classList.remove('active');
      dom.lettersSidebar.style.display = 'none';
      dom.lettersCanvas.style.display = 'flex';
    });
  }
}

function initRichTextToolbars() {
  mountRichTextEditors(dom.letterSheetPaper, { editable: true });
  updateLetterLayoutPreview();
}

function bindWorkspaceStore() {
  workspaceStore.subscribe((state, action) => {
    activeProfile = state.profile;
    activePortfolioTemplateId = state.activePortfolioTemplateId;
    activeCvTemplateId = state.activeCvTemplateId;
    activeCvProfileId = state.activeCvProfileId;
    activeTheme = state.activeTheme;
    isCustomWorkspace = !state.isDemoMode;

    updateBlueprintStatusUi();

    if (['SELECT_PORTFOLIO_TEMPLATE', 'SELECT_CV_TEMPLATE', 'SELECT_CV_PROFILE', 'UPDATE_PROFILE', 'CLONE_DESIGN_TO_BLANK', 'RESET_TO_DEMO', 'INIT_WORKSPACE', 'SET_THEME'].includes(action.type)) {
      if (studioMode === 'portfolio' || studioMode === 'cv') {
        renderCatalog();
        updatePreview();
      }
      if (visualEditor) {
        if (['SELECT_PORTFOLIO_TEMPLATE', 'SELECT_CV_TEMPLATE', 'SELECT_CV_PROFILE', 'SET_THEME'].includes(action.type)) {
          visualEditor.syncTemplates({
            portfolioTemplateId: state.activePortfolioTemplateId,
            cvTemplateId: state.activeCvTemplateId,
            cvProfileId: state.activeCvProfileId,
            isDemoMode: state.isDemoMode,
            profile: state.profile
          });
        } else {
          visualEditor.setProfile(state.profile, {
            isDemoMode: state.isDemoMode,
            activeCvProfileId: state.activeCvProfileId,
            activePortfolioTemplateId: state.activePortfolioTemplateId,
            activeCvTemplateId: state.activeCvTemplateId
          });
        }
      }
      if (editorLivePreview) {
        const previewMode = state.editorPreviewMode || 'portfolio';
        const cvProfiles = getCvProfiles(state.profile);
        const activeCvProf = cvProfiles.find((p) => p.id === state.activeCvProfileId) || cvProfiles[0];
        editorLivePreview.mode = previewMode;
        editorLivePreview.templateId = previewMode === 'cv' ? state.activeCvTemplateId : state.activePortfolioTemplateId;
        editorLivePreview.cvTemplateId = state.activeCvTemplateId;
        editorLivePreview.includedSections = activeCvProf?.includedSections || null;
        editorLivePreview.theme = state.activeTheme;
        editorLivePreview.isDemoMode = state.isDemoMode;
        editorLivePreview.setProfile(state.profile, { isDemoMode: state.isDemoMode });
        if ((action.type === 'UPDATE_PROFILE' || action.type === 'SET_THEME') && studioMode === 'editor') {
          editorLivePreview.updateNow();
        }
      }
      if (webVibeStudio) {
        webVibeStudio.setProfile(state.profile, { isDemoMode: state.isDemoMode });
      }
      if (action.type === 'UPDATE_PROFILE' && state.activeTheme && state.activeTheme !== activeTheme) {
        activeTheme = state.activeTheme;
        document.documentElement.setAttribute('data-theme', state.activeTheme);
      }
      if (vibeLivePreview && isVibePreviewOpen) {
        updateVibeLivePreviewContent(state, { immediate: studioMode === 'vibe' || action.type === 'SET_THEME' });
      }
      if (webMatcherPanel) {
        webMatcherPanel.setProfile(state.profile);
      }
      if (webDeployPanel) {
        webDeployPanel.refreshBundle();
        if (studioMode === 'deploy') webDeployPanel.render();
      }
      if (studioMode === 'letters') {
        syncSenderDetailsFromProfile();
      }
    }

    if (action.type === 'SET_EDITOR_PREVIEW_MODE') {
      if (!visualEditor || !editorLivePreview) {
        initVisualEditor();
      } else {
        const previewMode = state.editorPreviewMode || 'portfolio';
        const cvProfiles = getCvProfiles(state.profile);
        const activeCvProf = cvProfiles.find((p) => p.id === state.activeCvProfileId) || cvProfiles[0];
        const btnEdPort = document.getElementById('btn-editor-mode-portfolio');
        const btnEdCv = document.getElementById('btn-editor-mode-cv');
        if (btnEdPort && btnEdCv) {
          btnEdPort.className = previewMode === 'portfolio' ? 'btn-sm btn-primary active' : 'btn-sm btn-outline';
          btnEdCv.className = previewMode === 'cv' ? 'btn-sm btn-primary active' : 'btn-sm btn-outline';
        }
        editorLivePreview.mode = previewMode;
        editorLivePreview.templateId = previewMode === 'cv' ? state.activeCvTemplateId : state.activePortfolioTemplateId;
        editorLivePreview.cvTemplateId = state.activeCvTemplateId;
        editorLivePreview.includedSections = activeCvProf?.includedSections || null;
        editorLivePreview.theme = state.activeTheme;
        editorLivePreview.isDemoMode = state.isDemoMode;
        editorLivePreview.profile = state.profile;
        editorLivePreview.updateNow();
      }
    }
  });
}

async function init() {
  bindWorkspaceStore();
  renderCategoryTabs();
  renderCatalog();
  updatePreview();
  initEventListeners();
  initThemeMode();
  initExportMenu();
  initZoomControls();
  initPanelResizer();
  initBlueprintControls();

  // Check if user already unlocked a custom private workspace
  try {
    const vault = await loadPrivateVault();
    if (vault && vault.isCustom && vault.profile) {
      workspaceStore.dispatch({ type: 'INIT_WORKSPACE', profile: vault.profile, isDemoMode: false, preserveTheme: true });
      if (dom.syncLabel) dom.syncLabel.textContent = 'Custom Private Workspace';
      return;
    }
  } catch {}

  try {
    const liveProfile = await fetchLiveMotherShowcase(3000);
    if (liveProfile) {
      workspaceStore.dispatch({ type: 'INIT_WORKSPACE', profile: liveProfile, isDemoMode: true, preserveTheme: true });
      dom.syncLabel.textContent = 'Mother Live Sync Active';
    }
  } catch {
    dom.syncLabel.textContent = 'Offline Fallback Snapshot';
  }
}

init();
