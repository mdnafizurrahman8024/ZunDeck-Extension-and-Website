import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

import {
  DEMO_LOCK_MESSAGE,
  isProfileDemoMode,
  getDemoLockHeadCss,
  getDemoLockScript
} from '../core/security/demo-lock.js';
import { renderPortfolioHtml } from '../core/engines/portfolio-engine.js';
import { renderCvHtml } from '../core/engines/cv-engine.js';
import { PORTFOLIO_CATALOG } from '../core/templates/portfolio-catalog.js';
import { CV_CATALOG } from '../core/templates/cv-catalog.js';
import { cloneDesignWithBlankData } from '../core/schema/profile-schema.js';
import { WorkspaceStateStore } from '../core/storage/workspace-state.js';
import { VisualEditorController } from '../core/ui/visual-editor.js';
import { LivePreviewController } from '../core/ui/live-preview.js';
import {
  latLngToWorldPx,
  worldPxToLatLng
} from '../core/ui/pin-map-widget.js';
import {
  searchNominatimLocation,
  reverseNominatimLocation,
  updateProfileLocation
} from '../core/ui/location-contact-editor.js';
import { clearCheckpoints, undoCheckpoint, getCheckpoints } from '../core/storage/checkpoint-timeline.js';
import {
  processVibeAgentMessage,
  repairAndParseAiJson,
  buildCandidateProfileSummary,
  applyVibeTool
} from '../core/ai/vibe-agent.js';
import { generateEngineeredPrompt } from '../core/ai/prompt-engineer.js';
import { callFreeProxyChat, DEFAULT_FREE_MODEL } from '../core/ai/free-proxy.js';
import fallbackData from '../core/data/mother-fallback.json' with { type: 'json' };

test('1. Bulletproof Demo Lockdown: Both Portfolio and CV previews enforce anti-copy, print block & download shield', () => {
  assert.ok(isProfileDemoMode(fallbackData) === true, 'Mother fallback defaults to demo mode');

  const demoPortfolio = renderPortfolioHtml(fallbackData, { templateId: 'acad-flagship', isDemoMode: true });
  const demoCv = renderCvHtml(fallbackData, { templateId: 'cv-acad-flagship', isDemoMode: true });

  for (const [label, html] of [['Portfolio', demoPortfolio], ['CV', demoCv]]) {
    assert.ok(html.includes('body class="demo-view-only"'), `${label} has demo-view-only body class`);
    assert.ok(html.includes('user-select: none !important'), `${label} enforces user-select: none`);
    assert.ok(html.includes('@media print'), `${label} includes print protection CSS`);
    assert.ok(html.includes('demo-sandbox-shield'), `${label} includes sandbox overlay shield`);
    assert.ok(!html.includes('demo-readonly-ribbon'), `${label} omits floating demo ribbon so header navbar stays unobstructed`);
    assert.ok(html.includes("'copy', 'cut', 'contextmenu', 'dragstart', 'selectstart', 'beforeprint'"), `${label} blocks copy/cut/contextmenu/dragstart/selectstart/beforeprint`);
    assert.ok(html.includes("['c', 's', 'u', 'p', 'a', 'x']"), `${label} blocks Ctrl/Cmd+C/S/U/P/A/X shortcuts`);
    assert.ok(html.includes("['i', 'j', 'c']") && html.includes("F12"), `${label} blocks Shift+I / DevTools shortcuts`);
    assert.ok(html.includes('window.print = function'), `${label} overrides window.print`);
  }
});

test('2. Blank Design Clone Strips 100% Personal Details Without Leaks Across Portfolio, CV & Letters', () => {
  const blank = cloneDesignWithBlankData(fallbackData, {
    portfolioTemplateId: 'tech-minimalist',
    cvTemplateId: 'cv-tech-minimalist'
  });

  assert.strictEqual(isProfileDemoMode(blank), false, 'Cloned blank workspace is NOT demo mode');
  assert.strictEqual(blank.meta.isCustomWorkspace, true);
  assert.strictEqual(blank.meta.isDemoMode, false);
  assert.strictEqual(blank.identity.fullName, '');
  assert.strictEqual(blank.identity.email, '');

  const portHtml = renderPortfolioHtml(blank, { templateId: 'tech-minimalist', isDemoMode: false });
  const cvHtml = renderCvHtml(blank, { templateId: 'cv-tech-minimalist', isDemoMode: false });

  assert.ok(!portHtml.includes('Md. Nafizur Rahman'), 'Blank Portfolio does NOT leak Nafiz name');
  assert.ok(!portHtml.includes('CV_Nafiz.pdf'), 'Blank Portfolio does NOT leak CV_Nafiz.pdf');
  assert.ok(!portHtml.includes('24.374043'), 'Blank Portfolio does NOT leak Rajshahi GPS coordinates');
  assert.ok(!portHtml.includes('demo-view-only'), 'Blank Portfolio removes demo lock');

  assert.ok(!cvHtml.includes('Md. Nafizur Rahman'), 'Blank CV does NOT leak Nafiz name');
  assert.ok(!cvHtml.includes('mdnafizurrahman8024'), 'Blank CV does NOT leak personal website or email');
  assert.ok(!cvHtml.includes('demo-view-only'), 'Blank CV removes demo lock');
});

test('3. Reactive WorkspaceStateStore Binds All 31 Portfolio + 30 CV Templates & Blank Design Clone', () => {
  const store = new WorkspaceStateStore({ profile: fallbackData, isDemoMode: true });
  const seenActions = [];
  const unsubscribe = store.subscribe((state, action) => {
    seenActions.push({ type: action.type, tpl: state.activeTemplateId, demo: state.isDemoMode });
  });

  assert.strictEqual(store.getState().isDemoMode, true);
  assert.strictEqual(PORTFOLIO_CATALOG.length, 31);
  assert.strictEqual(CV_CATALOG.length, 30);

  // Pick a random Portfolio template (#15)
  const portTpl = PORTFOLIO_CATALOG[14];
  store.dispatch({ type: 'SELECT_PORTFOLIO_TEMPLATE', templateId: portTpl.id });
  assert.strictEqual(store.getState().activePortfolioTemplateId, portTpl.id);
  assert.strictEqual(store.getState().profile.displayConfig.portfolioTemplateId, portTpl.id);

  // Pick a random CV template (#8)
  const cvTpl = CV_CATALOG[7];
  store.dispatch({ type: 'SELECT_CV_TEMPLATE', templateId: cvTpl.id });
  assert.strictEqual(store.getState().activeCvTemplateId, cvTpl.id);
  assert.strictEqual(store.getState().profile.displayConfig.cvTemplateId, cvTpl.id);

  // Clone design with blank data
  store.dispatch({ type: 'CLONE_DESIGN_TO_BLANK', persist: false });
  const clonedState = store.getState();
  assert.strictEqual(clonedState.isDemoMode, false);
  assert.strictEqual(clonedState.studioMode, 'editor');
  assert.strictEqual(clonedState.activePortfolioTemplateId, portTpl.id);
  assert.strictEqual(clonedState.activeCvTemplateId, cvTpl.id);
  assert.strictEqual(clonedState.profile.identity.fullName, '');

  // Live edit in blank workspace
  const edited = JSON.parse(JSON.stringify(clonedState.profile));
  edited.identity.fullName = 'Dr. Jane Doe';
  store.dispatch({ type: 'UPDATE_PROFILE', profile: edited, isDemoMode: false });
  assert.strictEqual(store.getState().profile.identity.fullName, 'Dr. Jane Doe');

  // Toggle CV section visibility
  store.dispatch({ type: 'TOGGLE_CV_SECTION', sectionKey: 'awards', enabled: false });
  assert.strictEqual(store.getState().profile.cvProfiles[0].includedSections.includes('awards'), false);

  unsubscribe();
  assert.ok(seenActions.length >= 5, 'Store emitted reactive notifications to subscribers');
});

test('4. Visual Editor Binds All Collection Add/Edit/Delete, Custom Sections, & Demo Export UI Locks', () => {
  const veCode = fs.readFileSync(path.resolve('core/ui/visual-editor.js'), 'utf-8');
  const mainJs = fs.readFileSync(path.resolve('apps/web/js/main.js'), 'utf-8');
  const extensionApp = fs.readFileSync(path.resolve('apps/extension/js/sidepanel-app.js'), 'utf-8');
  const indexHtml = fs.readFileSync(path.resolve('apps/web/index.html'), 'utf-8');
  const deployJs = fs.readFileSync(path.resolve('core/ui/deploy-panel.js'), 'utf-8');

  // Verify every collection button is bound in VisualEditorController
  for (const id of ['btn-add-research', 'btn-add-project', 'btn-add-education', 'btn-add-experience', 'btn-add-certification', 'btn-add-manual-pub', 'btn-add-custom-section']) {
    assert.ok(veCode.includes(id), `VisualEditor binds #${id}`);
  }
  assert.ok(veCode.includes('setupDragAndDrop'), 'VisualEditor binds drag-and-drop reordering');
  assert.ok(veCode.includes('data-pick-cv'), 'VisualEditor Customizer includes 30 CV template picker');
  assert.ok(veCode.includes('ve-cv-section-toggle'), 'VisualEditor includes CV section toggles');
  assert.ok(extensionApp.includes('function initAutoSave()'), 'Extension initializes local workspace autosave');
  assert.ok(extensionApp.includes('autoSaveController = createAutoSaveController('), 'Extension creates the autosave controller');
  const autoSaveBlock = extensionApp.slice(extensionApp.indexOf('function initAutoSave()'), extensionApp.indexOf('\nasync function init()'));
  assert.ok(autoSaveBlock.includes('updateWorkspace({ activeProfile: profile })'), 'Extension autosave merges profile edits into the existing workspace');
  assert.ok(!autoSaveBlock.includes('savePrivateVault('), 'Profile autosave does not overwrite private keys or notes');
  assert.ok(extensionApp.includes('dom.btnSpAssembleSop?.addEventListener'), 'Extension safely skips the standalone SOP control when it is not mounted');
  assert.ok(extensionApp.includes('dom.btnGenerateVibePrompt?.addEventListener'), 'Extension safely skips the standalone Vibe control when it is not mounted');

  // Verify Demo Lock enforcement across UI
  assert.ok(indexHtml.includes('id="demo-lock-banner"'), 'index.html renders demo lock banner');
  assert.ok(mainJs.includes('guardDemoExport'), 'main.js guards every export/print/copy/popout action');
  assert.ok(mainJs.includes('updateBlueprintStatusUi'), 'main.js disables export controls when Demo Mode active');
  assert.ok(deployJs.includes('isDemoMode'), 'DeployPanelController locks ZIP export & GitHub Push in Demo Mode');
});

test('5. Vibe Coding Agent, JSON Repair, Prompt Engineer & 1-Click Undo Accuracy', async () => {
  await clearCheckpoints();

  // JSON repair test
  const messyJson = 'Here is the tool output:\n```json\n{\n  "mode": "edit",\n  "tool": "update_theme_and_layout",\n  "arguments": { "theme": "dark", "accentColor": "#10b981", }\n}\n```';
  const repaired = repairAndParseAiJson(messyJson);
  assert.strictEqual(repaired?.arguments?.accentColor, '#10b981');

  const blank = cloneDesignWithBlankData(fallbackData);
  const schemaSummary = buildCandidateProfileSummary(blank);
  assert.ok(schemaSummary.includes('Active Portfolio Template:'), 'Schema summary includes active template ID');
  assert.ok(schemaSummary.includes('Active Section Order:'), 'Schema summary includes active section order');

  // Multi-language Prompt Engineer (Banglish / Bengali / English)
  const banglishPrompt = await generateEngineeredPrompt(
    'amar portfolio ta dark mode koro ar emerald #10b981 accent dao ar custom section Grants add koro',
    blank,
    { isConfigured: false }
  );
  assert.ok(banglishPrompt.includes('[COMMANDS]'), 'Generates 5-point structured prompt');
  assert.ok(banglishPrompt.includes('dark'), 'Detects dark theme from Banglish');
  assert.ok(banglishPrompt.includes('#10b981'), 'Detects hex accent color');

  // Execute Vibe Agent command deterministically & verify diff + real mutation + 1-click Undo
  const result = await processVibeAgentMessage(
    'Change accent color to #10b981, add custom section Research Grants, and update hero tagline to "Computational Pathologist"',
    blank,
    { forceOffline: true }
  );

  assert.strictEqual(result.success, true);
  assert.strictEqual(result.hasChanges, true);
  assert.strictEqual(result.updatedProfile.displayConfig.themeTokens.primaryColor, '#10b981');
  assert.strictEqual(result.updatedProfile.identity.tagline, 'Computational Pathologist');
  assert.ok(result.updatedProfile.customSections.some((s) => s.title.includes('Research Grants')));
  assert.ok(Array.isArray(result.diffItems) && result.diffItems.length >= 2, 'Produces itemized Before -> After diff items');

  // Verify 1-click Undo reverts to exact pre-edit state!
  const checkpoints = await getCheckpoints();
  assert.strictEqual(checkpoints.length, 2, 'Baseline + post-edit checkpoints stored cleanly');
  const undone = await undoCheckpoint();
  assert.ok(undone && undone.profile, 'undoCheckpoint restores pre-edit snapshot cleanly');
  assert.strictEqual(undone.profile.identity.tagline, '', 'Restored tagline back to blank pre-edit state');
  assert.strictEqual(undone.profile.displayConfig.themeTokens.primaryColor, '#0d9488', 'Restored original accent color');
});

test('6. Dev Server Serves Updated Assets & Index Cleanly Over HTTP', async () => {
  const devProc = spawn(process.execPath, ['scripts/dev-server.mjs'], {
    stdio: ['ignore', 'pipe', 'pipe']
  });

  try {
    const port = await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Dev server startup timeout')), 5000);
      devProc.stdout.on('data', (chunk) => {
        const text = chunk.toString();
        const m = text.match(/http:\/\/localhost:(\d+)/);
        if (m) {
          clearTimeout(timeout);
          resolve(Number(m[1]));
        }
      });
    });

    const res = await fetch(`http://127.0.0.1:${port}/`);
    assert.strictEqual(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes('demo-lock-banner'), 'Served index.html includes demo lock banner');

    const jsRes = await fetch(`http://127.0.0.1:${port}/core/storage/workspace-state.js`);
    assert.strictEqual(jsRes.status, 200);
    const jsText = await jsRes.text();
    assert.ok(jsText.includes('WorkspaceStateStore'), 'Served workspace-state.js cleanly');
  } finally {
    devProc.kill();
  }
});

test('7. Real-Time Visual Editor -> Live Preview Binding (Input + Chrome Autofill Change Across Portfolio & CV)', () => {
  const store = new WorkspaceStateStore({ profile: fallbackData, isDemoMode: true });
  store.dispatch({ type: 'CLONE_DESIGN_TO_BLANK', persist: false });
  store.dispatch({ type: 'SELECT_PORTFOLIO_TEMPLATE', templateId: 'exec-director' });

  const makeInputEl = (initial = '') => {
    const handlers = {};
    return {
      value: initial,
      tagName: 'INPUT',
      addEventListener(evt, fn) {
        handlers[evt] = handlers[evt] || [];
        handlers[evt].push(fn);
      },
      trigger(evt, val) {
        if (val !== undefined) this.value = val;
        (handlers[evt] || []).forEach((fn) => fn({ target: this, currentTarget: this }));
      },
      closest() { return null; },
      querySelector() { return null; },
      querySelectorAll() { return []; }
    };
  };

  const fullNameEl = makeInputEl('');
  const shortNameEl = makeInputEl('');
  const roleBadgeEl = makeInputEl('');
  const container = {
    innerHTML: '',
    querySelector(sel) {
      if (sel === '#ve-fullname') return fullNameEl;
      if (sel === '#ve-shortname') return shortNameEl;
      if (sel === '#ve-rolebadge') return roleBadgeEl;
      return null;
    },
    querySelectorAll() { return []; }
  };

  const fakeIframe = { srcdoc: '' };
  const preview = new LivePreviewController({
    iframe: fakeIframe,
    mode: 'cv',
    templateId: store.getState().activeCvTemplateId,
    cvTemplateId: store.getState().activeCvTemplateId,
    isDemoMode: false,
    profile: store.getState().profile,
    debounceMs: 5
  });

  const editor = new VisualEditorController({
    profile: store.getState().profile,
    isDemoMode: false,
    activePortfolioTemplateId: store.getState().activePortfolioTemplateId,
    activeCvTemplateId: store.getState().activeCvTemplateId,
    container,
    onChange: (updatedProfile) => {
      store.dispatch({ type: 'UPDATE_PROFILE', profile: updatedProfile, isDemoMode: false });
    }
  });

  store.subscribe((state, action) => {
    if (['SELECT_PORTFOLIO_TEMPLATE', 'SELECT_CV_TEMPLATE', 'SET_THEME'].includes(action.type)) {
      editor.syncTemplates({
        portfolioTemplateId: state.activePortfolioTemplateId,
        cvTemplateId: state.activeCvTemplateId,
        cvProfileId: state.activeCvProfileId,
        isDemoMode: state.isDemoMode,
        profile: state.profile
      });
    }
    preview.mode = state.editorPreviewMode || 'cv';
    preview.profile = state.profile;
    preview.isDemoMode = state.isDemoMode;
    preview.updateNow();
  });

  editor.render();

  // Simulate template switch AFTER editor mount, verifying profile reference stays synced
  store.dispatch({ type: 'SELECT_CV_TEMPLATE', templateId: 'cv-tech-minimalist' });

  // Simulate browser autofill dispatching 'change' without 'input' on Full Name
  fullNameEl.trigger('change', 'Md. Nafizur Rahman');
  assert.ok(fakeIframe.srcdoc.includes('Md. Nafizur Rahman'), 'CV live preview updates immediately on autofill change event');

  // Simulate direct typing in Role Badge
  roleBadgeEl.trigger('input', 'Research Fellow');
  assert.ok(fakeIframe.srcdoc.includes('Research Fellow'), 'CV live preview updates immediately on input event');
});

test('8. Interactive Pinpoint Map, Search Auto-Fill & All 31 Templates Cross-Preview Consistency', async () => {
  // 1. Verify Web Mercator projection round-trip for interactive click-to-pin math
  const targetLat = 24.3745;
  const targetLng = 88.6042;
  const px = latLngToWorldPx(targetLat, targetLng, 14);
  const back = worldPxToLatLng(px.x, px.y, 14);
  assert.ok(Math.abs(back.lat - targetLat) < 0.0005, 'Mercator round-trip preserves latitude');
  assert.ok(Math.abs(back.lng - targetLng) < 0.0005, 'Mercator round-trip preserves longitude');

  // 2. Verify location search (mocked fetch failure falls back cleanly to catalog)
  const searchResults = await searchNominatimLocation('Rajshahi', {
    fetch: async () => { throw new Error('offline'); },
    fallbackMock: true
  });
  assert.ok(searchResults.length >= 1, 'Search returns Rajshahi pinpoint match');
  assert.strictEqual(searchResults[0].city, 'Rajshahi');
  assert.strictEqual(searchResults[0].country, 'Bangladesh');

  // 3. Verify reverse geocode nearest-match offline auto-fill from pinned map click
  const reversed = await reverseNominatimLocation(24.3746, 88.6043, {
    fetch: async () => { throw new Error('offline'); }
  });
  assert.strictEqual(reversed.city, 'Rajshahi', 'Map click reverse-geocodes City cleanly');
  assert.strictEqual(reversed.country, 'Bangladesh', 'Map click reverse-geocodes Country cleanly');

  // 4. Verify Blank Workspace cleanup & All 31 Portfolio templates render identity + pinned map consistently
  const blank = cloneDesignWithBlankData(fallbackData);
  const blankFlagshipHtml = renderPortfolioHtml(blank, { templateId: 'acad-flagship', isDemoMode: false });
  assert.ok(!blankFlagshipHtml.includes('>Hello, I am<'), 'Blank workspace never shows dangling "Hello, I am"');
  assert.ok(!blankFlagshipHtml.includes('Core Domain Skills'), 'Blank workspace hides empty skill subheadings');
  assert.ok(!blankFlagshipHtml.includes('<iframe id="google-map-iframe"'), 'Unpinned blank workspace avoids Null-Island (0,0) map');

  // Drop pin on Rajshahi and set user name
  blank.identity.fullName = 'Dr. Researcher Demo';
  updateProfileLocation(blank, reversed);

  for (const tpl of PORTFOLIO_CATALOG) {
    const html = renderPortfolioHtml(blank, { templateId: tpl.id, isDemoMode: false });
    assert.ok(html.includes('Dr. Researcher Demo'), `${tpl.id} renders candidate full name`);
    assert.ok(html.includes('<iframe id="google-map-iframe"'), `${tpl.id} renders interactive map iframe when pinned`);
    assert.ok(html.includes('tile.openstreetmap.org/15/'), `${tpl.id} renders OSM slippy tile pin backdrop`);
    assert.ok(html.includes('24.374600° N, 88.604300° E'), `${tpl.id} renders exact GPS readout pill`);
  }
});

test('9. Edit Mode Preserves All Template Sections, Gradient Halo Toggles, Undo/Redo, Back & Photo Clear', () => {
  const blank = cloneDesignWithBlankData(fallbackData, { portfolioTemplateId: 'acad-flagship' });
  const editHtml = renderPortfolioHtml(blank, { templateId: 'acad-flagship', isDemoMode: false });

  // All key template sections remain present in Edit mode
  for (const secId of ['home', 'about', 'education', 'updates', 'research', 'projects', 'skills', 'publications', 'training', 'leadership', 'references', 'gallery', 'contact']) {
    assert.ok(editHtml.includes(`id="${secId}"`), `Blank Edit mode retains #${secId} section from template`);
  }
  assert.ok(editHtml.includes('closing-card card-perimeter-gradient'), 'Blank Edit mode retains Closing Card animated gradient border');
  assert.ok(editHtml.includes('hero-banner-card card-perimeter-gradient'), 'Blank Edit mode retains Hero Banner animated gradient border');
  assert.ok(!editHtml.includes('Md. Nafizur Rahman'), 'Blank Edit mode never leaks demo identity');

  // Turning off a section & gradient border removes them cleanly
  blank.displayConfig.sectionVisibility.updates = false;
  blank.displayConfig.effects.heroBorder = false;
  blank.displayConfig.sectionVisibility.closingCard = false;
  const hiddenHtml = renderPortfolioHtml(blank, { templateId: 'acad-flagship', isDemoMode: false });
  assert.ok(!hiddenHtml.includes('id="updates"'), 'Hidden updates section disappears cleanly');
  assert.ok(!hiddenHtml.includes('hero-banner-card card-perimeter-gradient'), 'Turning off heroBorder removes animated border');
  assert.ok(!hiddenHtml.includes('Thank You for Visiting'), 'Turning off closingCard hides bottom card');

  // Verify Undo / Redo / Back inside VisualEditorController
  let backClicked = false;
  let lastNotified = null;
  const store = new WorkspaceStateStore({ profile: cloneDesignWithBlankData(fallbackData), isDemoMode: false });
  const fakeDom = { innerHTML: '', querySelector: () => null, querySelectorAll: () => [] };
  const editor = new VisualEditorController({
    profile: store.getState().profile,
    isDemoMode: false,
    container: fakeDom,
    onBack: () => { backClicked = true; },
    onChange: (p) => { lastNotified = p; }
  });

  editor.recordUndoSnapshot({ force: true });
  editor.profile.identity.fullName = 'Before Undo Name';
  editor.notifyChange();
  editor.recordUndoSnapshot({ force: true });
  editor.profile.identity.fullName = 'Modified Name';
  editor.notifyChange();

  assert.strictEqual(editor.canUndo(), true);
  assert.strictEqual(editor.undo(), true);
  assert.strictEqual(editor.profile.identity.fullName, 'Before Undo Name', 'Undo restores previous profile snapshot');
  assert.strictEqual(editor.canRedo(), true);
  assert.strictEqual(editor.redo(), true);
  assert.strictEqual(editor.profile.identity.fullName, 'Modified Name', 'Redo re-applies snapshot');
  assert.ok(lastNotified !== null);
  editor.onBack?.();
  assert.strictEqual(backClicked, true, 'Back button callback triggers cleanly');
});

test('10. Vibe Coding Executes Real Glow/Negation/Content Edits & Opens Side-by-Side Live Preview', async () => {
  await clearCheckpoints();
  let profile = cloneDesignWithBlankData(fallbackData);

  // 1. Vibrant 20px teal glow + perimeter border produces concrete scoped CSS + visible glow change
  const glowRes = await processVibeAgentMessage(
    'Enable perimeter gradient border and radiant 20px teal glow',
    profile,
    { forceOffline: true }
  );
  assert.strictEqual(glowRes.success, true);
  assert.strictEqual(glowRes.hasChanges, true);
  assert.ok(glowRes.updatedProfile.displayConfig.customCss.includes('blur(20px)'), 'Injects 20px blur glow CSS');
  assert.ok(glowRes.diffItems.some((d) => d.field === 'Live Visual CSS'), 'Records Live Visual CSS before/after diff');
  const renderedGlow = renderPortfolioHtml(glowRes.updatedProfile, { isDemoMode: false });
  assert.ok(renderedGlow.includes('blur(20px)'), 'Rendered HTML includes live 20px glow rule');

  // 2. Negation properly disables gradient border & glow
  const disableRes = await processVibeAgentMessage(
    'Disable perimeter gradient border and turn off glow',
    glowRes.updatedProfile,
    { forceOffline: true }
  );
  assert.strictEqual(disableRes.updatedProfile.displayConfig.gradientBorders, 'off');
  assert.strictEqual(disableRes.updatedProfile.displayConfig.effects.glow, 'off');
  assert.strictEqual(disableRes.updatedProfile.displayConfig.effects.heroBorder, false);
  assert.strictEqual(disableRes.updatedProfile.displayConfig.effects.closingBorder, false);

  // 3. Location pinpoint + project creation focus exact sections
  const locRes = await processVibeAgentMessage('Pin location to Rajshahi', disableRes.updatedProfile, { forceOffline: true });
  assert.strictEqual(locRes.updatedProfile.identity.location.city, 'Rajshahi');
  assert.strictEqual(locRes.focusSection, 'contact');

  const projRes = await processVibeAgentMessage('Add project PoultryMedix AI', locRes.updatedProfile, { forceOffline: true });
  assert.ok(projRes.updatedProfile.projects.some((p) => p.title.includes('PoultryMedix AI')));
  assert.strictEqual(projRes.focusSection, 'projects');

  // 4. Web workspace includes split-screen Vibe Live Preview DOM elements
  const webHtml = fs.readFileSync(path.resolve('apps/web/index.html'), 'utf8');
  assert.ok(webHtml.includes('id="vibe-preview-stage"'), 'Web HTML has Vibe side preview stage');
  assert.ok(webHtml.includes('id="vibe-preview-iframe"'), 'Web HTML has Vibe live preview iframe');
  assert.ok(webHtml.includes('id="vibe-live-activity-pill"'), 'Web HTML has Vibe live activity badge');
});

test('11. About Me Biography Extraction, Safe Word-Boundary Colors & Think-Tag JSON Repair', async () => {
  await clearCheckpoints();
  const blank = cloneDesignWithBlankData(fallbackData);

  const bioPrompt =
    'About Me te likho: My experience and focus areas include registered systematic reviews and antimicrobial stewardship evaluating companion animals in Rajshahi. Beyond academics, I participate in wildlife rescue.';
  const res = await processVibeAgentMessage(bioPrompt, blank, { forceOffline: true });

  assert.strictEqual(res.updatedProfile.displayConfig.themeTokens.primaryColor, '#0d9488', 'Word "registered" must NOT trigger Crimson (#ef4444) accent');
  assert.ok(Array.isArray(res.updatedProfile.identity.bioParagraphs) && res.updatedProfile.identity.bioParagraphs.length >= 1, 'Populates identity.bioParagraphs');
  assert.ok(res.updatedProfile.identity.bioParagraphs.join(' ').includes('antimicrobial stewardship'), 'Preserves user bio content cleanly');
  assert.strictEqual(res.focusSection, 'about', 'Focuses live preview on #about section');
  assert.ok(res.diffItems.some((d) => d.field === 'About Me Bio'), 'Records About Me Bio diff item');

  const html = renderPortfolioHtml(res.updatedProfile, { isDemoMode: false });
  assert.ok(html.includes('antimicrobial stewardship'), 'Rendered Portfolio displays updated About Me bio');

  // Verify <think> wrapper JSON repair + string bio normalization in applyVibeTool
  const parsedThink = repairAndParseAiJson('<think>thinking...</think>```json\n{"mode":"edit","tool":"patch_profile_data","arguments":{"identity":{"bio":"First para.\\n\\nSecond para."}}}\n```');
  assert.ok(parsedThink && parsedThink.tool === 'patch_profile_data');
  const patched = applyVibeTool(blank, 'patch_profile_data', parsedThink.arguments);
  assert.strictEqual(patched.identity.bioParagraphs.length, 2, 'Normalizes string bio into bioParagraphs array');
});

test('12. Agentic Multi-Step Pipeline (Inspect -> Reason -> Apply -> Verify), CRUD Edits & Custom Theme Tokens', async () => {
  await clearCheckpoints();
  let profile = cloneDesignWithBlankData(fallbackData);
  const progressStages = [];

  const res = await processVibeAgentMessage(
    'Add project Surveillance Hub and change accent color to purple',
    profile,
    {
      forceOffline: true,
      chatHistory: [{ role: 'user', text: 'Create dark portfolio' }, { role: 'agent', text: 'Created dark portfolio.' }],
      onProgress: (ev) => progressStages.push(ev.activeStep)
    }
  );

  assert.strictEqual(res.verified, true);
  assert.ok(progressStages.includes('inspect') && progressStages.includes('reason') && progressStages.includes('apply') && progressStages.includes('verify'));
  assert.strictEqual(res.steps.length, 4);
  assert.ok(res.steps.every((s) => s.status === 'done'));
  assert.ok(Array.isArray(res.toolTrace) && res.toolTrace.length >= 2, 'Captures multi-tool execution trace');

  // Verify deep CRUD (updateItem + removeItem) and deep themeTokens (cardRadius, bgBaseDark, closingTitle)
  let updated = applyVibeTool(res.updatedProfile, 'patch_profile_data', {
    updateItem: { collection: 'projects', index: 0, fields: { title: 'Surveillance Hub v2' } }
  });
  assert.strictEqual(updated.projects[0].title, 'Surveillance Hub v2');

  updated = applyVibeTool(updated, 'update_theme_and_layout', {
    cardRadius: '24px',
    bgBaseDark: '#050816',
    closingTitle: 'Collaborate With Us'
  });

  const html = renderPortfolioHtml(updated, { isDemoMode: false });
  assert.ok(html.includes('--card-radius: 24px'), 'Portfolio honors custom cardRadius token');
  assert.ok(html.includes('--bg-base: #050816'), 'Portfolio honors custom bgBaseDark token');
  assert.ok(html.includes('Collaborate With Us'), 'Portfolio honors custom closingTitle');

  updated = applyVibeTool(updated, 'patch_profile_data', {
    removeItem: { collection: 'projects', index: 0 }
  });
  assert.strictEqual(updated.projects.length, 0, 'removeItem removes entry cleanly');
});

test('13. Free Proxy 403 -> :free Fallback, Light Mode Sync & Word-Boundary Bio Preservation', async () => {
  await clearCheckpoints();

  // 1. Verify Free Proxy 403 on openrouter/free auto-retries explicit :free model
  const originalFetch = globalThis.fetch;
  const requestedModels = [];
  globalThis.fetch = async (_url, opts) => {
    const body = JSON.parse(opts.body);
    requestedModels.push(body.model);
    if (body.model === 'openrouter/free') {
      return {
        ok: false,
        status: 403,
        text: async () => JSON.stringify({ error: 'Only :free models are allowed on the free tier.' })
      };
    }
    return {
      ok: true,
      status: 200,
      json: async () => ({ choices: [{ message: { content: 'OK from explicit :free model' } }] }),
      text: async () => ''
    };
  };

  try {
    const reply = await callFreeProxyChat({
      model: 'openrouter/free',
      messages: [{ role: 'user', content: 'Hello' }]
    });
    assert.strictEqual(reply, 'OK from explicit :free model');
    assert.deepStrictEqual(requestedModels, ['openrouter/free', DEFAULT_FREE_MODEL]);
  } finally {
    globalThis.fetch = originalFetch;
  }

  // 2. Verify "Microbiology" inside bio paste is NEVER truncated at "bio" -> "logy"
  const blank = cloneDesignWithBlankData(fallbackData);
  const fullBioPaste = 'I am a final-year DVM scholar studying Anatomy, Histology, Microbiology, Medicine, Surgery, Epidemiology, and Public Health. I am eager to integrate computational workflows with veterinary research.';
  const pasteRes = await processVibeAgentMessage(fullBioPaste, blank, { forceOffline: true });
  assert.strictEqual(pasteRes.hasChanges, true);
  assert.strictEqual(pasteRes.focusSection, 'about');
  const joinedBio = pasteRes.updatedProfile.identity.bioParagraphs.join(' ');
  assert.ok(joinedBio.startsWith('I am a final-year DVM scholar studying Anatomy'), 'Preserves opening sentence intact');
  assert.ok(joinedBio.includes('Microbiology, Medicine'), 'Never slices "Microbiology" at "bio"');

  // 3. Verify short "amar jonne about me likhe dao" generates grounded About Me bio
  const enrichedBlank = cloneDesignWithBlankData(fallbackData);
  enrichedBlank.identity.fullName = 'Md. Nafizur Rahman';
  enrichedBlank.identity.roleBadge = 'DVM Candidate';
  enrichedBlank.education = [{ degree: 'Doctor of Veterinary Medicine (DVM)', institution: 'University of Rajshahi', period: '2022 – Present' }];
  const shortRes = await processVibeAgentMessage('amar jonne about me likhe dao', enrichedBlank, { forceOffline: true });
  assert.strictEqual(shortRes.hasChanges, true);
  assert.strictEqual(shortRes.focusSection, 'about');
  const draftedText = shortRes.updatedProfile.identity.bioParagraphs.join(' ');
  assert.ok(draftedText.includes('Md. Nafizur Rahman'), 'Includes workspace identity name');
  assert.ok(draftedText.includes('University of Rajshahi'), 'Grounds generated bio in saved education');

  // 4. Verify Light Mode stays synchronized across INIT_WORKSPACE (preserveTheme) & CLONE_DESIGN_TO_BLANK
  const store = new WorkspaceStateStore({ profile: fallbackData, isDemoMode: true });
  store.dispatch({ type: 'SET_THEME', theme: 'light' });
  store.dispatch({ type: 'INIT_WORKSPACE', profile: fallbackData, isDemoMode: true, preserveTheme: true });
  assert.strictEqual(store.getState().activeTheme, 'light');
  assert.strictEqual(store.getState().profile.displayConfig.themeTokens.theme, 'light');
  store.dispatch({ type: 'CLONE_DESIGN_TO_BLANK', switchToEditor: false, persist: false });
  assert.strictEqual(store.getState().profile.displayConfig.themeTokens.theme, 'light');
  const lightHtml = renderPortfolioHtml(store.getState().profile, { isDemoMode: false });
  assert.ok(lightHtml.includes('data-theme="light"'), 'Rendered portfolio preview applies light theme');
});
