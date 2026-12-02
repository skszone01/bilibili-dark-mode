(() => {
  'use strict';

  const INSTALL_KEY = Symbol.for('bdm.content.installed');
  if (globalThis[INSTALL_KEY] === true) {
    return;
  }
  globalThis[INSTALL_KEY] = true;

  const config = typeof globalThis !== 'undefined' ? globalThis.BdmConfig : window.BdmConfig;
  if (!config) {
    return;
  }

  const i18n = globalThis.BdmI18n || null;

  const SVG_NS = 'http://www.w3.org/2000/svg';
  const TOGGLE_ID = 'bdm-header-toggle';
  const HEADER_ACTIONS_SELECTOR = 'header.bstar-header .bstar-header__actions, .bstar-header__actions';

  const ROOT_RESTORE_WINDOW_MS = 500;
  const ROOT_RESTORE_BURST_LIMIT = 20;
  const ROOT_OBSERVER_MAX_CONSECUTIVE_BURSTS = 3;
  const ROOT_OBSERVER_BACKOFF_MS = [5000, 15000];

  const mediaQuery =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-color-scheme: dark)')
      : null;

  let systemPrefersDark = Boolean(mediaQuery && mediaQuery.matches);
  let currentSettings = readCachedSettings();
  let authoritativeSettings = null;
  let isHydratedFromStorage = false;
  let pendingUserModeOverride = null;
  let writeQueue = Promise.resolve();
  let pendingWrites = 0;
  let needsPostWriteReconcile = false;
  let stateVersion = 0;

  const initialRoot = document.documentElement;
  let nativeNightChecked = Boolean(initialRoot);
  let hasNativeNightMode = Boolean(initialRoot && initialRoot.classList.contains('night-mode'));
  let managedNightMode = false;
  let isApplyingDom = false;

  let toggleButton = null;
  let rootObserver = null;
  let bodyObserver = null;
  let syncRafId = null;
  let rootRestoreRafId = null;
  let rootRestoreWindowStart = 0;
  let rootRestoreBurstCount = 0;
  let rootRestoreWindowHitBurst = false;
  let consecutiveBurstWindows = 0;
  let rootObserverBackoffLevel = 0;
  let rootObserverStopped = false;
  let rootObserverReconnectTimer = null;

  function readCachedSettings() {
    try {
      const raw = window.localStorage.getItem(config.CACHE_KEY);
      if (raw) {
        return config.sanitizeSettings(JSON.parse(raw));
      }
    } catch (_err) {
      // Ignore storage access or malformed JSON errors and fall back to defaults.
    }
    return config.sanitizeSettings(config.DEFAULTS);
  }

  function writeCachedSettings(settings) {
    try {
      const sanitized = config.sanitizeSettings(settings);
      window.localStorage.setItem(config.CACHE_KEY, JSON.stringify(sanitized));
    } catch (_err) {
      // Ignore localStorage quota or restricted-context errors.
    }
  }

  function applyDomState(settings) {
    const root = document.documentElement;
    if (!root) {
      return;
    }

    if (!nativeNightChecked) {
      hasNativeNightMode = root.classList.contains('night-mode');
      nativeNightChecked = true;
    }

    const safeSettings = config.sanitizeSettings(settings);
    const active = config.resolveIsActive(safeSettings, systemPrefersDark);
    isApplyingDom = true;
    try {
      if (active) {
        if (root.getAttribute('data-bdm-active') !== 'true') {
          root.setAttribute('data-bdm-active', 'true');
        }
        if (root.getAttribute('data-bdm-theme') !== safeSettings.theme) {
          root.setAttribute('data-bdm-theme', safeSettings.theme);
        }
        const dimValue = safeSettings.dimMedia ? 'true' : 'false';
        if (root.getAttribute('data-bdm-dim-media') !== dimValue) {
          root.setAttribute('data-bdm-dim-media', dimValue);
        }

        if (!hasNativeNightMode && !managedNightMode && root.classList.contains('night-mode')) {
          hasNativeNightMode = true;
        }

        if (hasNativeNightMode) {
          if (root.getAttribute('data-bdm-native-night') !== 'true') {
            root.setAttribute('data-bdm-native-night', 'true');
          }
          managedNightMode = false;
        } else {
          if (root.hasAttribute('data-bdm-native-night')) {
            root.removeAttribute('data-bdm-native-night');
          }
          if (!root.classList.contains('night-mode')) {
            root.classList.add('night-mode');
            managedNightMode = true;
          }
        }
      } else {
        if (root.hasAttribute('data-bdm-active')) {
          root.removeAttribute('data-bdm-active');
        }
        if (root.hasAttribute('data-bdm-theme')) {
          root.removeAttribute('data-bdm-theme');
        }
        if (root.hasAttribute('data-bdm-dim-media')) {
          root.removeAttribute('data-bdm-dim-media');
        }
        if (root.hasAttribute('data-bdm-native-night')) {
          root.removeAttribute('data-bdm-native-night');
        }
        if (managedNightMode === true) {
          root.classList.remove('night-mode');
          managedNightMode = false;
        }
      }

      if (rootObserver) {
        rootObserver.takeRecords();
      }
    } finally {
      isApplyingDom = false;
    }
  }

  function needsRootDomRestore() {
    const root = document.documentElement;
    if (!root) {
      return false;
    }

    const safeSettings = config.sanitizeSettings(currentSettings);
    const active = config.resolveIsActive(safeSettings, systemPrefersDark);
    if (active) {
      const dimValue = safeSettings.dimMedia ? 'true' : 'false';
      const nightMismatch = hasNativeNightMode
        ? root.getAttribute('data-bdm-native-night') !== 'true'
        : root.hasAttribute('data-bdm-native-night') || !root.classList.contains('night-mode');

      return (
        root.getAttribute('data-bdm-active') !== 'true' ||
        root.getAttribute('data-bdm-theme') !== safeSettings.theme ||
        root.getAttribute('data-bdm-dim-media') !== dimValue ||
        nightMismatch
      );
    }

    return (
      root.hasAttribute('data-bdm-active') ||
      root.hasAttribute('data-bdm-theme') ||
      root.hasAttribute('data-bdm-dim-media') ||
      root.hasAttribute('data-bdm-native-night')
    );
  }

  function tripRootObserverCircuitBreaker() {
    if (rootRestoreRafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(rootRestoreRafId);
      rootRestoreRafId = null;
    }

    if (rootObserver) {
      rootObserver.disconnect();
      rootObserver = null;
    }

    rootRestoreWindowStart = 0;
    rootRestoreBurstCount = 0;
    rootRestoreWindowHitBurst = false;
    consecutiveBurstWindows = 0;

    if (rootObserverBackoffLevel < ROOT_OBSERVER_BACKOFF_MS.length) {
      const delay = ROOT_OBSERVER_BACKOFF_MS[rootObserverBackoffLevel];
      rootObserverBackoffLevel += 1;

      if (rootObserverReconnectTimer !== null) {
        clearTimeout(rootObserverReconnectTimer);
      }
      rootObserverReconnectTimer = setTimeout(() => {
        rootObserverReconnectTimer = null;
        if (!rootObserverStopped) {
          applyDomState(currentSettings);
          attachRootObserver();
        }
      }, delay);
    } else {
      rootObserverStopped = true;
    }
  }

  function attachRootObserver() {
    const root = document.documentElement;
    if (
      !root ||
      rootObserver ||
      rootObserverStopped ||
      rootObserverReconnectTimer !== null ||
      typeof MutationObserver !== 'function'
    ) {
      return;
    }

    rootObserver = new MutationObserver(() => {
      if (isApplyingDom || !needsRootDomRestore()) {
        return;
      }

      const now = Date.now();
      if (rootRestoreWindowStart === 0) {
        rootRestoreWindowStart = now;
        rootRestoreBurstCount = 0;
        rootRestoreWindowHitBurst = false;
      } else if (now - rootRestoreWindowStart > ROOT_RESTORE_WINDOW_MS) {
        if (!rootRestoreWindowHitBurst || now - rootRestoreWindowStart > ROOT_RESTORE_WINDOW_MS * 2) {
          consecutiveBurstWindows = 0;
        }
        rootRestoreWindowStart = now;
        rootRestoreBurstCount = 0;
        rootRestoreWindowHitBurst = false;
      }

      rootRestoreBurstCount += 1;

      if (!rootRestoreWindowHitBurst && rootRestoreBurstCount >= ROOT_RESTORE_BURST_LIMIT) {
        rootRestoreWindowHitBurst = true;
        consecutiveBurstWindows += 1;
        if (consecutiveBurstWindows >= ROOT_OBSERVER_MAX_CONSECUTIVE_BURSTS) {
          tripRootObserverCircuitBreaker();
          return;
        }
      }

      if (rootRestoreBurstCount <= ROOT_RESTORE_BURST_LIMIT) {
        applyDomState(currentSettings);
      } else if (rootRestoreRafId === null && typeof window.requestAnimationFrame === 'function') {
        rootRestoreRafId = window.requestAnimationFrame(() => {
          rootRestoreRafId = null;
          if (!rootObserverStopped && needsRootDomRestore()) {
            applyDomState(currentSettings);
          }
        });
      }
    });

    rootObserver.observe(root, {
      attributes: true,
      attributeFilter: [
        'class',
        'data-bdm-active',
        'data-bdm-theme',
        'data-bdm-dim-media',
        'data-bdm-native-night'
      ]
    });
  }

  function createSvgElement(tag, attrs) {
    const el = document.createElementNS(SVG_NS, tag);
    const keys = Object.keys(attrs);
    for (let i = 0; i < keys.length; i += 1) {
      el.setAttribute(keys[i], attrs[keys[i]]);
    }
    return el;
  }

  function createToggleIcon(isDarkActive) {
    const svg = createSvgElement('svg', {
      width: '20',
      height: '20',
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      'stroke-width': '2',
      'stroke-linecap': 'round',
      'stroke-linejoin': 'round',
      'aria-hidden': 'true',
      focusable: 'false'
    });

    if (isDarkActive) {
      svg.appendChild(createSvgElement('circle', { cx: '12', cy: '12', r: '4' }));
      const rays = [
        ['12', '2', '12', '4'],
        ['12', '20', '12', '22'],
        ['4.93', '4.93', '6.34', '6.34'],
        ['17.66', '17.66', '19.07', '19.07'],
        ['2', '12', '4', '12'],
        ['20', '12', '22', '12'],
        ['6.34', '17.66', '4.93', '19.07'],
        ['19.07', '4.93', '17.66', '6.34']
      ];
      for (let i = 0; i < rays.length; i += 1) {
        const [x1, y1, x2, y2] = rays[i];
        svg.appendChild(createSvgElement('line', { x1, y1, x2, y2 }));
      }
    } else {
      svg.appendChild(
        createSvgElement('path', {
          d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z'
        })
      );
    }

    return svg;
  }

  function msg(key, fallback) {
    if (i18n && typeof i18n.t === 'function') {
      const translated = i18n.t(key, currentSettings.lang);
      if (translated) {
        return translated;
      }
    }
    return fallback;
  }

  function updateToggleButtonAppearance(button, isDarkActive) {
    const desiredState = isDarkActive ? 'dark' : 'light';
    const desiredPressed = isDarkActive ? 'true' : 'false';
    const desiredAria = msg('headerToggleAria', 'Toggle Dark/Light Mode (Alt+Shift+D)');
    const desiredTitle = isDarkActive
      ? msg('headerToggleToLight', 'Switch to Light Mode (Alt+Shift+D)')
      : msg('headerToggleToDark', 'Switch to Dark Mode (Alt+Shift+D)');

    if (button.getAttribute('aria-pressed') !== desiredPressed) {
      button.setAttribute('aria-pressed', desiredPressed);
    }
    if (button.getAttribute('aria-label') !== desiredAria) {
      button.setAttribute('aria-label', desiredAria);
    }
    if (button.getAttribute('title') !== desiredTitle) {
      button.setAttribute('title', desiredTitle);
    }

    if (button.getAttribute('data-bdm-state') !== desiredState || !button.firstChild) {
      button.setAttribute('data-bdm-state', desiredState);
      while (button.firstChild) {
        button.removeChild(button.firstChild);
      }
      button.appendChild(createToggleIcon(isDarkActive));
    }
  }

  function createToggleButton(isDarkActive) {
    const button = document.createElement('button');
    button.id = TOGGLE_ID;
    button.type = 'button';
    button.className = 'bdm-header-toggle';
    button.addEventListener('click', (event) => {
      if (!event || !event.isTrusted) {
        return;
      }
      event.preventDefault();
      event.stopPropagation();
      toggleDarkMode();
    });
    updateToggleButtonAppearance(button, isDarkActive);
    return button;
  }

  function findInsertionAnchor(actionsContainer) {
    const children = actionsContainer.children;
    for (let i = 0; i < children.length; i += 1) {
      const child = children[i];
      if (
        child.classList &&
        (child.classList.contains('bstar-header__download') ||
          child.classList.contains('bstar-header__benefits'))
      ) {
        return child;
      }
    }
    return actionsContainer.firstChild;
  }

  function syncToggleButton() {
    const active = config.resolveIsActive(currentSettings, systemPrefersDark);

    if (!currentSettings.showQuickToggle) {
      if (toggleButton) {
        updateToggleButtonAppearance(toggleButton, active);
        if (toggleButton.parentNode) {
          toggleButton.remove();
          if (bodyObserver) {
            bodyObserver.takeRecords();
          }
        }
      }
      return;
    }

    const actions = document.querySelector(HEADER_ACTIONS_SELECTOR);
    if (!actions) {
      if (toggleButton) {
        updateToggleButtonAppearance(toggleButton, active);
      }
      return;
    }

    if (toggleButton && toggleButton.parentElement === actions) {
      updateToggleButtonAppearance(toggleButton, active);
      if (bodyObserver) {
        bodyObserver.takeRecords();
      }
      return;
    }

    if (!toggleButton) {
      toggleButton = createToggleButton(active);
    } else {
      updateToggleButtonAppearance(toggleButton, active);
    }

    const anchor = findInsertionAnchor(actions);
    actions.insertBefore(toggleButton, anchor);
    if (bodyObserver) {
      bodyObserver.takeRecords();
    }
  }

  function scheduleSyncToggleButton() {
    if (!currentSettings.showQuickToggle || syncRafId !== null) {
      return;
    }
    if (typeof window.requestAnimationFrame === 'function') {
      syncRafId = window.requestAnimationFrame(() => {
        syncRafId = null;
        syncToggleButton();
      });
    } else {
      syncToggleButton();
    }
  }

  function disconnectBodyObserver() {
    if (bodyObserver) {
      bodyObserver.disconnect();
      bodyObserver = null;
    }
    if (syncRafId !== null && typeof window.cancelAnimationFrame === 'function') {
      window.cancelAnimationFrame(syncRafId);
      syncRafId = null;
    }
  }

  function attachBodyObserver() {
    if (!currentSettings.showQuickToggle) {
      disconnectBodyObserver();
      syncToggleButton();
      return;
    }

    if (!document.body || bodyObserver || typeof MutationObserver !== 'function') {
      if (document.body) {
        syncToggleButton();
      }
      return;
    }

    bodyObserver = new MutationObserver(() => {
      if (!currentSettings.showQuickToggle) {
        return;
      }
      if (
        toggleButton &&
        toggleButton.isConnected &&
        toggleButton.parentElement &&
        typeof toggleButton.parentElement.matches === 'function' &&
        toggleButton.parentElement.matches(HEADER_ACTIONS_SELECTOR)
      ) {
        return;
      }
      scheduleSyncToggleButton();
    });

    bodyObserver.observe(document.body, {
      childList: true,
      subtree: true
    });

    syncToggleButton();
  }

  function syncBodyObserverState() {
    if (!currentSettings.showQuickToggle) {
      disconnectBodyObserver();
      syncToggleButton();
      return;
    }
    if (document.body) {
      attachBodyObserver();
    }
  }

  function reconcileFromStorage() {
    const reconcileVersion = stateVersion;
    return config
      .loadSettings()
      .then((loadedSettings) => {
        if (pendingWrites > 0 || stateVersion !== reconcileVersion) {
          return;
        }
        const sanitized = config.sanitizeSettings(loadedSettings);
        isHydratedFromStorage = true;
        authoritativeSettings = sanitized;
        if (!config.areSettingsEqual(currentSettings, sanitized)) {
          stateVersion += 1;
          currentSettings = sanitized;
        }
        writeCachedSettings(sanitized);
        applyDomState(currentSettings);
        syncBodyObserverState();
        syncToggleButton();
      })
      .catch(() => {
        // Keep current state if storage reconciliation fails.
      });
  }

  function enqueueSave(updater) {
    pendingWrites += 1;

    writeQueue = writeQueue.then(async () => {
      try {
        await hydrationPromise;
        const base = authoritativeSettings || config.sanitizeSettings(config.DEFAULTS);
        const next = config.sanitizeSettings(updater(base));
        const saved = await config.saveSettings(next);
        authoritativeSettings = saved;
        writeCachedSettings(saved);
      } catch (_err) {
        // Already applied locally; keep writeQueue healthy for subsequent saves.
      } finally {
        pendingWrites = Math.max(0, pendingWrites - 1);
        if (pendingWrites === 0) {
          pendingUserModeOverride = null;
          if (needsPostWriteReconcile) {
            needsPostWriteReconcile = false;
            reconcileFromStorage();
          }
        }
      }
    });

    return writeQueue;
  }

  function toggleDarkMode() {
    const currentlyActive = config.resolveIsActive(currentSettings, systemPrefersDark);
    const nextMode = currentlyActive ? 'off' : 'on';

    if (!isHydratedFromStorage) {
      pendingUserModeOverride = nextMode;
    }

    const optimistic = config.sanitizeSettings({
      mode: nextMode,
      theme: currentSettings.theme,
      dimMedia: currentSettings.dimMedia,
      showQuickToggle: currentSettings.showQuickToggle,
      lang: currentSettings.lang
    });

    stateVersion += 1;
    currentSettings = optimistic;
    if (isHydratedFromStorage) {
      writeCachedSettings(optimistic);
    }
    applyDomState(optimistic);
    syncBodyObserverState();
    syncToggleButton();

    enqueueSave((base) => ({
      mode: nextMode,
      theme: base.theme,
      dimMedia: base.dimMedia,
      showQuickToggle: base.showQuickToggle,
      lang: base.lang
    }));
  }

  function isEditableElement(node) {
    if (!node || typeof node !== 'object') {
      return false;
    }
    const el = node.nodeType === 3 ? node.parentElement : node;
    if (!el || typeof el !== 'object') {
      return false;
    }
    if (el.isContentEditable) {
      return true;
    }
    const tagName = typeof el.tagName === 'string' ? el.tagName.toUpperCase() : '';
    if (tagName === 'INPUT' || tagName === 'TEXTAREA' || tagName === 'SELECT') {
      return true;
    }
    if (typeof el.closest === 'function') {
      return Boolean(
        el.closest('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]')
      );
    }
    return false;
  }

  function handleKeydown(event) {
    if (!event || !event.isTrusted || event.isComposing) {
      return;
    }
    if (
      !event.altKey ||
      !event.shiftKey ||
      event.ctrlKey ||
      event.metaKey ||
      event.code !== 'KeyD' ||
      event.repeat
    ) {
      return;
    }

    const origin =
      typeof event.composedPath === 'function' && event.composedPath().length > 0
        ? event.composedPath()[0]
        : event.target;

    if (isEditableElement(origin) || isEditableElement(document.activeElement)) {
      return;
    }

    event.preventDefault();
    toggleDarkMode();
  }

  function handleMediaChange(event) {
    systemPrefersDark = Boolean(event ? event.matches : mediaQuery && mediaQuery.matches);
    if (currentSettings.mode === 'auto') {
      applyDomState(currentSettings);
      syncToggleButton();
    }
  }

  function attachLiveSyncListeners() {
    if (
      typeof chrome !== 'undefined' &&
      chrome.storage &&
      chrome.storage.onChanged &&
      typeof chrome.storage.onChanged.addListener === 'function'
    ) {
      chrome.storage.onChanged.addListener((changes, areaName) => {
        if (areaName !== 'sync' && areaName !== 'local') {
          return;
        }
        if (!changes || !Object.prototype.hasOwnProperty.call(changes, config.STORAGE_KEY)) {
          return;
        }

        if (pendingWrites > 0) {
          needsPostWriteReconcile = true;
          return;
        }

        const change = changes[config.STORAGE_KEY];
        if (!change || change.newValue === undefined) {
          reconcileFromStorage();
          return;
        }

        const next = config.sanitizeSettings(change.newValue);
        isHydratedFromStorage = true;
        authoritativeSettings = next;
        stateVersion += 1;
        currentSettings = next;
        writeCachedSettings(next);
        applyDomState(next);
        syncBodyObserverState();
        syncToggleButton();
      });
    }

    if (mediaQuery) {
      if (typeof mediaQuery.addEventListener === 'function') {
        mediaQuery.addEventListener('change', handleMediaChange);
      } else if (typeof mediaQuery.addListener === 'function') {
        mediaQuery.addListener(handleMediaChange);
      }
    }

    window.addEventListener('keydown', handleKeydown);

    window.addEventListener('pageshow', (event) => {
      if (mediaQuery) {
        systemPrefersDark = Boolean(mediaQuery.matches);
      }
      applyDomState(currentSettings);
      attachRootObserver();
      syncBodyObserverState();
      syncToggleButton();
      if (event && event.persisted) {
        reconcileFromStorage();
      }
    });
  }

  // 1. Apply cached state strictly as pre-paint FOUC hint at document_start.
  applyDomState(currentSettings);
  attachRootObserver();
  attachLiveSyncListeners();

  // 2. Hydrate from authoritative extension storage (never leaking untrusted cache fields).
  const initialLoadVersion = stateVersion;
  const initialLoadPromise = config.loadSettings();
  const hydrationPromise = initialLoadPromise
    .then((loadedSettings) => {
      const authoritativeLoaded = config.sanitizeSettings(loadedSettings);
      isHydratedFromStorage = true;
      if (!authoritativeSettings) {
        authoritativeSettings = authoritativeLoaded;
      }

      if (pendingUserModeOverride !== null) {
        const merged = config.sanitizeSettings({
          ...authoritativeSettings,
          mode: pendingUserModeOverride
        });
        currentSettings = merged;
        writeCachedSettings(merged);
        applyDomState(merged);
        syncBodyObserverState();
        syncToggleButton();
      } else if (pendingWrites === 0 && stateVersion === initialLoadVersion) {
        currentSettings = authoritativeLoaded;
        writeCachedSettings(authoritativeLoaded);
        applyDomState(authoritativeLoaded);
        syncBodyObserverState();
        syncToggleButton();
      }

      return authoritativeSettings;
    })
    .catch(() => {
      isHydratedFromStorage = true;
      if (!authoritativeSettings) {
        authoritativeSettings = config.sanitizeSettings(config.DEFAULTS);
      }
      return authoritativeSettings;
    });

  // 3. Ensure root & body observers are synced safely once DOM is ready.
  function onDomReady() {
    applyDomState(currentSettings);
    attachRootObserver();
    syncBodyObserverState();
  }

  if (document.body) {
    syncBodyObserverState();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', onDomReady, { once: true });
  } else {
    onDomReady();
  }
})();
