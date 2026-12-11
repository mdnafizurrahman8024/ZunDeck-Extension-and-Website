import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  moveItem,
  moveItemUp,
  moveItemDown,
  reorderSections,
  reorderItems
} from '../core/ui/drag-reorder.js';

import {
  BADGE_PRESETS,
  renderBadgePill,
  createItemMetadata,
  sanitizeItemMetadata
} from '../core/ui/badge-picker.js';

import {
  LINK_PLATFORMS,
  normalizeLinks,
  renderLinksEditorHtml
} from '../core/ui/links-manager.js';

import {
  normalizeDoi,
  normalizeOrcid,
  isValidDoi,
  isValidOrcid,
  fetchPublicationByDoi,
  fetchWorksByOrcid,
  formatCitation
} from '../core/parsers/doi-orcid-fetcher.js';

import {
  LOCATION_PRESETS,
  updateProfileLocation,
  updateProfileContactConfig
} from '../core/ui/location-contact-editor.js';

import {
  VIEWPORT_PRESETS,
  LivePreviewController
} from '../core/ui/live-preview.js';
import { VisualEditorController } from '../core/ui/visual-editor.js';
import {
  loadPrivateVault,
  savePrivateVault,
  loadWorkspace,
  saveWorkspace
} from '../core/storage/vault-storage.js';

import { renderPortfolioHtml } from '../core/engines/portfolio-engine.js';
import { renderCvHtml } from '../core/engines/cv-engine.js';
import fallbackData from '../core/data/mother-fallback.json' with { type: 'json' };

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

test('Visual Editor exposes editable CEFR language levels for Europass CVs', () => {
  const editor = new VisualEditorController({
    profile: {
      languages: [{ name: 'English', spokenInteraction: 'B2' }]
    }
  });
  const pane = editor.renderLanguagesPane();

  assert.ok(pane.includes('data-edit-collection="languages"'));
  assert.ok(pane.includes('data-field="spokenInteraction"'));
  assert.ok(pane.includes('data-field="spokenProduction"'));
  assert.ok(pane.includes('data-field="writing"'));
  assert.ok(pane.includes('B2 - Independent user'));
  assert.ok(pane.includes('btn-add-language'));
  assert.ok(pane.includes('delete-language'));
});

test('Visual Editor exposes editable Work Experience collection entries', () => {
  const editor = new VisualEditorController({
    profile: {
      workExperience: [{
        position: 'Research Associate',
        employer: 'Northstar Institute',
        location: 'Berlin',
        period: '2022 – Present',
        summary: 'Led field studies.'
      }]
    }
  });
  const pane = editor.renderExperiencePane();

  assert.ok(pane.includes('Research Associate'));
  assert.ok(pane.includes('Northstar Institute'));
  assert.ok(pane.includes('data-edit-collection="workExperience"'));
  assert.ok(pane.includes('data-field="position"'));
  assert.ok(pane.includes('data-field="period"'));
  assert.ok(pane.includes('data-field="summary"'));
  assert.ok(pane.includes('btn-add-experience'));
  assert.ok(pane.includes('delete-experience'));
  assert.ok(new VisualEditorController({ profile: {} }).renderExperiencePane().includes('No work experience added yet.'));
});

test('Visual Editor autosave preserves private vault data and unrelated workspace state', async () => {
  const previousVault = await loadPrivateVault();
  const previousWorkspace = await loadWorkspace();
  const privateNote = { id: 'preserve-note', title: 'Keep this note', content: 'Preserve this private data.' };
  const workspaceMeta = {
    ...previousWorkspace,
    cvProfiles: [{ id: 'preserve-cv' }],
    activeLetterDrafts: [{ id: 'preserve-letter' }],
    activeTemplates: { portfolio: 'keep-portfolio', cv: 'keep-cv' }
  };
  const profile = {
    meta: { isCustomWorkspace: true },
    workExperience: [{ position: 'Autosave Regression Test' }]
  };

  try {
    await savePrivateVault({
      ...previousVault,
      keys: { ...previousVault.keys, gemini: 'preserve-test-value' },
      ideaNotes: [privateNote]
    });
    await saveWorkspace(workspaceMeta);

    const editor = new VisualEditorController({ profile });
    await editor.autoSave.flush(profile);

    const savedVault = await loadPrivateVault();
    const savedWorkspace = await loadWorkspace();
    assert.equal(savedVault.keys.gemini, 'preserve-test-value');
    assert.deepEqual(savedVault.ideaNotes, [privateNote]);
    assert.deepEqual(savedWorkspace.cvProfiles, workspaceMeta.cvProfiles);
    assert.deepEqual(savedWorkspace.activeLetterDrafts, workspaceMeta.activeLetterDrafts);
    assert.deepEqual(savedWorkspace.activeTemplates, workspaceMeta.activeTemplates);
    assert.deepEqual(savedWorkspace.activeProfile, profile);
  } finally {
    await savePrivateVault(previousVault);
    await saveWorkspace(previousWorkspace);
  }
});

test('Drag-and-Drop and Array Reordering logic correctly manipulates item positions', () => {
  const initial = ['edu-1', 'edu-2', 'edu-3', 'edu-4'];

  // Move item forward
  const movedForward = moveItem(initial, 0, 2);
  assert.deepEqual(movedForward, ['edu-2', 'edu-3', 'edu-1', 'edu-4']);

  // Move item backward
  const movedBackward = moveItem(movedForward, 2, 0);
  assert.deepEqual(movedBackward, initial);

  // Move item up (accessible button)
  const up = moveItemUp(initial, 2);
  assert.deepEqual(up, ['edu-1', 'edu-3', 'edu-2', 'edu-4']);

  // Move item down (accessible button)
  const down = moveItemDown(initial, 1);
  assert.deepEqual(down, ['edu-1', 'edu-3', 'edu-2', 'edu-4']);

  // Boundary checks
  assert.deepEqual(moveItemUp(initial, 0), initial, 'Moving first item up leaves array unchanged');
  assert.deepEqual(moveItemDown(initial, initial.length - 1), initial, 'Moving last item down leaves array unchanged');

  // Reorder sections in profile
  const sampleProfile = JSON.parse(JSON.stringify(fallbackData));
  const newOrder = ['projects', 'education', 'publications', 'research'];
  const updatedProfile = reorderSections(sampleProfile, newOrder);
  assert.deepEqual(updatedProfile.displayConfig.sectionOrder.slice(0, 4), newOrder);

  // Reorder specific collection items
  const origFirstId = sampleProfile.publications[0].id;
  const origSecondId = sampleProfile.publications[1].id;
  const reorderedPublications = reorderItems(sampleProfile, 'publications', 0, 1);
  assert.equal(reorderedPublications.publications[0].id, origSecondId);
  assert.equal(reorderedPublications.publications[1].id, origFirstId);
});

test('Badge Picker provides official presets and sanitizes item metadata and links', () => {
  assert.ok(BADGE_PRESETS.length >= 8, 'Badge picker must have at least 8 presets');

  const awardPreset = BADGE_PRESETS.find((p) => p.id === 'award');
  assert.ok(awardPreset, 'Award preset must exist');

  const pillHtml = renderBadgePill('Principal Investigator', '#16a34a');
  assert.ok(pillHtml.includes('Principal Investigator'));
  assert.ok(pillHtml.includes('#16a34a'));

  // Test metadata creation and sanitization
  const meta = createItemMetadata({
    badge: 'Award',
    badgeColor: '#dc2626',
    credentialId: 'MED-2024-99',
    verificationUrl: 'https://example.com/verify?id=99',
    summary: 'Best Academic Award',
    tags: ['Medicine', 'Genomics']
  });
  assert.equal(meta.badge, 'Award');
  assert.equal(meta.credentialId, 'MED-2024-99');

  // Malicious URL sanitization
  const dirty = {
    badge: '<script>alert(1)</script>',
    verificationUrl: 'javascript:alert("pwned")',
    credentialId: '<b>123</b>',
    tags: ['<b>bold</b>']
  };
  const sanitized = sanitizeItemMetadata(dirty);
  assert.equal(sanitized.verificationUrl, '#', 'javascript: URLs must be sanitized to #');
  assert.ok(!sanitized.badge.includes('<script>'), 'HTML in badge must be stripped');
});

test('Links Hub supports 16 platforms with independent Portfolio vs CV visibility', () => {
  assert.ok(LINK_PLATFORMS.length >= 16, 'Links Hub must support 16 official platforms');
  const keys = LINK_PLATFORMS.map((p) => p.key);
  assert.ok(keys.includes('scholar'));
  assert.ok(keys.includes('orcid'));
  assert.ok(keys.includes('researchgate'));
  assert.ok(keys.includes('github'));
  assert.ok(keys.includes('linkedin'));

  const rawLinks = {
    scholar: 'https://scholar.google.com/citations?user=xyz',
    github: 'https://github.com/myname',
    custom: [
      { label: 'Lab Website', url: 'https://mylab.org' }
    ]
  };

  const normalized = normalizeLinks(rawLinks);
  assert.equal(normalized.scholar, 'https://scholar.google.com/citations?user=xyz');
  assert.equal(normalized.custom.length, 1);
  assert.equal(normalized.custom[0].label, 'Lab Website');

  const editorHtml = renderLinksEditorHtml(normalized);
  assert.ok(editorHtml.includes('link-scholar'));
  assert.ok(editorHtml.includes('Lab Website'));
  assert.ok(editorHtml.includes('data-vis-target="portfolio"'));
  assert.ok(editorHtml.includes('data-vis-target="cv"'));
});

test('DOI and ORCID fetcher correctly validates and parses academic identifiers', async () => {
  // DOI validation & normalization
  assert.equal(normalizeDoi('https://doi.org/10.1016/j.vetmic.2023.109823'), '10.1016/j.vetmic.2023.109823');
  assert.equal(normalizeDoi('doi:10.1016/j.vetmic.2023.109823'), '10.1016/j.vetmic.2023.109823');
  assert.equal(normalizeDoi('10.1016/j.vetmic.2023.109823'), '10.1016/j.vetmic.2023.109823');
  assert.ok(isValidDoi('10.1016/j.vetmic.2023.109823'));
  assert.ok(!isValidDoi('not-a-doi'));

  // ORCID validation & normalization
  assert.equal(normalizeOrcid('https://orcid.org/0009-0002-6003-8201'), '0009-0002-6003-8201');
  assert.equal(normalizeOrcid('0009-0002-6003-8201'), '0009-0002-6003-8201');
  assert.ok(isValidOrcid('0009-0002-6003-8201'));
  assert.ok(!isValidOrcid('invalid-orcid-1234'));

  const doi = '10.1016/j.vetmic.2023.109823';
  const orcid = '0009-0002-6003-8201';
  const apiResponses = new Map([
    [`https://api.crossref.org/works/${encodeURIComponent(doi)}`, {
      message: {
        title: ['Test DOI publication'],
        author: [{ given: 'Ada', family: 'Lovelace' }],
        'published-print': { 'date-parts': [[2024]] },
        'container-title': ['Test Journal'],
        URL: `https://doi.org/${doi}`
      }
    }],
    [`https://api.openalex.org/works?filter=author.orcid:${orcid}&per-page=25&sort=publication_year:desc`, {
      results: [{
        id: 'https://openalex.org/W123',
        display_name: 'Test ORCID publication',
        publication_year: 2024,
        authorships: [{ author: { display_name: 'Grace Hopper' } }],
        primary_location: { source: { display_name: 'Test Journal' } },
        doi: 'https://doi.org/10.1234/test-publication',
        cited_by_count: 4,
        type: 'journal-article'
      }]
    }]
  ]);
  const fetchFixture = async (url) => {
    assert.ok(apiResponses.has(url), `Unexpected API request: ${url}`);
    return { ok: true, json: async () => apiResponses.get(url) };
  };

  const pub = await fetchPublicationByDoi(doi, { fetch: fetchFixture });
  assert.ok(pub);
  assert.equal(pub.title, 'Test DOI publication');
  assert.equal(pub.authors, 'Ada Lovelace');
  assert.equal(pub.doi, doi);

  // Citation formatting
  const apaCitation = formatCitation(pub, 'apa');
  assert.ok(typeof apaCitation === 'string');
  assert.ok(apaCitation.includes(pub.title));

  const vancouverCitation = formatCitation(pub, 'vancouver');
  assert.ok(typeof vancouverCitation === 'string');
  assert.ok(vancouverCitation.includes(pub.title));

  const works = await fetchWorksByOrcid(orcid, { fetch: fetchFixture });
  assert.ok(Array.isArray(works));
  assert.equal(works.length, 1);
  assert.equal(works[0].title, 'Test ORCID publication');
  assert.equal(works[0].authors, 'Grace Hopper');

  const emptyWorks = await fetchWorksByOrcid(orcid, {
    fallbackMock: true,
    fetch: async () => ({ ok: true, json: async () => ({ results: [] }) })
  });
  assert.deepEqual(emptyWorks, []);
});

test('Location Map Picker and Contact modes update profile structure cleanly', () => {
  assert.ok(LOCATION_PRESETS.length >= 4);

  const sampleProfile = JSON.parse(JSON.stringify(fallbackData));
  const updatedLoc = updateProfileLocation(sampleProfile, {
    city: 'Copenhagen',
    country: 'Denmark',
    lat: 55.6761,
    lon: 12.5683,
    zoom: 13
  });
  assert.equal(updatedLoc.identity.location.city, 'Copenhagen');
  assert.equal(updatedLoc.identity.location.lat, 55.6761);

  // Update contact configuration
  const updatedContact = updateProfileContactConfig(sampleProfile, {
    mode: 'form',
    formEndpoint: 'https://api.web3forms.com/submit',
    formAccessKey: 'test-key-123',
    subject: 'Collaboration Inquiry',
    allowDirectEmail: true
  });
  assert.equal(updatedContact.displayConfig.contactConfig.mode, 'form');
  assert.equal(updatedContact.displayConfig.contactConfig.formAccessKey, 'test-key-123');
});

test('Live Preview Controller renders Portfolio and CV across responsive viewports', () => {
  assert.equal(VIEWPORT_PRESETS.laptop.width, '1440px');
  assert.equal(VIEWPORT_PRESETS.tablet.width, '980px');
  assert.equal(VIEWPORT_PRESETS.mobile.width, '390px');
  assert.equal(VIEWPORT_PRESETS.a4.width, '794px');

  const sampleProfile = JSON.parse(JSON.stringify(fallbackData));
  sampleProfile.displayConfig.cardGridColumns = '3x';
  sampleProfile.displayConfig.gradientBorders = 'hero';
  sampleProfile.displayConfig.seeAllLimit = {
    publications: 2,
    projects: 3,
    education: 4
  };

  const preview = new LivePreviewController({
    profile: sampleProfile,
    mode: 'portfolio',
    templateId: 'acad-flagship',
    wrapper: {
      attributes: {},
      style: {},
      setAttribute(name, value) {
        this.attributes[name] = value;
      }
    }
  });

  const portfolioHtml = preview.generateHtml();
  assert.ok(portfolioHtml.includes('<!DOCTYPE html>'));
  assert.ok(portfolioHtml.includes('repeat(3, 1fr)') || portfolioHtml.includes('grid-template-columns'));
  assert.ok(portfolioHtml.includes('.about-hero-card') || portfolioHtml.includes('about-hero'));
  assert.ok(portfolioHtml.includes('layout-container') || portfolioHtml.includes('split-layout-wrapper'));
  assert.match(
    portfolioHtml,
    /@media \(max-width: 980px\)[\s\S]*?\.split-layout-wrapper \{\s*display: flex;\s*flex-direction: column;\s*align-items: stretch;/
  );

  // Switch to CV mode
  preview.setMode('cv');
  const cvHtml = preview.generateHtml();
  assert.ok(cvHtml.includes('<!DOCTYPE html>'));
  assert.ok(cvHtml.includes('cv-sheet-container') || cvHtml.includes('cv-entry'));

  // Viewport switching
  preview.setViewport('mobile');
  assert.equal(preview.viewport, 'mobile');
  assert.equal(preview.wrapper.style.width, 'min(390px, 100%)');
  assert.equal(preview.wrapper.style.maxWidth, '100%');
  preview.setViewport('a4');
  assert.equal(preview.viewport, 'a4');
  assert.equal(preview.wrapper.style.width, 'min(794px, 100%)');
});

test('Web Companion index.html includes Visual Editor UI components and responsive toggle bar', () => {
  const indexPath = path.join(ROOT_DIR, 'apps', 'web', 'index.html');
  const indexHtml = fs.readFileSync(indexPath, 'utf8');

  assert.ok(indexHtml.includes('id="tab-mode-editor"'), 'Visual Editor tab button must exist');
  assert.ok(indexHtml.includes('id="editor-workspace"'), 'Split-Screen Editor Workspace container must exist');
  assert.ok(indexHtml.includes('id="visual-editor-container"'), 'Visual Editor sidebar container must exist');
  assert.ok(indexHtml.includes('id="editor-preview-stage"'), 'Live Preview stage must exist');
  assert.ok(indexHtml.includes('id="btn-toggle-editor-form"'), 'Responsive mobile toggle form button must exist');
  assert.ok(indexHtml.includes('id="btn-toggle-editor-preview"'), 'Responsive mobile toggle preview button must exist');
  assert.ok(indexHtml.includes('data-viewport="a4"'), 'A4 Viewport switch button must exist');
  assert.equal((indexHtml.match(/class="canvas-viewport-pills"/g) || []).length, 3, 'Main, editor, and Vibe previews have device controls');
  assert.equal((indexHtml.match(/data-viewport="mobile"/g) || []).length, 3, 'Phone preview is available in every live preview mode');
  assert.equal((indexHtml.match(/data-viewport="tablet"/g) || []).length, 3, 'Tablet preview is available in every live preview mode');
  assert.ok(indexHtml.includes('id="btn-editor-popout"'), 'Pop-out Full-Tab Preview button must exist');
});

test('Extension sidepanel.html includes Visual Editor container and Pop-out Preview button', () => {
  const spPath = path.join(ROOT_DIR, 'apps', 'extension', 'sidepanel.html');
  const spHtml = fs.readFileSync(spPath, 'utf8');

  assert.ok(spHtml.includes('id="sp-visual-editor-container"'), 'Extension sidepanel visual editor container must exist');
  assert.ok(spHtml.includes('id="btn-sp-popout-preview"'), 'Extension popout preview button must exist');
});
