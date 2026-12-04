import { PORTFOLIO_CATALOG } from '../templates/portfolio-catalog.js';
import { CV_CATALOG } from '../templates/cv-catalog.js';
import { callAiText } from './byok-client.js';
import { generateStructuredPrompt } from './prompt-library.js';

const COLOR_MAP = [
  { terms: ['emerald', 'green', 'সবুজ', 'sobuj'], hex: '#10b981', label: 'Emerald (#10b981)' },
  { terms: ['teal', 'টিয়াল'], hex: '#0d9488', label: 'Teal (#0d9488)' },
  { terms: ['blue', 'নীল', 'nil', 'neel', 'cobalt'], hex: '#3b82f6', label: 'Vibrant Blue (#3b82f6)' },
  { terms: ['amber', 'gold', 'orange', 'কমলা', 'সোনালি'], hex: '#f59e0b', label: 'Amber Gold (#f59e0b)' },
  { terms: ['cyan', 'sky', 'আকাশি'], hex: '#06b6d4', label: 'Cyan (#06b6d4)' },
  { terms: ['indigo', 'বেগুনি'], hex: '#6366f1', label: 'Indigo (#6366f1)' },
  { terms: ['rose', 'crimson', 'red', 'লাল', 'lal'], hex: '#ef4444', label: 'Crimson Rose (#ef4444)' }
];

const BUILTIN_SECTION_TERMS = [
  { key: 'about', terms: ['about', 'bio', 'biography'] },
  { key: 'education', terms: ['education', 'degree', 'academic timeline'] },
  { key: 'updates', terms: ['updates', 'ticker', 'news'] },
  { key: 'research', terms: ['research', 'studies', 'investigation'] },
  { key: 'projects', terms: ['projects', 'platforms', 'software'] },
  { key: 'skills', terms: ['skills', 'capabilities', 'competencies'] },
  { key: 'publications', terms: ['publications', 'papers', 'articles'] },
  { key: 'certifications', terms: ['certifications', 'certificates', 'training'] },
  { key: 'leadership', terms: ['leadership', 'volunteering'] },
  { key: 'gallery', terms: ['gallery', 'photos', 'marquee'] },
  { key: 'references', terms: ['references', 'referees'] },
  { key: 'contact', terms: ['contact', 'map', 'location'] }
];

export function buildSchemaSystemContext(activeProfile = {}) {
  const cfg = activeProfile.displayConfig || {};
  const portIds = PORTFOLIO_CATALOG.slice(0, 12).map((t) => `${t.id} (${t.name})`).join(', ');
  const cvIds = CV_CATALOG.slice(0, 10).map((t) => `${t.id} (${t.name})`).join(', ');
  const activeSections = Array.isArray(cfg.sectionOrder) ? cfg.sectionOrder.join(', ') : BUILTIN_SECTION_TERMS.map((s) => s.key).join(', ');

  return `Active Workspace Schema Context:
- portfolioTemplateId: ${cfg.portfolioTemplateId || 'acad-flagship'}
- cvTemplateId: ${cfg.cvTemplateId || 'cv-acad-flagship'}
- themeTokens.theme: ${cfg.themeTokens?.theme || cfg.theme || 'dark'}
- themeTokens.primaryColor: ${cfg.themeTokens?.primaryColor || cfg.accentColor || '#0d9488'}
- cardGridColumns: ${cfg.cardGridColumns || '2x'}
- gradientBorders: ${cfg.gradientBorders || 'both'}
- effects.glow: ${cfg.effects?.glow || 'vibrant'}
- activeSections: [${activeSections}]
- Available Portfolio Templates (31 total, sample): ${portIds}
- Available CV Templates (30 total, sample): ${cvIds}`;
}

export function synthesizeDeterministicPrompt(userText = '', activeProfile = {}) {
  const raw = String(userText || '').trim();
  const lower = raw.toLowerCase();
  const commands = [];
  const designSpecs = {};

  // 1. Theme detection (English / Bengali / Banglish)
  if (/\b(dark|kalo)\b/i.test(lower) || lower.includes('ডার্ক') || lower.includes('কালো')) {
    designSpecs.theme = 'dark';
    commands.push('Set displayConfig.themeTokens.theme to "dark".');
  } else if (/\b(light|sada)\b/i.test(lower) || lower.includes('লাইট') || lower.includes('সাদা')) {
    designSpecs.theme = 'light';
    commands.push('Set displayConfig.themeTokens.theme to "light".');
  }

  // 2. Accent Color (Hex or named)
  const hexMatch = raw.match(/#[0-9a-fA-F]{6}\b/);
  if (hexMatch) {
    designSpecs.accentColor = hexMatch[0].toLowerCase();
    commands.push(`Set displayConfig.themeTokens.primaryColor to "${designSpecs.accentColor}".`);
  } else {
    for (const c of COLOR_MAP) {
      if (c.terms.some((t) => lower.includes(t))) {
        designSpecs.accentColor = c.hex;
        commands.push(`Set displayConfig.themeTokens.primaryColor to "${c.hex}".`);
        break;
      }
    }
  }

  // 3. Portfolio or CV Template detection
  const matchedPort = PORTFOLIO_CATALOG.find(
    (t) => lower.includes(t.id.toLowerCase()) || lower.includes(t.name.toLowerCase())
  );
  if (matchedPort) {
    designSpecs.templateId = matchedPort.id;
    commands.push(`Switch displayConfig.portfolioTemplateId to "${matchedPort.id}".`);
  } else if (lower.includes('minimal') || lower.includes('minimalist') || lower.includes('swiss')) {
    designSpecs.templateId = 'tech-minimalist';
    commands.push('Switch displayConfig.portfolioTemplateId to "tech-minimalist".');
  } else if (lower.includes('flagship') || lower.includes('amr') || lower.includes('one health')) {
    designSpecs.templateId = 'acad-flagship';
    commands.push('Switch displayConfig.portfolioTemplateId to "acad-flagship".');
  } else if (lower.includes('executive') || lower.includes('bento') || lower.includes('corporate')) {
    designSpecs.templateId = 'corp-executive';
    commands.push('Switch displayConfig.portfolioTemplateId to "corp-executive".');
  }

  const matchedCv = CV_CATALOG.find(
    (t) => lower.includes(t.id.toLowerCase()) || lower.includes(t.name.toLowerCase())
  );
  if (matchedCv) {
    commands.push(`Switch displayConfig.cvTemplateId to "${matchedCv.id}".`);
  } else if (lower.includes('europass')) {
    commands.push('Switch displayConfig.cvTemplateId to "cv-acad-europass".');
  }

  // 4. Grid columns
  const colMatch = lower.match(/\b([1-4])\s*(?:col|column|columns|কলাম)/i);
  if (colMatch) {
    const cols = parseInt(colMatch[1], 10);
    designSpecs.gridColumns = cols;
    commands.push(`Set displayConfig.cardGridColumns to "${cols}x".`);
  }

  // 5. Visual effects & typography
  if (lower.includes('glow') || lower.includes('gradient border') || lower.includes('radiant')) {
    designSpecs.effects = 'Set displayConfig.gradientBorders="both" and displayConfig.effects.glow="vibrant".';
    commands.push('Enable perimeter gradient borders (displayConfig.gradientBorders = "both") and vibrant radiant glow.');
  }
  if (lower.includes('jetbrains')) {
    designSpecs.fontFamily = 'JetBrains Mono';
    commands.push('Set displayConfig.themeTokens.fontFamily to "JetBrains Mono".');
  } else if (lower.includes('inter')) {
    designSpecs.fontFamily = 'Inter';
    commands.push('Set displayConfig.themeTokens.fontFamily to "Inter".');
  }

  // 6. Custom sections & Tagline edits
  const customSecMatch = raw.match(/(?:add|create|যোগ করো|বানানো|add koro)\s+(?:a\s+)?(?:custom\s+)?section\s+(?:called|named|titled)?\s*["']?([^"'\n,;]+)["']?/i);
  if (customSecMatch && customSecMatch[1]) {
    commands.push(`Add custom section titled "${customSecMatch[1].trim()}" to profile.customSections.`);
  }

  const taglineMatch = raw.match(/(?:tagline|headline|ট্যাগলাইন)\s*(?:to|as|=|:)?\s*["']([^"']+)["']/i);
  if (taglineMatch && taglineMatch[1]) {
    commands.push(`Update identity.tagline to "${taglineMatch[1].trim()}".`);
  }

  // 7. Hide / Show built-in sections
  for (const sec of BUILTIN_SECTION_TERMS) {
    if (sec.terms.some((t) => lower.includes(`hide ${t}`) || lower.includes(`remove ${t}`))) {
      commands.push(`Set displayConfig.sectionVisibility.${sec.key} to false.`);
    } else if (sec.terms.some((t) => lower.includes(`show ${t}`) || lower.includes(`enable ${t}`))) {
      commands.push(`Set displayConfig.sectionVisibility.${sec.key} to true.`);
    }
  }

  // 8. CV Tailoring / SOP intents
  if (lower.includes('bioinformatics') || lower.includes('ats') || /\bcv\b/i.test(lower)) {
    commands.push('Create tailored CV profile with includedSections: ["education", "research", "publications", "projects"].');
  }
  if (lower.includes('sop') || lower.includes('phd') || lower.includes('motivation') || lower.includes('cover letter')) {
    commands.push('Generate zero-fabrication letter draft referencing only verified profile credentials.');
  }

  if (commands.length === 0) {
    commands.push(`Execute customization request cleanly on active workspace: "${raw}".`);
  }

  const isBengali = /[\u0980-\u09FF]/.test(raw);
  return generateStructuredPrompt({
    role: isBengali ? 'ZunDeck Schema Architect (Bengali/English)' : 'ZunDeck Schema-Aware Workspace Architect',
    objective: raw || 'Apply structured portfolio and CV customization cleanly.',
    commands,
    designSpecs,
    securityRules: 'Preserve all verified user credentials; never fabricate degrees, DOIs, or personal data.'
  });
}

export async function generateEngineeredPrompt(userRequest, activeProfile = {}, options = {}) {
  const text = String(userRequest || '').trim();
  if (!text) {
    throw new Error('Please describe your goal to generate a prompt.');
  }

  const deterministic = synthesizeDeterministicPrompt(text, activeProfile);

  if (options.useAi !== false && options.isConfigured) {
    try {
      const schemaContext = buildSchemaSystemContext(activeProfile);
      const sysPrompt = `You are ZunDeck Prompt Engineer.
Convert the user's request (in English, Bengali, or Banglish) into a precise, unambiguous, machine-executable 5-point prompt mapped strictly to ZunDeck's real schema keys.

${schemaContext}

Valid schema keys you MUST reference:
- displayConfig.portfolioTemplateId (e.g. "acad-flagship", "tech-minimalist", "corp-executive")
- displayConfig.cvTemplateId (e.g. "cv-acad-flagship", "cv-acad-europass", "cv-corp-ats-gold")
- displayConfig.themeTokens.theme ("dark" | "light")
- displayConfig.themeTokens.primaryColor (hex e.g. "#0d9488", "#10b981", "#3b82f6")
- displayConfig.cardGridColumns ("1x" | "2x" | "3x")
- displayConfig.gradientBorders ("both" | "hero" | "closing" | "off")
- displayConfig.effects.glow ("vibrant" | "subtle" | "off")
- displayConfig.sectionVisibility.<sectionKey> (true | false)
- profile.identity.fullName / roleBadge / tagline / quote
- profile.customSections (title, content, items)

Format strictly with these 5 sections and zero preamble:
[ROLE]
...
[OBJECTIVE]
...
[COMMANDS]
1. ...
2. ...
[DESIGN SPECS]
- ...
[SECURITY & PRIVACY]
- ...`;

      const aiResult = await callAiText(text, {
        systemInstruction: sysPrompt,
        temperature: 0.2
      });
      if (aiResult && aiResult.includes('[COMMANDS]')) {
        return aiResult.trim();
      }
    } catch {
      // Fall back seamlessly to deterministic schema-mapped synthesis
    }
  }

  return deterministic;
}
