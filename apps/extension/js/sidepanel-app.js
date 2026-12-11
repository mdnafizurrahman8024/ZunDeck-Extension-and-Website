import { PORTFOLIO_CATALOG } from '../core/templates/portfolio-catalog.js';
import { CV_CATALOG } from '../core/templates/cv-catalog.js';
import { getMotherShowcaseFallback } from '../core/data/mother-showcase.js';
import {
  loadWorkspace,
  updateWorkspace,
  loadPrivateVault,
  savePrivateVault,
  exportPortableBackup,
  importPortableBackup,
  workspaceStore
} from '../core/storage/index.js';
import { DEMO_LOCK_MESSAGE } from '../core/security/demo-lock.js';
import { createAutoSaveController } from '../core/storage/auto-save-engine.js';
import {
  createNote,
  updateNote,
  deleteNote,
  togglePinNote,
  filterAndSortNotes,
  sendNoteToTarget
} from '../core/ui/notes-scratchpad.js';
import { assembleOfflineDraft } from '../core/engines/letter-prompts.js';
import { generateDocxBlob } from '../core/exporters/docx-exporter.js';
import { renderPortfolioHtml } from '../core/engines/portfolio-engine.js';
import { VisualEditorController } from '../core/ui/visual-editor.js';
import { LivePreviewController } from '../core/ui/live-preview.js';
import { CapturePanelController } from '../core/ui/capture-panel.js';
import { StagingReviewController } from '../core/ui/capture-staging-review.js';
import { VibeStudioController } from '../core/ui/vibe-studio-panel.js';
import { MatcherPanelController } from '../core/ui/matcher-panel.js';
import { DeployPanelController } from '../core/ui/deploy-panel.js';

let activeProfile = getMotherShowcaseFallback();
let privateVault = null;
let activeTabId = 'showcase';
let activeNoteId = null;
let autoSaveController = null;
let spVisualEditor = null;
let spLivePreview = null;
let spCapturePanel = null;
let spVibeStudio = null;
let spMatcherPanel = null;
let spDeployPanel = null;

const dom = {
  tabBtns: document.querySelectorAll('.sp-tab-btn'),
  panels: document.querySelectorAll('.sp-panel'),
  autoSaveLabel: document.getElementById('auto-save-label'),

  // Templates
  countTemplates: document.getElementById('count-templates'),
  inputSearchTemplates: document.getElementById('input-search-templates'),
  selectTemplateType: document.getElementById('select-template-type'),
  containerTemplatesList: document.getElementById('container-templates-list'),

  // Visual Editor (Part 5)
  spVisualEditorContainer: document.getElementById('sp-visual-editor-container'),
  btnSpPopoutPreview: document.getElementById('btn-sp-popout-preview'),
  btnRevertProfile: document.getElementById('btn-revert-profile'),

  // Media
  btnExportCvDocx: document.getElementById('btn-export-cv-docx'),
  btnExportPortfolioHtml: document.getElementById('btn-export-portfolio-html'),

  // Capture (Part 7 Harvester)
  spCapturePanelMount: document.getElementById('sp-capture-panel-mount'),
  spMatcherPanelMount: document.getElementById('sp-matcher-panel-mount'),
  spVibePanelMount: document.getElementById('sp-vibe-panel-mount'),

  // SOP
  spSopMode: document.getElementById('sp-sop-mode'),
  spTargetInst: document.getElementById('sp-target-inst'),
  spTargetProgram: document.getElementById('sp-target-program'),
  btnSpAssembleSop: document.getElementById('btn-sp-assemble-sop'),
  spSopPreview: document.getElementById('sp-sop-preview'),

  // Vibe AI
  vibeChips: document.querySelectorAll('[data-vibe]'),
  btnGenerateVibePrompt: document.getElementById('btn-generate-vibe-prompt'),
  spVibeOutput: document.getElementById('sp-vibe-output'),

  // Notes
  inputSearchNotes: document.getElementById('input-search-notes'),
  selectNoteCategory: document.getElementById('select-note-category'),
  containerNotesList: document.getElementById('container-notes-list'),
  btnSpNewNote: document.getElementById('btn-sp-new-note'),
  spNoteEditor: document.getElementById('sp-note-editor'),
  noteEditTitle: document.getElementById('note-edit-title'),
  noteEditTag: document.getElementById('note-edit-tag'),
  noteEditContent: document.getElementById('note-edit-content'),
  btnNoteTogglePin: document.getElementById('btn-note-toggle-pin'),
  btnNoteSave: document.getElementById('btn-note-save'),
  btnNoteSendSop: document.getElementById('btn-note-send-sop'),
  btnNoteDelete: document.getElementById('btn-note-delete'),

  // Settings
  vaultGeminiKey: document.getElementById('vault-gemini-key'),
  vaultGithubPat: document.getElementById('vault-github-pat'),
  vaultOpenaiKey: document.getElementById('vault-openai-key'),
  btnSaveVaultKeys: document.getElementById('btn-save-vault-keys'),
  vaultStatusMessage: document.getElementById('vault-status-message'),
  checkExcludeSecrets: document.getElementById('check-exclude-secrets'),
  btnExportBackup: document.getElementById('btn-export-backup'),
  inputImportBackup: document.getElementById('input-import-backup')
};

function switchTab(tabId) {
  activeTabId = tabId;
  dom.tabBtns.forEach((btn) => {
    btn.classList.toggle('active', btn.getAttribute('data-tab') === tabId);
  });
  dom.panels.forEach((p) => {
    p.classList.toggle('active', p.id === `panel-${tabId}`);
  });
  if (tabId === 'editor') {
    initSidepanelVisualEditor();
  } else if (tabId === 'capture') {
    initSidepanelCapture();
  } else if (tabId === 'sop') {
    initSidepanelMatcher();
  } else if (tabId === 'vibe') {
    initSidepanelVibe();
  } else if (tabId === 'settings') {
    initSpDeployPanel();
  }
}

function initSpDeployPanel() {
  const mount = document.getElementById('sp-deploy-panel-mount');
  if (!mount) return;
  if (!spDeployPanel) {
    spDeployPanel = new DeployPanelController({
      container: mount,
      getActiveProfile: () => workspaceStore.getState().profile,
      getIsDemoMode: () => workspaceStore.getState().isDemoMode,
      onRequestCloneToBlank: () => {
        const st = workspaceStore.dispatch({ type: 'CLONE_DESIGN_TO_BLANK', switchToEditor: false });
        activeProfile = st.profile;
        spDeployPanel?.refreshBundle();
        spDeployPanel?.render();
      },
      onStatusUpdate: () => {}
    });
    spDeployPanel.init();
  } else {
    spDeployPanel.refreshBundle();
    spDeployPanel.render();
  }
}

function initSidepanelMatcher() {
  const state = workspaceStore.getState();
  if (!spMatcherPanel && dom.spMatcherPanelMount) {
    spMatcherPanel = new MatcherPanelController({
      container: dom.spMatcherPanelMount,
      profile: state.profile,
      isExtension: true,
      onTailorCv: (_tailoredProfile, updatedProfile) => {
        updatedProfile.meta = updatedProfile.meta || {};
        updatedProfile.meta.isCustomWorkspace = true;
        updatedProfile.meta.isDemoMode = false;
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: updatedProfile, isDemoMode: false });
        activeProfile = updatedProfile;
        if (spVisualEditor) spVisualEditor.setProfile(activeProfile, { isDemoMode: false });
        if (spLivePreview) spLivePreview.setProfile(activeProfile, { isDemoMode: false });
        autoSaveController?.markDirty();
        switchTab('editor');
      },
      onGenerateLetter: () => {
        switchTab('editor');
      }
    });
    spMatcherPanel.render();
  } else if (spMatcherPanel) {
    spMatcherPanel.setProfile(state.profile);
  }
}

function initSidepanelVibe() {
  const state = workspaceStore.getState();
  if (!spVibeStudio && dom.spVibePanelMount) {
    spVibeStudio = new VibeStudioController({
      container: dom.spVibePanelMount,
      profile: state.profile,
      isDemoMode: state.isDemoMode,
      isExtension: true,
      onTogglePreview: (open) => {
        if (open && spLivePreview) {
          spLivePreview.openPopoutWindow();
        }
      },
      onActivity: ({ stage, label, focusSection, toolUsed }) => {
        if (dom.autoSaveLabel && label) {
          dom.autoSaveLabel.textContent = stage === 'running' ? 'Vibe Working...' : 'Updated Live';
        }
        if (stage === 'done' && spLivePreview) {
          if (toolUsed === 'tailor_cv_profile') spLivePreview.setMode('cv');
          if (focusSection) spLivePreview.setFocusSection(focusSection);
          spLivePreview.updateNow();
        }
      },
      onRequestCloneToBlank: () => {
        const st = workspaceStore.dispatch({ type: 'CLONE_DESIGN_TO_BLANK', switchToEditor: false });
        activeProfile = st.profile;
        if (spVisualEditor) spVisualEditor.setProfile(activeProfile, { isDemoMode: false });
        if (spLivePreview) spLivePreview.setProfile(activeProfile, { isDemoMode: false });
        return activeProfile;
      },
      onProfileUpdated: (updated) => {
        updated.meta = updated.meta || {};
        updated.meta.isCustomWorkspace = true;
        updated.meta.isDemoMode = false;
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: updated, isDemoMode: false });
        activeProfile = updated;
        if (spVisualEditor) spVisualEditor.setProfile(activeProfile, { isDemoMode: false });
        if (spLivePreview) spLivePreview.setProfile(activeProfile, { isDemoMode: false });
        if (spMatcherPanel) spMatcherPanel.setProfile(activeProfile);
        autoSaveController?.markDirty();
      }
    });
    spVibeStudio.init();
  } else if (spVibeStudio) {
    spVibeStudio.setProfile(state.profile, { isDemoMode: state.isDemoMode });
  }
}

function initSidepanelCapture() {
  if (!spCapturePanel && dom.spCapturePanelMount) {
    spCapturePanel = new CapturePanelController({
      container: dom.spCapturePanelMount,
      isExtension: true,
      onStageBatch: (batch) => {
        const review = new StagingReviewController({
          activeProfile: workspaceStore.getState().profile,
          stagedBatch: batch,
          onConfirm: (merged) => {
            merged.meta = merged.meta || {};
            merged.meta.isCustomWorkspace = true;
            merged.meta.isDemoMode = false;
            workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: merged, isDemoMode: false });
            activeProfile = merged;
            if (spVisualEditor) spVisualEditor.setProfile(activeProfile, { isDemoMode: false });
            if (spLivePreview) spLivePreview.setProfile(activeProfile, { isDemoMode: false });
            autoSaveController?.markDirty();
          }
        });
        review.show();
      }
    });
    spCapturePanel.render();
  }
}

function initSidepanelVisualEditor() {
  const state = workspaceStore.getState();
  if (!spLivePreview) {
    spLivePreview = new LivePreviewController({
      profile: state.profile,
      isDemoMode: state.isDemoMode,
      mode: state.editorPreviewMode || 'portfolio',
      templateId: state.activePortfolioTemplateId || 'acad-flagship',
      cvTemplateId: state.activeCvTemplateId || 'cv-acad-flagship'
    });
  } else {
    spLivePreview.setProfile(state.profile, { isDemoMode: state.isDemoMode });
    spLivePreview.setTemplateId(state.activePortfolioTemplateId);
    spLivePreview.setCvTemplateId(state.activeCvTemplateId);
  }

  if (!spVisualEditor && dom.spVisualEditorContainer) {
    spVisualEditor = new VisualEditorController({
      profile: state.profile,
      isDemoMode: state.isDemoMode,
      activePortfolioTemplateId: state.activePortfolioTemplateId,
      activeCvTemplateId: state.activeCvTemplateId,
      activeCvProfileId: state.activeCvProfileId,
      container: dom.spVisualEditorContainer,
      onBack: () => {
        document.querySelector('[data-sp-tab="templates"]')?.click();
      },
      onRequestResetDemo: () => {
        if (!confirm('Reset workspace back to pristine Mother Showcase demo blueprint?')) return;
        const st = workspaceStore.dispatch({ type: 'RESET_TO_DEMO' });
        activeProfile = st.profile;
        spVisualEditor?.setProfile(activeProfile, { isDemoMode: true });
        spLivePreview?.setProfile(activeProfile, { isDemoMode: true });
      },
      onRequestCloneToBlank: () => {
        const st = workspaceStore.dispatch({ type: 'CLONE_DESIGN_TO_BLANK', switchToEditor: false });
        activeProfile = st.profile;
        spVisualEditor?.setProfile(activeProfile, { isDemoMode: false });
        spLivePreview?.setProfile(activeProfile, { isDemoMode: false });
      },
      onSelectTemplate: ({ type, templateId }) => {
        if (type === 'cv') {
          workspaceStore.dispatch({ type: 'SELECT_CV_TEMPLATE', templateId });
        } else {
          workspaceStore.dispatch({ type: 'SELECT_PORTFOLIO_TEMPLATE', templateId, syncTemplateTokens: true });
        }
        activeProfile = workspaceStore.getState().profile;
        spLivePreview?.setMode(type);
        spLivePreview?.setTemplateId(templateId);
      },
      onChange: (updatedProfile) => {
        workspaceStore.dispatch({ type: 'UPDATE_PROFILE', profile: updatedProfile, isDemoMode: false });
        activeProfile = updatedProfile;
        if (spLivePreview) {
          spLivePreview.setProfile(activeProfile, { isDemoMode: false });
        }
      },
      onStatusChange: (status) => {
        if (dom.autoSaveLabel) {
          dom.autoSaveLabel.textContent = status === 'saving' ? 'Saving...' : 'Saved locally';
        }
      },
      onFocusSection: (secId) => {
        spLivePreview?.setFocusSection(secId, { immediate: true });
      }
    });
    spVisualEditor.render();
  } else if (spVisualEditor) {
    spVisualEditor.setProfile(state.profile, {
      isDemoMode: state.isDemoMode,
      activePortfolioTemplateId: state.activePortfolioTemplateId,
      activeCvTemplateId: state.activeCvTemplateId,
      activeCvProfileId: state.activeCvProfileId
    });
  }
}

function renderTemplatesList() {
  const type = dom.selectTemplateType.value;
  const query = dom.inputSearchTemplates.value.trim().toLowerCase();
  const catalog = type === 'portfolio' ? PORTFOLIO_CATALOG : CV_CATALOG;
  const state = workspaceStore.getState();
  const activeId = type === 'portfolio' ? state.activePortfolioTemplateId : state.activeCvTemplateId;

  const filtered = catalog.filter((t) => {
    return !query ||
      t.name.toLowerCase().includes(query) ||
      t.badge.toLowerCase().includes(query) ||
      t.description.toLowerCase().includes(query);
  });

  dom.containerTemplatesList.innerHTML = filtered.map((tpl) => `
    <div class="sp-tpl-item ${tpl.id === activeId ? 'active' : ''}" data-id="${tpl.id}" data-type="${type}" role="button" tabindex="0">
      <div class="sp-tpl-header">
        <span class="sp-tpl-badge">${tpl.badge}</span>
      </div>
      <div class="sp-tpl-name">${tpl.name}</div>
      <div class="sp-tpl-desc">${tpl.description}</div>
    </div>
  `).join('');

  dom.containerTemplatesList.querySelectorAll('.sp-tpl-item').forEach((item) => {
    item.addEventListener('click', () => {
      const id = item.getAttribute('data-id');
      const tplType = item.getAttribute('data-type');
      if (tplType === 'cv') {
        workspaceStore.dispatch({ type: 'SELECT_CV_TEMPLATE', templateId: id });
      } else {
        workspaceStore.dispatch({ type: 'SELECT_PORTFOLIO_TEMPLATE', templateId: id, syncTemplateTokens: true });
      }
      const next = workspaceStore.getState();
      activeProfile = next.profile;
      if (spVisualEditor) {
        spVisualEditor.syncTemplates({
          portfolioTemplateId: next.activePortfolioTemplateId,
          cvTemplateId: next.activeCvTemplateId,
          isDemoMode: next.isDemoMode,
          profile: next.profile
        });
      }
      if (spLivePreview) {
        spLivePreview.setMode(tplType);
        spLivePreview.setTemplateId(id);
        spLivePreview.setProfile(next.profile, { isDemoMode: next.isDemoMode });
      }
      renderTemplatesList();
    });
  });
}

function renderNotesList() {
  const query = dom.inputSearchNotes.value.trim();
  const tag = dom.selectNoteCategory.value;
  const notes = privateVault?.ideaNotes || [];

  const filtered = filterAndSortNotes(notes, { query, tag });

  if (!filtered.length) {
    dom.containerNotesList.innerHTML = `<div style="font-size:0.72rem; color:var(--text-dim); text-align:center; padding:12px 0;">No notes found. Click + New Note above.</div>`;
    return;
  }

  dom.containerNotesList.innerHTML = filtered.map((n) => `
    <div class="sp-note-card ${n.pinned ? 'pinned' : ''} ${n.id === activeNoteId ? 'active' : ''}" data-id="${n.id}">
      <div class="sp-note-meta-row">
        <span>${n.tag}</span>
        <span>${n.pinned ? '★ Pinned' : ''}</span>
      </div>
      <div class="sp-note-title">${n.title || 'Untitled'}</div>
      <div class="sp-note-preview">${n.content || 'Empty note'}</div>
    </div>
  `).join('');

  dom.containerNotesList.querySelectorAll('.sp-note-card').forEach((card) => {
    card.addEventListener('click', () => {
      const id = card.getAttribute('data-id');
      openNoteEditor(id);
    });
  });
}

function openNoteEditor(noteId) {
  activeNoteId = noteId;
  const notes = privateVault?.ideaNotes || [];
  const note = notes.find((n) => n.id === noteId);
  if (!note) return;

  dom.noteEditTitle.value = note.title;
  dom.noteEditTag.value = note.tag;
  dom.noteEditContent.value = note.content;
  dom.btnNoteTogglePin.textContent = note.pinned ? 'Unpin' : 'Pin';
  dom.spNoteEditor.style.display = 'flex';
  renderNotesList();
}

function saveCurrentNote() {
  if (!activeNoteId) return;
  const notes = privateVault?.ideaNotes || [];
  const updates = {
    title: dom.noteEditTitle.value.trim() || 'Untitled Note',
    tag: dom.noteEditTag.value,
    content: dom.noteEditContent.value
  };

  privateVault.ideaNotes = updateNote(notes, activeNoteId, updates);
  savePrivateVault(privateVault);
  renderNotesList();
}

async function loadVaultSettings() {
  privateVault = await loadPrivateVault();
  dom.vaultGeminiKey.value = privateVault.keys.gemini || '';
  dom.vaultGithubPat.value = privateVault.keys.githubPat || '';
  dom.vaultOpenaiKey.value = privateVault.keys.openai || '';
}

async function saveVaultKeys() {
  const gemini = dom.vaultGeminiKey.value.trim();
  const githubPat = dom.vaultGithubPat.value.trim();
  const openai = dom.vaultOpenaiKey.value.trim();

  privateVault.keys = {
    ...privateVault.keys,
    gemini,
    githubPat,
    openai
  };

  await savePrivateVault(privateVault);

  dom.vaultStatusMessage.textContent = '✓ Private Vault keys saved securely (Zero Telemetry)';
  dom.vaultStatusMessage.className = 'sp-status-msg success';
  dom.vaultStatusMessage.style.display = 'block';
  setTimeout(() => { dom.vaultStatusMessage.style.display = 'none'; }, 3000);
}

function triggerDownload(content, filename, mimeType) {
  const blob = content instanceof Blob ? content : new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}

async function exportBackupHandler() {
  if (workspaceStore.getState().isDemoMode) {
    alert(DEMO_LOCK_MESSAGE);
    return;
  }
  const excludePrivateKeys = dom.checkExcludeSecrets.checked;
  const backupPkg = await exportPortableBackup({ excludePrivateKeys });
  const jsonStr = JSON.stringify(backupPkg, null, 2);
  const dateStr = new Date().toISOString().split('T')[0];
  triggerDownload(jsonStr, `zundeck-backup-${dateStr}.zundeck.json`, 'application/json');
}

function importBackupHandler(e) {
  const file = e.target.files && e.target.files[0];
  if (!file) return;

  const reader = new FileReader();
  reader.onload = async (evt) => {
    try {
      const raw = evt.target.result;
      await importPortableBackup(raw);
      const ws = await loadWorkspace();
      if (ws.activeProfile) activeProfile = ws.activeProfile;
      privateVault = await loadPrivateVault();
      if (spVisualEditor) spVisualEditor.setProfile(activeProfile);
      if (spLivePreview) spLivePreview.setProfile(activeProfile);
      renderNotesList();
      alert('Backup imported successfully!');
    } catch (err) {
      alert(`Import failed: ${err.message}`);
    }
  };
  reader.readAsText(file);
}

function detectActiveTab() {
  if (typeof chrome !== 'undefined' && chrome.tabs && chrome.tabs.query) {
    chrome.tabs.query({ active: true, currentWindow: true }, (tabs) => {
      if (dom.captureTabTitle) {
        dom.captureTabTitle.textContent = tabs && tabs[0] ? `${tabs[0].title || 'Tab'} (${tabs[0].url || ''})` : 'Active tab reference ready.';
      }
    });
  }

  if (typeof chrome !== 'undefined' && chrome.runtime?.onMessage) {
    chrome.runtime.onMessage.addListener((msg) => {
      if (msg?.action === 'HARVESTER_UPDATE' && spCapturePanel) {
        spCapturePanel.updateLiveCounts(msg.counts);
      }
    });
  }
}

function initEventListeners() {
  dom.tabBtns.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.getAttribute('data-tab')));
  });

  dom.inputSearchTemplates.addEventListener('input', renderTemplatesList);
  dom.selectTemplateType.addEventListener('change', renderTemplatesList);

  dom.btnSpPopoutPreview?.addEventListener('click', () => {
    if (!spLivePreview) {
      spLivePreview = new LivePreviewController({
        profile: activeProfile,
        mode: 'portfolio',
        templateId: activeProfile.displayConfig?.portfolioTemplateId || 'acad-flagship'
      });
    }
    spLivePreview.openPopoutWindow();
  });

  dom.btnRevertProfile?.addEventListener('click', () => {
    const st = workspaceStore.dispatch({ type: 'RESET_TO_DEMO' });
    activeProfile = st.profile;
    if (spVisualEditor) spVisualEditor.setProfile(activeProfile, { isDemoMode: true });
    if (spLivePreview) spLivePreview.setProfile(activeProfile, { isDemoMode: true });
    autoSaveController?.markDirty();
  });

  dom.btnExportCvDocx.addEventListener('click', () => {
    if (workspaceStore.getState().isDemoMode) {
      alert(DEMO_LOCK_MESSAGE);
      return;
    }
    const cur = workspaceStore.getState().profile;
    const buf = generateDocxBlob(cur);
    triggerDownload(buf, `${cur.identity?.shortName || 'CV'}.docx`, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document');
  });

  dom.btnExportPortfolioHtml.addEventListener('click', () => {
    if (workspaceStore.getState().isDemoMode) {
      alert(DEMO_LOCK_MESSAGE);
      return;
    }
    const st = workspaceStore.getState();
    const html = renderPortfolioHtml(st.profile, { templateId: st.activePortfolioTemplateId, isDemoMode: false });
    triggerDownload(html, 'portfolio.html', 'text/html;charset=utf-8');
  });

  dom.btnSpAssembleSop?.addEventListener('click', () => {
    const mode = dom.spSopMode.value;
    const targetDetails = {
      institution: dom.spTargetInst.value.trim(),
      program: dom.spTargetProgram.value.trim()
    };
    const draft = assembleOfflineDraft(activeProfile, mode, targetDetails);
    dom.spSopPreview.value = `${draft.subject}\n\n${draft.paragraphs.join('\n\n')}\n\n${draft.signoff}`;
  });

  dom.vibeChips.forEach((chip) => {
    chip.addEventListener('click', () => {
      dom.vibeChips.forEach((c) => c.classList.remove('active'));
      chip.classList.add('active');
    });
  });

  dom.btnGenerateVibePrompt?.addEventListener('click', () => {
    const activeVibe = document.querySelector('[data-vibe].active')?.getAttribute('data-vibe') || 'academic';
    dom.spVibeOutput.value = `ZunDeck Vibe Prompt [${activeVibe.toUpperCase()}]:
Synthesize a high-contrast, unslop aesthetic for ${activeProfile.identity?.fullName || 'scholar'}.
Style constraints: Quiet chrome, zero purple blobs, mathematical typography rhythm, and single-source-of-truth palette.`;
  });

  // Notes
  dom.inputSearchNotes.addEventListener('input', renderNotesList);
  dom.selectNoteCategory.addEventListener('change', renderNotesList);

  dom.btnSpNewNote.addEventListener('click', () => {
    const newNote = createNote({ title: 'New Research Idea', tag: 'Research' });
    if (!privateVault.ideaNotes) privateVault.ideaNotes = [];
    privateVault.ideaNotes.unshift(newNote);
    savePrivateVault(privateVault);
    openNoteEditor(newNote.id);
  });

  dom.noteEditTitle.addEventListener('input', saveCurrentNote);
  dom.noteEditTag.addEventListener('change', saveCurrentNote);
  dom.noteEditContent.addEventListener('input', saveCurrentNote);

  dom.btnNoteTogglePin.addEventListener('click', () => {
    if (!activeNoteId) return;
    privateVault.ideaNotes = togglePinNote(privateVault.ideaNotes, activeNoteId);
    savePrivateVault(privateVault);
    const n = privateVault.ideaNotes.find((x) => x.id === activeNoteId);
    dom.btnNoteTogglePin.textContent = n?.pinned ? 'Unpin' : 'Pin';
    renderNotesList();
  });

  dom.btnNoteDelete.addEventListener('click', () => {
    if (!activeNoteId) return;
    privateVault.ideaNotes = deleteNote(privateVault.ideaNotes, activeNoteId);
    savePrivateVault(privateVault);
    activeNoteId = null;
    dom.spNoteEditor.style.display = 'none';
    renderNotesList();
  });

  dom.btnNoteSendSop.addEventListener('click', () => {
    const n = (privateVault.ideaNotes || []).find((x) => x.id === activeNoteId);
    if (!n) return;
    const payload = sendNoteToTarget(n, 'sop');
    dom.spSopPreview.value = `${dom.spSopPreview.value}\n\n${payload.text}`.trim();
    switchTab('sop');
  });

  // Settings
  dom.btnSaveVaultKeys.addEventListener('click', saveVaultKeys);
  dom.btnExportBackup.addEventListener('click', exportBackupHandler);
  dom.inputImportBackup.addEventListener('change', importBackupHandler);
}

function initAutoSave() {
  autoSaveController = createAutoSaveController({
    delay: 800,
    onSave: async () => {
      const profile = workspaceStore.getState().profile;
      await updateWorkspace({ activeProfile: profile });
    },
    onStatusChange: ({ status }) => {
      const labels = {
        dirty: 'Unsaved changes...',
        saving: 'Saving...',
        saved: 'Saved locally',
        error: 'Auto-save failed',
        offline: 'Offline Ready'
      };
      if (dom.autoSaveLabel) dom.autoSaveLabel.textContent = labels[status] || 'Saved locally';
    }
  });
}

async function init() {
  initAutoSave();
  await loadVaultSettings();

  const ws = await loadWorkspace();
  if (ws && ws.activeProfile) {
    activeProfile = ws.activeProfile;
    workspaceStore.dispatch({
      type: 'INIT_WORKSPACE',
      profile: ws.activeProfile,
      isDemoMode: !ws.activeProfile?.meta?.isCustomWorkspace
    });
  }

  renderTemplatesList();
  renderNotesList();
  initEventListeners();
  detectActiveTab();
}

init();
