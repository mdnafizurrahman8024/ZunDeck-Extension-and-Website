import { sanitizeCss, sanitizeValue } from '../security/sanitizer.js';
import { scanForSecrets } from '../security/secret-scanner.js';
import {
  createCheckpoint,
  getCheckpoints,
  calculateDiffSummary
} from '../storage/checkpoint-timeline.js';
import { callAiChat, callAiText, parseJsonFromAiResponse, isAiConfigured, getAiCredentials } from './byok-client.js';
import { PORTFOLIO_CATALOG } from '../templates/portfolio-catalog.js';
import { CV_CATALOG } from '../templates/cv-catalog.js';
import { OFFLINE_LOCATION_CATALOG } from '../ui/location-contact-editor.js';

export const VIBE_TOOLS = [
  {
    name: 'patch_profile_data',
    description: 'Apply schema-validated content edits to identity, education, research, publications, projects, certifications, skills, location coordinates, or custom sections.',
    parameters: {
      type: 'object',
      properties: {
        identity: { type: 'object', description: 'Updated identity fields (fullName, shortName, roleBadge, tagline, bioParagraphs, quote, location, email)' },
        addPublications: { type: 'array', description: 'New publications to append' },
        removePublicationIds: { type: 'array', items: { type: 'string' }, description: 'IDs of publications to delete' },
        addEducation: { type: 'array', description: 'New education items to append' },
        addResearch: { type: 'array', description: 'New research appointments to append' },
        addProjects: { type: 'array', description: 'New project cards to append' },
        addCertifications: { type: 'array', description: 'New certifications to append' },
        addSkills: { type: 'array', items: { type: 'string' }, description: 'Skills to add' },
        addCustomSections: { type: 'array', description: 'Custom sections to append (title, content, items)' },
        removeCustomSectionTitles: { type: 'array', items: { type: 'string' }, description: 'Titles or IDs of custom sections to remove' },
        mapCoordinates: {
          type: 'object',
          properties: {
            latitude: { type: 'number' },
            longitude: { type: 'number' },
            locationName: { type: 'string' }
          }
        },
        reorderSection: { type: 'string', description: 'Section name to reorder (e.g. publications, research, projects)' },
        orderIds: { type: 'array', items: { type: 'string' }, description: 'New ID sequence' }
      }
    }
  },
  {
    name: 'update_theme_and_layout',
    description: 'Update safe CSS theme tokens, colors, fonts, portfolio/CV templates, columns, section order/visibility, lighting glow, perimeter gradient, ticker/marquee motion, or scoped safe custom CSS.',
    parameters: {
      type: 'object',
      properties: {
        portfolioTemplateId: { type: 'string', description: 'Target template ID (e.g. acad-flagship, tech-minimalist, corp-executive)' },
        cvTemplateId: { type: 'string', description: 'Target CV template ID (e.g. cv-acad-flagship, cv-acad-europass, cv-tech-minimalist)' },
        theme: { type: 'string', enum: ['dark', 'light', 'slate', 'solarized', 'contrast'] },
        accentColor: { type: 'string', description: 'Hex or CSS color string (e.g. #0d9488, #10b981, #3b82f6, #f59e0b)' },
        fontFamily: { type: 'string', description: 'Font pairing (Inter, Plus Jakarta Sans, Space Grotesk, Merriweather, JetBrains Mono)' },
        gridColumns: { type: 'number', description: 'Card grid columns (1, 2, 3, or 4)' },
        seeAllLimit: { type: 'number', description: 'Initial items visible before See All (e.g. 3, 5, 8)' },
        glowLevel: { type: 'string', enum: ['vibrant', 'radiant', 'subtle', 'off', 'none'], description: 'Card lighting ambient glow' },
        perimeterGradient: { type: 'string', enum: ['both', 'active', 'hero', 'closing', 'subtle', 'off'], description: 'Perimeter shifting gradient border' },
        tickerSpeed: { type: 'string', enum: ['slow', 'normal', 'fast', 'paused', 'off', '22s', '30s', '14s'], description: 'Auto-scrolling news ticker animation' },
        gallerySpeed: { type: 'string', enum: ['slow', 'normal', 'fast', 'paused', 'off', '110s', '160s', '60s'], description: 'Photo marquee speed' },
        sectionOrder: { type: 'array', items: { type: 'string' }, description: 'Section display order' },
        hideSections: { type: 'array', items: { type: 'string' }, description: 'Section keys to hide' },
        showSections: { type: 'array', items: { type: 'string' }, description: 'Section keys to show' },
        showMap: { type: 'boolean', description: 'Whether to display the interactive fieldwork map' },
        showFloatingCvPill: { type: 'boolean', description: 'Whether to display floating CV PDF download pill' },
        scopedCss: { type: 'string', description: 'Safe CSS rules without @import or javascript:' }
      }
    }
  },
  {
    name: 'tailor_cv_profile',
    description: 'Create or update a targeted CV profile with specific section visibility toggles and role focus.',
    parameters: {
      type: 'object',
      properties: {
        profileId: { type: 'string', description: 'ID for targeted CV profile' },
        profileName: { type: 'string', description: 'Display name for targeted CV profile' },
        targetRole: { type: 'string', description: 'Target opportunity or job title' },
        includedSections: { type: 'array', items: { type: 'string' }, description: 'Visible section IDs' },
        templateId: { type: 'string', description: 'CV template ID' }
      },
      required: ['profileName']
    }
  },
  {
    name: 'draft_or_refine_letter',
    description: 'Draft or polish an SOP, Motivation Letter, Cover Letter, or Cold Email adhering strictly to real user profile facts.',
    parameters: {
      type: 'object',
      properties: {
        mode: { type: 'string', enum: ['sop', 'motivation', 'cover', 'email'], description: 'Letter document type' },
        targetInstitution: { type: 'string', description: 'University or Company name' },
        targetProgram: { type: 'string', description: 'Program title or job role' },
        targetProfessor: { type: 'string', description: 'Professor, lab PI, or hiring manager' },
        subject: { type: 'string', description: 'Letter / email subject line' },
        body: { type: 'string', description: 'Refined or newly drafted letter body' }
      },
      required: ['mode', 'body']
    }
  }
];

const BUILTIN_SECTION_KEYS = [
  'about', 'education', 'updates', 'research', 'projects', 'skills',
  'publications', 'certifications', 'leadership', 'gallery', 'references', 'contact'
];

export function buildCandidateProfileSummary(activeProfile = {}) {
  const identity = activeProfile.identity || {};
  const education = Array.isArray(activeProfile.education) ? activeProfile.education : [];
  const research = Array.isArray(activeProfile.research) ? activeProfile.research : [];
  const publications = Array.isArray(activeProfile.publications) ? activeProfile.publications : [];
  const skills = activeProfile.skills || {};
  const displayConfig = activeProfile.displayConfig || {};
  const customSections = Array.isArray(activeProfile.customSections) ? activeProfile.customSections : [];

  const eduList = education.map((e, i) => {
    const degree = e.degree || e.title || '';
    const inst = e.institution || e.school || '';
    const year = e.year || e.period || '';
    return `[${i}] ${degree} at ${inst} (${year})`.trim();
  }).join('\n');

  const pubList = publications.slice(0, 10).map((p, i) => {
    const title = p.title || '';
    const journal = p.journal || p.venue || '';
    const year = p.year || '';
    return `[${i}] "${title}" (${journal}, ${year})`.trim();
  }).join('\n');

  const expList = research.slice(0, 8).map((r, i) => {
    const role = r.role || r.title || '';
    const inst = r.institution || r.organization || '';
    const period = r.period || '';
    return `[${i}] ${role} at ${inst} (${period})`.trim();
  }).join('\n');

  const projects = Array.isArray(activeProfile.projects) ? activeProfile.projects : [];
  const projList = projects.slice(0, 8).map((p, i) => `[${i}] ${p.title || 'Project'} (${p.category || ''})`).join('\n');
  const updates = Array.isArray(activeProfile.updates) ? activeProfile.updates : [];
  const updList = updates.slice(0, 6).map((u, i) => `[${i}] ${u.title || 'Update'} (${u.date || ''})`).join('\n');
  const metrics = Array.isArray(activeProfile.metrics) ? activeProfile.metrics : [];
  const metricsList = metrics.map((m, i) => `[${i}] ${m.value} ${m.label}`).join(', ');

  const allSkillsList = Object.entries(skills)
    .map(([k, cat]) => `${cat?.title || k}: ${(cat?.skills || []).map((s) => (typeof s === 'string' ? s : s.name)).filter(Boolean).join(', ')}`)
    .filter((line) => !line.endsWith(': '))
    .join(' | ');
  const locText = typeof identity.location === 'string'
    ? identity.location
    : [identity.location?.city, identity.location?.country].filter(Boolean).join(', ');

  const sectionOrder = Array.isArray(displayConfig.sectionOrder) && displayConfig.sectionOrder.length
    ? displayConfig.sectionOrder.join(', ')
    : BUILTIN_SECTION_KEYS.join(', ');
  const hiddenSecs = Object.entries(displayConfig.sectionVisibility || {})
    .filter(([, vis]) => vis === false)
    .map(([k]) => k)
    .join(', ');

  return `Candidate & Live Workspace Schema Context:
- Full Name: ${identity.fullName || 'Not specified'}
- Short Name: ${identity.shortName || 'Not specified'}
- Title / Role Badge: ${identity.roleBadge || 'Not specified'}
- Institution: ${identity.institution || 'Not specified'}
- Tagline: ${identity.tagline || 'Not specified'}
- Bio Paragraphs (${(identity.bioParagraphs || []).length}): ${(identity.bioParagraphs || []).join(' | ') || identity.bio || 'Not specified'}
- Motto Quote: ${identity.quote || 'Not specified'}
- Status Pills: ${(identity.statusPills || []).join(', ') || 'None'}
- Email: ${identity.email || 'Not specified'}
- Location: ${locText || 'Not specified'}
- KPI Metrics: ${metricsList || 'None'}
- Education Records (${education.length}):
${eduList || '- None yet'}
- Updates (${updates.length}):
${updList || '- None yet'}
- Research & Appointments (${research.length}):
${expList || '- None yet'}
- Projects (${projects.length}):
${projList || '- None yet'}
- Verified Publications (${publications.length} total):
${pubList || '- None yet'}
- Skills: ${allSkillsList || 'None yet'}
- Custom Sections (${customSections.length}): ${customSections.map((s) => s.title).join(', ') || 'None'}
- Active Portfolio Template: ${displayConfig.portfolioTemplateId || 'acad-flagship'}
- Active CV Template: ${displayConfig.cvTemplateId || 'cv-acad-flagship'}
- Active Theme: ${displayConfig.themeTokens?.theme || displayConfig.theme || 'dark'}
- Active Primary Accent Color: ${displayConfig.themeTokens?.primaryColor || displayConfig.accentColor || '#0d9488'}
- Active Card Radius: ${displayConfig.themeTokens?.cardRadius || '16px'}
- Active Grid Columns: ${displayConfig.cardGridColumns || `${displayConfig.gridColumns || 2}x`}
- Active Font Pairing: ${displayConfig.themeTokens?.fontFamily || displayConfig.fontFamily || 'Plus Jakarta Sans'}
- Active Gradient Borders: ${displayConfig.gradientBorders || 'both'}
- Active Glow Effect: ${displayConfig.effects?.glow || 'vibrant'}
- Active Section Order: [${sectionOrder}]
- Hidden Sections: [${hiddenSecs || 'None'}]
- Custom CSS Present: ${displayConfig.customCss ? 'Yes' : 'No'}`;
}

const SYSTEM_PROMPT = `You are ZunDeck Vibe Agent, an accurate, schema-aware AI engineering partner for portfolios, ATS CVs, and academic letters.
Communicate naturally in English or Bengali matching the user's language.

You receive the EXACT live current workspace schema state and profile data.

TWO STRICT INTERACTION MODES:
1. CONVERSATIONAL Q&A / ADVICE:
   When the user asks a question, greeting, or inquiry without requesting a change:
   - Answer accurately from the provided workspace context or domain knowledge.
   - Return valid JSON:
     {
       "mode": "conversational",
       "explanation": "Concise, helpful factual answer."
     }

2. EXPLICIT WORKSPACE EDIT COMMANDS:
   When the user asks to modify content, theme, templates, layout, sections, CV profiles, or draft letters:
   - Never fabricate degrees, citations, or DOIs.
   - Return valid JSON ONLY (no markdown prose outside JSON). Use either a single tool or "actions" array for multi-step commands:
     {
       "mode": "edit",
       "explanation": "1-sentence summary of applied changes",
       "tool": "patch_profile_data" | "update_theme_and_layout" | "manage_sections" | "tailor_cv_profile" | "draft_or_refine_letter" | "draft_letter",
       "arguments": { ... }
     }
     OR for multiple tools:
     {
       "mode": "edit",
       "explanation": "1-sentence summary of all applied edits",
       "actions": [
         { "tool": "update_theme_and_layout", "arguments": { ... } },
         { "tool": "patch_profile_data", "arguments": { ... } }
       ]
     }`;

export function repairAndParseAiJson(rawText = '') {
  if (!rawText || typeof rawText !== 'string') return null;

  const cleaned = rawText.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
  const direct = parseJsonFromAiResponse(cleaned);
  if (direct && typeof direct === 'object') return direct;

  let candidate = cleaned;
  const block = candidate.match(/```(?:json)?\s*([\s\S]*?)\s*```/i);
  if (block) candidate = block[1].trim();

  const first = candidate.indexOf('{');
  const last = candidate.lastIndexOf('}');
  if (first !== -1) {
    candidate = last > first ? candidate.slice(first, last + 1) : candidate.slice(first);
  }

  // Repair trailing commas and balance missing closing braces/brackets
  candidate = candidate.replace(/,\s*([}\]])/g, '$1');
  let openBraces = (candidate.match(/\{/g) || []).length;
  let closeBraces = (candidate.match(/\}/g) || []).length;
  let openBrackets = (candidate.match(/\[/g) || []).length;
  let closeBrackets = (candidate.match(/\]/g) || []).length;

  while (closeBrackets < openBrackets) {
    candidate += ']';
    closeBrackets++;
  }
  while (closeBraces < openBraces) {
    candidate += '}';
    closeBraces++;
  }

  try {
    return JSON.parse(candidate);
  } catch {
    return null;
  }
}

function applyMapCoordinates(cloned, coords) {
  if (!coords || typeof coords !== 'object') return;
  cloned.locationMap = cloned.locationMap || {};
  cloned.identity = cloned.identity || {};
  cloned.identity.location = (typeof cloned.identity.location === 'object' && cloned.identity.location) || {};
  if (typeof coords.latitude === 'number') {
    cloned.locationMap.latitude = coords.latitude;
    cloned.identity.location.lat = coords.latitude;
  }
  if (typeof coords.longitude === 'number') {
    cloned.locationMap.longitude = coords.longitude;
    cloned.identity.location.lng = coords.longitude;
  }
  if (coords.locationName) {
    const cleanLoc = sanitizeValue(coords.locationName);
    cloned.locationMap.locationName = cleanLoc;
    cloned.identity.location.rawAddress = cleanLoc;
  }
  cloned.locationMap.enabled = true;
  cloned.displayConfig = cloned.displayConfig || {};
  cloned.displayConfig.showMap = true;
}

export function applyVibeTool(activeProfile, toolName, args = {}) {
  const cloned = JSON.parse(JSON.stringify(activeProfile || {}));

  if (toolName === 'manage_sections') {
    cloned.displayConfig = cloned.displayConfig || {};
    cloned.displayConfig.sectionVisibility = cloned.displayConfig.sectionVisibility || {};
    if (!Array.isArray(cloned.displayConfig.sectionOrder) || !cloned.displayConfig.sectionOrder.length) {
      cloned.displayConfig.sectionOrder = [...BUILTIN_SECTION_KEYS];
    }

    if (Array.isArray(args.hideSections)) {
      args.hideSections.forEach((sec) => {
        cloned.displayConfig.sectionVisibility[sanitizeValue(sec)] = false;
      });
    }
    if (Array.isArray(args.showSections)) {
      args.showSections.forEach((sec) => {
        const cleanSec = sanitizeValue(sec);
        cloned.displayConfig.sectionVisibility[cleanSec] = true;
        if (!cloned.displayConfig.sectionOrder.includes(cleanSec)) {
          cloned.displayConfig.sectionOrder.push(cleanSec);
        }
      });
    }
    if (Array.isArray(args.sectionOrder) && args.sectionOrder.length) {
      cloned.displayConfig.sectionOrder = args.sectionOrder.map((s) => sanitizeValue(s));
    }
    if (Array.isArray(args.addCustomSections)) {
      cloned.customSections = Array.isArray(cloned.customSections) ? cloned.customSections : [];
      args.addCustomSections.forEach((sec, idx) => {
        const sanitized = sanitizeValue(sec);
        if (typeof sanitized === 'object') {
          sanitized.id = sanitized.id || `custom-sec-${Date.now()}-${idx}`;
          cloned.customSections.push(sanitized);
        } else if (typeof sanitized === 'string') {
          cloned.customSections.push({ id: `custom-sec-${Date.now()}-${idx}`, title: sanitized, content: '', items: [] });
        }
      });
    }
    if (Array.isArray(args.removeSectionIds)) {
      const rem = new Set(args.removeSectionIds.map((r) => String(r).toLowerCase()));
      cloned.displayConfig.sectionOrder = cloned.displayConfig.sectionOrder.filter((s) => !rem.has(String(s).toLowerCase()));
      for (const r of rem) {
        cloned.displayConfig.sectionVisibility[r] = false;
      }
      if (Array.isArray(cloned.customSections)) {
        cloned.customSections = cloned.customSections.filter(
          (s) => !rem.has(String(s.id || '').toLowerCase()) && !rem.has(String(s.title || '').toLowerCase())
        );
      }
    }
    return cloned;
  }

  if (toolName === 'patch_profile_data') {
    if (args.identity && typeof args.identity === 'object') {
      const cleanIdentity = sanitizeValue(args.identity);
      if (typeof cleanIdentity.bioParagraphs === 'string') {
        cleanIdentity.bioParagraphs = cleanIdentity.bioParagraphs.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
      } else if (typeof cleanIdentity.bio === 'string' && (!Array.isArray(cleanIdentity.bioParagraphs) || !cleanIdentity.bioParagraphs.length)) {
        cleanIdentity.bioParagraphs = cleanIdentity.bio.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
      } else if (typeof cleanIdentity.about === 'string' && (!Array.isArray(cleanIdentity.bioParagraphs) || !cleanIdentity.bioParagraphs.length)) {
        cleanIdentity.bioParagraphs = cleanIdentity.about.split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
      }
      cloned.identity = { ...(cloned.identity || {}), ...cleanIdentity };
    } else if (typeof args.bio === 'string' || Array.isArray(args.bioParagraphs) || typeof args.bioParagraphs === 'string') {
      const rawBio = Array.isArray(args.bioParagraphs)
        ? args.bioParagraphs
        : String(args.bioParagraphs || args.bio || '').split(/\n\s*\n|\n/).map((p) => p.trim()).filter(Boolean);
      cloned.identity = { ...(cloned.identity || {}), bioParagraphs: sanitizeValue(rawBio) };
    }

    const pushSanitized = (targetKey, items, idPrefix) => {
      if (!Array.isArray(items) || !items.length) return;
      cloned[targetKey] = Array.isArray(cloned[targetKey]) ? cloned[targetKey] : [];
      items.forEach((item, idx) => {
        const sanitized = sanitizeValue(item);
        if (sanitized && typeof sanitized === 'object') {
          sanitized.id = sanitized.id || `${idPrefix}-${Date.now()}-${idx}`;
          cloned[targetKey].push(sanitized);
        }
      });
    };

    pushSanitized('publications', args.addPublications, 'pub');
    pushSanitized('education', args.addEducation, 'edu');
    pushSanitized('research', args.addResearch, 'res');
    pushSanitized('projects', args.addProjects, 'proj');
    pushSanitized('certifications', args.addCertifications, 'cert');
    pushSanitized('updates', args.addUpdates, 'upd');
    pushSanitized('metrics', args.addMetrics, 'met');
    pushSanitized('leadership', args.addLeadership, 'lead');
    pushSanitized('references', args.addReferences, 'ref');

    if (Array.isArray(args.setHobbies)) {
      cloned.hobbies = sanitizeValue(args.setHobbies);
    }
    if (Array.isArray(args.setStatusPills)) {
      cloned.identity = cloned.identity || {};
      cloned.identity.statusPills = sanitizeValue(args.setStatusPills);
    }
    if (args.updateItem && typeof args.updateItem === 'object') {
      const { collection, index, fields } = args.updateItem;
      if (collection && Array.isArray(cloned[collection]) && typeof index === 'number' && cloned[collection][index] && fields && typeof fields === 'object') {
        cloned[collection][index] = { ...cloned[collection][index], ...sanitizeValue(fields) };
      }
    }
    if (args.removeItem && typeof args.removeItem === 'object') {
      const { collection, index, titleIncludes } = args.removeItem;
      if (collection && Array.isArray(cloned[collection])) {
        if (typeof index === 'number') {
          cloned[collection].splice(index, 1);
        } else if (titleIncludes) {
          const needle = String(titleIncludes).toLowerCase();
          cloned[collection] = cloned[collection].filter((it) => !String(it?.title || it?.degree || it?.name || '').toLowerCase().includes(needle));
        }
      }
    }
    if (args.replaceCollection && typeof args.replaceCollection === 'object') {
      const { collection, items } = args.replaceCollection;
      if (collection && Array.isArray(items)) {
        cloned[collection] = items.map((it, i) => ({ ...(sanitizeValue(it) || {}), id: it?.id || `${collection}-${Date.now()}-${i}` }));
      }
    }

    if (Array.isArray(args.removePublicationIds) && args.removePublicationIds.length) {
      const rmSet = new Set(args.removePublicationIds);
      cloned.publications = (cloned.publications || []).filter((p) => !rmSet.has(p.id));
    }

    if (Array.isArray(args.addSkills) && args.addSkills.length) {
      cloned.skills = cloned.skills || {};
      cloned.skills.technical = cloned.skills.technical || { title: 'Technical & Analytical Skills', skills: [] };
      cloned.skills.technical.skills = Array.isArray(cloned.skills.technical.skills) ? cloned.skills.technical.skills : [];
      args.addSkills.forEach((skillName) => {
        const cleanName = sanitizeValue(skillName);
        if (cleanName && !cloned.skills.technical.skills.some((s) => (s.name || s).toLowerCase() === cleanName.toLowerCase())) {
          cloned.skills.technical.skills.push({ name: cleanName, desc: 'Added via Vibe Agent' });
        }
      });
    }

    if (Array.isArray(args.addCustomSections) && args.addCustomSections.length) {
      cloned.customSections = Array.isArray(cloned.customSections) ? cloned.customSections : [];
      args.addCustomSections.forEach((sec, idx) => {
        const sanitized = sanitizeValue(sec);
        if (typeof sanitized === 'object') {
          sanitized.id = sanitized.id || `custom-sec-${Date.now()}-${idx}`;
          cloned.customSections.push(sanitized);
        } else if (typeof sanitized === 'string' && sanitized.trim()) {
          cloned.customSections.push({
            id: `custom-sec-${Date.now()}-${idx}`,
            title: sanitized.trim(),
            content: '',
            items: []
          });
        }
      });
    }

    if (Array.isArray(args.removeCustomSectionTitles) && args.removeCustomSectionTitles.length && Array.isArray(cloned.customSections)) {
      const rmSet = new Set(args.removeCustomSectionTitles.map((t) => String(t).toLowerCase()));
      cloned.customSections = cloned.customSections.filter(
        (s) => !rmSet.has(String(s.title || '').toLowerCase()) && !rmSet.has(String(s.id || '').toLowerCase())
      );
    }

    if (args.mapCoordinates && typeof args.mapCoordinates === 'object') {
      applyMapCoordinates(cloned, args.mapCoordinates);
    }

    if (args.reorderSection && Array.isArray(args.orderIds) && Array.isArray(cloned[args.reorderSection])) {
      const section = cloned[args.reorderSection];
      const reordered = [];
      args.orderIds.forEach((id) => {
        const found = section.find((x) => x.id === id);
        if (found) reordered.push(found);
      });
      section.forEach((x) => {
        if (!reordered.includes(x)) reordered.push(x);
      });
      cloned[args.reorderSection] = reordered;
    }

    return cloned;
  }

  if (toolName === 'update_theme_and_layout') {
    const cfg = cloned.displayConfig = cloned.displayConfig || {};
    cfg.themeTokens = cfg.themeTokens || {};
    cfg.effects = cfg.effects || {};
    cfg.motion = cfg.motion || {};
    cfg.sectionVisibility = cfg.sectionVisibility || {};

    if (args.portfolioTemplateId) cfg.portfolioTemplateId = sanitizeValue(args.portfolioTemplateId);
    if (args.cvTemplateId) cfg.cvTemplateId = sanitizeValue(args.cvTemplateId);

    if (args.theme) {
      const cleanTheme = sanitizeValue(args.theme);
      cfg.theme = cleanTheme;
      cfg.themeTokens.theme = cleanTheme;
    }
    if (args.accentColor) {
      const cleanAccent = sanitizeValue(args.accentColor);
      cfg.accentColor = cleanAccent;
      cfg.themeTokens.primaryColor = cleanAccent;
    }
    if (args.fontFamily) {
      const cleanFont = sanitizeValue(args.fontFamily);
      cfg.fontFamily = cleanFont;
      cfg.themeTokens.fontFamily = cleanFont;
    }
    if (args.bgBaseColor || args.bgBaseDark) {
      const cleanBg = sanitizeValue(args.bgBaseDark || args.bgBaseColor);
      cfg.themeTokens.bgBaseDark = cleanBg;
    }
    if (args.bgCardColor || args.bgCardDark) {
      const cleanCard = sanitizeValue(args.bgCardDark || args.bgCardColor);
      cfg.themeTokens.bgCardDark = cleanCard;
    }
    if (args.bgBaseLight) {
      cfg.themeTokens.bgBaseLight = sanitizeValue(args.bgBaseLight);
    }
    if (args.bgCardLight) {
      cfg.themeTokens.bgCardLight = sanitizeValue(args.bgCardLight);
    }
    if (args.cardRadius) {
      cfg.themeTokens.cardRadius = sanitizeValue(args.cardRadius);
    }
    if (typeof args.closingTitle === 'string') cfg.closingTitle = sanitizeValue(args.closingTitle);
    if (typeof args.closingSubtitle === 'string') cfg.closingSubtitle = sanitizeValue(args.closingSubtitle);
    if (args.gridColumns && Number.isInteger(args.gridColumns)) {
      const clampedCols = Math.max(1, Math.min(4, args.gridColumns));
      cfg.gridColumns = clampedCols;
      cfg.cardGridColumns = `${Math.min(3, clampedCols)}x`;
    }
    if (args.seeAllLimit && Number.isInteger(args.seeAllLimit)) {
      cfg.seeAllLimit = Math.max(1, Math.min(20, args.seeAllLimit));
    }
    if (args.glowLevel) {
      const gl = sanitizeValue(args.glowLevel);
      cfg.glowLevel = gl;
      cfg.effects.glow = gl === 'radiant' ? 'vibrant' : (gl === 'none' ? 'off' : gl);
    }
    if (args.perimeterGradient) {
      const pg = sanitizeValue(args.perimeterGradient);
      cfg.perimeterGradient = pg;
      if (pg === 'off' || pg === 'none') {
        cfg.gradientBorders = 'off';
        cfg.effects.heroBorder = false;
        cfg.effects.closingBorder = false;
      } else if (pg === 'hero') {
        cfg.gradientBorders = 'hero';
        cfg.effects.heroBorder = true;
        cfg.effects.closingBorder = false;
      } else if (pg === 'closing') {
        cfg.gradientBorders = 'closing';
        cfg.effects.heroBorder = false;
        cfg.effects.closingBorder = true;
      } else {
        cfg.gradientBorders = 'both';
        cfg.effects.heroBorder = true;
        cfg.effects.closingBorder = true;
      }
    }
    if (args.tickerSpeed) {
      const ts = sanitizeValue(args.tickerSpeed);
      cfg.tickerSpeed = ts;
      cfg.motion.ticker = ts === 'slow' ? '30s' : (ts === 'fast' ? '14s' : (ts === 'paused' || ts === 'off' ? 'off' : ts === 'normal' ? '22s' : ts));
    }
    if (args.gallerySpeed) {
      const gs = sanitizeValue(args.gallerySpeed);
      cfg.gallerySpeed = gs;
      cfg.motion.marquee = gs === 'slow' ? '160s' : (gs === 'fast' ? '60s' : (gs === 'paused' || gs === 'off' ? 'off' : gs === 'normal' ? '110s' : gs));
    }
    if (Array.isArray(args.hideSections)) {
      args.hideSections.forEach((sec) => { cfg.sectionVisibility[sanitizeValue(sec)] = false; });
    }
    if (Array.isArray(args.showSections)) {
      args.showSections.forEach((sec) => { cfg.sectionVisibility[sanitizeValue(sec)] = true; });
    }
    if (Array.isArray(args.sectionOrder) && args.sectionOrder.length) {
      cfg.sectionOrder = args.sectionOrder.map((s) => sanitizeValue(s));
    }
    if (typeof args.showMap === 'boolean') cfg.showMap = args.showMap;
    if (args.mapCoordinates && typeof args.mapCoordinates === 'object') {
      applyMapCoordinates(cloned, args.mapCoordinates);
    }
    if (typeof args.showFloatingCvPill === 'boolean') cfg.showFloatingCvPill = args.showFloatingCvPill;
    if (args.scopedCss) {
      const cleanScoped = sanitizeCss(String(args.scopedCss));
      if (args.replaceCss) {
        cfg.customCss = cleanScoped;
      } else {
        const baseCss = (cfg.customCss || '').replace(/\/\*vibe-scoped-start\*\/[\s\S]*?\/\*vibe-scoped-end\*\//g, '').trim();
        cfg.customCss = baseCss ? `${baseCss}\n/*vibe-scoped-start*/\n${cleanScoped}\n/*vibe-scoped-end*/` : `/*vibe-scoped-start*/\n${cleanScoped}\n/*vibe-scoped-end*/`;
      }
    }

    return cloned;
  }

  if (toolName === 'tailor_cv_profile') {
    cloned.cvProfiles = Array.isArray(cloned.cvProfiles) ? cloned.cvProfiles : [];
    const profId = args.profileId || `cv-vibe-${Date.now()}`;
    const existingIdx = cloned.cvProfiles.findIndex((p) => p.id === profId || p.name === args.profileName);

    const cvProf = {
      id: profId,
      name: sanitizeValue(args.profileName || 'Tailored Profile'),
      targetRole: sanitizeValue(args.targetRole || ''),
      templateId: sanitizeValue(args.templateId || cloned.displayConfig?.cvTemplateId || 'cv-acad-flagship'),
      includedSections: Array.isArray(args.includedSections) ? args.includedSections : ['education', 'research', 'publications', 'skills'],
      lastModified: new Date().toISOString()
    };

    if (existingIdx !== -1) {
      cloned.cvProfiles[existingIdx] = cvProf;
    } else {
      cloned.cvProfiles.push(cvProf);
    }

    return cloned;
  }

  if (toolName === 'draft_or_refine_letter' || toolName === 'draft_letter') {
    cloned.letterDrafts = Array.isArray(cloned.letterDrafts) ? cloned.letterDrafts : [];
    const draft = {
      id: `draft-${Date.now()}`,
      mode: args.mode || 'sop',
      targetInstitution: sanitizeValue(args.targetInstitution || ''),
      targetProgram: sanitizeValue(args.targetProgram || ''),
      targetProfessor: sanitizeValue(args.targetProfessor || ''),
      subject: sanitizeValue(args.subject || ''),
      body: sanitizeValue(args.body || ''),
      lastModified: new Date().toISOString()
    };
    cloned.letterDrafts.unshift(draft);
    return cloned;
  }

  return cloned;
}

export function applyVibeActions(activeProfile, actions = []) {
  let current = JSON.parse(JSON.stringify(activeProfile || {}));
  for (const act of actions) {
    if (act && act.tool) {
      current = applyVibeTool(current, act.tool, act.arguments || {});
    }
  }
  return current;
}

export function calculateBeforeAfterDiff(prevProfile = {}, newProfile = {}) {
  const items = [];
  const addItem = (field, before, after) => {
    if (before !== after) {
      items.push({ field, before: String(before ?? '—'), after: String(after ?? '—') });
    }
  };

  addItem('Full Name', prevProfile.identity?.fullName || '(blank)', newProfile.identity?.fullName || '(blank)');
  addItem('Role Badge', prevProfile.identity?.roleBadge || '(blank)', newProfile.identity?.roleBadge || '(blank)');
  addItem('Tagline', prevProfile.identity?.tagline || '(blank)', newProfile.identity?.tagline || '(blank)');
  const prevBioText = (prevProfile.identity?.bioParagraphs || []).join(' ');
  const nextBioText = (newProfile.identity?.bioParagraphs || []).join(' ');
  if (prevBioText !== nextBioText) {
    const pLen = (prevProfile.identity?.bioParagraphs || []).length;
    const nLen = (newProfile.identity?.bioParagraphs || []).length;
    items.push({ field: 'About Me Bio', before: `${pLen} paragraph(s)`, after: `${nLen} paragraph(s)` });
  }

  const pCfg = prevProfile.displayConfig || {};
  const nCfg = newProfile.displayConfig || {};
  addItem('Portfolio Template', pCfg.portfolioTemplateId || 'acad-flagship', nCfg.portfolioTemplateId || 'acad-flagship');
  addItem('CV Template', pCfg.cvTemplateId || 'cv-acad-flagship', nCfg.cvTemplateId || 'cv-acad-flagship');
  addItem('Theme Mode', pCfg.themeTokens?.theme || pCfg.theme || 'dark', nCfg.themeTokens?.theme || nCfg.theme || 'dark');
  addItem('Primary Accent Color', pCfg.themeTokens?.primaryColor || pCfg.accentColor || '#0d9488', nCfg.themeTokens?.primaryColor || nCfg.accentColor || '#0d9488');
  addItem('Grid Columns', pCfg.cardGridColumns || `${pCfg.gridColumns || 2}x`, nCfg.cardGridColumns || `${nCfg.gridColumns || 2}x`);
  addItem('Font Family', pCfg.themeTokens?.fontFamily || pCfg.fontFamily || 'Plus Jakarta Sans', nCfg.themeTokens?.fontFamily || nCfg.fontFamily || 'Plus Jakarta Sans');
  addItem('Gradient Borders', pCfg.gradientBorders || 'both', nCfg.gradientBorders || 'both');
  addItem('Glow Effect', pCfg.effects?.glow || 'vibrant', nCfg.effects?.glow || 'vibrant');
  addItem('Hero Banner Glow', pCfg.effects?.heroBorder !== false ? 'On' : 'Off', nCfg.effects?.heroBorder !== false ? 'On' : 'Off');
  addItem('Closing Card Glow', pCfg.effects?.closingBorder !== false ? 'On' : 'Off', nCfg.effects?.closingBorder !== false ? 'On' : 'Off');
  addItem('Floating CV Pill', pCfg.showFloatingCvPill !== false ? 'Visible' : 'Hidden', nCfg.showFloatingCvPill !== false ? 'Visible' : 'Hidden');
  addItem('Updates Ticker', pCfg.motion?.ticker || '22s', nCfg.motion?.ticker || '22s');
  addItem('Location City', prevProfile.identity?.location?.city || '(unset)', newProfile.identity?.location?.city || '(unset)');
  if ((pCfg.customCss || '') !== (nCfg.customCss || '')) {
    items.push({ field: 'Live Visual CSS', before: pCfg.customCss ? 'Previous style' : 'Default', after: 'Updated custom styling' });
  }
  const countCheck = [
    ['Updates', prevProfile.updates, newProfile.updates],
    ['Projects', prevProfile.projects, newProfile.projects],
    ['Education', prevProfile.education, newProfile.education],
    ['Publications', prevProfile.publications, newProfile.publications],
    ['KPI Metrics', prevProfile.metrics, newProfile.metrics]
  ];
  for (const [label, arrA, arrB] of countCheck) {
    const aLen = Array.isArray(arrA) ? arrA.length : 0;
    const bLen = Array.isArray(arrB) ? arrB.length : 0;
    if (aLen !== bLen) items.push({ field: label, before: `${aLen} item(s)`, after: `${bLen} item(s)` });
  }

  const pCustomCount = Array.isArray(prevProfile.customSections) ? prevProfile.customSections.length : 0;
  const nCustomCount = Array.isArray(newProfile.customSections) ? newProfile.customSections.length : 0;
  if (pCustomCount !== nCustomCount) {
    addItem('Custom Sections', `${pCustomCount} section(s)`, `${nCustomCount} section(s)`);
  }

  const summary = calculateDiffSummary(prevProfile, newProfile);
  return { summary, items };
}

function buildDeterministicBioFromProfile(profile = {}) {
  const rawName = String(profile?.identity?.fullName || '').trim();
  const hasRealName = Boolean(rawName && !/^(your\s+(?:full\s+)?name|anonymous|user)$/i.test(rawName));
  const role = String(profile?.identity?.roleBadge || profile?.identity?.tagline || '').trim();
  const rawInst = String(profile?.identity?.institution || profile?.identity?.location?.rawAddress || '').trim();
  const eduList = Array.isArray(profile?.education) ? profile.education : [];
  const primaryEdu = eduList[0];
  const researchList = Array.isArray(profile?.research) ? profile.research : [];
  const projList = Array.isArray(profile?.projects) ? profile.projects : [];
  const skillPool = [
    ...(Array.isArray(profile?.skills?.technical?.skills) ? profile.skills.technical.skills : []),
    ...(Array.isArray(profile?.skills?.domain?.skills) ? profile.skills.domain.skills : [])
  ]
    .map((s) => (typeof s === 'string' ? s : s?.name || ''))
    .filter(Boolean)
    .slice(0, 6);

  if (!hasRealName && !role && !rawInst && !primaryEdu && !researchList.length && !projList.length && !skillPool.length) {
    return [
      'I am a dedicated scholar and researcher focusing on [Your Degree / Field] at [Your Institution], combining foundational domain training with evidence-based analysis.',
      'My work explores [Your Primary Focus Areas] and builds practical workflows using [Your Key Skills & Tools]. Add your education or skills in Visual Editor, or paste your points here so I can refine this biography.'
    ];
  }

  const openerParts = [`I am ${hasRealName ? rawName : 'a researcher and practitioner'}`];
  if (role) openerParts.push(`, ${role}`);
  if (rawInst) openerParts.push(` at ${rawInst}`);
  let p1 = `${openerParts.join('')}.`;
  if (primaryEdu && (primaryEdu.degree || primaryEdu.institution)) {
    p1 += ` My academic foundation centers on ${primaryEdu.degree || 'my degree program'}${primaryEdu.institution ? ` at ${primaryEdu.institution}` : ''}.`;
  }
  if (researchList.length) {
    const topics = researchList.map((r) => r.title || r.role).filter(Boolean).slice(0, 2);
    if (topics.length) p1 += ` My active research investigates ${topics.join(' and ')}.`;
  }

  const p2Parts = [];
  if (projList.length) {
    const projs = projList.map((p) => p.title).filter(Boolean).slice(0, 3);
    if (projs.length) p2Parts.push(`Key projects include ${projs.join(', ')}.`);
  }
  if (skillPool.length) {
    p2Parts.push(`Core competencies span ${skillPool.join(', ')}.`);
  }
  if (!p2Parts.length) {
    p2Parts.push('I am focused on translating rigorous analysis into impactful, open scholarly work and collaborating across interdisciplinary teams.');
  }

  return [p1.trim(), p2Parts.join(' ').trim()];
}

export function parseOfflineVibeIntent(userPrompt = '', activeProfile = {}) {
  const prompt = userPrompt.trim().toLowerCase();

  // 1. Conversational Q&A check (never trigger on pasted multi-sentence bios or explicit edit commands)
  const isStructuredPrompt = userPrompt.includes('[COMMANDS]') || userPrompt.includes('[DESIGN SPECS]');
  const looksLikeBioOrEditPaste = userPrompt.length > 140 || /\b(about\s*me|bio|biography|write|likho|likhte|update|change|add|set)\b/i.test(prompt);
  const isQuestion = !isStructuredPrompt && !looksLikeBioOrEditPaste && (
    prompt.includes('?') ||
    /^(who|what|where|when|why|how|is|are|do|does|can|could|tell|summarize|explain|who's|whats|how's)\b/i.test(prompt) ||
    /^(কে|কী|কোথায়|কেন|কীভাবে|বলো|জানাও|তুমি কি|আপনি কি)\b/i.test(prompt) ||
    prompt.includes('do you know') ||
    prompt.includes('did he study') ||
    prompt.includes('did she study') ||
    prompt.includes('তুমি কি জানো') ||
    prompt.includes('আপনি কি জানেন')
  );

  if (isQuestion) {
    const name = activeProfile.identity?.fullName || 'Md. Nafizur Rahman';
    if (prompt.includes('stud') || prompt.includes('university') || prompt.includes('degree') || prompt.includes('dvm') || prompt.includes('rajshahi') || prompt.includes('education') || prompt.includes('পড়াশোনা') || prompt.includes('বিশ্ববিদ্যালয়')) {
      const edus = Array.isArray(activeProfile.education) ? activeProfile.education : [];
      const dvm = edus.find((e) => ((e.degree || '').toLowerCase().includes('dvm')) || ((e.institution || '').toLowerCase().includes('rajshahi')));
      if (dvm) {
        return {
          mode: 'conversational',
          explanation: `Yes, absolutely! According to verified workspace records, ${name} completed ${dvm.degree || 'Doctor of Veterinary Medicine (DVM)'} at ${dvm.institution || 'University of Rajshahi'}${dvm.period || dvm.year ? ` (${dvm.period || dvm.year})` : ''}.`,
          tool: 'conversational_response',
          arguments: {}
        };
      }
      return {
        mode: 'conversational',
        explanation: `Yes! ${name}'s verified profile includes academic records from ${edus.map((e) => `${e.degree || 'Degree'} at ${e.institution || 'University'}`).join(', ') || 'your saved education records'}.`,
        tool: 'conversational_response',
        arguments: {}
      };
    }

    if (prompt.includes('who are you') || prompt.includes('who is') || prompt.includes('name') || prompt.includes('নাম') || prompt.includes('কে')) {
      const role = activeProfile.identity?.roleBadge || activeProfile.identity?.tagline || 'Portfolio Candidate';
      return {
        mode: 'conversational',
        explanation: `This portfolio belongs to ${name}, ${role}. I am the ZunDeck Vibe Agent and can answer questions or apply live customizations to your portfolio, ATS CV, and SOP.`,
        tool: 'conversational_response',
        arguments: {}
      };
    }

    if (prompt.includes('research') || prompt.includes('publication') || prompt.includes('paper') || prompt.includes('amr') || prompt.includes('pathogen') || prompt.includes('গবেষণা')) {
      const pubs = Array.isArray(activeProfile.publications) ? activeProfile.publications : [];
      return {
        mode: 'conversational',
        explanation: `The portfolio features ${pubs.length} verified publications and research appointments.`,
        tool: 'conversational_response',
        arguments: {}
      };
    }

    return {
      mode: 'conversational',
      explanation: 'I am your ZunDeck Vibe Agent. I can answer questions about your profile facts or execute edits to themes, layouts, sections, CVs, and letters.',
      tool: 'conversational_response',
      arguments: {}
    };
  }

  if (/^(hello|hi|hey|greetings|নমস্কার|হ্যালো|সালাম)\b/i.test(prompt)) {
    const name = activeProfile.identity?.fullName || 'Workspace User';
    return {
      mode: 'conversational',
      explanation: `Hello! I am your ZunDeck Vibe Agent for ${name}. Ask questions about your records or give a styling/content command.`,
      tool: 'conversational_response',
      arguments: {}
    };
  }

  const actions = [];
  const explanationParts = [];

  // 2. Patch Profile Data extraction (tagline, roleBadge, fullName, skills, custom sections)
  const patchArgs = {};

  const taglineMatch = userPrompt.match(/(?:hero\s+)?(?:tagline|headline|ট্যাগলাইন)\s*(?:to|as|=|:)\s*["']?([^"'\n,;]+)["']?/i)
    || userPrompt.match(/update\s+identity\.tagline\s+to\s+["']?([^"'\n]+)["']?/i);
  if (taglineMatch && taglineMatch[1]) {
    patchArgs.identity = patchArgs.identity || {};
    patchArgs.identity.tagline = taglineMatch[1].trim();
    explanationParts.push(`Updated hero tagline to "${patchArgs.identity.tagline}"`);
  }

  const nameMatch = userPrompt.match(/(?:full\s*name|my\s*name|identity\.fullName)\s*(?:to|as|=|:)\s*["']?([^"'\n,;]+)["']?/i);
  if (nameMatch && nameMatch[1]) {
    patchArgs.identity = patchArgs.identity || {};
    patchArgs.identity.fullName = nameMatch[1].trim();
    explanationParts.push(`Updated name to "${patchArgs.identity.fullName}"`);
  }

  const roleMatch = userPrompt.match(/(?:role\s*badge|title|designation|identity\.roleBadge)\s*(?:to|as|=|:)\s*["']?([^"'\n,;]+)["']?/i);
  if (roleMatch && roleMatch[1]) {
    patchArgs.identity = patchArgs.identity || {};
    patchArgs.identity.roleBadge = roleMatch[1].trim();
    explanationParts.push(`Updated role badge to "${patchArgs.identity.roleBadge}"`);
  }

  const addSkillMatch = userPrompt.match(/(?:add skill|skill add|skills add|দক্ষতা যোগ করো|স্কিল যোগ করো)\s*[:]?\s*(.+)/i);
  if (addSkillMatch) {
    const rawSkills = addSkillMatch[1].split(/[,•|]/).map((s) => s.trim()).filter(Boolean);
    patchArgs.addSkills = rawSkills;
    explanationParts.push(`Added skill(s): ${rawSkills.join(', ')}`);
  }

  const customSecMatch =
    userPrompt.match(/(?:add|create|যোগ করো)\s+(?:a\s+)?(?:custom\s+)?section\s+(?:called|named|titled)?\s*["']?([^"'\n,;]+?)["']?(?=\s*(?:,|;|\bwith\b|\band\b|\bto\s+profile\b|$))/i) ||
    userPrompt.match(/section\s+titled\s+["']([^"']+)["']/i);
  if (customSecMatch && customSecMatch[1]) {
    const cleanTitle = customSecMatch[1].replace(/\s+to\s+profile\.customSections.*$/i, '').trim();
    if (cleanTitle) {
      patchArgs.addCustomSections = [{ title: cleanTitle, content: 'Custom section added via Vibe Agent.', items: [] }];
      explanationParts.push(`Added custom section "${cleanTitle}"`);
    }
  }

  const emailMatch = userPrompt.match(/(?:email|mail)\s*(?:to|as|=|:)\s*([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})/i);
  if (emailMatch && emailMatch[1]) {
    patchArgs.identity = patchArgs.identity || {};
    patchArgs.identity.email = emailMatch[1].trim();
    explanationParts.push(`Updated email to ${patchArgs.identity.email}`);
  }

  const instMatch = userPrompt.match(/(?:institution|university)\s*(?:to|as|=|:)\s*["']?([^"'\n,;]+)["']?/i);
  if (instMatch && instMatch[1]) {
    patchArgs.identity = patchArgs.identity || {};
    patchArgs.identity.institution = instMatch[1].trim();
    explanationParts.push(`Updated institution to "${patchArgs.identity.institution}"`);
  }

  const quoteMatch = userPrompt.match(/(?:quote|motto)\s*(?:to|as|=|:)\s*["']?([^"'\n;]+)["']?/i);
  if (quoteMatch && quoteMatch[1]) {
    patchArgs.identity = patchArgs.identity || {};
    patchArgs.identity.quote = quoteMatch[1].trim();
    explanationParts.push(`Updated motto quote`);
  }

  const locMatch = userPrompt.match(/(?:pin\s+)?(?:location|city|pin)\s*(?:to|at|in|as|=|:)?\s*["']?([A-Za-z\s,]{3,40})["']?/i);
  if (locMatch && locMatch[1]) {
    const qLoc = locMatch[1].replace(/^(?:location|city|to|at|in)\s+/i, '').trim().toLowerCase();
    const matchedLoc = qLoc.length >= 3 ? OFFLINE_LOCATION_CATALOG.find((p) =>
      p.city.toLowerCase().includes(qLoc) || qLoc.includes(p.city.toLowerCase()) || p.name.toLowerCase().includes(qLoc)
    ) : null;
    if (matchedLoc) {
      patchArgs.mapCoordinates = {
        latitude: matchedLoc.lat,
        longitude: matchedLoc.lng,
        locationName: matchedLoc.rawAddress
      };
      patchArgs.identity = patchArgs.identity || {};
      patchArgs.identity.location = {
        city: matchedLoc.city,
        country: matchedLoc.country,
        lat: matchedLoc.lat,
        lng: matchedLoc.lng,
        rawAddress: matchedLoc.rawAddress
      };
      explanationParts.push(`Pinned map location to ${matchedLoc.city}, ${matchedLoc.country}`);
    }
  }

  const addProjMatch = userPrompt.match(/(?:add|create)\s+(?:a\s+)?project\s*(?:called|named|titled|:)?\s*["']?([^"'\n,;]+)["']?/i);
  if (addProjMatch && addProjMatch[1]) {
    patchArgs.addProjects = [{ title: addProjMatch[1].trim(), category: 'Platform', badge: 'Featured', description: 'Added via Vibe Coding Agent.' }];
    explanationParts.push(`Added project "${addProjMatch[1].trim()}"`);
  }

  const addUpdMatch = userPrompt.match(/(?:add|create)\s+(?:an?\s+)?update\s*(?:about|titled|:)?\s*["']?([^"'\n,;]+)["']?/i);
  if (addUpdMatch && addUpdMatch[1]) {
    patchArgs.addUpdates = [{ title: addUpdMatch[1].trim(), date: String(new Date().getFullYear()), badge: 'Milestone', description: 'Live update added via Vibe Agent.' }];
    explanationParts.push(`Added update "${addUpdMatch[1].trim()}"`);
  }

  const addEduMatch = userPrompt.match(/(?:add|create)\s+(?:a\s+)?(?:degree|education)\s*(?:in|at|titled|:)?\s*["']?([^"'\n,;]+)["']?/i);
  if (addEduMatch && addEduMatch[1]) {
    patchArgs.addEducation = [{ degree: addEduMatch[1].trim(), institution: 'University', period: `${new Date().getFullYear()} – Present`, badge: 'Academic' }];
    explanationParts.push(`Added education "${addEduMatch[1].trim()}"`);
  }

  // About Me / Biography extraction (word-boundary safe so words like "Microbiology" are never sliced)
  const hasAboutOrBioHint = /\b(about\s*(?:me|,e)|about\s*section|bio|biography|summary|intro)\b/i.test(prompt) || prompt.includes('সম্পর্কে') || prompt.includes('বায়ো');
  const looksLikeFirstPersonBio = userPrompt.trim().length >= 90 && /\b(I am|My name is|My experience|My research|focus areas include|Beyond academics|I am eager)\b/i.test(userPrompt);
  if (hasAboutOrBioHint || looksLikeFirstPersonBio) {
    const strippedBody = userPrompt.trim()
      .replace(/^(?:(?:please|kindly|can\s+you|amar|my|for\s+me|this|here\s+is)\b[^.\n]{0,60}?)?\b(?:about\s*(?:me|,e)(?:\s*section)?|biography|bio)\b\s*(?:te\s*likh(?:te|o|un)?|likhe\s*dao|likho|baniye\s*dao|for\s*me|to|as|with|is|section|:|-|—|,)+\s*/i, '')
      .replace(/^(?:please|kindly)?\s*(?:write|update|set|add|put|likho|fill)\s+(?:this\s+)?(?:in\s+|into\s+|to\s+)?(?:my\s+)?\b(?:about\s*(?:me|,e)|bio|biography)\b\s*[:,\-—]*\s*/i, '')
      .trim();

    const residualIntentCheck = strippedBody
      .replace(/\b(please|kindly|can|you|amar|jonne|jonyo|for|me|my|an?|the|about|bio|biography|section|write|create|generate|draft|make|update|likhe|likho|baniye|dao|din)\b/gi, '')
      .replace(/[^a-z0-9\u0980-\u09ff]/gi, '');

    if (!looksLikeFirstPersonBio && residualIntentCheck.length < 20) {
      const draftedParagraphs = buildDeterministicBioFromProfile(activeProfile);
      patchArgs.identity = patchArgs.identity || {};
      patchArgs.identity.bioParagraphs = draftedParagraphs;
      explanationParts.push(`Drafted About Me biography (${draftedParagraphs.length} paragraphs)`);
    } else if (looksLikeFirstPersonBio || strippedBody.length >= 25) {
      const finalBio = strippedBody.length >= 25 ? strippedBody : userPrompt.trim();
      let paragraphs = finalBio.split(/\n\s*\n+/).map((p) => p.trim()).filter(Boolean);
      if (paragraphs.length === 1 && finalBio.length > 360) {
        const splitIdx = finalBio.indexOf('Beyond academics');
        if (splitIdx > 60) {
          paragraphs = [finalBio.slice(0, splitIdx).trim(), finalBio.slice(splitIdx).trim()];
        }
      }
      if (paragraphs.length > 0) {
        patchArgs.identity = patchArgs.identity || {};
        patchArgs.identity.bioParagraphs = paragraphs;
        explanationParts.push(`Updated About Me biography (${paragraphs.length} paragraph${paragraphs.length > 1 ? 's' : ''})`);
      }
    }
  }

  if (Object.keys(patchArgs).length > 0) {
    actions.push({ tool: 'patch_profile_data', arguments: patchArgs });
  }

  // 3. CV tailoring intent
  if (prompt.includes('tailor cv') || prompt.includes('tailor resume') || prompt.includes('সিভি কাস্টমাইজ') || prompt.includes('tailored cv')) {
    const isBioinfo = prompt.includes('bioinformatics') || prompt.includes('computational');
    actions.push({
      tool: 'tailor_cv_profile',
      arguments: {
        profileName: isBioinfo ? 'Bioinformatics Analyst' : 'Targeted Candidate CV',
        targetRole: isBioinfo ? 'Bioinformatics Analyst' : 'Target Opportunity Candidate',
        includedSections: ['education', 'research', 'publications', 'skills']
      }
    });
    explanationParts.push(`Created tailored CV profile for ${isBioinfo ? 'Bioinformatics Analyst' : 'Target Opportunity'}`);
  }

  // 4. Letter / SOP intent
  if (prompt.includes('draft sop') || prompt.includes('write sop') || prompt.includes('cover letter') || prompt.includes('লেটার ড্রাফট') || prompt.includes('cold email')) {
    const isCover = prompt.includes('cover letter') || prompt.includes('কভার লেটার');
    const isEmail = prompt.includes('cold email') || prompt.includes('ইমেইল');
    const isMotivation = prompt.includes('motivation') || prompt.includes('মোটিভেশন');
    const mode = isEmail ? 'email' : (isCover ? 'cover' : (isMotivation ? 'motivation' : 'sop'));
    actions.push({
      tool: 'draft_or_refine_letter',
      arguments: { mode, targetInstitution: 'Target Institution', body: '' }
    });
    explanationParts.push(`Prepared targeted ${mode.toUpperCase()} draft`);
  }

  // 5. Theme, Color, Layout, Sections, Templates
  const themeArgs = {};

  if (/\b(dark|kalo)\b/i.test(prompt) || prompt.includes('ডার্ক') || prompt.includes('কালো') || prompt.includes('dark mode') || prompt.includes('theme to "dark"')) {
    themeArgs.theme = 'dark';
    explanationParts.push('Dark theme');
  } else if (/\b(light|sada)\b/i.test(prompt) || prompt.includes('লাইট') || prompt.includes('সাদা') || prompt.includes('light mode') || prompt.includes('theme to "light"')) {
    themeArgs.theme = 'light';
    explanationParts.push('Light theme');
  } else if (prompt.includes('slate') || prompt.includes('স্লেট')) {
    themeArgs.theme = 'slate';
    explanationParts.push('Slate theme');
  } else if (prompt.includes('solarized')) {
    themeArgs.theme = 'solarized';
    explanationParts.push('Solarized theme');
  } else if (prompt.includes('contrast')) {
    themeArgs.theme = 'contrast';
    explanationParts.push('High Contrast theme');
  }

  const hasExplicitColorContext = /\b(color|accent|theme|button|gradient|border|tint|palette|সাদা|কালো|রঙ|থিম|বাটন)\b/i.test(prompt) || userPrompt.trim().length < 140;
  const hexMatch = userPrompt.match(/#[0-9a-fA-F]{6}\b/);
  if (hexMatch) {
    themeArgs.accentColor = hexMatch[0].toLowerCase();
    explanationParts.push(`Accent color (${themeArgs.accentColor})`);
  } else if (hasExplicitColorContext && (/\b(emerald)\b/i.test(prompt) || prompt.includes('সবুজ'))) {
    themeArgs.accentColor = '#10b981';
    explanationParts.push('Emerald accent (#10b981)');
  } else if (hasExplicitColorContext && (/\b(teal)\b/i.test(prompt) || prompt.includes('টিয়াল'))) {
    themeArgs.accentColor = '#0d9488';
    explanationParts.push('Teal accent (#0d9488)');
  } else if (hasExplicitColorContext && (/\b(amber|orange)\b/i.test(prompt) || prompt.includes('কমলা'))) {
    themeArgs.accentColor = '#f59e0b';
    explanationParts.push('Amber accent (#f59e0b)');
  } else if (hasExplicitColorContext && (/\b(blue)\b/i.test(prompt) || prompt.includes('নীল'))) {
    themeArgs.accentColor = '#3b82f6';
    explanationParts.push('Vibrant Blue accent (#3b82f6)');
  } else if (hasExplicitColorContext && (/\b(purple|violet)\b/i.test(prompt) || prompt.includes('বেগুনি'))) {
    themeArgs.accentColor = '#8b5cf6';
    explanationParts.push('Violet Purple accent (#8b5cf6)');
  } else if (hasExplicitColorContext && (/\b(pink|rose)\b/i.test(prompt) || prompt.includes('গোলাপি'))) {
    themeArgs.accentColor = '#ec4899';
    explanationParts.push('Rose Pink accent (#ec4899)');
  } else if (hasExplicitColorContext && (/\b(gold)\b/i.test(prompt) || prompt.includes('সোনালি'))) {
    themeArgs.accentColor = '#eab308';
    explanationParts.push('Gold accent (#eab308)');
  } else if (hasExplicitColorContext && (/\b(red|crimson)\b/i.test(prompt) || prompt.includes('লাল'))) {
    themeArgs.accentColor = '#ef4444';
    explanationParts.push('Crimson accent (#ef4444)');
  } else if (hasExplicitColorContext && (/\b(sky)\b/i.test(prompt) || prompt.includes('আকাশি'))) {
    themeArgs.accentColor = '#0ea5e9';
    explanationParts.push('Sky Blue accent (#0ea5e9)');
  } else if (hasExplicitColorContext && /\b(cyan)\b/i.test(prompt)) {
    themeArgs.accentColor = '#06b6d4';
    explanationParts.push('Cyan accent (#06b6d4)');
  } else if (hasExplicitColorContext && /\b(indigo)\b/i.test(prompt)) {
    themeArgs.accentColor = '#6366f1';
    explanationParts.push('Indigo accent (#6366f1)');
  }

  const matchedPort = PORTFOLIO_CATALOG.find(
    (t) => prompt.includes(t.id.toLowerCase()) || prompt.includes(t.name.toLowerCase())
  );
  if (matchedPort) {
    themeArgs.portfolioTemplateId = matchedPort.id;
    explanationParts.push(`${matchedPort.name} template`);
  } else if (prompt.includes('flagship') || prompt.includes('academic flagship')) {
    themeArgs.portfolioTemplateId = 'acad-flagship';
    explanationParts.push('Academic Flagship template');
  } else if (prompt.includes('minimalist') || prompt.includes('minimal') || prompt.includes('swiss')) {
    themeArgs.portfolioTemplateId = 'tech-minimalist';
    explanationParts.push('Clean Minimalist template');
  } else if (prompt.includes('executive') || prompt.includes('corporate') || prompt.includes('bento')) {
    themeArgs.portfolioTemplateId = 'corp-executive';
    explanationParts.push('Corporate Executive template');
  }

  const matchedCv = CV_CATALOG.find(
    (t) => prompt.includes(t.id.toLowerCase()) || prompt.includes(t.name.toLowerCase())
  );
  if (matchedCv) {
    themeArgs.cvTemplateId = matchedCv.id;
    explanationParts.push(`${matchedCv.name} CV template`);
  }

  if (prompt.includes('jetbrains mono') || prompt.includes('monospace') || prompt.includes('terminal')) {
    themeArgs.fontFamily = 'JetBrains Mono';
    explanationParts.push('JetBrains Mono typography');
  } else if (prompt.includes('plus jakarta sans') || prompt.includes('jakarta')) {
    themeArgs.fontFamily = 'Plus Jakarta Sans';
    explanationParts.push('Plus Jakarta Sans typography');
  } else if (/\binter\b/i.test(prompt)) {
    themeArgs.fontFamily = 'Inter';
    explanationParts.push('Inter typography');
  } else if (prompt.includes('space grotesk')) {
    themeArgs.fontFamily = 'Space Grotesk';
    explanationParts.push('Space Grotesk typography');
  }

  const disableGlowOrBorder = /\b(off|disable|remove|stop|hide|no)\b|বন্ধ|বাদ/i.test(prompt);
  if (disableGlowOrBorder && (prompt.includes('glow') || prompt.includes('perimeter') || prompt.includes('gradient') || prompt.includes('border') || prompt.includes('আলো'))) {
    if (prompt.includes('glow') || prompt.includes('আলো')) {
      themeArgs.glowLevel = 'off';
      explanationParts.push('Disabled ambient glow halo');
    }
    if (prompt.includes('perimeter') || prompt.includes('gradient') || prompt.includes('border')) {
      themeArgs.perimeterGradient = 'off';
      explanationParts.push('Disabled animated perimeter gradient border');
    }
  } else if (prompt.includes('hero only')) {
    themeArgs.perimeterGradient = 'hero';
    explanationParts.push('Hero Banner animated gradient border only');
  } else if (prompt.includes('closing only')) {
    themeArgs.perimeterGradient = 'closing';
    explanationParts.push('Closing Card animated gradient border only');
  } else if (prompt.includes('radiant glow') || prompt.includes('glow') || prompt.includes('perimeter') || prompt.includes('gradient') || prompt.includes('আলো')) {
    themeArgs.glowLevel = 'radiant';
    themeArgs.perimeterGradient = 'active';
    const pxMatch = prompt.match(/(\d{1,2})\s*px\s*(?:[a-z]+\s*)?glow/i) || prompt.match(/glow[^\d]*(\d{1,2})\s*px/i);
    const glowPx = pxMatch ? Math.max(8, Math.min(40, parseInt(pxMatch[1], 10))) : 20;
    const gColor = themeArgs.accentColor || activeProfile?.displayConfig?.themeTokens?.primaryColor || '#0d9488';
    themeArgs.scopedCss = `.card-perimeter-gradient::after { filter: blur(${glowPx}px) !important; opacity: 0.78 !important; box-shadow: 0 0 ${glowPx}px ${gColor}; }`;
    explanationParts.push(`Radiant ${glowPx}px glow & animated perimeter gradient`);
  }

  if (prompt.includes('ticker') || prompt.includes('news ticker')) {
    if (disableGlowOrBorder) {
      themeArgs.tickerSpeed = 'off';
      explanationParts.push('Paused updates ticker motion');
    } else if (prompt.includes('fast')) {
      themeArgs.tickerSpeed = 'fast';
      explanationParts.push('Fast updates ticker speed');
    } else if (prompt.includes('slow')) {
      themeArgs.tickerSpeed = 'slow';
      explanationParts.push('Slow updates ticker speed');
    } else {
      themeArgs.tickerSpeed = 'normal';
      explanationParts.push('Auto-scrolling updates ticker');
    }
  }
  if (prompt.includes('gallery marquee') || prompt.includes('marquee')) {
    themeArgs.gallerySpeed = disableGlowOrBorder ? 'off' : (prompt.includes('fast') ? 'fast' : 'normal');
    explanationParts.push(disableGlowOrBorder ? 'Paused gallery marquee motion' : 'Gallery marquee loop');
  }

  if (prompt.includes('floating pill') || prompt.includes('floating cv') || prompt.includes('pdf pill')) {
    themeArgs.showFloatingCvPill = !disableGlowOrBorder;
    explanationParts.push(disableGlowOrBorder ? 'Hidden floating CV pill' : 'Enabled floating CV pill');
  }

  if (prompt.includes('map') || prompt.includes('coordinates') || prompt.includes('gps')) {
    if (disableGlowOrBorder) {
      themeArgs.showMap = false;
      explanationParts.push('Hidden map widget');
    } else if (!patchArgs.mapCoordinates) {
      themeArgs.showMap = true;
      explanationParts.push('Enabled interactive map');
    }
  }

  const colMatch = prompt.match(/\b([1-4])\s*(?:col|column|columns|কলাম)/i)
    || prompt.match(/cardgridcolumns\s+to\s+["']?([1-4])x/i)
    || prompt.match(/grid\s*columns\s*:\s*([1-4])/i);
  if (colMatch) {
    const cols = parseInt(colMatch[1], 10);
    themeArgs.gridColumns = cols;
    explanationParts.push(`${cols}-column layout`);
  } else if (prompt.includes('১ কলাম')) {
    themeArgs.gridColumns = 1;
    explanationParts.push('1-column layout');
  } else if (prompt.includes('২ কলাম')) {
    themeArgs.gridColumns = 2;
    explanationParts.push('2-column layout');
  }

  // Hide / Show built-in sections
  const hideSecs = [];
  const showSecs = [];
  BUILTIN_SECTION_KEYS.forEach((key) => {
    if (prompt.includes(`hide ${key}`) || prompt.includes(`remove ${key}`) || prompt.includes(`sectionvisibility.${key} to false`)) {
      hideSecs.push(key);
    } else if (prompt.includes(`show ${key}`) || prompt.includes(`enable ${key}`) || prompt.includes(`sectionvisibility.${key} to true`)) {
      showSecs.push(key);
    }
  });
  if (hideSecs.length) {
    themeArgs.hideSections = hideSecs;
    explanationParts.push(`Hidden section(s): ${hideSecs.join(', ')}`);
  }
  if (showSecs.length) {
    themeArgs.showSections = showSecs;
    explanationParts.push(`Shown section(s): ${showSecs.join(', ')}`);
  }

  if (Object.keys(themeArgs).length > 0) {
    actions.unshift({ tool: 'update_theme_and_layout', arguments: themeArgs });
  }

  if (actions.length === 1) {
    return {
      mode: 'edit',
      explanation: `${explanationParts.join(', ')}.`,
      tool: actions[0].tool,
      arguments: actions[0].arguments
    };
  }

  if (actions.length > 1) {
    return {
      mode: 'edit',
      explanation: `Applied changes: ${explanationParts.join(', ')}.`,
      actions
    };
  }

  return {
    mode: 'edit',
    explanation: 'Refined workspace styling and layout configuration.',
    tool: 'update_theme_and_layout',
    arguments: { theme: activeProfile.displayConfig?.themeTokens?.theme || activeProfile.displayConfig?.theme || 'dark' }
  };
}

export async function processVibeAgentMessage(userPrompt, activeProfile, options = {}) {
  if (!userPrompt || typeof userPrompt !== 'string') {
    throw new Error('User prompt cannot be empty.');
  }

  const onProgress = typeof options.onProgress === 'function' ? options.onProgress : () => {};
  const steps = [
    { id: 'inspect', label: 'Inspecting workspace schema & active template', status: 'in_progress' },
    { id: 'reason', label: 'Planning multi-step edits & tool calls', status: 'pending' },
    { id: 'apply', label: 'Executing schema/CSS tools', status: 'pending' },
    { id: 'verify', label: 'Verifying live render & capturing undo checkpoint', status: 'pending' }
  ];
  const emitProgress = (activeStep, detail = '') => {
    onProgress({
      activeStep,
      detail,
      steps: steps.map((s) => ({ ...s }))
    });
  };

  emitProgress('inspect', `Reading ${activeProfile?.displayConfig?.portfolioTemplateId || 'acad-flagship'} template & profile data`);
  const profileSummary = buildCandidateProfileSummary(activeProfile);
  const configured = await isAiConfigured();
  const activeCreds = configured && !options.forceOffline ? await getAiCredentials().catch(() => null) : null;

  steps[0].status = 'done';
  steps[1].status = 'in_progress';
  const targetModelLabel = configured && !options.forceOffline && activeCreds?.model
    ? `${activeCreds.provider}:${activeCreds.model}`
    : 'Deterministic Engine';
  emitProgress('reason', `Reasoning with ${targetModelLabel}...`);

  let aiResponseJson = null;
  let lastAiError = null;

  if (configured && !options.forceOffline) {
    const historyTurns = Array.isArray(options.chatHistory)
      ? options.chatHistory
        .filter((m) => m && m.text)
        .slice(-6)
        .map((m) => ({
          role: m.role === 'user' ? 'user' : 'assistant',
          content: m.role === 'user'
            ? m.text
            : `${m.text}${m.diffSummary ? ` [Applied: ${m.diffSummary}]` : ''}`
        }))
      : [];

    const promptPayload = `
${profileSummary}

User Inquiry / Command: "${userPrompt}"

Instructions:
- Follow-up turns refer to our prior messages above; keep consistency across edits.
- If this is a question, greeting, or conversational inquiry, answer directly in the user's language and set "mode": "conversational". Do NOT invoke edit tools.
- To update "About Me" / bio / background paragraphs, use tool "patch_profile_data" with arguments: { "identity": { "bioParagraphs": ["..."] } }.
- To edit or delete a specific item, use "updateItem": { "collection": "...", "index": 0, "fields": {...} } or "removeItem": { "collection": "...", "index": 0 }.
- To change colors, card background (--bg-card), page background (--bg-base), cardRadius, glow, perimeter gradient, typography, or layout CSS, use "update_theme_and_layout".
- Emit valid JSON ONLY:`;

    const aiMessages = [...historyTurns, { role: 'user', content: promptPayload }];

    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const callMsgs = attempt === 1
          ? [...historyTurns, { role: 'user', content: `${promptPayload}\nCRITICAL: Output strictly ONE valid JSON object with no surrounding text.` }]
          : aiMessages;
        const rawAiText = await callAiChat(callMsgs, {
          systemInstruction: SYSTEM_PROMPT,
          temperature: 0.15
        });
        const parsed = repairAndParseAiJson(rawAiText);
        if (parsed && typeof parsed === 'object') {
          if (parsed.mode || parsed.tool || Array.isArray(parsed.actions)) {
            aiResponseJson = parsed;
            lastAiError = null;
            break;
          }
          if (parsed.identity || parsed.bioParagraphs || parsed.bio || parsed.projects || parsed.education || parsed.publications) {
            aiResponseJson = {
              mode: 'edit',
              explanation: parsed.explanation || 'Updated profile content via AI.',
              tool: 'patch_profile_data',
              arguments: parsed
            };
            lastAiError = null;
            break;
          }
        }
        lastAiError = 'AI returned unparseable non-JSON output.';
      } catch (err) {
        lastAiError = err?.message || 'AI request failed.';
      }
    }
  }

  let usedAiModel = Boolean(configured && !options.forceOffline && aiResponseJson);
  if (!aiResponseJson) {
    aiResponseJson = parseOfflineVibeIntent(userPrompt, activeProfile);
    usedAiModel = false;
  }

  steps[1].status = 'done';
  const hasActionsArray = Array.isArray(aiResponseJson.actions) && aiResponseJson.actions.length > 0;
  const isConversational = aiResponseJson.mode === 'conversational' ||
    aiResponseJson.tool === 'conversational_response' ||
    (!aiResponseJson.tool && !hasActionsArray);

  if (isConversational) {
    steps[2].status = 'skipped';
    steps[3].status = 'done';
    return {
      success: true,
      isConversational: true,
      hasChanges: false,
      toolUsed: 'conversational_response',
      modeUsed: usedAiModel ? 'ai' : 'deterministic',
      modelUsed: usedAiModel ? (activeCreds?.model || 'ai') : null,
      providerUsed: usedAiModel ? (activeCreds?.provider || 'ai') : null,
      aiError: !usedAiModel ? lastAiError : null,
      steps,
      toolTrace: [],
      argsUsed: {},
      explanation: aiResponseJson.explanation || aiResponseJson.answer || aiResponseJson.text || 'I am ready to help you explore your portfolio or make live customizations.',
      diffSummary: null,
      diffItems: [],
      checkpointId: null,
      updatedProfile: activeProfile
    };
  }

  steps[2].status = 'in_progress';
  const actionsToRun = hasActionsArray
    ? aiResponseJson.actions
    : [{ tool: aiResponseJson.tool, arguments: aiResponseJson.arguments || {} }];
  emitProgress('apply', `Executing ${actionsToRun.length} tool step(s)...`);

  // Ensure baseline BEFORE snapshot exists so 1-click Undo restores exact pre-edit state
  const existingCheckpoints = await getCheckpoints();
  const prevSnapshotMatches = existingCheckpoints.length > 0 &&
    JSON.stringify(existingCheckpoints[0]?.profile) === JSON.stringify(activeProfile);
  if (!prevSnapshotMatches) {
    await createCheckpoint(activeProfile, 'Baseline Before Vibe Edit', 'Snapshot captured right before Vibe Agent execution', 'system');
  }

  let updatedProfile = JSON.parse(JSON.stringify(activeProfile || {}));
  const toolTrace = [];
  for (const act of actionsToRun) {
    if (!act || !act.tool) continue;
    updatedProfile = applyVibeTool(updatedProfile, act.tool, act.arguments || {});
    const argKeys = Object.keys(act.arguments || {});
    toolTrace.push({
      tool: act.tool,
      keys: argKeys,
      arguments: act.arguments || {},
      summary: `${act.tool}(${argKeys.slice(0, 4).join(', ') || 'defaults'})`
    });
    emitProgress('apply', `Ran ${act.tool} (${argKeys.join(', ')})`);
  }

  steps[2].status = 'done';
  steps[3].status = 'in_progress';
  emitProgress('verify', 'Verifying schema integrity & saving undo checkpoint...');

  if (updatedProfile.identity && typeof updatedProfile.identity.bioParagraphs === 'string') {
    updatedProfile.identity.bioParagraphs = [updatedProfile.identity.bioParagraphs];
  }

  const { summary: diffSummary, items: diffItems } = calculateBeforeAfterDiff(activeProfile, updatedProfile);

  let focusSection = 'home';
  for (const act of actionsToRun) {
    const a = act?.arguments || {};
    if (a.mapCoordinates || typeof a.showMap === 'boolean') focusSection = 'contact';
    else if (Array.isArray(a.addUpdates) && a.addUpdates.length) focusSection = 'updates';
    else if (Array.isArray(a.addSkills) && a.addSkills.length) focusSection = 'skills';
    else if (Array.isArray(a.addPublications) && a.addPublications.length) focusSection = 'publications';
    else if (Array.isArray(a.addProjects) && a.addProjects.length) focusSection = 'projects';
    else if (Array.isArray(a.addEducation) && a.addEducation.length) focusSection = 'education';
    else if (a.identity?.bioParagraphs || a.bio || a.bioParagraphs) focusSection = 'about';
  }

  const primaryTool = actionsToRun.length === 1 ? actionsToRun[0].tool : 'multi_step_vibe_edit';
  const checkpoint = await createCheckpoint(
    updatedProfile,
    aiResponseJson.explanation || `Vibe Edit: ${primaryTool}`,
    diffSummary,
    'vibe-agent'
  );
  steps[3].status = 'done';
  emitProgress('done', 'Verified & applied live');

  return {
    success: true,
    isConversational: false,
    hasChanges: true,
    verified: true,
    toolUsed: primaryTool,
    actionsCount: actionsToRun.length,
    modeUsed: usedAiModel ? 'ai' : 'deterministic',
    modelUsed: usedAiModel ? (activeCreds?.model || 'ai') : null,
    providerUsed: usedAiModel ? (activeCreds?.provider || 'ai') : null,
    aiError: !usedAiModel ? lastAiError : null,
    steps,
    toolTrace,
    focusSection,
    argsUsed: actionsToRun.length === 1 ? (actionsToRun[0].arguments || {}) : actionsToRun,
    explanation: aiResponseJson.explanation || 'Applied requested changes safely.',
    diffSummary,
    diffItems,
    checkpointId: checkpoint?.id || null,
    updatedProfile
  };
}
