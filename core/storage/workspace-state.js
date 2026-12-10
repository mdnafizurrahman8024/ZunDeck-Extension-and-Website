import { getMotherShowcaseFallback } from '../data/mother-showcase.js';
import { cloneDesignWithBlankData, normalizeProfile } from '../schema/profile-schema.js';
import { getTemplateById } from '../templates/portfolio-catalog.js';
import { getCvTemplateById } from '../templates/cv-catalog.js';
import { getCvProfiles } from '../engines/cv-profile-manager.js';
import { updatePrivateVault, updateWorkspace } from './vault-storage.js';

function cloneObj(obj) {
  return obj ? JSON.parse(JSON.stringify(obj)) : obj;
}

export class WorkspaceStateStore {
  constructor(initialState = {}) {
    const baseProfile = initialState.profile || getMotherShowcaseFallback();
    const isDemo = typeof initialState.isDemoMode === 'boolean'
      ? initialState.isDemoMode
      : !baseProfile?.meta?.isCustomWorkspace;

    this.state = {
      profile: baseProfile,
      isDemoMode: isDemo,
      studioMode: initialState.studioMode || 'portfolio',
      activePortfolioTemplateId:
        initialState.activePortfolioTemplateId ||
        baseProfile?.displayConfig?.portfolioTemplateId ||
        'acad-flagship',
      activeCvTemplateId:
        initialState.activeCvTemplateId ||
        baseProfile?.displayConfig?.cvTemplateId ||
        'cv-acad-flagship',
      activeCvProfileId:
        initialState.activeCvProfileId ||
        (getCvProfiles(baseProfile)[0]?.id || 'cv-acad-flagship-profile'),
      activeTheme:
        initialState.activeTheme ||
        baseProfile?.displayConfig?.themeTokens?.theme ||
        'dark',
      activeViewport: initialState.activeViewport || 'laptop',
      showQr: initialState.showQr !== false,
      showCvPhoto: initialState.showCvPhoto !== false,
      editorPreviewMode: initialState.editorPreviewMode || 'portfolio'
    };

    this.state.activeTemplateId =
      this.state.studioMode === 'cv'
        ? this.state.activeCvTemplateId
        : this.state.activePortfolioTemplateId;

    this.listeners = new Set();
  }

  getState() {
    return this.state;
  }

  subscribe(listener) {
    if (typeof listener !== 'function') return () => {};
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  _emit(action) {
    for (const listener of this.listeners) {
      try {
        listener(this.state, action);
      } catch (err) {
        if (typeof console !== 'undefined') console.error('[WorkspaceStateStore]', err);
      }
    }
  }

  dispatch(action = {}) {
    if (!action || typeof action.type !== 'string') return this.state;

    switch (action.type) {
      case 'INIT_WORKSPACE': {
        const profile = action.profile ? normalizeProfile(action.profile) : this.state.profile;
        const isDemoMode = typeof action.isDemoMode === 'boolean'
          ? action.isDemoMode
          : !profile?.meta?.isCustomWorkspace;
        const portId = action.activePortfolioTemplateId || profile?.displayConfig?.portfolioTemplateId || this.state.activePortfolioTemplateId;
        const cvId = action.activeCvTemplateId || profile?.displayConfig?.cvTemplateId || this.state.activeCvTemplateId;
        const cvProfiles = getCvProfiles(profile);
        const nextTheme = action.preserveTheme
          ? (this.state.activeTheme || 'dark')
          : (action.activeTheme || profile?.displayConfig?.themeTokens?.theme || profile?.displayConfig?.theme || this.state.activeTheme || 'dark');
        if (action.preserveTheme && profile) {
          profile.displayConfig = profile.displayConfig || {};
          profile.displayConfig.theme = nextTheme;
          profile.displayConfig.themeTokens = {
            ...(profile.displayConfig.themeTokens || {}),
            theme: nextTheme
          };
        }
        this.state = {
          ...this.state,
          profile,
          isDemoMode,
          activeTheme: nextTheme,
          activePortfolioTemplateId: portId,
          activeCvTemplateId: cvId,
          activeCvProfileId: action.activeCvProfileId || cvProfiles[0]?.id || this.state.activeCvProfileId,
          activeTemplateId: this.state.studioMode === 'cv' ? cvId : portId
        };
        break;
      }

      case 'SET_STUDIO_MODE': {
        const mode = action.mode || 'portfolio';
        const editorPreviewMode = mode === 'cv' ? 'cv' : (mode === 'portfolio' ? 'portfolio' : this.state.editorPreviewMode);
        this.state = {
          ...this.state,
          studioMode: mode,
          editorPreviewMode,
          activeTemplateId: mode === 'cv' ? this.state.activeCvTemplateId : this.state.activePortfolioTemplateId
        };
        break;
      }

      case 'SELECT_PORTFOLIO_TEMPLATE': {
        const tplId = action.templateId || 'acad-flagship';
        const tpl = getTemplateById(tplId);
        const nextProfile = cloneObj(this.state.profile) || {};
        nextProfile.displayConfig = nextProfile.displayConfig || {};
        nextProfile.displayConfig.portfolioTemplateId = tpl.id;
        if (action.syncTemplateTokens && tpl.layout) {
          nextProfile.displayConfig.themeTokens = {
            ...(nextProfile.displayConfig.themeTokens || {}),
            theme: nextProfile.displayConfig.themeTokens?.theme || tpl.layout.themeDefault || 'dark',
            primaryColor: tpl.layout.primaryColor || nextProfile.displayConfig.themeTokens?.primaryColor || '#0d9488',
            accentColor: tpl.layout.accentColor || nextProfile.displayConfig.themeTokens?.accentColor || '#0ea5e9'
          };
          if (tpl.layout.gridColumns) {
            nextProfile.displayConfig.cardGridColumns = `${tpl.layout.gridColumns}x`;
            nextProfile.displayConfig.gridColumns = tpl.layout.gridColumns;
          }
        }
        this.state = {
          ...this.state,
          profile: nextProfile,
          activePortfolioTemplateId: tpl.id,
          activeTemplateId: tpl.id,
          editorPreviewMode: 'portfolio'
        };
        break;
      }

      case 'SELECT_CV_TEMPLATE': {
        const tplId = action.templateId || 'cv-acad-flagship';
        const tpl = getCvTemplateById(tplId);
        const nextProfile = cloneObj(this.state.profile) || {};
        nextProfile.displayConfig = nextProfile.displayConfig || {};
        nextProfile.displayConfig.cvTemplateId = tpl.id;
        if (Array.isArray(nextProfile.cvProfiles)) {
          nextProfile.cvProfiles = nextProfile.cvProfiles.map((p) =>
            p.id === this.state.activeCvProfileId ? { ...p, templateId: tpl.id } : p
          );
        }
        this.state = {
          ...this.state,
          profile: nextProfile,
          activeCvTemplateId: tpl.id,
          activeTemplateId: tpl.id,
          editorPreviewMode: 'cv'
        };
        break;
      }

      case 'SELECT_CV_PROFILE': {
        const cvProfileId = action.cvProfileId;
        const profiles = getCvProfiles(this.state.profile);
        const target = profiles.find((p) => p.id === cvProfileId);
        const nextCvTpl = target?.templateId || this.state.activeCvTemplateId;
        this.state = {
          ...this.state,
          activeCvProfileId: cvProfileId,
          activeCvTemplateId: nextCvTpl,
          activeTemplateId: this.state.studioMode === 'cv' ? nextCvTpl : this.state.activeTemplateId
        };
        break;
      }

      case 'TOGGLE_CV_SECTION': {
        const sectionKey = action.sectionKey;
        if (!sectionKey) break;
        const nextProfile = cloneObj(this.state.profile) || {};
        const currentProfiles = getCvProfiles(nextProfile);
        nextProfile.cvProfiles = currentProfiles.map((p) => {
          if (p.id !== this.state.activeCvProfileId) return p;
          const cur = Array.isArray(p.includedSections) ? [...p.includedSections] : [];
          const exists = cur.includes(sectionKey);
          const nextSecs = typeof action.enabled === 'boolean'
            ? (action.enabled ? (exists ? cur : [...cur, sectionKey]) : cur.filter((s) => s !== sectionKey))
            : (exists ? cur.filter((s) => s !== sectionKey) : [...cur, sectionKey]);
          return { ...p, includedSections: nextSecs };
        });
        this.state = { ...this.state, profile: nextProfile };
        break;
      }

      case 'CLONE_DESIGN_TO_BLANK': {
        const targetPortId = action.portfolioTemplateId || this.state.activePortfolioTemplateId || 'acad-flagship';
        const targetCvId = action.cvTemplateId || this.state.activeCvTemplateId || 'cv-acad-flagship';
        const blank = cloneDesignWithBlankData(this.state.profile, {
          portfolioTemplateId: targetPortId,
          cvTemplateId: targetCvId
        });
        blank.meta = blank.meta || {};
        blank.meta.source = 'custom-user-workspace';
        blank.meta.isCustomWorkspace = true;
        blank.meta.isDemoMode = false;
        const keptTheme = this.state.activeTheme || 'dark';
        blank.displayConfig = blank.displayConfig || {};
        blank.displayConfig.theme = keptTheme;
        blank.displayConfig.themeTokens = {
          ...(blank.displayConfig.themeTokens || {}),
          theme: keptTheme
        };
        const nextMode = action.switchToEditor === false ? this.state.studioMode : 'editor';

        this.state = {
          ...this.state,
          profile: blank,
          isDemoMode: false,
          studioMode: nextMode,
          activePortfolioTemplateId: targetPortId,
          activeCvTemplateId: targetCvId,
          activeCvProfileId: blank.cvProfiles?.[0]?.id || 'cv-custom-primary',
          activeTemplateId: nextMode === 'cv' ? targetCvId : targetPortId
        };

        if (action.persist !== false) {
          updatePrivateVault({ profile: blank, isCustom: true }).catch(() => {});
          updateWorkspace({
            activeProfile: blank,
            activeTemplates: { portfolio: targetPortId, cv: targetCvId }
          }).catch(() => {});
        }
        break;
      }

      case 'RESET_TO_DEMO': {
        const demoProfile = action.profile || getMotherShowcaseFallback();
        const portId = demoProfile?.displayConfig?.portfolioTemplateId || 'acad-flagship';
        const cvId = demoProfile?.displayConfig?.cvTemplateId || 'cv-acad-flagship';
        this.state = {
          ...this.state,
          profile: demoProfile,
          isDemoMode: true,
          activePortfolioTemplateId: portId,
          activeCvTemplateId: cvId,
          activeCvProfileId: getCvProfiles(demoProfile)[0]?.id || 'cv-acad-flagship-profile',
          activeTemplateId: this.state.studioMode === 'cv' ? cvId : portId
        };
        if (action.persist !== false) {
          updatePrivateVault({ profile: demoProfile, isCustom: false }).catch(() => {});
        }
        break;
      }

      case 'UPDATE_PROFILE': {
        if (!action.profile || typeof action.profile !== 'object') break;
        const nextProfile = action.profile;
        const nextPortId = nextProfile.displayConfig?.portfolioTemplateId || this.state.activePortfolioTemplateId;
        const nextCvId = nextProfile.displayConfig?.cvTemplateId || this.state.activeCvTemplateId;
        const nextTheme = nextProfile.displayConfig?.themeTokens?.theme || nextProfile.displayConfig?.theme || this.state.activeTheme;
        const isCustom = action.isDemoMode === false || Boolean(nextProfile.meta?.isCustomWorkspace);

        this.state = {
          ...this.state,
          profile: nextProfile,
          isDemoMode: typeof action.isDemoMode === 'boolean' ? action.isDemoMode : (isCustom ? false : this.state.isDemoMode),
          activePortfolioTemplateId: nextPortId,
          activeCvTemplateId: nextCvId,
          activeTheme: nextTheme,
          activeTemplateId: this.state.studioMode === 'cv' ? nextCvId : nextPortId
        };
        break;
      }

      case 'SET_THEME': {
        const nextTheme = action.theme || 'dark';
        const nextProfile = cloneObj(this.state.profile) || {};
        nextProfile.displayConfig = nextProfile.displayConfig || {};
        nextProfile.displayConfig.theme = nextTheme;
        nextProfile.displayConfig.themeTokens = {
          ...(nextProfile.displayConfig.themeTokens || {}),
          theme: nextTheme
        };
        this.state = {
          ...this.state,
          activeTheme: nextTheme,
          profile: nextProfile
        };
        break;
      }

      case 'SET_VIEWPORT': {
        this.state = {
          ...this.state,
          activeViewport: action.viewport || 'laptop'
        };
        break;
      }

      case 'SET_EDITOR_PREVIEW_MODE': {
        this.state = {
          ...this.state,
          editorPreviewMode: action.mode === 'cv' ? 'cv' : 'portfolio'
        };
        break;
      }

      case 'SET_CV_OPTIONS': {
        this.state = {
          ...this.state,
          showQr: typeof action.showQr === 'boolean' ? action.showQr : this.state.showQr,
          showCvPhoto: typeof action.showCvPhoto === 'boolean' ? action.showCvPhoto : this.state.showCvPhoto
        };
        break;
      }

      default:
        return this.state;
    }

    this._emit(action);
    return this.state;
  }
}

export const workspaceStore = new WorkspaceStateStore();
