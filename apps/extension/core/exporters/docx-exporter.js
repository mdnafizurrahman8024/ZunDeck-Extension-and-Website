import { getCvTemplateById } from '../templates/cv-catalog.js';
import { renderRichTextDocx } from '../utils/rich-text.js';

const nodeZlib = (typeof process !== 'undefined' && process?.getBuiltinModule)
  ? process.getBuiltinModule('node:zlib')
  : null;

function createCrcTable() {
  const table = new Uint32Array(256);
  for (let i = 0; i < 256; i++) {
    let c = i;
    for (let k = 0; k < 8; k++) {
      c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    }
    table[i] = c;
  }
  return table;
}

const CRC_TABLE = createCrcTable();

function calculateCrc32(buf) {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export function buildZip(files) {
  const localHeaders = [];
  const centralHeaders = [];
  let offset = 0;

  for (const file of files) {
    let rawData;
    if (typeof Buffer !== 'undefined' && Buffer.isBuffer(file.data)) {
      rawData = file.data;
    } else if (file.data instanceof Uint8Array) {
      rawData = typeof Buffer !== 'undefined' ? Buffer.from(file.data) : file.data;
    } else if (typeof file.data === 'string') {
      rawData = typeof Buffer !== 'undefined' ? Buffer.from(file.data, 'utf8') : new TextEncoder().encode(file.data);
    } else {
      rawData = typeof Buffer !== 'undefined' ? Buffer.from(file.data) : new Uint8Array(file.data);
    }

    const crc = calculateCrc32(rawData);
    const uncompressedSize = rawData.length;

    let compressedData = rawData;
    let method = 0; // Stored

    if (nodeZlib && nodeZlib.deflateRawSync) {
      try {
        compressedData = nodeZlib.deflateRawSync(rawData);
        method = 8; // Deflated
      } catch {}
    }

    const compressedSize = compressedData.length;
    const nameBytes = typeof Buffer !== 'undefined'
      ? Buffer.from(file.name, 'utf8')
      : new TextEncoder().encode(file.name);

    // Local file header (30 bytes + name + data)
    let localHeader;
    if (typeof Buffer !== 'undefined') {
      localHeader = Buffer.alloc(30 + nameBytes.length);
      localHeader.writeUInt32LE(0x04034b50, 0);
      localHeader.writeUInt16LE(20, 4);
      localHeader.writeUInt16LE(0, 6);
      localHeader.writeUInt16LE(method, 8);
      localHeader.writeUInt16LE(0, 10);
      localHeader.writeUInt16LE(0, 12);
      localHeader.writeUInt32LE(crc, 14);
      localHeader.writeUInt32LE(compressedSize, 18);
      localHeader.writeUInt32LE(uncompressedSize, 22);
      localHeader.writeUInt16LE(nameBytes.length, 26);
      localHeader.writeUInt16LE(0, 28);
      nameBytes.copy(localHeader, 30);
    } else {
      localHeader = new Uint8Array(30 + nameBytes.length);
      const view = new DataView(localHeader.buffer);
      view.setUint32(0, 0x04034b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 0, true);
      view.setUint16(8, method, true);
      view.setUint16(10, 0, true);
      view.setUint16(12, 0, true);
      view.setUint32(14, crc, true);
      view.setUint32(18, compressedSize, true);
      view.setUint32(22, uncompressedSize, true);
      view.setUint16(26, nameBytes.length, true);
      view.setUint16(28, 0, true);
      localHeader.set(nameBytes, 30);
    }

    localHeaders.push(localHeader, compressedData);

    // Central directory header (46 bytes + name)
    let centralHeader;
    if (typeof Buffer !== 'undefined') {
      centralHeader = Buffer.alloc(46 + nameBytes.length);
      centralHeader.writeUInt32LE(0x02014b50, 0);
      centralHeader.writeUInt16LE(20, 4);
      centralHeader.writeUInt16LE(20, 6);
      centralHeader.writeUInt16LE(0, 8);
      centralHeader.writeUInt16LE(method, 10);
      centralHeader.writeUInt16LE(0, 12);
      centralHeader.writeUInt16LE(0, 14);
      centralHeader.writeUInt32LE(crc, 16);
      centralHeader.writeUInt32LE(compressedSize, 20);
      centralHeader.writeUInt32LE(uncompressedSize, 24);
      centralHeader.writeUInt16LE(nameBytes.length, 28);
      centralHeader.writeUInt16LE(0, 30);
      centralHeader.writeUInt16LE(0, 32);
      centralHeader.writeUInt16LE(0, 34);
      centralHeader.writeUInt32LE(0, 36);
      centralHeader.writeUInt32LE(offset, 42);
      nameBytes.copy(centralHeader, 46);
    } else {
      centralHeader = new Uint8Array(46 + nameBytes.length);
      const view = new DataView(centralHeader.buffer);
      view.setUint32(0, 0x02014b50, true);
      view.setUint16(4, 20, true);
      view.setUint16(6, 20, true);
      view.setUint16(8, 0, true);
      view.setUint16(10, method, true);
      view.setUint16(12, 0, true);
      view.setUint16(14, 0, true);
      view.setUint32(16, crc, true);
      view.setUint32(20, compressedSize, true);
      view.setUint32(24, uncompressedSize, true);
      view.setUint16(28, nameBytes.length, true);
      view.setUint16(30, 0, true);
      view.setUint16(32, 0, true);
      view.setUint16(34, 0, true);
      view.setUint32(36, 0, true);
      view.setUint32(42, offset, true);
      centralHeader.set(nameBytes, 46);
    }

    centralHeaders.push(centralHeader);
    offset += localHeader.length + compressedData.length;
  }

  const centralDirSize = centralHeaders.reduce((acc, h) => acc + h.length, 0);

  // End of central directory record (22 bytes)
  if (typeof Buffer !== 'undefined') {
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(0, 4);
    eocd.writeUInt16LE(0, 6);
    eocd.writeUInt16LE(files.length, 8);
    eocd.writeUInt16LE(files.length, 10);
    eocd.writeUInt32LE(centralDirSize, 12);
    eocd.writeUInt32LE(offset, 16);
    eocd.writeUInt16LE(0, 20);
    return Buffer.concat([...localHeaders, ...centralHeaders, eocd]);
  } else {
    const eocd = new Uint8Array(22);
    const view = new DataView(eocd.buffer);
    view.setUint32(0, 0x06054b50, true);
    view.setUint16(4, 0, true);
    view.setUint16(6, 0, true);
    view.setUint16(8, files.length, true);
    view.setUint16(10, files.length, true);
    view.setUint32(12, centralDirSize, true);
    view.setUint32(16, offset, true);
    view.setUint16(20, 0, true);

    const all = [...localHeaders, ...centralHeaders, eocd];
    const total = all.reduce((acc, c) => acc + c.length, 0);
    const out = new Uint8Array(total);
    let off = 0;
    for (const c of all) {
      out.set(c instanceof Uint8Array ? c : new Uint8Array(c), off);
      off += c.length;
    }
    return out;
  }
}

export function xmlEscape(str) {
  if (!str) return '';
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function pHeading(text, color = '0D9488') {
  return `
    <w:p>
      <w:pPr>
        <w:pBdr>
          <w:bottom w:val="single" w:sz="12" w:space="4" w:color="${color}"/>
        </w:pBdr>
        <w:spacing w:before="240" w:after="100"/>
      </w:pPr>
      <w:r>
        <w:rPr>
          <w:b/>
          <w:color w:val="${color}"/>
          <w:sz w:val="26"/>
        </w:rPr>
        <w:t>${xmlEscape(text)}</w:t>
      </w:r>
    </w:p>
  `;
}

function pEntry(title, rightText, subTitle = '', bullets = []) {
  return `
    <w:p>
      <w:pPr>
        <w:tabs>
          <w:tab w:val="right" w:pos="9360"/>
        </w:tabs>
        <w:spacing w:before="120" w:after="20"/>
      </w:pPr>
      ${renderRichTextDocx(title, { bold: true, size: 10.5 })}
      ${rightText ? `
      <w:r><w:tab/></w:r>
      ${renderRichTextDocx(rightText, { italic: true, color: '64748B', size: 9 })}` : ''}
    </w:p>
    ${subTitle ? `
    <w:p>
      <w:pPr><w:spacing w:before="0" w:after="40"/></w:pPr>
      ${renderRichTextDocx(subTitle, { italic: true, color: '334155', size: 9.5 })}
    </w:p>` : ''}
    ${bullets.map((b) => `
    <w:p>
      <w:pPr>
        <w:ind w:left="360"/>
        <w:spacing w:before="20" w:after="20"/>
      </w:pPr>
      ${renderRichTextDocx(`•  ${b}`, { size: 9.5 })}
    </w:p>`).join('')}
  `;
}

export function generateDocxBlob(profile = {}, options = {}) {
  const selectedTemplate = getCvTemplateById(
    options.templateId || profile.displayConfig?.cvTemplateId || 'cv-acad-flagship'
  );
  const template = selectedTemplate.category === 'academic'
    ? selectedTemplate
    : getCvTemplateById('cv-acad-flagship');
  const layout = template.layout || {};
  const headingColor = (layout.primaryColor || '#0d9488').replace(/^#/, '').toUpperCase();
  const headerAlignment = layout.headerAlignment === 'center' ? 'center' : 'left';
  const style = profile.displayConfig?.cvStyle || {};
  const fontScale = Math.max(0.8, Math.min(1.2, (Number(style.fontScale) || 100) / 100));
  const marginMm = Math.max(8, Math.min(25, Number(style.marginMm) || (layout.margins === 'compact' ? 15 : 20)));
  const pageMargin = Math.round(marginMm * 56.7);
  const identity = profile.identity || {};
  const links = profile.links || {};
  const education = Array.isArray(profile.education) ? profile.education : [];
  const workExperience = Array.isArray(profile.workExperience) ? profile.workExperience : [];
  const research = Array.isArray(profile.research) ? profile.research : [];
  const publications = Array.isArray(profile.publications) ? profile.publications : [];
  const projects = Array.isArray(profile.projects) ? profile.projects : [];
  const certifications = Array.isArray(profile.certifications) ? profile.certifications : [];
  const awards = Array.isArray(profile.awards) ? profile.awards : [];
  const leadership = Array.isArray(profile.leadership) ? profile.leadership : [];
  const references = Array.isArray(profile.references) ? profile.references : [];
  const languages = Array.isArray(profile.languages) ? profile.languages : [];
  const skillNames = Object.values(profile.skills || {})
    .flatMap((category) => Array.isArray(category?.skills)
      ? category.skills.map((skill) => (typeof skill === 'string' ? skill : skill?.name))
      : [])
    .filter(Boolean);

  const contactPieces = [
    identity.email,
    identity.emailUniversity,
    identity.location?.rawAddress || identity.location?.city
  ].filter(Boolean).join('  |  ');

  const linksPieces = [
    links.scholar ? 'Google Scholar' : '',
    links.orcid ? 'ORCID' : '',
    links.researchgate ? 'ResearchGate' : '',
    links.github ? 'GitHub' : '',
    links.linkedin ? 'LinkedIn' : '',
    links.personalWebsite ? 'Portfolio' : ''
  ].filter(Boolean).join('  •  ');

  const sectionXml = {
    education: () => education.length ? `
      ${pHeading('Academic Background', headingColor)}
      ${education.map((entry) => pEntry(
        entry.degree,
        entry.period,
        entry.institution,
        [entry.details, ...(entry.highlights || [])].filter(Boolean)
      )).join('')}
    ` : '',
    experience: () => workExperience.length ? `
      ${pHeading('Professional Experience', headingColor)}
      ${workExperience.map((entry) => pEntry(
        entry.position || '',
        entry.period || '',
        [entry.employer, entry.location].filter(Boolean).join(', '),
        [entry.summary].filter(Boolean)
      )).join('')}
    ` : '',
    research: () => research.length ? `
      ${pHeading('Research Work & Scientific Appointments', headingColor)}
      ${research.map((entry) => pEntry(
        entry.title,
        entry.period,
        [entry.role, entry.institution].filter(Boolean).join(' • '),
        [entry.summary].filter(Boolean)
      )).join('')}
    ` : '',
    publications: () => publications.length ? `
      ${pHeading('Publications & Protocols', headingColor)}
      ${publications.map((entry) => pEntry(
        entry.title,
        String(entry.year || ''),
        [entry.journal, `Status: ${entry.status || 'Published'}`].filter(Boolean).join(' • '),
        [entry.authors, entry.doi ? `DOI: ${entry.doi}` : ''].filter(Boolean)
      )).join('')}
    ` : '',
    projects: () => projects.length ? `
      ${pHeading('Scientific Platforms & Software', headingColor)}
      ${projects.map((entry) => pEntry(
        entry.title,
        entry.category || 'Platform',
        entry.badge || '',
        [entry.description].filter(Boolean)
      )).join('')}
    ` : '',
    training: () => certifications.length ? `
      ${pHeading('Training & Professional Certifications', headingColor)}
      ${certifications.map((entry) => pEntry(
        entry.title,
        entry.date || '',
        entry.issuer || '',
        []
      )).join('')}
    ` : '',
    awards: () => awards.length ? `
      ${pHeading('Awards & Scientific Honors', headingColor)}
      ${awards.map((entry) => pEntry(
        entry.title,
        String(entry.year || ''),
        entry.issuer || '',
        [entry.description].filter(Boolean)
      )).join('')}
    ` : '',
    leadership: () => leadership.length ? `
      ${pHeading('Leadership & Affiliations', headingColor)}
      ${leadership.map((entry) => pEntry(
        entry.role,
        entry.period || '',
        entry.organization || '',
        [entry.description].filter(Boolean)
      )).join('')}
    ` : '',
    references: () => references.length ? `
      ${pHeading('Academic References', headingColor)}
      ${references.map((entry) => pEntry(
        entry.name,
        entry.relationship || '',
        [entry.designation, entry.institution].filter(Boolean).join(', '),
        [entry.email, entry.phone].filter(Boolean)
      )).join('')}
    ` : '',
    skills: () => skillNames.length ? `
      ${pHeading('Key Skills', headingColor)}
      ${skillNames.map((skill) => `
        <w:p><w:pPr><w:ind w:left="360"/></w:pPr><w:r><w:t>•  ${xmlEscape(skill)}</w:t></w:r></w:p>
      `).join('')}
    ` : '',
    languages: () => languages.length ? `
      ${pHeading('Languages', headingColor)}
      ${languages.map((language) => pEntry(
        language.name || language.language || '',
        '',
        [
          ['Listening', language.listening || language.listen],
          ['Reading', language.reading || language.read],
          ['Spoken interaction', language.spokenInteraction || language.speakInteraction],
          ['Spoken production', language.spokenProduction || language.speakProduction || language.speak],
          ['Writing', language.writing || language.write]
        ].filter(([, level]) => level).map(([skill, level]) => `${skill}: ${level}`).join(' • '),
        []
      )).join('')}
    ` : ''
  };
  const orderedSections = [...new Set(template.sections || [])]
    .map((section) => sectionXml[section]?.() || '')
    .join('');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <!-- Name Header -->
    <w:p>
      <w:pPr>
        <w:jc w:val="${headerAlignment}"/>
        <w:spacing w:before="0" w:after="60"/>
      </w:pPr>
      <w:r>
        <w:rPr>
          <w:b/>
          <w:color w:val="0F172A"/>
          <w:sz w:val="34"/>
        </w:rPr>
        <w:t>${xmlEscape(identity.fullName || 'Curriculum Vitae')}</w:t>
      </w:r>
    </w:p>

    <!-- Institution / Role -->
    <w:p>
      <w:pPr>
        <w:jc w:val="${headerAlignment}"/>
        <w:spacing w:before="0" w:after="40"/>
      </w:pPr>
      <w:r>
        <w:rPr><w:sz w:val="20"/><w:color w:val="334155"/></w:rPr>
        <w:t>${xmlEscape(identity.institution || identity.roleBadge || '')}</w:t>
      </w:r>
    </w:p>

    <!-- Contact Info -->
    <w:p>
      <w:pPr>
        <w:jc w:val="${headerAlignment}"/>
        <w:spacing w:before="0" w:after="40"/>
      </w:pPr>
      <w:r>
        <w:rPr><w:sz w:val="18"/><w:color w:val="64748B"/></w:rPr>
        <w:t>${xmlEscape(contactPieces)}</w:t>
      </w:r>
    </w:p>

    <!-- Verified Links -->
    <w:p>
      <w:pPr>
        <w:jc w:val="${headerAlignment}"/>
        <w:spacing w:before="0" w:after="160"/>
      </w:pPr>
      <w:r>
        <w:rPr><w:sz w:val="17"/><w:color w:val="${headingColor}"/></w:rPr>
        <w:t>${xmlEscape(linksPieces)}</w:t>
      </w:r>
    </w:p>

    ${orderedSections}

    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="${pageMargin}" w:right="${pageMargin}" w:bottom="${pageMargin}" w:left="${pageMargin}"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;

  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;

  const wordRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

  const scaledDocumentXml = documentXml.replace(/(<w:sz w:val=")([0-9]+)("\/>)/g, (_, before, size, after) => `${before}${Math.max(12, Math.round(Number(size) * fontScale))}${after}`);

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: 'word/_rels/document.xml.rels', data: wordRelsXml },
    { name: 'word/document.xml', data: scaledDocumentXml }
  ]);
}

export function generateResumeDocxBlob(profile = {}) {
  const identity = profile.identity || {};
  const links = profile.links || {};
  const workExperience = Array.isArray(profile.workExperience) ? profile.workExperience : [];
  const research = Array.isArray(profile.research) ? profile.research : [];
  const publications = Array.isArray(profile.publications) ? profile.publications : [];
  const projects = Array.isArray(profile.projects) ? profile.projects : [];
  const education = Array.isArray(profile.education) ? profile.education : [];
  const certifications = Array.isArray(profile.certifications) ? profile.certifications : [];
  const awards = Array.isArray(profile.awards) ? profile.awards : [];
  const languages = Array.isArray(profile.languages) ? profile.languages : [];
  const skills = Object.values(profile.skills || {})
    .flatMap((category) => Array.isArray(category?.skills)
      ? category.skills.map((skill) => (typeof skill === 'string' ? skill : skill?.name))
      : [])
    .filter(Boolean);
  const languageEntries = languages.map((language) => {
    const name = language.name || language.language;
    const level = language.level || language.proficiency || language.listening;
    return [name, level].filter(Boolean).join(': ');
  }).filter(Boolean);
  const summary = identity.tagline
    || profile.summary
    || (Array.isArray(identity.bioParagraphs) ? identity.bioParagraphs.find(Boolean) : '');
  const style = profile.displayConfig?.resumeStyle || profile.displayConfig?.cvStyle || {};
  const fontScale = Math.max(0.8, Math.min(1.2, (Number(style.fontScale) || 100) / 100));
  const marginMm = Math.max(8, Math.min(25, Number(style.marginMm) || 15));
  const pageMargin = Math.round(marginMm * 56.7);
  const contactPieces = [
    identity.email,
    identity.phone,
    identity.location?.city || identity.location?.country
  ].filter(Boolean).join('  |  ');
  const linksPieces = [
    links.linkedin ? `LinkedIn: ${links.linkedin}` : '',
    links.github ? `GitHub: ${links.github}` : '',
    links.personalWebsite ? `Portfolio: ${links.personalWebsite}` : ''
  ].filter(Boolean).join('  |  ');

  const documentXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    <w:p>
      <w:pPr><w:spacing w:after="40"/></w:pPr>
      <w:r>
        <w:rPr><w:b/><w:color w:val="0F172A"/><w:sz w:val="36"/></w:rPr>
        <w:t>${xmlEscape(identity.fullName || identity.shortName || 'Your Name')}</w:t>
      </w:r>
    </w:p>
    <w:p>
      <w:pPr><w:spacing w:after="50"/></w:pPr>
      <w:r>
        <w:rPr><w:color w:val="334155"/><w:sz w:val="21"/></w:rPr>
        <w:t>${xmlEscape(identity.roleBadge || identity.institution || '')}</w:t>
      </w:r>
    </w:p>
    ${contactPieces ? `
    <w:p>
      <w:pPr><w:spacing w:after="40"/></w:pPr>
      <w:r><w:rPr><w:color w:val="64748B"/><w:sz w:val="18"/></w:rPr><w:t>${xmlEscape(contactPieces)}</w:t></w:r>
    </w:p>` : ''}
    ${linksPieces ? `
    <w:p>
      <w:pPr><w:spacing w:after="120"/></w:pPr>
      <w:r><w:rPr><w:color w:val="0D9488"/><w:sz w:val="17"/></w:rPr><w:t>${xmlEscape(linksPieces)}</w:t></w:r>
    </w:p>` : ''}
    ${summary ? `
      ${pHeading('Professional Summary')}
      <w:p>
        <w:pPr><w:spacing w:after="60"/></w:pPr>
        ${renderRichTextDocx(summary, { size: 9.5 })}
      </w:p>
    ` : ''}
    ${skills.length ? `
      ${pHeading('Key Skills')}
      ${pEntry(skills.join('  •  '), '', '', [])}
    ` : ''}
    ${workExperience.length ? `
      ${pHeading('Professional Experience')}
      ${workExperience.map((entry) => pEntry(
        entry.position,
        entry.period,
        [entry.employer, entry.location].filter(Boolean).join(' | '),
        [
          entry.summary,
          ...(Array.isArray(entry.highlights) ? entry.highlights : [])
        ].filter(Boolean)
      )).join('')}
    ` : ''}
    ${research.length ? `
      ${pHeading('Research Experience')}
      ${research.map((entry) => pEntry(
        entry.title,
        entry.period,
        [entry.role, entry.institution].filter(Boolean).join(' | '),
        [entry.summary, ...(Array.isArray(entry.highlights) ? entry.highlights : [])].filter(Boolean)
      )).join('')}
    ` : ''}
    ${publications.length ? `
      ${pHeading('Selected Publications')}
      ${publications.slice(0, 5).map((entry) => pEntry(
        entry.title,
        String(entry.year || ''),
        [entry.journal, entry.status].filter(Boolean).join(' | '),
        [entry.authors, entry.doi ? `DOI: ${entry.doi}` : ''].filter(Boolean)
      )).join('')}
    ` : ''}
    ${projects.length ? `
      ${pHeading('Selected Projects')}
      ${projects.map((project) => pEntry(
        project.title,
        project.period || project.category,
        project.badge || '',
        [project.description].filter(Boolean)
      )).join('')}
    ` : ''}
    ${education.length ? `
      ${pHeading('Education')}
      ${education.map((entry) => pEntry(
        entry.degree,
        entry.period,
        entry.institution,
        [entry.details, ...(Array.isArray(entry.highlights) ? entry.highlights : [])].filter(Boolean)
      )).join('')}
    ` : ''}
    ${certifications.length ? `
      ${pHeading('Certifications')}
      ${certifications.map((entry) => pEntry(
        entry.title,
        entry.date,
        entry.issuer,
        []
      )).join('')}
    ` : ''}
    ${awards.length ? `
      ${pHeading('Awards')}
      ${awards.map((entry) => pEntry(
        entry.title,
        entry.year,
        entry.issuer,
        [entry.description].filter(Boolean)
      )).join('')}
    ` : ''}
    ${languageEntries.length ? `
      ${pHeading('Languages')}
      ${pEntry(languageEntries.join('  •  '), '', '', [])}
    ` : ''}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="${pageMargin}" w:right="${pageMargin}" w:bottom="${pageMargin}" w:left="${pageMargin}"/>
    </w:sectPr>
  </w:body>
</w:document>`;

  const contentTypesXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
</Types>`;
  const relsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
</Relationships>`;
  const wordRelsXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"/>`;

  const scaledDocumentXml = documentXml.replace(/(<w:sz w:val=")([0-9]+)("\/>)/g, (_, before, size, after) => `${before}${Math.max(12, Math.round(Number(size) * fontScale))}${after}`);

  return buildZip([
    { name: '[Content_Types].xml', data: contentTypesXml },
    { name: '_rels/.rels', data: relsXml },
    { name: 'word/_rels/document.xml.rels', data: wordRelsXml },
    { name: 'word/document.xml', data: scaledDocumentXml }
  ]);
}
