function splitRichText(input) {
  const value = String(input ?? '');
  const pattern = /(\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*(?!\*)|__[^_]+__|\[color=#[0-9a-fA-F]{6}\][\s\S]*?\[\/color\]|\[size=\d{1,2}\][\s\S]*?\[\/size\])/g;
  const parts = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > cursor) parts.push({ text: value.slice(cursor, match.index), style: {} });
    const token = match[0];
    let text = token;
    const style = {};
    if (token.startsWith('**')) {
      text = token.slice(2, -2);
      style.bold = true;
    } else if (token.startsWith('*')) {
      text = token.slice(1, -1);
      style.italic = true;
    } else if (token.startsWith('__')) {
      text = token.slice(2, -2);
      style.underline = true;
    } else if (token.startsWith('[color=')) {
      const color = token.slice(8, 14).toUpperCase();
      text = token.slice(15, -8);
      style.color = color;
    } else if (token.startsWith('[size=')) {
      const parsedSize = Number(token.match(/^\[size=(\d{1,2})\]/)?.[1]);
      text = token.replace(/^\[size=\d{1,2}\]/, '').slice(0, -7);
      style.size = Math.max(8, Math.min(48, parsedSize || 12));
    }
    parts.push({ text, style });
    cursor = match.index + token.length;
  }
  if (cursor < value.length) parts.push({ text: value.slice(cursor), style: {} });
  return parts;
}

function escapeHtml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#039;'
  })[char]);
}

function escapeXml(value) {
  return String(value ?? '').replace(/[&<>"']/g, (char) => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;'
  })[char]);
}

export function renderRichTextHtml(input) {
  return splitRichText(input).map(({ text, style }) => {
    let content = escapeHtml(text).replace(/\n/g, '<br>');
    if (style.bold) content = `<strong>${content}</strong>`;
    if (style.italic) content = `<em>${content}</em>`;
    if (style.underline) content = `<u>${content}</u>`;
    if (style.color || style.size) {
      const declarations = [style.color ? `color:#${style.color}` : '', style.size ? `font-size:${style.size}pt` : ''].filter(Boolean).join(';');
      content = `<span style="${declarations}">${content}</span>`;
    }
    return content;
  }).join('');
}

export function renderRichTextDocx(input, baseStyle = {}) {
  return splitRichText(input).map(({ text, style }) => {
    const properties = [
      style.bold || baseStyle.bold ? '<w:b/>' : '',
      style.italic || baseStyle.italic ? '<w:i/>' : '',
      style.underline || baseStyle.underline ? '<w:u w:val="single"/>' : '',
      style.color || baseStyle.color ? `<w:color w:val="${style.color || baseStyle.color}"/>` : '',
      style.size || baseStyle.size ? `<w:sz w:val="${(style.size || baseStyle.size) * 2}"/>` : ''
    ].filter(Boolean).join('');
    const preserve = /^\s|\s$|\s{2,}/.test(text) ? ' xml:space="preserve"' : '';
    return `<w:r>${properties ? `<w:rPr>${properties}</w:rPr>` : ''}<w:t${preserve}>${escapeXml(text)}</w:t></w:r>`;
  }).join('');
}
