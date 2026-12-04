export {
  escapeHtml,
  sanitizeUrl,
  stripDangerousMarkup,
  sanitizeCss,
  sanitizeValue
} from './sanitizer.js';

export {
  maskSecret,
  scanString,
  scanForSecrets,
  assertNoSecrets
} from './secret-scanner.js';

export {
  DEMO_LOCK_MESSAGE,
  isProfileDemoMode,
  getDemoLockHeadCss,
  getDemoLockOverlayHtml,
  getDemoLockScript
} from './demo-lock.js';
