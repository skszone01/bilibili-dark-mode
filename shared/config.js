(() => {
  'use strict';

  const STORAGE_KEY = 'bdmSettings';
  const CACHE_KEY = 'bdm_cached_state_v1';

  const MODES = Object.freeze(['on', 'auto', 'off']);
  const THEMES = Object.freeze(['midnight', 'dim', 'oled']);
  const LANGS = Object.freeze(['auto', 'en', 'th']);

  const DEFAULTS = Object.freeze({
    mode: 'on',
    theme: 'midnight',
    dimMedia: false,
    showQuickToggle: true,
    lang: 'auto'
  });

  const ownProp = Object.prototype.hasOwnProperty;
  let lastWrittenTimestamp = 0;

  function hasOwn(obj, key) {
    return obj !== null && obj !== undefined && ownProp.call(obj, key);
  }

  function isPlainRecord(val) {
    return Boolean(val) && typeof val === 'object' && !Array.isArray(val);
  }

  function extractStoredRecord(result) {
    if (!result || typeof result !== 'object' || !hasOwn(result, STORAGE_KEY)) {
      return null;
    }
    const rec = result[STORAGE_KEY];
    if (!isPlainRecord(rec)) {
      return null;
    }
    const rawUpdatedAt = hasOwn(rec, 'updatedAt') ? rec.updatedAt : 0;
    const updatedAt =
      typeof rawUpdatedAt === 'number' && Number.isFinite(rawUpdatedAt) && rawUpdatedAt >= 0
        ? rawUpdatedAt
        : 0;
    return {
      settings: sanitizeSettings(rec),
      updatedAt
    };
  }

  function nextWriteTimestamp() {
    const next = Math.max(Date.now(), lastWrittenTimestamp + 1);
    lastWrittenTimestamp = next;
    return next;
  }

  function sanitizeSettings(raw) {
    const result = {
      mode: DEFAULTS.mode,
      theme: DEFAULTS.theme,
      dimMedia: DEFAULTS.dimMedia,
      showQuickToggle: DEFAULTS.showQuickToggle,
      lang: DEFAULTS.lang
    };

    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
      return result;
    }

    if (hasOwn(raw, 'mode') && typeof raw.mode === 'string' && MODES.includes(raw.mode)) {
      result.mode = raw.mode;
    }

    if (hasOwn(raw, 'theme') && typeof raw.theme === 'string' && THEMES.includes(raw.theme)) {
      result.theme = raw.theme;
    }

    if (hasOwn(raw, 'dimMedia') && typeof raw.dimMedia === 'boolean') {
      result.dimMedia = raw.dimMedia;
    }

    if (hasOwn(raw, 'showQuickToggle') && typeof raw.showQuickToggle === 'boolean') {
      result.showQuickToggle = raw.showQuickToggle;
    }

    if (hasOwn(raw, 'lang') && typeof raw.lang === 'string' && LANGS.includes(raw.lang)) {
      result.lang = raw.lang;
    }

    return result;
  }

  function resolveIsActive(settings, systemPrefersDark) {
    const safe = sanitizeSettings(settings);
    if (safe.mode === 'on') {
      return true;
    }
    if (safe.mode === 'off') {
      return false;
    }
    return Boolean(systemPrefersDark);
  }

  function areSettingsEqual(a, b) {
    const sa = sanitizeSettings(a);
    const sb = sanitizeSettings(b);
    return (
      sa.mode === sb.mode &&
      sa.theme === sb.theme &&
      sa.dimMedia === sb.dimMedia &&
      sa.showQuickToggle === sb.showQuickToggle &&
      sa.lang === sb.lang
    );
  }

  function getChromeApi() {
    if (typeof globalThis !== 'undefined' && globalThis.chrome) {
      return globalThis.chrome;
    }
    if (typeof chrome !== 'undefined') {
      return chrome;
    }
    return null;
  }

  function getRuntimeLastError() {
    const api = getChromeApi();
    return api && api.runtime && api.runtime.lastError ? api.runtime.lastError : null;
  }

  function storageGet(area, key) {
    return new Promise((resolve, reject) => {
      if (!area || typeof area.get !== 'function') {
        reject(new Error('Storage area unavailable'));
        return;
      }

      let settled = false;
      const finishResolve = (val) => {
        if (settled) return;
        settled = true;
        resolve(val);
      };
      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      try {
        const callback = (items) => {
          const lastErr = getRuntimeLastError();
          if (lastErr) {
            finishReject(new Error(lastErr.message || String(lastErr)));
            return;
          }
          finishResolve(items);
        };

        const maybePromise = area.get(key, callback);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(finishResolve, finishReject);
        }
      } catch (err) {
        finishReject(err);
      }
    });
  }

  function storageSet(area, payload) {
    return new Promise((resolve, reject) => {
      if (!area || typeof area.set !== 'function') {
        reject(new Error('Storage area unavailable'));
        return;
      }

      let settled = false;
      const finishResolve = () => {
        if (settled) return;
        settled = true;
        resolve();
      };
      const finishReject = (err) => {
        if (settled) return;
        settled = true;
        reject(err);
      };

      try {
        const callback = () => {
          const lastErr = getRuntimeLastError();
          if (lastErr) {
            finishReject(new Error(lastErr.message || String(lastErr)));
            return;
          }
          finishResolve();
        };

        const maybePromise = area.set(payload, callback);
        if (maybePromise && typeof maybePromise.then === 'function') {
          maybePromise.then(finishResolve, finishReject);
        }
      } catch (err) {
        finishReject(err);
      }
    });
  }

  async function safeReadStorageArea(area) {
    if (!area || typeof area.get !== 'function') {
      return null;
    }
    try {
      const result = await storageGet(area, STORAGE_KEY);
      return extractStoredRecord(result);
    } catch (_err) {
      return null;
    }
  }

  async function loadSettings() {
    const api = getChromeApi();
    const storage = api && api.storage;
    if (!storage) {
      return sanitizeSettings(DEFAULTS);
    }

    const [syncRecord, localRecord] = await Promise.all([
      safeReadStorageArea(storage.sync),
      safeReadStorageArea(storage.local)
    ]);

    if (syncRecord && localRecord) {
      return localRecord.updatedAt > syncRecord.updatedAt
        ? localRecord.settings
        : syncRecord.settings;
    }

    if (syncRecord) {
      return syncRecord.settings;
    }

    if (localRecord) {
      return localRecord.settings;
    }

    return sanitizeSettings(DEFAULTS);
  }

  async function saveSettings(nextSettings) {
    const sanitized = sanitizeSettings(nextSettings);
    const api = getChromeApi();
    const storage = api && api.storage;
    const hasSync = Boolean(storage && storage.sync && typeof storage.sync.set === 'function');
    const hasLocal = Boolean(storage && storage.local && typeof storage.local.set === 'function');

    if (!hasSync && !hasLocal) {
      throw new Error('Extension storage API unavailable');
    }

    const updatedAt = nextWriteTimestamp();
    const payload = {
      [STORAGE_KEY]: {
        mode: sanitized.mode,
        theme: sanitized.theme,
        dimMedia: sanitized.dimMedia,
        showQuickToggle: sanitized.showQuickToggle,
        lang: sanitized.lang,
        updatedAt
      }
    };

    let syncOk = false;
    let localOk = false;
    let lastError = null;

    if (hasSync) {
      try {
        await storageSet(storage.sync, payload);
        syncOk = true;
      } catch (err) {
        lastError = err;
      }
    }

    if (hasLocal) {
      try {
        await storageSet(storage.local, payload);
        localOk = true;
      } catch (err) {
        lastError = err;
      }
    }

    if (syncOk || localOk) {
      return sanitized;
    }

    throw lastError || new Error('Failed to save extension settings');
  }

  const BdmConfig = Object.freeze({
    STORAGE_KEY,
    CACHE_KEY,
    MODES,
    THEMES,
    LANGS,
    DEFAULTS,
    sanitizeSettings,
    resolveIsActive,
    areSettingsEqual,
    loadSettings,
    saveSettings
  });

  const root =
    typeof globalThis !== 'undefined'
      ? globalThis
      : typeof self !== 'undefined'
        ? self
        : this;

  if (root) {
    root.BdmConfig = BdmConfig;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BdmConfig;
  }
})();
