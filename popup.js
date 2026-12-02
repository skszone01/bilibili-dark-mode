(() => {
  'use strict';

  const BdmConfig = globalThis.BdmConfig;
  const BdmI18n = globalThis.BdmI18n || null;

  const FALLBACK_MESSAGES = Object.freeze({
    popupTitle: 'BiliBili Dark Mode',
    statusOn: 'Active',
    statusAutoDark: 'Auto (Dark)',
    statusAutoLight: 'Auto (Light)',
    statusOff: 'Off',
    sectionMode: 'Mode',
    modeOn: 'Always On',
    modeAuto: 'System',
    modeOff: 'Off',
    sectionTheme: 'Dark Theme Style',
    themeHintOff: 'Enable dark mode to apply',
    themeHintAutoLight: 'System is in light mode',
    themeMidnightName: 'Midnight',
    themeMidnightDesc: 'Deep charcoal slate — Default',
    themeDimName: 'Soft Dim',
    themeDimDesc: 'Gentle contrast for eye comfort',
    themeOledName: 'OLED Black',
    themeOledDesc: 'Pure black for OLED displays',
    sectionComfort: 'Comfort Options',
    optDimMediaTitle: 'Dim thumbnail covers',
    optDimMediaDesc: 'Softens cover images without affecting video',
    optQuickToggleTitle: 'Header quick toggle',
    optQuickToggleDesc: 'Show dark/light button on BiliBili.tv bar',
    sectionLanguage: 'Language',
    langAuto: 'Auto',
    langEn: 'EN',
    langTh: 'ไทย',
    shortcutLabel: 'Page shortcut',
    btnReset: 'Reset',
    toastSaved: 'Saved',
    toastReset: 'Defaults restored',
    toastLoadError: 'Failed to load settings, using defaults',
    toastSaveError: 'Failed to save, please try again'
  });

  const rootEl = document.documentElement;
  const statusPillEl = document.getElementById('status-pill');
  const modeGroupEl = document.getElementById('mode-group');
  const themeSectionEl = document.getElementById('theme-section');
  const themeHintEl = document.getElementById('theme-hint');
  const themeGroupEl = document.getElementById('theme-group');
  const langGroupEl = document.getElementById('lang-group');
  const dimMediaInput = document.getElementById('toggle-dim-media');
  const quickToggleInput = document.getElementById('toggle-quick-toggle');
  const resetBtn = document.getElementById('btn-reset');
  const toastEl = document.getElementById('toast');

  const modeButtons = modeGroupEl
    ? Array.from(modeGroupEl.querySelectorAll('[data-mode]'))
    : [];
  const themeButtons = themeGroupEl
    ? Array.from(themeGroupEl.querySelectorAll('[data-theme]'))
    : [];
  const langButtons = langGroupEl
    ? Array.from(langGroupEl.querySelectorAll('[data-lang]'))
    : [];

  let toastTimerId = null;

  function resolveLocale(langSetting) {
    if (BdmI18n && typeof BdmI18n.resolveLocale === 'function') {
      return BdmI18n.resolveLocale(langSetting);
    }
    return langSetting === 'th' ? 'th' : 'en';
  }

  function translate(key, langSetting) {
    if (BdmI18n && typeof BdmI18n.t === 'function') {
      const localized = BdmI18n.t(key, langSetting);
      if (typeof localized === 'string' && localized.length > 0) {
        return localized;
      }
    }
    return Object.prototype.hasOwnProperty.call(FALLBACK_MESSAGES, key)
      ? FALLBACK_MESSAGES[key]
      : key;
  }

  function showToast(message, tone) {
    if (!toastEl) {
      return;
    }
    if (toastTimerId !== null) {
      clearTimeout(toastTimerId);
      toastTimerId = null;
    }
    toastEl.textContent = message;
    toastEl.dataset.tone = tone || 'ok';
    toastEl.classList.add('is-visible');

    const duration = tone === 'error' ? 4500 : 1800;
    toastTimerId = setTimeout(() => {
      toastEl.classList.remove('is-visible');
      toastTimerId = null;
    }, duration);
  }

  if (!BdmConfig) {
    showToast(translate('toastLoadError', 'auto'), 'error');
    return;
  }

  const allowedLangs =
    Array.isArray(BdmConfig.LANGS) && BdmConfig.LANGS.length > 0
      ? BdmConfig.LANGS
      : ['auto', 'en', 'th'];

  const colorSchemeMedia =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  let currentSettings = BdmConfig.sanitizeSettings(BdmConfig.DEFAULTS);
  let lastSavedSettings = { ...currentSettings };
  let hasInitResolved = false;
  let externalSyncReceived = false;
  let needsExternalReconcile = false;
  const pendingEarlyPatches = [];
  let writeQueue = Promise.resolve();
  let pendingWrites = 0;
  let saveSequence = 0;
  let reconcileSequence = 0;

  function getSystemPrefersDark() {
    return Boolean(colorSchemeMedia && colorSchemeMedia.matches);
  }

  function getSettingLang(settings) {
    return settings && typeof settings.lang === 'string' ? settings.lang : 'auto';
  }

  function updateRadioGroup(buttons, dataKey, activeValue) {
    for (const btn of buttons) {
      const isSelected = btn.dataset[dataKey] === activeValue;
      btn.setAttribute('aria-checked', isSelected ? 'true' : 'false');
      btn.setAttribute('tabindex', isSelected ? '0' : '-1');
    }
  }

  function applyTranslations(settings) {
    const langSetting = getSettingLang(settings);
    const resolvedLocale = resolveLocale(langSetting);

    rootEl.lang = resolvedLocale;
    rootEl.setAttribute('lang', resolvedLocale);
    document.title = translate('popupTitle', langSetting);

    const nodes = document.querySelectorAll('[data-i18n]');
    for (const el of nodes) {
      const key = el.getAttribute('data-i18n');
      if (key) {
        el.textContent = translate(key, langSetting);
      }
    }
  }

  function render(settings) {
    const langSetting = getSettingLang(settings);
    const systemDark = getSystemPrefersDark();
    const isActive = BdmConfig.resolveIsActive(settings, systemDark);

    applyTranslations(settings);

    rootEl.dataset.popupTheme = isActive ? 'dark' : 'light';
    rootEl.dataset.themePreset = settings.theme;

    if (statusPillEl) {
      if (settings.mode === 'on') {
        const label = translate('statusOn', langSetting);
        statusPillEl.textContent = label;
        statusPillEl.dataset.state = 'on';
        statusPillEl.setAttribute('title', label);
      } else if (settings.mode === 'auto') {
        const statusKey = isActive ? 'statusAutoDark' : 'statusAutoLight';
        const label = translate(statusKey, langSetting);
        statusPillEl.textContent = label;
        statusPillEl.dataset.state = isActive ? 'auto-dark' : 'auto-light';
        statusPillEl.setAttribute('title', label);
      } else {
        const label = translate('statusOff', langSetting);
        statusPillEl.textContent = label;
        statusPillEl.dataset.state = 'off';
        statusPillEl.setAttribute('title', label);
      }
    }

    updateRadioGroup(modeButtons, 'mode', settings.mode);
    updateRadioGroup(themeButtons, 'theme', settings.theme);
    updateRadioGroup(langButtons, 'lang', langSetting);

    if (themeSectionEl) {
      themeSectionEl.dataset.inactive = isActive ? 'false' : 'true';
    }
    if (themeHintEl) {
      if (settings.mode === 'off') {
        themeHintEl.textContent = translate('themeHintOff', langSetting);
        themeHintEl.hidden = false;
      } else if (settings.mode === 'auto' && !isActive) {
        themeHintEl.textContent = translate('themeHintAutoLight', langSetting);
        themeHintEl.hidden = false;
      } else {
        themeHintEl.textContent = '';
        themeHintEl.hidden = true;
      }
    }

    if (dimMediaInput) {
      dimMediaInput.checked = Boolean(settings.dimMedia);
    }
    if (quickToggleInput) {
      quickToggleInput.checked = Boolean(settings.showQuickToggle);
    }
  }

  async function reconcileFromStorage() {
    const reqSeq = ++reconcileSequence;
    const startSaveSeq = saveSequence;
    try {
      const loaded = await BdmConfig.loadSettings();
      const sanitized = BdmConfig.sanitizeSettings(loaded);
      if (
        reqSeq !== reconcileSequence ||
        pendingWrites > 0 ||
        saveSequence !== startSaveSeq
      ) {
        return;
      }
      lastSavedSettings = sanitized;
      currentSettings = sanitized;
      render(currentSettings);
    } catch (_err) {
      // Ignore transient reconcile read failures.
    }
  }

  function toUpdater(patchOrFn) {
    if (typeof patchOrFn === 'function') {
      return patchOrFn;
    }
    return (latest) => ({ ...latest, ...patchOrFn });
  }

  function queueUpdate(patchOrFn, toastKey) {
    const updater = toUpdater(patchOrFn);

    if (!hasInitResolved) {
      pendingEarlyPatches.push(updater);
    }

    const optimisticSettings = BdmConfig.sanitizeSettings(
      updater({ ...currentSettings })
    );
    currentSettings = optimisticSettings;
    render(currentSettings);

    const seq = ++saveSequence;
    pendingWrites += 1;

    writeQueue = writeQueue.then(async () => {
      try {
        const nextSettings = BdmConfig.sanitizeSettings(
          updater({ ...lastSavedSettings })
        );
        const saved = await BdmConfig.saveSettings(nextSettings);
        const sanitizedSaved = BdmConfig.sanitizeSettings(saved);
        lastSavedSettings = sanitizedSaved;
        if (seq === saveSequence) {
          currentSettings = sanitizedSaved;
          render(currentSettings);
          const resolvedToastKey = toastKey || 'toastSaved';
          showToast(
            translate(resolvedToastKey, getSettingLang(sanitizedSaved)),
            'ok'
          );
        }
      } catch (_err) {
        if (seq === saveSequence) {
          currentSettings = { ...lastSavedSettings };
          render(currentSettings);
        }
        showToast(
          translate('toastSaveError', getSettingLang(lastSavedSettings)),
          'error'
        );
      } finally {
        pendingWrites = Math.max(0, pendingWrites - 1);
        if (pendingWrites === 0 && needsExternalReconcile) {
          needsExternalReconcile = false;
          reconcileFromStorage();
        }
      }
    });

    return writeQueue;
  }

  function handleRadioKeydown(event, buttons, onSelect) {
    const currentIndex = buttons.indexOf(event.target);
    if (currentIndex === -1) {
      return;
    }

    let nextIndex = -1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
      nextIndex = (currentIndex + 1) % buttons.length;
    } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
      nextIndex = (currentIndex - 1 + buttons.length) % buttons.length;
    } else if (event.key === 'Home') {
      nextIndex = 0;
    } else if (event.key === 'End') {
      nextIndex = buttons.length - 1;
    }

    if (nextIndex !== -1) {
      event.preventDefault();
      const targetBtn = buttons[nextIndex];
      targetBtn.focus();
      onSelect(targetBtn);
    }
  }

  function selectModeButton(btn) {
    const mode = btn.dataset.mode;
    if (!mode || !BdmConfig.MODES.includes(mode)) {
      return;
    }
    if (hasInitResolved && currentSettings.mode === mode) {
      return;
    }
    queueUpdate((latest) => ({ ...latest, mode }), 'toastSaved');
  }

  function selectThemeButton(btn) {
    const theme = btn.dataset.theme;
    if (!theme || !BdmConfig.THEMES.includes(theme)) {
      return;
    }
    if (hasInitResolved && currentSettings.theme === theme) {
      return;
    }
    queueUpdate((latest) => ({ ...latest, theme }), 'toastSaved');
  }

  function selectLangButton(btn) {
    const lang = btn.dataset.lang;
    if (!lang || !allowedLangs.includes(lang)) {
      return;
    }
    if (hasInitResolved && getSettingLang(currentSettings) === lang) {
      return;
    }
    queueUpdate({ lang }, 'toastSaved');
  }

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => selectModeButton(btn));
  }
  if (modeGroupEl) {
    modeGroupEl.addEventListener('keydown', (event) => {
      handleRadioKeydown(event, modeButtons, selectModeButton);
    });
  }

  for (const btn of themeButtons) {
    btn.addEventListener('click', () => selectThemeButton(btn));
  }
  if (themeGroupEl) {
    themeGroupEl.addEventListener('keydown', (event) => {
      handleRadioKeydown(event, themeButtons, selectThemeButton);
    });
  }

  for (const btn of langButtons) {
    btn.addEventListener('click', () => selectLangButton(btn));
  }
  if (langGroupEl) {
    langGroupEl.addEventListener('keydown', (event) => {
      handleRadioKeydown(event, langButtons, selectLangButton);
    });
  }

  if (dimMediaInput) {
    dimMediaInput.addEventListener('change', () => {
      const checked = Boolean(dimMediaInput.checked);
      queueUpdate((latest) => ({ ...latest, dimMedia: checked }), 'toastSaved');
    });
  }

  if (quickToggleInput) {
    quickToggleInput.addEventListener('change', () => {
      const checked = Boolean(quickToggleInput.checked);
      queueUpdate(
        (latest) => ({ ...latest, showQuickToggle: checked }),
        'toastSaved'
      );
    });
  }

  if (resetBtn) {
    resetBtn.addEventListener('click', () => {
      queueUpdate(() => ({ ...BdmConfig.DEFAULTS }), 'toastReset');
    });
  }

  if (
    typeof chrome !== 'undefined' &&
    chrome.storage &&
    chrome.storage.onChanged
  ) {
    chrome.storage.onChanged.addListener((changes, areaName) => {
      if (areaName !== 'sync' && areaName !== 'local') {
        return;
      }
      if (
        !changes ||
        !Object.prototype.hasOwnProperty.call(changes, BdmConfig.STORAGE_KEY)
      ) {
        return;
      }
      if (pendingWrites > 0) {
        needsExternalReconcile = true;
        return;
      }
      externalSyncReceived = true;
      const change = changes[BdmConfig.STORAGE_KEY];
      const nextRaw = change ? change.newValue : undefined;
      if (nextRaw === undefined) {
        reconcileFromStorage();
        return;
      }
      reconcileSequence += 1;
      const synced = BdmConfig.sanitizeSettings(nextRaw);
      lastSavedSettings = synced;
      currentSettings = synced;
      render(currentSettings);
    });
  }

  if (colorSchemeMedia) {
    const onSchemeChange = () => {
      render(currentSettings);
    };
    if (typeof colorSchemeMedia.addEventListener === 'function') {
      colorSchemeMedia.addEventListener('change', onSchemeChange);
    } else if (typeof colorSchemeMedia.addListener === 'function') {
      colorSchemeMedia.addListener(onSchemeChange);
    }
  }

  async function init() {
    render(currentSettings);
    try {
      const loaded = await BdmConfig.loadSettings();
      const sanitizedLoaded = BdmConfig.sanitizeSettings(loaded);
      hasInitResolved = true;
      if (saveSequence === 0 && !externalSyncReceived) {
        lastSavedSettings = sanitizedLoaded;
        currentSettings = sanitizedLoaded;
        render(currentSettings);
      } else if (!externalSyncReceived) {
        lastSavedSettings = sanitizedLoaded;
        let folded = { ...sanitizedLoaded };
        for (const patchFn of pendingEarlyPatches) {
          folded = BdmConfig.sanitizeSettings(patchFn(folded));
        }
        pendingEarlyPatches.length = 0;
        currentSettings = folded;
        render(currentSettings);
      }
    } catch (err) {
      const baseMessage = translate(
        'toastLoadError',
        getSettingLang(currentSettings)
      );
      const reason = err instanceof Error && err.message ? err.message : '';
      showToast(reason ? `${baseMessage}: ${reason}` : baseMessage, 'error');
    } finally {
      hasInitResolved = true;
      pendingEarlyPatches.length = 0;
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(() => {
          document.documentElement.classList.add('bdm-ready');
        });
      }
    }
  }

  const initPromise = init();
  writeQueue = initPromise;
})();
