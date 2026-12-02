(() => {
  'use strict';

  const SUPPORTED_LOCALES = Object.freeze(['en', 'th']);
  const DEFAULT_LOCALE = 'en';
  const ownProp = Object.prototype.hasOwnProperty;

  const MESSAGES = Object.freeze({
    en: Object.freeze({
      extName: 'BiliBili Dark Mode',
      extShortName: 'BiliBiliDark',
      extDescription:
        'Clean Dark Mode for BiliBili.tv with 3 themes (Midnight, Soft Dim, OLED), zero flicker, and untouched video colors.',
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
      toastSaveError: 'Failed to save, please try again',
      headerToggleToLight: 'Switch to Light Mode (Alt+Shift+D)',
      headerToggleToDark: 'Switch to Dark Mode (Alt+Shift+D)',
      headerToggleAria: 'Toggle Dark/Light Mode (Alt+Shift+D)'
    }),
    th: Object.freeze({
      extName: 'BiliBili Dark Mode',
      extShortName: 'BiliBiliDark',
      extDescription:
        'โหมดมืด (Dark Mode) สำหรับ BiliBili.tv ปรับได้ 3 ธีม ลดแสงวาบ พร้อมคงสีวิดีโอต้นฉบับครบถ้วน',
      popupTitle: 'BiliBili Dark Mode',
      statusOn: 'เปิดอยู่',
      statusAutoDark: 'ตามระบบ (มืด)',
      statusAutoLight: 'ตามระบบ (สว่าง)',
      statusOff: 'ปิดอยู่',
      sectionMode: 'โหมดการทำงาน',
      modeOn: 'เปิดตลอด',
      modeAuto: 'ตามระบบ',
      modeOff: 'ปิด',
      sectionTheme: 'สไตล์ธีมมืด',
      themeHintOff: 'เปิดโหมดมืดเพื่อใช้งาน',
      themeHintAutoLight: 'ระบบกำลังใช้โหมดสว่าง',
      themeMidnightName: 'Midnight',
      themeMidnightDesc: 'ดำเทาเข้ม — ค่าเริ่มต้น',
      themeDimName: 'Soft Dim',
      themeDimDesc: 'นุ่มนวลถนอมสายตา',
      themeOledName: 'OLED Black',
      themeOledDesc: 'ดำสนิทประหยัดจอ',
      sectionComfort: 'ตัวเลือกเสริม',
      optDimMediaTitle: 'ลดความสว่างภาพปก',
      optDimMediaDesc: 'ลดแสงรูปหน้าปกโดยไม่กระทบสีวิดีโอ',
      optQuickToggleTitle: 'ปุ่มสลับโหมดบนแถบหัวเว็บ',
      optQuickToggleDesc: 'แสดงปุ่มสลับโหมดมืด/สว่างบนแถบด้านบน',
      sectionLanguage: 'ภาษา',
      langAuto: 'อัตโนมัติ',
      langEn: 'EN',
      langTh: 'ไทย',
      shortcutLabel: 'คีย์ลัดบนเว็บ',
      btnReset: 'รีเซ็ตค่าเริ่มต้น',
      toastSaved: 'บันทึกแล้ว',
      toastReset: 'รีเซ็ตเป็นค่าเริ่มต้นแล้ว',
      toastLoadError: 'โหลดการตั้งค่าไม่สำเร็จ ใช้ค่าเริ่มต้น',
      toastSaveError: 'บันทึกไม่สำเร็จ กรุณาลองอีกครั้ง',
      headerToggleToLight: 'สลับเป็นโหมดสว่าง (Alt+Shift+D)',
      headerToggleToDark: 'สลับเป็นโหมดมืด (Alt+Shift+D)',
      headerToggleAria: 'สลับโหมดมืด/สว่าง (Alt+Shift+D)'
    })
  });

  function normalizeLocaleTag(rawLang) {
    if (typeof rawLang !== 'string') {
      return DEFAULT_LOCALE;
    }
    const normalized = rawLang.trim().toLowerCase();
    return normalized.startsWith('th') ? 'th' : DEFAULT_LOCALE;
  }

  function detectBrowserLocale() {
    let rawLang = '';
    const api =
      typeof globalThis !== 'undefined' && globalThis.chrome
        ? globalThis.chrome
        : typeof chrome !== 'undefined'
          ? chrome
          : null;

    if (api && api.i18n && typeof api.i18n.getUILanguage === 'function') {
      try {
        const uiLang = api.i18n.getUILanguage();
        if (typeof uiLang === 'string' && uiLang.trim()) {
          rawLang = uiLang;
        }
      } catch (_err) {
        rawLang = '';
      }
    }

    if (!rawLang) {
      const nav =
        typeof globalThis !== 'undefined' && globalThis.navigator
          ? globalThis.navigator
          : typeof navigator !== 'undefined'
            ? navigator
            : null;
      if (nav && typeof nav.language === 'string') {
        rawLang = nav.language;
      }
    }

    return normalizeLocaleTag(rawLang);
  }

  function resolveLocale(langSetting, overrideBrowserLang) {
    if (langSetting === 'en' || langSetting === 'th') {
      return langSetting;
    }
    const browserLang =
      typeof overrideBrowserLang === 'string' ? overrideBrowserLang : detectBrowserLocale();
    return normalizeLocaleTag(browserLang);
  }

  function t(key, langSetting, overrideBrowserLang) {
    if (typeof key !== 'string' || !key) {
      return '';
    }
    const locale = resolveLocale(langSetting, overrideBrowserLang);
    const table = ownProp.call(MESSAGES, locale) ? MESSAGES[locale] : MESSAGES.en;
    if (ownProp.call(table, key)) {
      return table[key];
    }
    if (ownProp.call(MESSAGES.en, key)) {
      return MESSAGES.en[key];
    }
    return '';
  }

  const BdmI18n = Object.freeze({
    SUPPORTED_LOCALES,
    DEFAULT_LOCALE,
    MESSAGES,
    detectBrowserLocale,
    resolveLocale,
    t
  });

  const root =
    typeof globalThis !== 'undefined'
      ? globalThis
      : typeof self !== 'undefined'
        ? self
        : this;

  if (root) {
    root.BdmI18n = BdmI18n;
  }

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = BdmI18n;
  }
})();
