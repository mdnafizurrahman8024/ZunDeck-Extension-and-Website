function splitRichText(input) {
  const value = String(input ?? '');
  const pattern = /(\[rule:(?:single|double|thick|dotted)\]|\[format:(?:[biu]|c=#[0-9a-fA-F]{6}|s=\d{1,2})(?:,(?:[biu]|c=#[0-9a-fA-F]{6}|s=\d{1,2}))*\][\s\S]*?\[\/format\]|\*\*[^*]+\*\*|(?<!\*)\*[^*]+\*(?!\*)|__[^_]+__|\[color=#[0-9a-fA-F]{6}\][\s\S]*?\[\/color\]|\[size=\d{1,2}\][\s\S]*?\[\/size\])/g;
  const parts = [];
  let cursor = 0;
  for (const match of value.matchAll(pattern)) {
    if (match.index > cursor) parts.push({ text: value.slice(cursor, match.index), style: {} });
    const token = match[0];
    let text = token;
    const style = {};
    if (token.startsWith('[rule:')) {
      text = '';
      style.rule = token.slice(6, -1);
    } else if (token.startsWith('[format:')) {
      const tags = token.slice(8, token.indexOf(']')).split(',');
      text = token.slice(token.indexOf(']') + 1, -9);
      style.bold = tags.includes('b');
      style.italic = tags.includes('i');
      style.underline = tags.includes('u');
      const colorTag = tags.find((tag) => /^c=#[0-9a-fA-F]{6}$/.test(tag));
      const sizeTag = tags.find((tag) => /^s=\d{1,2}$/.test(tag));
      if (colorTag) style.color = colorTag.slice(3).toUpperCase();
      if (sizeTag) style.size = Math.max(6, Math.min(96, Number(sizeTag.slice(2))));
    } else if (token.startsWith('**')) {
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
      style.size = Math.max(6, Math.min(96, parsedSize || 12));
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
    if (style.rule) return `<hr class="rich-text-rule rich-text-rule-${style.rule}" aria-hidden="true">`;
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

export function richTextPlainText(input) {
  return splitRichText(input).map(({ text, style }) => style.rule ? '\n' : text).join('');
}

export function renderRichTextDocx(input, baseStyle = {}) {
  return splitRichText(input).map(({ text, style }) => {
    if (style.rule) {
      const underline = style.rule === 'double' ? 'double' : style.rule === 'thick' ? 'thick' : style.rule === 'dotted' ? 'dotted' : 'single';
      const line = '\u00a0'.repeat(72);
      return `<w:r><w:rPr><w:u w:val="${underline}"/></w:rPr><w:t xml:space="preserve">${line}</w:t></w:r>`;
    }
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

function colorToHex(color) {
  if (!color) return '';
  const hex = String(color).match(/^#([\da-f]{6})$/i);
  if (hex) return hex[1].toUpperCase();
  const rgb = String(color).match(/^rgba?\(\s*(\d{1,3})\s*,\s*(\d{1,3})\s*,\s*(\d{1,3})/i);
  return rgb
    ? rgb.slice(1, 4).map((value) => Math.max(0, Math.min(255, Number(value))).toString(16).padStart(2, '0')).join('').toUpperCase()
    : '';
}

function richNodeToMarkup(node, inherited = {}) {
  if (node.nodeType === 3) {
    const text = String(node.nodeValue || '').replace(/\u200b/g, '');
    if (!text) return '';
    const tags = [];
    if (inherited.bold) tags.push('b');
    if (inherited.italic) tags.push('i');
    if (inherited.underline) tags.push('u');
    if (inherited.color) tags.push(`c=#${inherited.color}`);
    if (inherited.size) tags.push(`s=${inherited.size}`);
    return tags.length ? `[format:${tags.join(',')}]${text}[/format]` : text;
  }
  if (node.nodeType !== 1) return '';
  const tag = node.tagName.toLowerCase();
  if (tag === 'br') return '\n';
  if (tag === 'hr') return `[rule:${node.dataset?.richRule || 'single'}]\n`;
  const next = { ...inherited };
  if (tag === 'b' || tag === 'strong') next.bold = true;
  if (tag === 'i' || tag === 'em') next.italic = true;
  if (tag === 'u') next.underline = true;
  const color = colorToHex(node.style?.color || (tag === 'font' ? node.getAttribute('color') : ''));
  if (color) next.color = color;
  const rawSize = node.style?.fontSize || (tag === 'font' ? node.getAttribute('size') : '');
  const size = String(rawSize || '').match(/([\d.]+)\s*(pt|px)?/i);
  if (size) {
    const parsed = Number(size[1]) * (size[2]?.toLowerCase() === 'px' ? 0.75 : 1);
    if (Number.isFinite(parsed)) next.size = Math.max(6, Math.min(96, Math.round(parsed)));
  }
  let content = Array.from(node.childNodes || []).map((child) => richNodeToMarkup(child, next)).join('');
  if (['div', 'p', 'li'].includes(tag) && content && !content.endsWith('\n\n')) content += '\n\n';
  return content;
}

export function richTextEditorValue(editor) {
  return Array.from(editor?.childNodes || []).map((node) => richNodeToMarkup(node)).join('').replace(/\n+$/, '');
}

export function syncRichTextEditorFromSource(source) {
  let editor = source?.nextElementSibling || null;
  while (editor?.matches?.('[data-rich-toolbar]')) editor = editor.nextElementSibling;
  if (!editor?.matches?.('[data-rich-editable]')) editor = null;
  if (editor) editor.innerHTML = renderRichTextHtml(source.value || '');
}

export function richTextRuleAtPosition(value, caretOffset) {
  const text = String(value ?? '').replace(/\r/g, '');
  const caret = Math.max(0, Math.min(text.length, Number(caretOffset) || 0));
  const lineStart = text.lastIndexOf('\n', Math.max(0, caret - 1)) + 1;
  const nextBreak = text.indexOf('\n', caret);
  const lineEnd = nextBreak < 0 ? text.length : nextBreak;
  const beforeCaret = text.slice(lineStart, caret);
  const afterCaret = text.slice(caret, lineEnd);
  if (afterCaret.trim()) return null;
  const marker = beforeCaret.trim();
  const type = {
    '---': 'single', '----': 'single',
    '===': 'double',
    '___': 'thick', '____': 'thick',
    '***': 'dotted', '****': 'dotted', '....': 'dotted'
  }[marker];
  return type ? { type, start: lineStart, end: lineEnd } : null;
}

function richEditorTextLayout(editor, anchor, anchorOffset) {
  let text = '';
  let caretOffset = null;
  const textNodes = [];
  const blockTags = new Set(['div', 'p', 'li']);
  const addBoundary = () => {
    if (text && !text.endsWith('\n')) text += '\n';
  };
  const walk = (node) => {
    if (node.nodeType === 3) {
      const value = node.nodeValue || '';
      const start = text.length;
      if (node === anchor) caretOffset = start + Math.max(0, Math.min(value.length, anchorOffset));
      textNodes.push({ node, start, end: start + value.length });
      text += value;
      return;
    }
    if (node.nodeType !== 1) return;
    const tag = node.tagName.toLowerCase();
    if (tag === 'br' || tag === 'hr') {
      if (node === anchor) caretOffset = text.length;
      text += '\n';
      return;
    }
    const isBlock = node !== editor && blockTags.has(tag);
    if (isBlock) addBoundary();
    if (node === anchor) {
      Array.from(node.childNodes).forEach((child, index) => {
        if (index === anchorOffset) caretOffset = text.length;
        walk(child);
      });
      if (anchorOffset >= node.childNodes.length) caretOffset = text.length;
    } else {
      Array.from(node.childNodes).forEach(walk);
    }
    if (isBlock) addBoundary();
  };
  walk(editor);
  return { text, caretOffset, textNodes };
}

export function mountRichTextEditors(root, { editable = true, toolbarPerEditor = false } = {}) {
  if (!root?.querySelectorAll) return () => {};
  const doc = root.ownerDocument || globalThis.document;
  if (!doc) return () => {};
  const toolbarTemplate = toolbarPerEditor ? root.querySelector('[data-rich-toolbar]') : null;
  const textareas = Array.from(root.querySelectorAll('textarea:not([data-rich-source])'));
  const mounted = [];
  textareas.forEach((source) => {
    const editor = doc.createElement('div');
    editor.className = `${source.className || ''} rich-text-editable`.trim();
    editor.contentEditable = editable ? 'true' : 'false';
    editor.setAttribute('role', 'textbox');
    editor.setAttribute('aria-multiline', 'true');
    editor.setAttribute('aria-label', source.getAttribute('aria-label') || source.getAttribute('placeholder') || source.id || 'Rich text editor');
    editor.setAttribute('data-rich-editable', 'true');
    editor.setAttribute('data-rich-source-id', source.id || '');
    editor.dataset.placeholder = source.getAttribute('placeholder') || 'Type here...';
    editor.innerHTML = renderRichTextHtml(source.value || '');
    if (source.getAttribute('style')) editor.setAttribute('style', source.getAttribute('style'));

    const originalLabel = source.id && root.querySelector(`label[for="${source.id}"]`);
    if (originalLabel) originalLabel.htmlFor = `${source.id}-rich-editor`;
    editor.id = source.id ? `${source.id}-rich-editor` : '';
    source.dataset.richSource = 'true';
    source.setAttribute('aria-hidden', 'true');
    source.tabIndex = -1;
    source.classList.add('rich-text-source-hidden');
    let toolbar = null;
    if (toolbarTemplate) {
      toolbar = toolbarTemplate.cloneNode(true);
      toolbar.classList.add('ve-inline-rich-text-toolbar');
      toolbar.setAttribute('aria-label', `Formatting for ${editor.getAttribute('aria-label')}`);
      const heading = toolbar.querySelector('span');
      if (heading) heading.textContent = 'Format this field:';
      if (!editable) toolbar.querySelectorAll('button, input, select').forEach((control) => { control.disabled = true; });
      source.insertAdjacentElement('afterend', toolbar);
      toolbar.insertAdjacentElement('afterend', editor);
    } else {
      source.insertAdjacentElement('afterend', editor);
    }
    mounted.push({ source, editor, toolbar });
  });
  if (toolbarPerEditor && toolbarTemplate) toolbarTemplate.remove();

  let activeEditor = null;
  let savedRange = null;
  let savedRangeEditor = null;
  const keepRange = () => {
    const selection = doc.getSelection?.();
    if (activeEditor && selection?.rangeCount && activeEditor.contains(selection.anchorNode)) {
      savedRange = selection.getRangeAt(0).cloneRange();
      savedRangeEditor = activeEditor;
    }
  };
  const setActive = (editor) => {
    const previousEditor = activeEditor;
    activeEditor = editor;
    const selection = doc.getSelection?.();
    if (previousEditor !== editor && selection?.rangeCount && editor.contains(selection.anchorNode)) {
      savedRange = selection.getRangeAt(0).cloneRange();
      savedRangeEditor = editor;
    } else if (savedRangeEditor !== editor) {
      savedRange = null;
      savedRangeEditor = null;
    }
    const source = mounted.find((item) => item.editor === editor)?.source;
    source?.dispatchEvent(new doc.defaultView.Event('focus'));
  };
  const syncEditor = (editor) => {
    const source = mounted.find((item) => item.editor === editor)?.source;
    if (!source) return;
    source.value = richTextEditorValue(editor);
    source.dispatchEvent(new doc.defaultView.Event('input', { bubbles: true }));
  };
  const formatSelection = (kind, value = '') => {
    if (!activeEditor?.isConnected || activeEditor.contentEditable !== 'true') return;
    const editor = activeEditor;
    const selection = doc.getSelection?.();
    const storedRange = savedRangeEditor === editor && savedRange?.startContainer?.isConnected
      ? savedRange
      : selection?.rangeCount && editor.contains(selection.anchorNode) ? selection.getRangeAt(0) : null;
    if (!storedRange || !editor.contains(storedRange.startContainer)) return;
    const range = storedRange.cloneRange();
    editor.focus();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    const wrapper = kind === 'bold' ? doc.createElement('strong')
      : kind === 'italic' ? doc.createElement('em')
        : kind === 'underline' ? doc.createElement('u')
          : doc.createElement('span');
    if (kind === 'color') wrapper.style.color = value;
    if (kind === 'size') wrapper.style.fontSize = `${Math.max(6, Math.min(96, Number(value) || 12))}pt`;
    const content = range.collapsed ? doc.createTextNode('\u200b') : range.extractContents();
    wrapper.appendChild(content);
    range.insertNode(wrapper);
    const nextRange = doc.createRange();
    nextRange.selectNodeContents(wrapper);
    if (range.collapsed) nextRange.collapse(false);
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(nextRange);
    }
    savedRange = nextRange.cloneRange();
    syncEditor(editor);
  };

  const listeners = [];
  const listen = (target, name, handler, options) => {
    target.addEventListener(name, handler, options);
    listeners.push(() => target.removeEventListener(name, handler, options));
  };
  mounted.forEach(({ editor }) => {
    listen(editor, 'focus', () => setActive(editor));
    listen(editor, 'input', () => syncEditor(editor));
    listen(editor, 'keyup', keepRange);
    listen(editor, 'mouseup', keepRange);
    listen(editor, 'keydown', (event) => {
      if ((event.ctrlKey || event.metaKey) && !event.altKey) {
        const key = event.key.toLowerCase();
        const command = key === 'b' ? 'bold' : key === 'i' ? 'italic' : key === 'u' ? 'underline' : '';
        if (command) {
          event.preventDefault();
          formatSelection(command);
          return;
        }
      }
      if (event.key !== 'Enter' || event.shiftKey) return;
      const selection = doc.getSelection?.();
      if (!selection?.rangeCount || !selection.isCollapsed || !editor.contains(selection.anchorNode)) return;
      const anchor = selection.anchorNode;
      const layout = richEditorTextLayout(editor, anchor, selection.anchorOffset);
      if (layout.caretOffset === null) return;
      const match = richTextRuleAtPosition(layout.text, layout.caretOffset);
      if (!match) return;
      event.preventDefault();
      const rule = doc.createElement('hr');
      rule.dataset.richRule = match.type;
      rule.className = `rich-text-rule rich-text-rule-${match.type}`;
      const nextLine = doc.createElement('div');
      nextLine.appendChild(doc.createElement('br'));
      let replaceable = anchor.nodeType === 3 ? anchor.parentElement : anchor;
      while (replaceable && replaceable !== editor && replaceable.parentElement !== editor && replaceable.parentElement?.textContent.trim() === layout.text.slice(match.start, match.end).trim()) {
        replaceable = replaceable.parentElement;
      }
      if (replaceable && replaceable !== editor && replaceable.textContent.trim() === layout.text.slice(match.start, match.end).trim()) {
        replaceable.replaceWith(rule, nextLine);
      } else {
        const pointAt = (position, endPoint = false) => {
          const candidates = layout.textNodes.filter(({ start, end }) => position >= start && position <= end);
          const record = endPoint
            ? candidates.find(({ end }) => end === position) || candidates.at(-1)
            : candidates.find(({ start }) => start === position) || candidates[0];
          return record ? { node: record.node, offset: Math.max(0, Math.min(record.end - record.start, position - record.start)) } : null;
        };
        const start = pointAt(match.start);
        const end = pointAt(match.end, true);
        if (!start || !end) return;
        const range = doc.createRange();
        range.setStart(start.node, start.offset);
        range.setEnd(end.node, end.offset);
        range.deleteContents();
        range.insertNode(rule);
        rule.after(nextLine);
      }
      const nextRange = doc.createRange();
      nextRange.setStart(nextLine, 0);
      nextRange.collapse(true);
      selection.removeAllRanges();
      selection.addRange(nextRange);
      savedRange = nextRange.cloneRange();
      savedRangeEditor = editor;
      syncEditor(editor);
    });
  });
  listen(doc, 'selectionchange', keepRange);
  const toolbars = Array.from(root.querySelectorAll('[data-rich-toolbar]'));
  const standardColors = [
    ['#000000', 'Black'], ['#434343', 'Dark gray'], ['#808080', 'Gray'], ['#FFFFFF', 'White'],
    ['#C00000', 'Dark red'], ['#FF0000', 'Red'], ['#ED7D31', 'Orange'], ['#FFC000', 'Gold'],
    ['#70AD47', 'Green'], ['#00B0F0', 'Cyan'], ['#0070C0', 'Blue'], ['#7030A0', 'Purple']
  ];
  const standardSizes = [8, 9, 10, 11, 12, 14, 16, 18, 20, 22, 24, 26, 28, 36, 48, 72];
  toolbars.forEach((toolbar) => {
    toolbar.querySelectorAll('select[data-rich-size]').forEach((select) => {
      const sizeLabel = select.closest('label');
      const labelText = sizeLabel && Array.from(sizeLabel.childNodes).find((node) => node.nodeType === 3 && node.nodeValue.trim());
      if (labelText) labelText.nodeValue = 'Font size ';
      const selectedSize = select.value || '12';
      select.replaceChildren(...standardSizes.map((size) => {
        const option = doc.createElement('option');
        option.value = String(size);
        option.textContent = String(size);
        return option;
      }));
      select.value = standardSizes.includes(Number(selectedSize)) ? selectedSize : '12';
      if (!select.parentElement.querySelector('[data-rich-size-custom]')) {
        const customSize = doc.createElement('input');
        customSize.type = 'number';
        customSize.min = '6';
        customSize.max = '96';
        customSize.step = '1';
        customSize.placeholder = 'Custom';
        customSize.setAttribute('aria-label', 'Custom font size in points');
        customSize.dataset.richSizeCustom = 'true';
        select.after(customSize);
      }
    });
    toolbar.querySelectorAll('input[data-rich-color]').forEach((input) => {
      const label = input.closest('label');
      if (!label || toolbar.querySelector('.rich-color-menu')) return;
      const textNode = Array.from(label.childNodes).find((node) => node.nodeType === 3 && node.nodeValue.trim());
      if (textNode) textNode.nodeValue = 'Custom ';
      const details = doc.createElement('details');
      details.className = 'rich-color-menu';
      const summary = doc.createElement('summary');
      summary.textContent = 'Color';
      details.appendChild(summary);
      const palette = doc.createElement('div');
      palette.className = 'rich-color-palette';
      palette.setAttribute('role', 'group');
      palette.setAttribute('aria-label', 'Standard text colors');
      standardColors.forEach(([color, name]) => {
        const swatch = doc.createElement('button');
        swatch.type = 'button';
        swatch.dataset.richColorValue = color;
        swatch.title = name;
        swatch.setAttribute('aria-label', name);
        swatch.style.backgroundColor = color;
        palette.appendChild(swatch);
      });
      details.appendChild(palette);
      label.before(details);
    });
    toolbar.querySelectorAll('[data-rich-format]').forEach((button) => {
      listen(button, 'mousedown', (event) => event.preventDefault());
      listen(button, 'click', () => formatSelection(button.dataset.richFormat));
    });
    toolbar.querySelectorAll('[data-rich-color]').forEach((input) => listen(input, 'change', () => formatSelection('color', input.value)));
    toolbar.querySelectorAll('[data-rich-color-value]').forEach((button) => {
      listen(button, 'mousedown', (event) => event.preventDefault());
      listen(button, 'click', () => {
        formatSelection('color', button.dataset.richColorValue);
        button.closest('details')?.removeAttribute('open');
      });
    });
    toolbar.querySelectorAll('[data-rich-color], [data-rich-size], [data-rich-size-custom]').forEach((control) => {
      listen(control, 'pointerdown', keepRange);
      listen(control, 'mousedown', keepRange);
    });
    toolbar.querySelectorAll('[data-rich-size]').forEach((select) => listen(select, 'change', () => formatSelection('size', select.value)));
    toolbar.querySelectorAll('[data-rich-size-custom]').forEach((input) => listen(input, 'change', () => {
      const size = Number(input.value);
      if (Number.isFinite(size) && size >= 6 && size <= 96) formatSelection('size', size);
    }));
    if (!editable) toolbar.querySelectorAll('button, input, select').forEach((control) => { control.disabled = true; });
  });

  return () => {
    listeners.forEach((dispose) => dispose());
    mounted.forEach(({ source, editor, toolbar }) => {
      source.classList.remove('rich-text-source-hidden');
      source.removeAttribute('aria-hidden');
      source.removeAttribute('tabindex');
      delete source.dataset.richSource;
      editor.remove();
      toolbar?.remove();
    });
  };
}
