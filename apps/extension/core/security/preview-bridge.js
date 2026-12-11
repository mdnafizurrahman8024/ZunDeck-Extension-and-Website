export const PREVIEW_PRINT_MESSAGE = 'ZUNDECK_PREVIEW_PRINT';

export function getPreviewPrintBridgeScript() {
  return `(function() {
    if (window.parent === window) return;

    window.addEventListener('message', function(event) {
      if (event.source !== window.parent || !event.data || event.data.type !== '${PREVIEW_PRINT_MESSAGE}') return;

      var pageSize = event.data.pageSize === 'letter' ? 'letter portrait' : 'A4 portrait';
      var styleId = 'zd-print-page-style';
      var styleEl = document.getElementById(styleId);
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = styleId;
        document.head.appendChild(styleEl);
      }
      styleEl.textContent = '@page { size: ' + pageSize + '; margin: 10mm; }';
      window.focus();
      window.print();
    });
  })();`;
}
