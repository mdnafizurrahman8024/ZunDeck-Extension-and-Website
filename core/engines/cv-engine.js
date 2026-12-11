import { getCvTemplateById } from '../templates/cv-catalog.js';
import {
  escapeHtml,
  sanitizeUrl,
  isProfileDemoMode,
  getDemoLockHeadCss,
  getDemoLockOverlayHtml,
  getDemoLockScript
} from '../security/index.js';
import { generateQrSvg, QR_MAX_BYTES } from '../utils/qr-generator.js';
import { renderRichTextHtml } from '../utils/rich-text.js';
import { VECTOR_PRINT_CSS } from '../exporters/pdf-print-exporter.js';

export function renderCvHtml(profile, options = {}) {
  const templateId = options.templateId || profile?.displayConfig?.cvTemplateId || 'cv-acad-flagship';
  const template = getCvTemplateById(templateId);
  const layout = { ...template.layout, ...(options.layoutOverrides || {}) };
  const isDemoMode = isProfileDemoMode(profile, options);
  const renderProfile = profile;

  const identity = renderProfile.identity || {};
  const links = renderProfile.links || {};
  const education = Array.isArray(renderProfile.education) ? renderProfile.education : [];
  const workExperience = Array.isArray(renderProfile.workExperience) ? renderProfile.workExperience : [];
  const languages = Array.isArray(renderProfile.languages) ? renderProfile.languages : [];
  const research = Array.isArray(renderProfile.research) ? renderProfile.research : [];
  const publications = Array.isArray(renderProfile.publications) ? renderProfile.publications : [];
  const projects = Array.isArray(renderProfile.projects) ? renderProfile.projects : [];
  const skills = renderProfile.skills || {};
  const skillNames = Object.values(skills)
    .flatMap((category) => Array.isArray(category?.skills)
      ? category.skills.map((skill) => (typeof skill === 'string' ? skill : skill?.name))
      : [])
    .filter(Boolean);
  const certifications = Array.isArray(renderProfile.certifications) ? renderProfile.certifications : [];
  const leadership = Array.isArray(renderProfile.leadership) ? renderProfile.leadership : [];
  const volunteering = Array.isArray(renderProfile.volunteering) ? renderProfile.volunteering : [];
  const awards = Array.isArray(renderProfile.awards) ? renderProfile.awards : [];
  const references = Array.isArray(renderProfile.references) ? renderProfile.references : [];
  const customSections = Array.isArray(renderProfile.customSections) ? renderProfile.customSections : [];

  const savedCvStyle = profile?.displayConfig?.cvStyle || {};
  const clampStyleNumber = (value, fallback, min, max) => {
    const number = Number(value);
    return Number.isFinite(number) ? Math.min(max, Math.max(min, number)) : fallback;
  };
  const cvFontScale = clampStyleNumber(savedCvStyle.fontScale, 100, 80, 120) / 100;
  const cvMarginMm = clampStyleNumber(savedCvStyle.marginMm, 14, 8, 25);
  const cvPhotoSize = clampStyleNumber(savedCvStyle.photoSize, 65, 44, 120);
  const cvQrSize = clampStyleNumber(savedCvStyle.qrSize, 76, 64, 116);
  const cvPhotoSide = savedCvStyle.photoSide === 'right' ? 'right' : 'left';
  const cvQrSide = savedCvStyle.qrSide === 'left' ? 'left' : 'right';

  const showQr = options.showQr !== undefined ? options.showQr : (layout.hasQr !== false);
  const savedQrSettings = isDemoMode ? null : profile?.displayConfig?.cvQr;
  const configuredQrTarget = typeof savedQrSettings?.content === 'string'
    ? savedQrSettings.content
    : links.personalWebsite || '';
  const qrTarget = typeof options.qrTarget === 'string'
    ? options.qrTarget
    : (isDemoMode
      ? profile?.links?.personalWebsite || 'https://mdnafizurrahman8024.github.io/'
      : configuredQrTarget);
  const qrLabel = typeof options.qrLabel === 'string'
    ? options.qrLabel
    : (typeof savedQrSettings?.label === 'string' ? savedQrSettings.label : 'Portfolio');
  const hasQrTarget = typeof qrTarget === 'string' && qrTarget.length > 0;
  const qrByteLength = hasQrTarget ? new TextEncoder().encode(qrTarget).length : 0;
  const qrPayloadTooLong = hasQrTarget && qrByteLength > QR_MAX_BYTES;
  const qrSvg = (showQr && hasQrTarget && !qrPayloadTooLong)
    ? generateQrSvg(qrTarget, { size: cvQrSize, color: layout.primaryColor || '#0d9488' })
    : '';
  const hasQrVisual = showQr && (Boolean(qrSvg) || qrPayloadTooLong);
  const hasPhoto = Boolean(options.showPhoto && (identity.cvPhoto || identity.avatar));
  const viewportMetaContent = options.previewViewport === 'mobile'
    ? 'width=390, initial-scale=1.0'
    : 'width=device-width, initial-scale=1.0';
  const photoMarkup = hasPhoto ? `
    <div class="cv-photo-corner">
      <img class="cv-photo-image" src="${sanitizeUrl(identity.cvPhoto || identity.avatar)}" alt="${escapeHtml(identity.fullName || 'Photo')}" ${isDemoMode ? `onerror="this.onerror=null; this.src='assets/ZUN.png';"` : `onerror="this.style.display='none';"`}>
    </div>
  ` : '';
  const qrMarkup = hasQrVisual ? `
    <div class="cv-qr-corner">
      ${qrSvg
        ? `<div class="cv-qr-frame">${qrSvg}</div>${qrLabel ? `<div class="cv-qr-label">${escapeHtml(qrLabel)}</div>` : ''}`
        : `<div class="cv-qr-error" role="alert">QR content is ${qrByteLength} bytes. Maximum is ${QR_MAX_BYTES}.</div>`}
    </div>
  ` : '';
  const leftVisualMarkup = [cvPhotoSide === 'left' ? photoMarkup : '', cvQrSide === 'left' ? qrMarkup : ''].filter(Boolean).join('');
  const rightVisualMarkup = [cvPhotoSide === 'right' ? photoMarkup : '', cvQrSide === 'right' ? qrMarkup : ''].filter(Boolean).join('');
  const hasLeftVisuals = Boolean(leftVisualMarkup);
  const hasRightVisuals = Boolean(rightVisualMarkup);

  // Filter sections if specified by a multi-CV profile
  const includedSections = options.includedSections || template.sections || [
    'education', 'experience', 'research', 'publications', 'projects', 'training', 'awards', 'leadership', 'references'
  ];
  const isSecActive = (secKey) => includedSections.includes(secKey);
  const languageLevel = (language, fields) => {
    const level = fields
      .map((field) => language?.[field])
      .find((value) => typeof value === 'string' && value.trim());
    return escapeHtml(level || '-');
  };

  // Verified links bar
  const verifiedLinksArray = [
    links.linkedin ? `<a href="${sanitizeUrl(links.linkedin)}" target="_blank" rel="noopener">LinkedIn</a>` : '',
    links.orcid ? `<a href="${sanitizeUrl(links.orcid)}" target="_blank" rel="noopener">ORCID</a>` : '',
    links.researchgate ? `<a href="${sanitizeUrl(links.researchgate)}" target="_blank" rel="noopener">ResearchGate</a>` : '',
    links.scholar ? `<a href="${sanitizeUrl(links.scholar)}" target="_blank" rel="noopener">Google Scholar</a>` : '',
    links.osf ? `<a href="${sanitizeUrl(links.osf)}" target="_blank" rel="noopener">OSF Protocol</a>` : '',
    links.github ? `<a href="${sanitizeUrl(links.github)}" target="_blank" rel="noopener">GitHub</a>` : '',
    links.personalWebsite ? `<a href="${sanitizeUrl(links.personalWebsite)}" target="_blank" rel="noopener">Portfolio</a>` : ''
  ].filter(Boolean);

  const isEuropass = template.id === 'cv-acad-europass' || layout.type === 'europass-split';
  const isAcademicLayout = template.category === 'academic';
  const layoutClass = `cv-layout-${String(layout.type || 'classic-academic-single').replace(/[^a-z0-9-]/gi, '')}`;
  const sectionOrderCss = isAcademicLayout && !isEuropass
    ? template.sections
      .map((section, index) => `.${layoutClass} > [data-section="${section}"] { order: ${index + 2}; }`)
      .join('\n')
    : '';
  const academicLayoutCss = isAcademicLayout ? `
    .cv-academic-layout {
      display: flex;
      flex-direction: column;
    }
    .cv-academic-layout > [data-section] {
      width: 100%;
    }
    .cv-academic-layout > .cv-header-wrap {
      order: 0;
    }
    .cv-academic-layout > .cv-example-banner {
      order: 1;
    }
    .cv-academic-layout > [data-section="customSections"] {
      order: 100;
    }
    .cv-layout-classic-academic-single .cv-section-title {
      border-bottom-width: 1.5px;
    }
    .cv-layout-europass-split .cv-header-wrap {
      border-bottom: 2px solid var(--divider);
      padding-bottom: 10px;
    }
    .cv-layout-academic-student .cv-header-wrap {
      border-bottom: 2px solid var(--divider);
      padding-bottom: 9px;
    }
    .cv-layout-academic-student .cv-section-title {
      border: 0;
      border-left: 3px solid var(--primary);
      padding: 2px 0 2px 8px;
      text-transform: none;
      letter-spacing: 0;
    }
    .cv-layout-academic-graduate .cv-header-wrap {
      padding: 10px 12px;
      border-left: 5px solid var(--primary);
      background: #f8fafc;
    }
    .cv-layout-academic-graduate .cv-section-title {
      padding: 5px 8px;
      background: #ecfdf5;
      border-bottom: 0;
    }
    .cv-layout-academic-doctoral .cv-section-title {
      gap: 8px;
    }
    .cv-layout-academic-doctoral .cv-section-title::before {
      content: '';
      width: 8px;
      height: 8px;
      flex: 0 0 8px;
      background: var(--primary);
    }
    .cv-layout-academic-research .cv-entry-item {
      position: relative;
      margin-left: 4px;
      padding-left: 12px;
      border-left: 1px solid var(--divider);
    }
    .cv-layout-academic-research .cv-entry-item::before {
      content: '';
      position: absolute;
      top: 4px;
      left: -4px;
      width: 7px;
      height: 7px;
      border-radius: 50%;
      background: var(--primary);
    }
    .cv-layout-academic-research .cv-pub-item {
      padding-left: 10px;
      border-left: 2px solid var(--divider);
    }
    .cv-layout-academic-tenure {
      font-family: Georgia, serif;
    }
    .cv-layout-academic-tenure .cv-section-title {
      font-family: Georgia, serif;
      text-transform: none;
      letter-spacing: 0.3px;
      border-bottom: 3px double var(--divider);
    }
    .cv-layout-academic-clinical .cv-header-wrap {
      padding: 9px 12px;
      border-left: 4px solid var(--primary);
      background: #f0f9ff;
    }
    .cv-layout-academic-clinical > [data-section="skills"] ul {
      columns: 2;
      column-gap: 28px;
    }
    .cv-layout-academic-clinical .cv-section-title {
      color: #0c4a6e;
      border-bottom-width: 2px;
    }
    .cv-layout-biosketch-nih .cv-section-title {
      padding: 4px 8px;
      border-left: 4px solid var(--primary);
      border-bottom: 0;
      background: #f1f5f9;
    }
    .cv-layout-latex-minimal .cv-section-title {
      color: #111827;
      border-bottom: 1px solid #111827;
      text-transform: uppercase;
      letter-spacing: 1px;
    }
    .cv-layout-latex-minimal .cv-pub-badge {
      border-radius: 0;
      background: transparent;
      color: #111827;
      border: 1px solid #111827;
    }
    ${sectionOrderCss}
  ` : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="${viewportMetaContent}">
  <title>${escapeHtml(identity.fullName || 'Curriculum Vitae')} — ${escapeHtml(template.name)}</title>

  <!-- Typography -->
  <link rel="preconnect" href="https://fonts.googleapis.com">
  <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
  <link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800&family=JetBrains+Mono:wght@400;500&family=Space+Grotesk:wght@600;700&display=swap" rel="stylesheet">
  <link rel="stylesheet" href="https://cdnjs.cloudflare.com/ajax/libs/font-awesome/6.5.1/css/all.min.css">

  <style>
    :root {
      --primary: ${layout.primaryColor || '#0d9488'};
      --divider: ${layout.dividerColor || '#0d9488'};
      --accent: ${layout.accentColor || '#0284c7'};
      --font-heading: ${layout.fontHeading || "'Inter', sans-serif"};
      --font-body: ${layout.fontBody || "'Inter', sans-serif"};
      --font-mono: "'JetBrains Mono', monospace";
      --text-main: #0f172a;
      --text-sub: #334155;
      --text-muted: #64748b;
      --bg-page: #f8fafc;
      --bg-sheet: #ffffff;
      --sheet-width: 210mm;
      --sheet-min-height: 297mm;
    }

    *, *::before, *::after {
      box-sizing: border-box;
      margin: 0;
      padding: 0;
    }

    body {
      background-color: var(--bg-page);
      color: var(--text-main);
      font-family: var(--font-body);
      font-size: calc(10.5pt * var(--cv-font-scale, 1));
      line-height: 1.45;
      -webkit-font-smoothing: antialiased;
      display: flex;
      justify-content: center;
      padding: 24px 12px;
    }

    /* Standard A4 Paper Sheet Frame */
    .cv-sheet-container {
      width: var(--sheet-width);
      min-height: var(--sheet-min-height);
      background: var(--bg-sheet);
      padding: ${cvMarginMm}mm;
      box-shadow: 0 4px 20px rgba(0, 0, 0, 0.08);
      position: relative;
      --cv-font-scale: ${cvFontScale};
      --cv-photo-size: ${cvPhotoSize}px;
      --cv-qr-size: ${cvQrSize}px;
    }

    /* Header Layout */
    .cv-header-wrap {
      display: grid;
      grid-template-columns: minmax(0, 1fr);
      grid-template-areas: "main";
      align-items: start;
      gap: 14px;
      margin-bottom: 14px;
      ${layout.headerAlignment === 'center' ? 'text-align: center;' : 'text-align: left;'}
    }

    .cv-header-main {
      grid-area: main;
      min-width: 0;
    }

    .cv-header-wrap.cv-header-has-left-visuals {
      grid-template-columns: auto minmax(0, 1fr);
      grid-template-areas: "visual-left main";
    }

    .cv-header-wrap.cv-header-has-right-visuals {
      grid-template-columns: minmax(0, 1fr) auto;
      grid-template-areas: "main visual-right";
    }

    .cv-header-wrap.cv-header-has-left-visuals.cv-header-has-right-visuals {
      grid-template-columns: auto minmax(0, 1fr) auto;
      grid-template-areas: "visual-left main visual-right";
    }

    .cv-header-visuals-left { grid-area: visual-left; }
    .cv-header-visuals-right { grid-area: visual-right; }
    .cv-header-visuals {
      display: flex;
      align-items: flex-start;
      gap: 8px;
    }

    .cv-photo-corner {
      align-self: start;
    }

    .cv-photo-image {
      width: var(--cv-photo-size, 65px);
      height: calc(var(--cv-photo-size, 65px) * 1.2);
      object-fit: cover;
      border-radius: 4px;
      border: 1px solid var(--divider);
      display: block;
    }

    .cv-qr-corner {
      width: calc(var(--cv-qr-size, 76px) + 22px);
      max-width: 100%;
      text-align: center;
    }

    .cv-qr-frame {
      padding: 10px;
      background: #fff;
      border: 1px solid var(--divider);
      border-radius: 7px;
    }

    .cv-qr-frame svg {
      display: block;
      width: var(--cv-qr-size, 76px);
      height: var(--cv-qr-size, 76px);
    }

    .cv-qr-label {
      max-width: calc(var(--cv-qr-size, 76px) + 22px);
      font-size: calc(6.5pt * var(--cv-font-scale, 1));
      font-family: var(--font-mono);
      color: var(--text-muted);
      margin-top: 4px;
      text-transform: uppercase;
      letter-spacing: 0.5px;
      overflow-wrap: anywhere;
    }

    .cv-qr-error {
      max-width: calc(var(--cv-qr-size, 76px) + 22px);
      padding: 8px;
      border: 1px solid #ef4444;
      border-radius: 7px;
      color: #b91c1c;
      background: #fff7f7;
      font-size: calc(7pt * var(--cv-font-scale, 1));
      text-align: center;
    }

    .cv-name-title {
      font-family: var(--font-heading);
      font-size: calc(19pt * var(--cv-font-scale, 1));
      font-weight: 800;
      color: #0f172a;
      letter-spacing: -0.3px;
      line-height: 1.2;
      margin-bottom: 3px;
    }

    .cv-inst-line {
      font-size: calc(10pt * var(--cv-font-scale, 1));
      color: var(--text-sub);
      font-weight: 500;
      margin-bottom: 4px;
    }

    .cv-contact-row {
      font-size: calc(8.8pt * var(--cv-font-scale, 1));
      color: var(--text-muted);
      margin-bottom: 5px;
      overflow-wrap: anywhere;
    }
    .cv-contact-row a {
      color: var(--text-sub);
      text-decoration: none;
    }
    .cv-contact-row a:hover {
      color: var(--primary);
    }

    .cv-links-row {
      font-size: calc(8.5pt * var(--cv-font-scale, 1));
      display: flex;
      flex-wrap: wrap;
      overflow-wrap: anywhere;
      ${layout.headerAlignment === 'center' ? 'justify-content: center;' : 'justify-content: flex-start;'}
      gap: 10px;
    }
    .cv-links-row a {
      color: var(--primary);
      text-decoration: none;
      font-weight: 600;
    }
    .cv-links-row a:hover {
      text-decoration: underline;
    }

    ${academicLayoutCss}

    /* Section Headings */
    .cv-section-block {
      margin-top: 14px;
    }

    .cv-section-title {
      font-family: var(--font-heading);
      font-size: calc(11.5pt * var(--cv-font-scale, 1));
      font-weight: 700;
      color: var(--primary);
      text-transform: uppercase;
      letter-spacing: 0.6px;
      border-bottom: 1.5px solid var(--divider);
      padding-bottom: 3px;
      margin-bottom: 8px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }

    /* Item Entries */
    .cv-entry-item {
      margin-bottom: 10px;
    }

    .cv-entry-header {
      display: flex;
      align-items: baseline;
      justify-content: space-between;
      gap: 10px;
      margin-bottom: 2px;
    }

    .cv-entry-title {
      font-size: calc(10.5pt * var(--cv-font-scale, 1));
      font-weight: 700;
      color: var(--text-main);
    }

    .cv-entry-date {
      font-size: calc(9pt * var(--cv-font-scale, 1));
      font-weight: 600;
      color: var(--text-muted);
      white-space: nowrap;
      text-align: right;
    }

    .cv-entry-sub {
      font-size: calc(9.5pt * var(--cv-font-scale, 1));
      font-weight: 500;
      font-style: italic;
      color: var(--text-sub);
      margin-bottom: 3px;
    }

    .cv-entry-desc {
      font-size: calc(9.2pt * var(--cv-font-scale, 1));
      color: var(--text-sub);
      line-height: 1.45;
    }

    .cv-entry-bullets {
      list-style-type: disc;
      margin-left: 18px;
      margin-top: 2px;
      font-size: calc(9.2pt * var(--cv-font-scale, 1));
      color: var(--text-sub);
    }
    .cv-entry-bullets li {
      margin-bottom: 2px;
      line-height: 1.4;
    }

    /* Publications List */
    .cv-pub-item {
      margin-bottom: 7px;
      font-size: calc(9.2pt * var(--cv-font-scale, 1));
      line-height: 1.4;
    }
    .cv-pub-badge {
      font-size: calc(7.5pt * var(--cv-font-scale, 1));
      font-weight: 700;
      text-transform: uppercase;
      background: rgba(13, 148, 136, 0.12);
      color: var(--primary);
      padding: 1px 5px;
      border-radius: 3px;
      display: inline-block;
      margin-right: 4px;
    }
    .cv-pub-doi {
      font-family: var(--font-mono);
      font-size: calc(8pt * var(--cv-font-scale, 1));
      color: var(--text-muted);
    }

    /* Europass 2-Column Grid Specifics */
    ${isEuropass ? `
    .europass-grid-layout {
      display: grid;
      grid-template-columns: 64mm minmax(0, 1fr);
      gap: 16px;
      margin-top: 10px;
    }
    .europass-side-col {
      border-right: 1px solid #e2e8f0;
      padding-right: 14px;
    }
    .europass-main-col {
      padding-left: 4px;
    }
    .europass-languages-block {
      margin-top: 10px;
    }
    .cefr-grid-table {
      width: 100%;
      table-layout: fixed;
      border-collapse: collapse;
      font-size: calc(7pt * var(--cv-font-scale, 1));
      margin-top: 6px;
    }
    .cefr-grid-table th:first-child,
    .cefr-grid-table td:first-child {
      width: 20%;
    }
    .cefr-grid-table th, .cefr-grid-table td {
      border: 1px solid #cbd5e1;
      padding: 3px 2px;
      text-align: center;
      overflow-wrap: anywhere;
    }
    .cefr-grid-table th {
      background: #f1f5f9;
      font-weight: 600;
      line-height: 1.2;
    }
    .cefr-grid-table tbody th {
      text-align: left;
    }
    .cefr-skill-label {
      display: none;
    }
    .cefr-scale-note {
      margin-top: 5px;
      color: var(--text-muted);
      font-size: calc(7pt * var(--cv-font-scale, 1));
      line-height: 1.35;
    }
    ` : ''}

    /* References Grid */
    .cv-ref-grid {
      display: grid;
      grid-template-columns: repeat(2, 1fr);
      gap: 14px;
      margin-top: 6px;
    }
    .cv-ref-card {
      font-size: calc(9pt * var(--cv-font-scale, 1));
      line-height: 1.4;
    }
    .cv-ref-name {
      font-weight: 700;
      color: var(--text-main);
    }
    .cv-ref-sub {
      color: var(--text-muted);
    }

    /* Responsive Mobile Sheet Scaling */
    @media (max-width: 768px) {
      body {
        padding: 8px 4px;
      }
      .cv-sheet-container {
        width: 100% !important;
        min-height: auto !important;
        padding: 14px 12px !important;
        box-shadow: none !important;
      }
      .cv-entry-header {
        flex-direction: column;
        align-items: flex-start;
        gap: 2px;
      }
      .cv-entry-date {
        text-align: left;
      }
      ${isEuropass ? `
      .europass-grid-layout {
        display: flex;
        flex-direction: column;
      }
      .europass-side-col {
        border-right: none;
        border-bottom: 1px solid #e2e8f0;
        padding-right: 0;
        padding-bottom: 12px;
      }
      .cefr-grid-table {
        display: block;
        table-layout: auto;
      }
      .cefr-grid-table thead,
      .cefr-grid-table tbody {
        display: block;
      }
      .cefr-grid-table thead {
        display: none;
      }
      .cefr-grid-table tbody tr {
        display: grid;
        grid-template-columns: repeat(2, minmax(0, 1fr));
        gap: 4px;
      }
      .cefr-grid-table tbody tr + tr {
        margin-top: 8px;
      }
      .cefr-grid-table tbody th[scope="row"] {
        grid-column: 1 / -1;
        width: auto;
        padding: 7px;
        background: #f1f5f9;
      }
      .cefr-grid-table tbody td {
        display: flex;
        width: auto;
        min-width: 0;
        align-items: center;
        justify-content: space-between;
        gap: 6px;
        text-align: left;
      }
      .cefr-grid-table tbody td[colspan] {
        grid-column: 1 / -1;
        display: block;
      }
      .cefr-grid-table .cefr-skill-label {
        display: inline;
        font-size: calc(6.5pt * var(--cv-font-scale, 1));
        font-weight: 600;
        line-height: 1.2;
      }
      ` : ''}
      .cv-ref-grid {
        grid-template-columns: 1fr;
      }
    }

    @media (max-width: 560px) {
      .cv-header-wrap.cv-header-has-left-visuals.cv-header-has-right-visuals {
        grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
        grid-template-areas:
          "main main"
          "visual-left visual-right";
      }
      .cv-header-wrap.cv-header-has-left-visuals:not(.cv-header-has-right-visuals) {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas:
          "main"
          "visual-left";
      }
      .cv-header-wrap.cv-header-has-right-visuals:not(.cv-header-has-left-visuals) {
        grid-template-columns: minmax(0, 1fr);
        grid-template-areas:
          "main"
          "visual-right";
      }
      .cv-header-visuals-left,
      .cv-header-visuals-right {
        justify-self: center;
        margin-top: 4px;
      }
      .cv-header-visuals { justify-content: center; }
    }

    /* Vector Print Integration */
    ${VECTOR_PRINT_CSS}
    @page { margin: ${cvMarginMm}mm; }
    ${isDemoMode ? getDemoLockHeadCss() : ''}
  </style>
</head>
<body class="${isDemoMode ? 'demo-view-only' : ''}">
  ${isDemoMode ? getDemoLockOverlayHtml() : ''}

  <main class="cv-sheet-container ${layoutClass}${isAcademicLayout && !isEuropass ? ' cv-academic-layout' : ''}" id="cv-root">

    <!-- Top Header -->
    <header class="cv-header-wrap${layout.headerAlignment === 'center' ? ' cv-header-centered' : ''}${hasPhoto ? ' cv-header-has-photo' : ''}${hasQrVisual ? ' cv-header-has-qr' : ''}${hasLeftVisuals ? ' cv-header-has-left-visuals' : ''}${hasRightVisuals ? ' cv-header-has-right-visuals' : ''}">
      ${hasLeftVisuals ? `<div class="cv-header-visuals cv-header-visuals-left">${leftVisualMarkup}</div>` : ''}

      <div class="cv-header-main">
        <h1 class="cv-name-title">${escapeHtml(identity.fullName || identity.shortName || 'Your Full Name')}</h1>
        <div class="cv-inst-line">${escapeHtml(identity.institution || identity.roleBadge || identity.tagline || '')}</div>

        <div class="cv-contact-row">
          ${identity.email ? `<span>Email: <a href="mailto:${escapeHtml(identity.email)}">${escapeHtml(identity.email)}</a></span>` : ''}
          ${identity.emailUniversity ? ` &bull; <span><a href="mailto:${escapeHtml(identity.emailUniversity)}">${escapeHtml(identity.emailUniversity)}</a></span>` : ''}
          ${identity.phone ? ` &bull; <span>Cell: ${escapeHtml(identity.phone)}</span>` : ''}
          ${identity.location?.rawAddress || identity.location?.city ? ` &bull; <span>${escapeHtml(identity.location.rawAddress || identity.location.city)}</span>` : ''}
        </div>

        ${verifiedLinksArray.length ? `
          <div class="cv-links-row">
            ${verifiedLinksArray.join(' &bull; ')}
          </div>
        ` : ''}
      </div>

      ${hasRightVisuals ? `<div class="cv-header-visuals cv-header-visuals-right">${rightVisualMarkup}</div>` : ''}
    </header>

    ${!isEuropass && isSecActive('skills') && skillNames.length ? `
      <section class="cv-section-block" data-section="skills">
        <h2 class="cv-section-title">Key Skills</h2>
        <ul class="cv-entry-bullets">
          ${skillNames.map((skill) => `<li>${escapeHtml(skill)}</li>`).join('')}
        </ul>
      </section>
    ` : ''}

    ${isEuropass ? `
    <!-- Europass Structured Two-Column View -->
    <section class="cv-section-block europass-languages-block" data-section="languages">
      <h2 class="cv-section-title">Languages</h2>
      <table class="cefr-grid-table" aria-label="CEFR language proficiency">
        <thead>
          <tr>
            <th scope="col">Language</th>
            <th scope="col">Listening</th>
            <th scope="col">Reading</th>
            <th scope="col">Spoken interaction</th>
            <th scope="col">Spoken production</th>
            <th scope="col">Writing</th>
          </tr>
        </thead>
        <tbody>
          ${languages.length ? languages.map((lang) => `
          <tr>
            <th scope="row"><strong>${escapeHtml(lang.name || lang.language || '')}</strong></th>
            <td><span class="cefr-skill-label">Listening</span>${languageLevel(lang, ['listening', 'listen'])}</td>
            <td><span class="cefr-skill-label">Reading</span>${languageLevel(lang, ['reading', 'read'])}</td>
            <td><span class="cefr-skill-label">Spoken interaction</span>${languageLevel(lang, ['spokenInteraction', 'speakInteraction', 'speak'])}</td>
            <td><span class="cefr-skill-label">Spoken production</span>${languageLevel(lang, ['spokenProduction', 'speakProduction', 'speak'])}</td>
            <td><span class="cefr-skill-label">Writing</span>${languageLevel(lang, ['writing', 'write'])}</td>
          </tr>`).join('') : `
          <tr>
            <td colspan="6" style="color: var(--text-muted);">No language proficiency entered. Add languages in the Visual Editor.</td>
          </tr>`}
        </tbody>
      </table>
      <p class="cefr-scale-note">CEFR: A1-A2 basic, B1-B2 independent, C1-C2 proficient.</p>
    </section>
    <div class="europass-grid-layout">
      <aside class="europass-side-col">
        <section class="cv-section-block" data-section="skills">
          <h2 class="cv-section-title">Digital Skills</h2>
          <ul class="cv-entry-bullets" style="margin-left: 14px;">
            ${(() => {
              const allSkills = Object.values(skills || {})
                .flatMap((cat) => Array.isArray(cat?.skills) ? cat.skills.map((s) => (typeof s === 'string' ? s : s.name)) : [])
                .filter(Boolean);
              if (allSkills.length) {
                return allSkills.slice(0, 8).map((s) => `<li>${escapeHtml(s)}</li>`).join('');
              }
              return isDemoMode
                ? '<li>Python, R, SQL</li><li>GeoPandas &amp; Matplotlib</li><li>FastAPI &amp; React</li><li>Docker &amp; Linux</li>'
                : '<li>Add technical skills in Visual Editor</li>';
            })()}
          </ul>
        </section>
      </aside>

      <div class="europass-main-col">
    ` : ''}

    <!-- 1. Academic Background -->
    ${isSecActive('education') && education.length ? `
      <section class="cv-section-block" data-section="education">
        <h2 class="cv-section-title">Academic Background</h2>
        ${education.map((edu) => `
          <div class="cv-entry-item">
            <div class="cv-entry-header">
              <span class="cv-entry-title">${escapeHtml(edu.degree)}</span>
              <span class="cv-entry-date">${escapeHtml(edu.period || '')}</span>
            </div>
            <div class="cv-entry-sub">${renderRichTextHtml(edu.institution)}</div>
            ${edu.details ? `<div class="cv-entry-desc">${renderRichTextHtml(edu.details)}</div>` : ''}
            ${edu.highlights && edu.highlights.length ? `
              <ul class="cv-entry-bullets">
                ${edu.highlights.map((h) => `<li>${escapeHtml(h)}</li>`).join('')}
              </ul>
            ` : ''}
          </div>
        `).join('')}
      </section>
    ` : ''}

    ${isSecActive('experience') && workExperience.length ? `
      <section class="cv-section-block" data-section="experience">
        <h2 class="cv-section-title">Professional Experience</h2>
        ${workExperience.map((entry) => `
          <div class="cv-entry-item">
            <div class="cv-entry-header">
              <span class="cv-entry-title">${escapeHtml(entry.position || '')}</span>
              <span class="cv-entry-date">${escapeHtml(entry.period || '')}</span>
            </div>
            ${entry.employer || entry.location ? `<div class="cv-entry-sub">${escapeHtml([entry.employer, entry.location].filter(Boolean).join(', '))}</div>` : ''}
            ${entry.summary ? `<div class="cv-entry-desc">${renderRichTextHtml(entry.summary)}</div>` : ''}
          </div>
        `).join('')}
      </section>
    ` : ''}

    <!-- 2. Research Work Involved -->
    ${isSecActive('research') && research.length ? `
      <section class="cv-section-block" data-section="research">
        <h2 class="cv-section-title">Research Work Involved</h2>
        ${research.map((res) => `
          <div class="cv-entry-item">
            <div class="cv-entry-header">
              <span class="cv-entry-title">${escapeHtml(res.role || 'Investigator')} &bull; ${escapeHtml(res.title)}</span>
              <span class="cv-entry-date">${escapeHtml(res.period || '')}</span>
            </div>
            ${res.institution ? `<div class="cv-entry-sub">${escapeHtml(res.institution)}</div>` : ''}
            ${res.summary ? `<div class="cv-entry-desc">${renderRichTextHtml(res.summary)}</div>` : ''}
            ${res.tags && res.tags.length ? `
              <div style="font-size: calc(8pt * var(--cv-font-scale, 1)); color: var(--text-muted); margin-top: 2px;">
                Keywords: ${res.tags.map((t) => escapeHtml(t)).join(', ')}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </section>
    ` : ''}

    <!-- 3. Publications & Conference Papers -->
    ${isSecActive('publications') && publications.length ? `
      <section class="cv-section-block" data-section="publications">
        <h2 class="cv-section-title">Publications &amp; Scientific Protocols</h2>
        ${publications.map((pub) => `
          <div class="cv-pub-item">
            <span class="cv-pub-badge">${escapeHtml(pub.status || 'Published')}</span>
            <strong>${renderRichTextHtml(pub.title)}</strong> (${escapeHtml(pub.year || '')}).
            ${pub.authors ? `<span>${escapeHtml(pub.authors)}.</span> ` : ''}
            ${pub.journal ? `<em>${escapeHtml(pub.journal)}.</em> ` : ''}
            ${pub.doi ? `<span class="cv-pub-doi">DOI: <a href="https://doi.org/${escapeHtml(pub.doi)}" target="_blank">${escapeHtml(pub.doi)}</a></span>` : ''}
          </div>
        `).join('')}
      </section>
    ` : ''}

    <!-- 4. Scientific Platforms & Software -->
    ${isSecActive('projects') && projects.length ? `
      <section class="cv-section-block" data-section="projects">
        <h2 class="cv-section-title">Scientific &amp; Software Platforms</h2>
        ${projects.map((p) => `
          <div class="cv-entry-item">
            <div class="cv-entry-header">
              <span class="cv-entry-title">${escapeHtml(p.title)}</span>
              <span class="cv-entry-date">${escapeHtml(p.category || 'Platform')}</span>
            </div>
            ${p.badge ? `<div class="cv-entry-sub">${escapeHtml(p.badge)}</div>` : ''}
            ${p.description ? `<div class="cv-entry-desc">${renderRichTextHtml(p.description)}</div>` : ''}
            ${p.linkDemo || p.linkCode ? `
              <div style="font-size: calc(8.5pt * var(--cv-font-scale, 1)); margin-top: 2px;">
                ${p.linkDemo ? `<a href="${sanitizeUrl(p.linkDemo)}" target="_blank" style="color: var(--primary); margin-right: 8px;">Live Platform</a>` : ''}
                ${p.linkCode ? `<a href="${sanitizeUrl(p.linkCode)}" target="_blank" style="color: var(--text-muted);">Repository</a>` : ''}
              </div>
            ` : ''}
          </div>
        `).join('')}
      </section>
    ` : ''}

    <!-- 5. Training & Certifications -->
    ${isSecActive('training') && certifications.length ? `
      <section class="cv-section-block" data-section="training">
        <h2 class="cv-section-title">Training &amp; Professional Certifications</h2>
        <ul class="cv-entry-bullets">
          ${certifications.map((c) => `
            <li>
              <strong>${escapeHtml(c.title)}</strong> &bull; ${escapeHtml(c.issuer || '')} (${escapeHtml(c.date || '')})
              ${c.credentialUrl && c.credentialUrl !== '#' ? ` &mdash; <a href="${sanitizeUrl(c.credentialUrl)}" target="_blank" style="font-size: calc(8pt * var(--cv-font-scale, 1)); color: var(--primary);">Verify</a>` : ''}
            </li>
          `).join('')}
        </ul>
      </section>
    ` : ''}

    <!-- 6. Awards and Activities -->
    ${isSecActive('awards') && awards.length ? `
      <section class="cv-section-block" data-section="awards">
        <h2 class="cv-section-title">Awards &amp; Scientific Honors</h2>
        <ul class="cv-entry-bullets">
          ${awards.map((a) => `
            <li>
              <strong>${escapeHtml(a.title)}</strong> &bull; ${escapeHtml(a.issuer || '')} (${escapeHtml(a.year || '')})
              ${a.description ? `<div style="font-size: calc(8.8pt * var(--cv-font-scale, 1)); color: var(--text-muted);">${renderRichTextHtml(a.description)}</div>` : ''}
            </li>
          `).join('')}
        </ul>
      </section>
    ` : ''}

    <!-- 7. Leadership and Affiliations -->
    ${isSecActive('leadership') && (leadership.length || volunteering.length) ? `
      <section class="cv-section-block" data-section="leadership">
        <h2 class="cv-section-title">Leadership &amp; Affiliations</h2>
        <ul class="cv-entry-bullets">
          ${leadership.map((l) => `
            <li>
              <strong>${escapeHtml(l.role)}</strong> &bull; ${escapeHtml(l.organization || '')} (${escapeHtml(l.period || '')})
              ${l.description ? `<span style="color: var(--text-muted);"> &mdash; ${renderRichTextHtml(l.description)}</span>` : ''}
            </li>
          `).join('')}
          ${volunteering.map((v) => `
            <li>
              <strong>${escapeHtml(v.role)}</strong> &bull; ${escapeHtml(v.organization || '')} (${escapeHtml(v.period || '')})
              ${v.description ? `<span style="color: var(--text-muted);"> &mdash; ${renderRichTextHtml(v.description)}</span>` : ''}
            </li>
          `).join('')}
        </ul>
      </section>
    ` : ''}

    <!-- 8. References -->
    ${isSecActive('references') && references.length ? `
      <section class="cv-section-block" data-section="references">
        <h2 class="cv-section-title">Academic References</h2>
        <div class="cv-ref-grid">
          ${references.map((ref) => `
            <div class="cv-ref-card">
              <div class="cv-ref-name">${escapeHtml(ref.name)}</div>
              <div class="cv-ref-sub">${escapeHtml(ref.designation || '')}</div>
              <div class="cv-ref-sub">${escapeHtml(ref.institution || '')}</div>
              ${ref.email ? `<div>Email: <a href="mailto:${escapeHtml(ref.email)}">${escapeHtml(ref.email)}</a></div>` : ''}
              ${ref.phone ? `<div>Phone: ${escapeHtml(ref.phone)}</div>` : ''}
            </div>
          `).join('')}
        </div>
      </section>
    ` : ''}

    ${isEuropass ? `
      </div><!-- /.europass-main-col -->
    </div><!-- /.europass-grid-layout -->
    ` : ''}

    ${customSections.length ? customSections.map((sec) => `
      <section class="cv-section-block" data-section="customSections">
        <h2 class="cv-section-title">${escapeHtml(sec.title || 'Additional Section')}</h2>
        ${Array.isArray(sec.items) && sec.items.length ? `
          <ul class="cv-entry-bullets">
            ${sec.items.map((item) => `<li>${escapeHtml(typeof item === 'string' ? item : (item.title || item.description || ''))}</li>`).join('')}
          </ul>
        ` : (sec.content ? `<div class="cv-entry-desc">${renderRichTextHtml(sec.content)}</div>` : '')}
      </section>
    `).join('') : ''}

  </main>

  ${isDemoMode ? `<script>${getDemoLockScript()}</script>` : ''}

</body>
</html>`;
}
