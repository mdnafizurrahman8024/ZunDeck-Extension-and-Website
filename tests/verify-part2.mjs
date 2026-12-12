import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { CV_CATALOG, getCvTemplateById, getCvTemplatesByCategory } from '../core/templates/cv-catalog.js';
import { renderCvHtml } from '../core/engines/cv-engine.js';
import { renderPortfolioHtml } from '../core/engines/portfolio-engine.js';
import { exportLetterDocx, renderLetterHtml } from '../core/exporters/letter-exporter.js';
import { LivePreviewController } from '../core/ui/live-preview.js';
import { generateDocxBlob, generateResumeDocxBlob } from '../core/exporters/docx-exporter.js';
import { generateQrSvg, generateQrMatrix, QR_MAX_BYTES } from '../core/utils/qr-generator.js';
import { renderRichTextHtml, renderRichTextDocx, richTextEditorValue, richTextPlainText, richTextRuleAtPosition } from '../core/utils/rich-text.js';
import { runAtsXRay } from '../core/engines/ats-xray.js';
import { getCvProfiles, createCvProfile, syncCvToMaster, pullMasterToCv } from '../core/engines/cv-profile-manager.js';
import { cloneDesignWithBlankData } from '../core/schema/profile-schema.js';
import { getCvTemplateSampleProfile } from '../core/data/cv-template-samples.js';
import fallbackData from '../core/data/mother-fallback.json' with { type: 'json' };

function decodeGeneratedQrMatrix(matrix) {
  const size = matrix.length;
  const version = (size - 17) / 4;
  const dataCodewords = version === 3 ? 55 : (version === 4 ? 80 : 108);
  const eccCodewords = version === 3 ? 15 : (version === 4 ? 20 : 26);
  const reserved = Array.from({ length: size }, () => new Array(size).fill(false));
  const reserve = (row, col) => {
    if (row >= 0 && row < size && col >= 0 && col < size) reserved[row][col] = true;
  };

  for (const [row, col] of [[0, 0], [0, size - 7], [size - 7, 0]]) {
    for (let dr = -1; dr <= 7; dr++) {
      for (let dc = -1; dc <= 7; dc++) reserve(row + dr, col + dc);
    }
  }
  const alignment = size - 7;
  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) reserve(alignment + dr, alignment + dc);
  }
  for (let i = 8; i < size - 8; i++) {
    reserve(6, i);
    reserve(i, 6);
  }
  for (let col = 0; col <= 8; col++) if (col !== 6) reserve(8, col);
  for (let row = 7; row >= 0; row--) if (row !== 6) reserve(row, 8);
  for (let row = size - 1; row >= size - 7; row--) reserve(row, 8);
  for (let col = size - 8; col < size; col++) reserve(8, col);
  reserve(4 * version + 9, 8);

  const bits = [];
  let direction = -1;
  for (let col = size - 1; col > 0; col -= 2) {
    if (col === 6) col--;
    for (let step = 0; step < size; step++) {
      const row = direction === -1 ? size - 1 - step : step;
      for (const c of [col, col - 1]) {
        if (!reserved[row][c]) bits.push(matrix[row][c] ^ (((row + c) % 2 === 0) ? 1 : 0));
      }
    }
    direction = -direction;
  }

  const totalCodewords = dataCodewords + eccCodewords;
  const codewords = [];
  for (let i = 0; i < totalCodewords * 8; i += 8) {
    codewords.push(bits.slice(i, i + 8).reduce((value, bit) => (value << 1) | bit, 0));
  }
  const dataBits = codewords.slice(0, dataCodewords).flatMap((byte) =>
    Array.from({ length: 8 }, (_, bit) => (byte >> (7 - bit)) & 1)
  );
  assert.equal(dataBits.slice(0, 4).join(''), '0100', 'QR payload uses byte mode');
  const exp = new Uint8Array(512);
  const log = new Uint8Array(256);
  let x = 1;
  for (let i = 0; i < 255; i++) {
    exp[i] = x;
    exp[i + 255] = x;
    log[x] = i;
    x <<= 1;
    if (x & 256) x ^= 0x11d;
  }
  const multiply = (a, b) => a === 0 || b === 0 ? 0 : exp[log[a] + log[b]];
  const syndromes = [];
  for (let root = 0; root < eccCodewords; root++) {
    let syndrome = 0;
    for (const byte of codewords) syndrome = multiply(syndrome, exp[root]) ^ byte;
    syndromes.push(syndrome);
  }

  const byteLength = dataBits.slice(4, 12).reduce((value, bit) => (value << 1) | bit, 0);
  const payload = [];
  for (let i = 0; i < byteLength; i++) {
    payload.push(dataBits.slice(12 + i * 8, 20 + i * 8).reduce((value, bit) => (value << 1) | bit, 0));
  }
  return { payload: new TextDecoder().decode(new Uint8Array(payload)), syndromes, dataCodewords: codewords.slice(0, dataCodewords) };
}

function expectedQrDataCodewords(text, count) {
  const bytes = new TextEncoder().encode(text);
  const bits = [0, 1, 0, 0];
  for (let bit = 7; bit >= 0; bit--) bits.push((bytes.length >> bit) & 1);
  for (const byte of bytes) for (let bit = 7; bit >= 0; bit--) bits.push((byte >> bit) & 1);
  while (bits.length % 8) bits.push(0);
  const words = [];
  for (let i = 0; i < bits.length; i += 8) words.push(bits.slice(i, i + 8).reduce((value, bit) => (value << 1) | bit, 0));
  for (let i = 0; words.length < count; i++) words.push(i % 2 ? 0x11 : 0xec);
  return words;
}

function readDocxDocumentXml(buffer) {
  let offset = 0;
  while (buffer.readUInt32LE(offset) === 0x04034b50) {
    const method = buffer.readUInt16LE(offset + 8);
    const compressedSize = buffer.readUInt32LE(offset + 18);
    const nameLength = buffer.readUInt16LE(offset + 26);
    const extraLength = buffer.readUInt16LE(offset + 28);
    const dataStart = offset + 30 + nameLength + extraLength;
    const name = buffer.toString('utf8', offset + 30, offset + 30 + nameLength);
    if (name === 'word/document.xml') {
      const compressedData = buffer.subarray(dataStart, dataStart + compressedSize);
      return (method === 8 ? inflateRawSync(compressedData) : compressedData).toString('utf8');
    }
    offset = dataStart + compressedSize;
  }
  throw new Error('DOCX archive did not contain word/document.xml');
}

test('CV Catalog contains 30 distinct role templates across 3 categories', () => {
  assert.equal(CV_CATALOG.length, 30);
  const academic = getCvTemplatesByCategory('academic');
  const corporate = getCvTemplatesByCategory('corporate');
  const tech = getCvTemplatesByCategory('tech');

  assert.equal(academic.length, 10, 'Must have 10 academic templates');
  assert.equal(corporate.length, 10, 'Must have 10 corporate templates');
  assert.equal(tech.length, 10, 'Must have 10 tech templates');

  const flagship = CV_CATALOG[0];
  assert.equal(flagship.id, 'cv-acad-flagship');
  assert.equal(flagship.isRecommended, true);

  const europass = CV_CATALOG[1];
  assert.equal(europass.id, 'cv-acad-europass');
});

test('renderCvHtml renders successfully for every one of the 30 templates', () => {
  for (const tpl of CV_CATALOG) {
    const html = renderCvHtml(fallbackData, { templateId: tpl.id, showQr: true, isDemoMode: true });
    assert.ok(html.includes('<!DOCTYPE html>'), `Template ${tpl.id} missing doctype`);
    assert.ok(html.includes('Md. Nafizur Rahman'), `Template ${tpl.id} missing the active profile name`);
    assert.ok(html.includes('cv-sheet-container'), `Template ${tpl.id} missing sheet container`);
    if (tpl.sections.includes('skills')) {
      const expectedSkillsHeading = tpl.id === 'cv-acad-europass' ? 'Digital Skills' : 'Key Skills';
      assert.ok(html.includes(expectedSkillsHeading), `Template ${tpl.id} missing its skills section`);
    }
  }
});

test('academic CV templates render distinct layouts in their configured section order', () => {
  const academicTemplates = getCvTemplatesByCategory('academic');
  assert.equal(new Set(academicTemplates.map((template) => template.layout.type)).size, 10);

  for (const template of academicTemplates) {
    const html = renderCvHtml(fallbackData, {
      templateId: template.id,
      showQr: false,
      isDemoMode: false
    });
    const layoutClass = `cv-layout-${template.layout.type}`;
    assert.ok(html.includes(layoutClass), `${template.id} is missing its layout class`);
    assert.ok(html.includes(`.${layoutClass}`), `${template.id} is missing layout-specific CSS`);

    if (template.id !== 'cv-acad-europass') {
      template.sections.forEach((section, index) => {
        assert.ok(
          html.includes(`.${layoutClass} > [data-section="${section}"] { order: ${index + 2}; }`),
          `${template.id} ignored the configured order for ${section}`
        );
      });
    }
  }
});

test('all CV template previews use the active profile', () => {
  const academicTemplate = CV_CATALOG.find((template) => template.category === 'academic' && !template.isRecommended);
  const academicPreview = renderCvHtml(fallbackData, { templateId: academicTemplate.id, isDemoMode: true, showQr: false });
  assert.ok(academicPreview.includes('Md. Nafizur Rahman'));
  assert.ok(!academicPreview.includes('Alex Morgan'));

  const recommendedPreview = renderCvHtml(fallbackData, { templateId: 'cv-acad-flagship', isDemoMode: true, showQr: false });
  assert.ok(recommendedPreview.includes('Md. Nafizur Rahman'));
  assert.ok(!recommendedPreview.includes('Alex Morgan'));

  const blankWorkspace = cloneDesignWithBlankData(fallbackData, { cvTemplateId: academicTemplate.id });
  const editorOutput = renderCvHtml(blankWorkspace, { templateId: academicTemplate.id, isDemoMode: false, showQr: false });
  assert.ok(!editorOutput.includes('Alex Morgan'));
  assert.ok(!editorOutput.includes('Sample article: Measuring pollinator diversity'));
});

test('Work Experience is available in all templates and respects per-CV section toggles', () => {
  const profile = {
    ...fallbackData,
    workExperience: [{
      position: 'Research Associate',
      employer: 'Northstar Institute',
      location: 'Berlin, Germany',
      period: '2022 – Present',
      summary: 'Led field studies and reported measurable outcomes.'
    }]
  };

  for (const tpl of CV_CATALOG) {
    assert.ok(tpl.sections.includes('experience'), `${tpl.id} should support Work Experience`);
    const html = renderCvHtml(profile, { templateId: tpl.id, showQr: false, isDemoMode: false });
    assert.ok(html.includes('Professional Experience'), `${tpl.id} should render the section`);
    assert.ok(html.includes('Research Associate'), `${tpl.id} should render the position`);
    assert.ok(html.includes('Northstar Institute'), `${tpl.id} should render the employer`);
  }

  const hidden = renderCvHtml(profile, {
    templateId: 'cv-acad-europass',
    includedSections: CV_CATALOG[1].sections.filter((section) => section !== 'experience'),
    showQr: false,
    isDemoMode: false
  });
  assert.ok(!hidden.includes('Professional Experience'));
});

test('cv-acad-flagship faithfully renders verified links, dates and publications', () => {
  const html = renderCvHtml(fallbackData, { templateId: 'cv-acad-flagship', showQr: true });
  assert.ok(html.includes('Academic Background'));
  assert.ok(html.includes('Research Work Involved'));
  assert.ok(html.includes('Publications &amp; Scientific Protocols'));
  assert.ok(html.includes('Scientific &amp; Software Platforms'));
  assert.ok(html.includes('Training &amp; Professional Certifications'));
  assert.ok(html.includes('LinkedIn'));
  assert.ok(html.includes('ORCID'));
  assert.ok(html.includes('cv-smart-qr-svg'));
});

test('CV header reserves separate space for the photo and portfolio QR code', () => {
  const profile = {
    ...fallbackData,
    identity: { ...fallbackData.identity, cvPhoto: 'https://example.org/profile.jpg' },
    links: { ...fallbackData.links, personalWebsite: 'https://demo.example.org/home' },
    displayConfig: {
      ...fallbackData.displayConfig,
      cvQr: { content: 'https://portfolio.example.org/alex', label: 'Research Portfolio' }
    }
  };
  const html = renderCvHtml(profile, {
    templateId: 'cv-acad-flagship',
    showQr: true,
    showPhoto: true,
    isDemoMode: false
  });

  assert.ok(html.includes('cv-header-has-photo cv-header-has-qr'));
  assert.ok(html.includes('<div class="cv-photo-corner">'));
  assert.ok(html.indexOf('<div class="cv-photo-corner">') < html.indexOf('<div class="cv-header-main">'));
  assert.ok(html.indexOf('<div class="cv-header-main">') < html.indexOf('<div class="cv-qr-corner">'));
  assert.ok(html.includes('<div class="cv-header-main">'));
  assert.match(html, /\.cv-header-wrap\.cv-header-has-left-visuals\.cv-header-has-right-visuals\s*\{\s*grid-template-columns: auto minmax\(0, 1fr\) auto;\s*grid-template-areas: "visual-left main visual-right";/);
  assert.match(html, /@media \(max-width: 560px\) \{[\s\S]*?grid-template-areas:\s*"main main"\s*"visual-left visual-right";/);
  assert.ok(html.includes('<div class="cv-qr-frame">'));
  assert.ok(html.includes('aria-label="QR Code to https://portfolio.example.org/alex"'));
  assert.ok(html.includes('>Research Portfolio</div>'));
  assert.ok(!html.includes('Live Evidence'));
  assert.ok(!html.includes('right: 95px'));

  const demoSampleHtml = renderCvHtml(profile, {
    templateId: 'cv-acad-europass',
    showQr: true,
    isDemoMode: true
  });
  assert.ok(demoSampleHtml.includes('aria-label="QR Code to https://demo.example.org/home"'));
});

test('mobile CV live preview uses a phone-width viewport', () => {
  const preview = new LivePreviewController({
    mode: 'cv',
    viewport: 'mobile',
    profile: fallbackData,
    isDemoMode: false,
    showQr: true,
    showPhoto: true
  });
  const html = preview.generateHtml();

  assert.ok(html.includes('<meta name="viewport" content="width=390, initial-scale=1.0">'));
  assert.match(html, /@media \(max-width: 560px\) \{[\s\S]*?grid-template-areas:\s*"main main"\s*"visual-left visual-right";/);
});

test('CV QR payload rejects unsupported length instead of silently truncating', () => {
  const maxPayload = 'x'.repeat(QR_MAX_BYTES);
  assert.equal(generateQrMatrix(maxPayload).length, 37);
  assert.throws(() => generateQrMatrix(`${maxPayload}x`), {
    name: 'RangeError',
    message: `QR payload exceeds the ${QR_MAX_BYTES}-byte capacity.`
  });

  const profile = {
    ...fallbackData,
    displayConfig: {
      ...fallbackData.displayConfig,
      cvQr: { content: 'x'.repeat(QR_MAX_BYTES + 1), label: 'Too long' }
    }
  };
  const html = renderCvHtml(profile, { showQr: true, isDemoMode: false });
  assert.ok(html.includes(`QR content is ${QR_MAX_BYTES + 1} bytes. Maximum is ${QR_MAX_BYTES}.`));
  assert.ok(!html.includes('cv-smart-qr-svg'));
});

test('generated portfolio QR matrices decode their payload and pass Reed-Solomon checks', () => {
  const payloads = [
    'https://mdnafizurrahman8024.github.io/',
    'x'.repeat(54),
    'x'.repeat(79),
    'x'.repeat(QR_MAX_BYTES)
  ];
  for (const payload of payloads) {
    const matrix = generateQrMatrix(payload);
    const decoded = decodeGeneratedQrMatrix(matrix);
    const dataCodewordCount = matrix.length === 29 ? 55 : (matrix.length === 33 ? 80 : 108);
    assert.equal(decoded.payload, payload);
    assert.deepEqual(decoded.dataCodewords, expectedQrDataCodewords(payload, dataCodewordCount));
    assert.ok(decoded.syndromes.every((syndrome) => syndrome === 0), `Reed–Solomon check failed for ${payload.length}-byte QR`);
  }
});

test('cv-acad-europass renders an editable five-skill CEFR language table', () => {
  const profile = {
    ...fallbackData,
    languages: [
      { name: 'Bengali', listening: 'C2', reading: 'C2', spokenInteraction: 'C2', spokenProduction: 'C2', writing: 'C2' },
      { name: 'English', listen: 'C1', read: 'C1', speak: 'B2', write: 'B1' }
    ]
  };
  const html = renderCvHtml(profile, { templateId: 'cv-acad-europass', showQr: true, isDemoMode: false });

  assert.ok(html.includes('cefr-grid-table'));
  assert.ok(html.includes('Bengali'));
  assert.ok(html.includes('English'));
  assert.ok(html.includes('Listening'));
  assert.ok(html.includes('Reading'));
  assert.ok(html.includes('Spoken interaction'));
  assert.ok(html.includes('Spoken production'));
  assert.ok(html.includes('Writing'));
  assert.ok(
    html.indexOf('<section class="cv-section-block europass-languages-block">') <
      html.indexOf('<div class="europass-grid-layout">')
  );
  assert.ok(html.includes('grid-template-columns: repeat(2, minmax(0, 1fr));'));
  assert.match(html, /<span class="cefr-skill-label">Spoken interaction<\/span>B2/);
  assert.match(html, /<span class="cefr-skill-label">Spoken production<\/span>B2/);
  assert.match(html, /<span class="cefr-skill-label">Writing<\/span>B1/);
});

test('Europass CV does not invent language ratings when none are provided', () => {
  const html = renderCvHtml(
    { ...fallbackData, languages: [] },
    { templateId: 'cv-acad-europass', showQr: false, isDemoMode: false }
  );

  assert.ok(html.includes('No language proficiency entered.'));
  assert.ok(html.includes('Add languages in the Visual Editor.'));
  assert.ok(!html.includes('<strong>Bengali</strong>'));
  assert.ok(!html.includes('<strong>English</strong>'));
});

test('renderCvHtml escapes XSS vectors cleanly', () => {
  const malicious = {
    ...fallbackData,
    identity: {
      ...fallbackData.identity,
      fullName: '<script>alert("xss")</script>Nafiz'
    }
  };
  const html = renderCvHtml(malicious, { templateId: 'cv-acad-flagship' });
  assert.ok(!html.includes('<script>alert("xss")</script>'));
  assert.ok(html.includes('&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;'));
});

test('generateDocxBlob produces valid OpenXML ZIP archive with document.xml', () => {
  const docxBuf = generateDocxBlob(fallbackData);
  assert.ok(Buffer.isBuffer(docxBuf));
  assert.ok(docxBuf.length > 500, 'DOCX buffer must be non-empty');
  // Check PK ZIP magic header 0x04034b50 ('PK\x03\x04')
  assert.equal(docxBuf.readUInt32LE(0), 0x04034b50);
  const str = docxBuf.toString('latin1');
  assert.ok(str.includes('word/document.xml'));
  assert.ok(str.includes('[Content_Types].xml'));
});

test('academic CV DOCX follows the selected layout and section order', () => {
  const sample = getCvTemplateSampleProfile('academic');
  sample.displayConfig = { cvStyle: { fontScale: 110, marginMm: 18 } };
  const researchXml = readDocxDocumentXml(generateDocxBlob(sample, { templateId: 'cv-acad-postdoc' }));
  const europassXml = readDocxDocumentXml(generateDocxBlob(sample, { templateId: 'cv-acad-europass' }));

  assert.ok(researchXml.includes('Publications &amp; Protocols'));
  assert.ok(
    researchXml.indexOf('Research Work &amp; Scientific Appointments') < researchXml.indexOf('Publications &amp; Protocols')
      && researchXml.indexOf('Publications &amp; Protocols') < researchXml.indexOf('Academic Background'),
    'postdoctoral CV should lead with research and publications'
  );
  assert.ok(researchXml.includes('Research Assistant'));
  assert.ok(europassXml.includes('<w:jc w:val="left"/>'));
  assert.ok(europassXml.includes('<w:color w:val="003399"/>'));
  assert.ok(europassXml.includes('English'));
  assert.ok(researchXml.includes('<w:pgMar w:top="1021" w:right="1021" w:bottom="1021" w:left="1021"/>'));
  assert.ok(researchXml.includes('<w:sz w:val="37"/>'));
});

test('generateResumeDocxBlob creates a concise, ATS-friendly professional document', () => {
  const sample = getCvTemplateSampleProfile('corporate');
  const profile = {
    ...sample,
    identity: { ...sample.identity, fullName: '<Jordan & Taylor>' },
    research: [{ title: 'Companion animal AMR stewardship', period: 'Aug 2026–Present', role: 'Principal Investigator', summary: '**Bold finding**, *scientific term*, __emphasis__, [color=#0D9488]highlight[/color], [size=16]large[/size], [format:b,i,u,c=#0D9488,s=16]Combined format[/format]' }],
    publications: [{ title: 'Veterinary antimicrobial stewardship', year: 2026, journal: 'Example Journal' }],
    displayConfig: { cvStyle: { fontScale: 110, marginMm: 20 } }
  };
  const resumeXml = readDocxDocumentXml(generateResumeDocxBlob(profile));

  for (const section of [
    'Professional Summary',
    'Key Skills',
    'Professional Experience',
    'Research Experience',
    'Selected Publications',
    'Selected Projects',
    'Education',
    'Certifications',
    'Languages'
  ]) {
    assert.ok(resumeXml.includes(section), `Resume must include ${section}`);
  }
  assert.ok(resumeXml.includes('reduced average case turnaround by 18%'));
  assert.ok(resumeXml.includes('Project planning'));
  assert.ok(resumeXml.includes('&lt;Jordan &amp; Taylor&gt;'));
  assert.ok(resumeXml.includes('Companion animal AMR stewardship'));
  assert.ok(resumeXml.includes('Veterinary antimicrobial stewardship'));
  assert.ok(resumeXml.includes('<w:b/>') && resumeXml.includes('<w:i/>') && resumeXml.includes('<w:u w:val="single"/>'));
  assert.ok(resumeXml.includes('<w:color w:val="0D9488"/>') && resumeXml.includes('<w:sz w:val="35"/>'));
  assert.ok(resumeXml.includes('<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"/>'));
  assert.ok(resumeXml.includes('<w:sz w:val="40"/>'), 'saved text scale applies to Word font sizes');
  assert.ok(!resumeXml.includes('Academic References'));
  assert.ok(!resumeXml.includes('Publications &amp; Protocols'));
});

test('Rich text formatting stays escaped and renders in CV, portfolio, SOP and DOCX outputs', () => {
  const source = '**Bold** *italic* __underlined__ [color=#AABBCC]color[/color] [size=18]large[/size] <script>safe</script>';
  const html = renderRichTextHtml(source);
  const docx = renderRichTextDocx(source);
  assert.ok(html.includes('<strong>Bold</strong>'));
  assert.ok(html.includes('<em>italic</em>') && html.includes('<u>underlined</u>'));
  assert.ok(html.includes('color:#AABBCC') && html.includes('font-size:18pt'));
  assert.ok(!html.includes('<script>') && html.includes('&lt;script&gt;'));
  assert.ok(docx.includes('<w:b/>') && docx.includes('<w:i/>') && docx.includes('<w:u w:val="single"/>'));
  assert.ok(docx.includes('<w:color w:val="AABBCC"/>') && docx.includes('<w:sz w:val="36"/>'));

  const editorMarkup = richTextEditorValue({
    childNodes: [{
      nodeType: 1,
      tagName: 'SPAN',
      style: { color: 'rgb(170, 187, 204)', fontSize: '18pt' },
      childNodes: [{ nodeType: 3, nodeValue: 'Visual format' }]
    }]
  });
  assert.equal(editorMarkup, '[format:c=#AABBCC,s=18]Visual format[/format]');
  assert.ok(renderRichTextHtml(editorMarkup).includes('color:#AABBCC;font-size:18pt'));
  assert.ok(renderRichTextDocx(editorMarkup).includes('<w:color w:val="AABBCC"/>'));
  const combined = '[format:b,i,u,c=#0D9488,s=18]Scientific text[/format]';
  const combinedHtml = renderRichTextHtml(combined);
  assert.ok(combinedHtml.includes('<span style="color:#0D9488;font-size:18pt">'));
  assert.ok(combinedHtml.includes('<u><em><strong>Scientific text</strong></em></u>'));
  assert.ok(renderRichTextDocx(combined).includes('<w:b/><w:i/><w:u w:val="single"/><w:color w:val="0D9488"/><w:sz w:val="36"/>'));
  assert.equal(richTextPlainText(`Before ${combined} after`), 'Before Scientific text after');
  const ruleMarkup = richTextEditorValue({ childNodes: [{ nodeType: 1, tagName: 'HR', dataset: { richRule: 'double' }, childNodes: [] }] });
  assert.equal(ruleMarkup, '[rule:double]');
  assert.ok(renderRichTextHtml('[rule:single][rule:double][rule:thick][rule:dotted]').includes('rich-text-rule-dotted'));
  assert.equal(richTextPlainText('Before[rule:single]After'), 'Before\nAfter');
  assert.ok(renderRichTextDocx('[rule:double]').includes('<w:u w:val="double"/>'));
  assert.ok(renderRichTextDocx('[rule:thick]').includes('<w:u w:val="thick"/>'));
  for (const [marker, type] of [['---', 'single'], ['----', 'single'], ['===', 'double'], ['___', 'thick'], ['***', 'dotted'], ['****', 'dotted'], ['....', 'dotted']]) {
    const text = `Existing paragraph\n${marker}`;
    assert.deepEqual(richTextRuleAtPosition(text, text.length), { type, start: text.lastIndexOf('\n') + 1, end: text.length });
  }
  assert.equal(richTextRuleAtPosition('Paragraph ---', 13), null, 'Only a separator on its own line autoformats');
  assert.equal(richTextRuleAtPosition('--- and more', 3), null, 'Autoformat waits until the caret is at the end of the marker line');

  const cvProfile = { ...fallbackData, education: [{ ...fallbackData.education[0], details: '[format:b]CV detail[/format]' }] };
  assert.ok(renderCvHtml(cvProfile).includes('<strong>CV detail</strong>'));
  const portfolioProfile = {
    ...fallbackData,
    identity: { ...fallbackData.identity, bioParagraphs: ['[format:b]Portfolio bio[/format]'] },
    displayConfig: { ...fallbackData.displayConfig, portfolioStyle: { fontScale: 110, marginPx: 32, contentWidth: 1400, avatarSize: 150 } }
  };
  const portfolioHtml = renderPortfolioHtml(portfolioProfile);
  assert.ok(portfolioHtml.includes('<strong>Portfolio bio</strong>'));
  assert.ok(portfolioHtml.includes('--portfolio-font-scale: 1.1'));
  assert.ok(portfolioHtml.includes('--portfolio-margin: 32px'));
  assert.ok(portfolioHtml.includes('--portfolio-content-width: 1400px'));
  assert.ok(portfolioHtml.includes('--portfolio-avatar-size: 150px'));
  const letterData = {
    paragraphs: ['[format:b]SOP paragraph[/format]'],
    signoff: '[format:i,u,c=#0D9488,s=14]Sincerely,\nNafiz[/format]',
    fontScale: 120,
    marginMm: 20
  };
  assert.ok(renderLetterHtml(letterData).includes('<strong>SOP paragraph</strong>'));
  assert.ok(renderLetterHtml(letterData).includes('<span style="color:#0D9488;font-size:14pt"><u><em>Sincerely,<br>Nafiz</em></u></span>'));
  const sopXml = readDocxDocumentXml(exportLetterDocx(letterData));
  assert.ok(sopXml.includes('<w:b/>') && sopXml.includes('SOP paragraph'));
  assert.ok(sopXml.includes('<w:i/>') && sopXml.includes('<w:u w:val="single"/>'));
  assert.ok(sopXml.includes('<w:color w:val="0D9488"/>'), sopXml.slice(sopXml.indexOf('Sincerely') - 130, sopXml.indexOf('Sincerely') + 80));
  assert.ok(sopXml.includes('<w:sz w:val="34"/>'), sopXml.slice(sopXml.indexOf('Sincerely') - 130, sopXml.indexOf('Sincerely') + 80));
  assert.ok(sopXml.includes('Nafiz'));
  assert.ok(sopXml.includes('<w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134"'));
  const asymmetricMargins = { top: 0.5, right: 1, bottom: 0.5, left: 1 };
  const marginHtml = renderLetterHtml({ marginsInches: asymmetricMargins });
  assert.ok(marginHtml.includes('@page {') && marginHtml.includes('margin: 0.5in 1in 0.5in 1in;'));
  assert.ok(marginHtml.includes('padding: 48px 96px 48px 96px;'));
  const marginXml = readDocxDocumentXml(exportLetterDocx({ marginsInches: asymmetricMargins }));
  assert.ok(marginXml.includes('<w:pgMar w:top="720" w:right="1440" w:bottom="720" w:left="1440"'));
  assert.ok(renderRichTextHtml('[format:s=72]Custom size[/format]').includes('font-size:72pt'));
  assert.ok(renderRichTextDocx('[format:s=72]Custom size[/format]').includes('<w:sz w:val="144"/>'));
});

test('generateQrSvg creates a valid vector SVG QR code', () => {
  const matrix = generateQrMatrix('https://mdnafizurrahman8024.github.io/');
  assert.equal(matrix.length, 29); // V3 size

  const svg = generateQrSvg('https://mdnafizurrahman8024.github.io/', { size: 80, color: '#0d9488' });
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('viewBox="0 0 80 80"'));
  assert.ok(svg.includes('fill="#0d9488"'));

  const escapedSvg = generateQrSvg('"><script>alert(1)</script>', { size: 80 });
  assert.ok(escapedSvg.includes('aria-label="QR Code to &quot;&gt;&lt;script&gt;alert(1)&lt;/script&gt;"'));
});

test('CV template demos keep the active portfolio profile across template categories', () => {
  for (const templateId of ['cv-acad-flagship', 'cv-corp-ats-gold', 'cv-acad-europass']) {
    const html = renderCvHtml(fallbackData, { templateId, isDemoMode: true, showQr: true });
    assert.ok(html.includes('Md. Nafizur Rahman'), `${templateId} uses the portfolio owner profile`);
    assert.ok(!html.includes('Alex Morgan') && !html.includes('Jordan Taylor') && !html.includes('Riley Chen'));
    assert.ok(html.includes('https://mdnafizurrahman8024.github.io/'));
    assert.ok(!html.includes('Example profile'));
  }
});

test('runAtsXRay parses linear stream and scores candidate profile', () => {
  const report = runAtsXRay(fallbackData);
  assert.ok(report.score >= 80, `Expected high ATS score, got ${report.score}`);
  assert.ok(report.rawText.includes('Md. Nafizur Rahman'));
  assert.ok(report.rawText.includes('EMAIL: mdnafizurrahman8024@gmail.com'));
  assert.ok(report.checks.some((c) => c.label === 'Candidate Name' && c.pass));
  assert.ok(report.checks.some((c) => c.label === 'Primary Email' && c.pass));
});

test('Multi-CV Profile Manager supports profile creation, sync and pull', () => {
  const profile = { ...fallbackData };
  const initialProfiles = getCvProfiles(profile);
  assert.ok(initialProfiles.length >= 3);
  assert.equal(initialProfiles[0].includedSections.includes('experience'), false, 'existing section selections are preserved');
  assert.ok(getCvProfiles({ cvProfiles: [] })[0].includedSections.includes('experience'));

  const created = createCvProfile(profile, {
    name: 'Doctoral Fellowship 2027',
    targetRole: 'PhD Candidate in Molecular AMR',
    templateId: 'cv-acad-phd'
  });
  assert.equal(created.name, 'Doctoral Fellowship 2027');
  assert.ok(created.includedSections.includes('experience'));

  const afterSync = syncCvToMaster(profile, created.id, {
    identity: { ...profile.identity, shortName: 'Nafizur' }
  });
  assert.equal(afterSync.identity.shortName, 'Nafizur');

  const afterPull = pullMasterToCv(profile, created.id);
  assert.ok(afterPull);
});
