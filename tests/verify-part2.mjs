import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateRawSync } from 'node:zlib';
import { CV_CATALOG, getCvTemplateById, getCvTemplatesByCategory } from '../core/templates/cv-catalog.js';
import { renderCvHtml } from '../core/engines/cv-engine.js';
import { generateDocxBlob, generateResumeDocxBlob } from '../core/exporters/docx-exporter.js';
import { generateQrSvg, generateQrMatrix } from '../core/utils/qr-generator.js';
import { runAtsXRay } from '../core/engines/ats-xray.js';
import { getCvProfiles, createCvProfile, syncCvToMaster, pullMasterToCv } from '../core/engines/cv-profile-manager.js';
import { cloneDesignWithBlankData } from '../core/schema/profile-schema.js';
import { getCvTemplateSampleProfile } from '../core/data/cv-template-samples.js';
import fallbackData from '../core/data/mother-fallback.json' with { type: 'json' };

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
  const sampleNames = {
    academic: 'Alex Morgan',
    corporate: 'Jordan Taylor',
    tech: 'Riley Chen'
  };

  for (const tpl of CV_CATALOG) {
    const html = renderCvHtml(fallbackData, { templateId: tpl.id, showQr: true, isDemoMode: true });
    assert.ok(html.includes('<!DOCTYPE html>'), `Template ${tpl.id} missing doctype`);
    const expectedName = tpl.isRecommended ? 'Md. Nafizur Rahman' : sampleNames[tpl.category];
    assert.ok(html.includes(expectedName), `Template ${tpl.id} missing preview profile name`);
    assert.ok(html.includes('cv-sheet-container'), `Template ${tpl.id} missing sheet container`);
    if (!tpl.isRecommended) {
      assert.ok(html.includes('Example profile — replace with your details when editing'));
      assert.ok(html.includes('Professional Experience'), `Template ${tpl.id} has no example experience`);
    }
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

test('CV template samples are preview-only and recommended preview retains the active profile', () => {
  const academicTemplate = CV_CATALOG.find((template) => template.category === 'academic' && !template.isRecommended);
  const academicPreview = renderCvHtml(fallbackData, {
    templateId: academicTemplate.id,
    isDemoMode: true,
    showQr: false
  });
  assert.ok(academicPreview.includes('Alex Morgan'));
  assert.ok(academicPreview.includes('Example profile — replace with your details when editing'));
  assert.ok(academicPreview.includes('Sample article: Measuring pollinator diversity'));
  assert.ok(!academicPreview.includes('Md. Nafizur Rahman'));

  const recommendedPreview = renderCvHtml(fallbackData, {
    templateId: 'cv-acad-flagship',
    isDemoMode: true,
    showQr: false
  });
  assert.ok(recommendedPreview.includes('Md. Nafizur Rahman'));
  assert.ok(!recommendedPreview.includes('Alex Morgan'));

  const blankWorkspace = cloneDesignWithBlankData(fallbackData, { cvTemplateId: academicTemplate.id });
  const editorOutput = renderCvHtml(blankWorkspace, {
    templateId: academicTemplate.id,
    isDemoMode: false,
    showQr: false
  });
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
    links: { ...fallbackData.links, personalWebsite: 'https://portfolio.example.org/alex' }
  };
  const html = renderCvHtml(profile, {
    templateId: 'cv-acad-flagship',
    showQr: true,
    showPhoto: true,
    isDemoMode: false
  });

  assert.ok(html.includes('<header class="cv-header-wrap cv-header-centered">'));
  assert.ok(html.includes('<div class="cv-header-main">'));
  assert.ok(html.includes('<div class="cv-header-visuals">'));
  assert.ok(html.includes('<div class="cv-qr-frame">'));
  assert.ok(html.includes('aria-label="QR Code to https://portfolio.example.org/alex"'));
  assert.ok(html.includes('>Portfolio</div>'));
  assert.ok(!html.includes('Live Evidence'));
  assert.ok(!html.includes('right: 95px'));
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
});

test('generateResumeDocxBlob creates a concise, ATS-friendly professional document', () => {
  const sample = getCvTemplateSampleProfile('corporate');
  const profile = {
    ...sample,
    identity: { ...sample.identity, fullName: '<Jordan & Taylor>' }
  };
  const resumeXml = readDocxDocumentXml(generateResumeDocxBlob(profile));

  for (const section of [
    'Professional Summary',
    'Key Skills',
    'Professional Experience',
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
  assert.ok(!resumeXml.includes('Academic References'));
  assert.ok(!resumeXml.includes('Publications &amp; Protocols'));
});

test('generateQrSvg creates a valid vector SVG QR code', () => {
  const matrix = generateQrMatrix('https://mdnafizurrahman8024.github.io/');
  assert.equal(matrix.length, 29); // V3 size

  const svg = generateQrSvg('https://mdnafizurrahman8024.github.io/', { size: 80, color: '#0d9488' });
  assert.ok(svg.includes('<svg'));
  assert.ok(svg.includes('viewBox="0 0 80 80"'));
  assert.ok(svg.includes('fill="#0d9488"'));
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
