#!/usr/bin/env node
/**
 * Zero-dependency automated test suite for the BiliBili Dark Mode extension.
 * Uses only Node.js built-ins: node:assert/strict, node:fs, node:path, node:vm, node:url, node:zlib.
 *
 * Run: node tests/run_tests.mjs
 */

import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import zlib from 'node:zlib';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

const CONFIG_PATH = path.join(ROOT_DIR, 'shared', 'config.js');
const I18N_PATH = path.join(ROOT_DIR, 'shared', 'i18n.js');
const CONTENT_PATH = path.join(ROOT_DIR, 'content.js');
const POPUP_JS_PATH = path.join(ROOT_DIR, 'popup.js');
const POPUP_HTML_PATH = path.join(ROOT_DIR, 'popup.html');
const DARK_CSS_PATH = path.join(ROOT_DIR, 'dark-mode.css');
const POPUP_CSS_PATH = path.join(ROOT_DIR, 'popup.css');
const MANIFEST_PATH = path.join(ROOT_DIR, 'manifest.json');
const LOCALE_EN_PATH = path.join(ROOT_DIR, '_locales', 'en', 'messages.json');
const LOCALE_TH_PATH = path.join(ROOT_DIR, '_locales', 'th', 'messages.json');
const BUILD_ZIP_PATH = path.join(ROOT_DIR, 'scripts', 'build_store_zip.mjs');
const STORE_DIR = path.join(ROOT_DIR, 'store');
const DIST_DIR = path.join(ROOT_DIR, 'dist');

const CONFIG_SRC = fs.readFileSync(CONFIG_PATH, 'utf8');
const I18N_SRC = fs.readFileSync(I18N_PATH, 'utf8');
const CONTENT_SRC = fs.readFileSync(CONTENT_PATH, 'utf8');
const POPUP_JS_SRC = fs.readFileSync(POPUP_JS_PATH, 'utf8');
const POPUP_HTML_SRC = fs.readFileSync(POPUP_HTML_PATH, 'utf8');
const DARK_CSS_SRC = fs.readFileSync(DARK_CSS_PATH, 'utf8');
const POPUP_CSS_SRC = fs.readFileSync(POPUP_CSS_PATH, 'utf8');

// ============================================================================
// Minimal Test Harness
// ============================================================================

const suites = [];
let currentSuite = null;

function suite(name, fn) {
  const entry = { name, tests: [] };
  suites.push(entry);
  currentSuite = entry;
  fn();
  currentSuite = null;
}

function test(name, fn) {
  if (!currentSuite) {
    throw new Error('test() must be called inside suite()');
  }
  currentSuite.tests.push({ name, fn });
}

async function flushMicrotasks(turns = 12) {
  for (let i = 0; i < turns; i += 1) {
    await Promise.resolve();
  }
}

// ============================================================================
// CSS Parsing & Analysis Helpers
// ============================================================================

function inspectCssCommentsAndBraces(cssText, label) {
  let i = 0;
  const len = cssText.length;
  let inString = null;
  let braceDepth = 0;
  let unclosedCommentAt = -1;
  let strayCloseCommentAt = -1;
  let negativeBraceAt = -1;

  while (i < len) {
    const ch = cssText[i];
    const next = cssText[i + 1];

    if (inString) {
      if (ch === '\\') {
        i += 2;
        continue;
      }
      if (ch === inString) {
        inString = null;
      }
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      const closeIdx = cssText.indexOf('*/', i + 2);
      if (closeIdx === -1) {
        unclosedCommentAt = i;
        break;
      }
      i = closeIdx + 2;
      continue;
    }

    if (ch === '*' && next === '/') {
      strayCloseCommentAt = i;
      i += 2;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      i += 1;
      continue;
    }

    if (ch === '{') {
      braceDepth += 1;
    } else if (ch === '}') {
      braceDepth -= 1;
      if (braceDepth < 0 && negativeBraceAt === -1) {
        negativeBraceAt = i;
      }
    }
    i += 1;
  }

  return {
    label,
    unclosedCommentAt,
    strayCloseCommentAt,
    unclosedString: inString,
    finalBraceDepth: braceDepth,
    negativeBraceAt,
  };
}

function stripCssComments(cssText) {
  let out = '';
  let i = 0;
  const len = cssText.length;
  let inString = null;

  while (i < len) {
    const ch = cssText[i];
    const next = cssText[i + 1];

    if (inString) {
      out += ch;
      if (ch === '\\' && i + 1 < len) {
        out += next;
        i += 2;
        continue;
      }
      if (ch === inString) {
        inString = null;
      }
      i += 1;
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      out += ch;
      i += 1;
      continue;
    }

    if (ch === '/' && next === '*') {
      const end = cssText.indexOf('*/', i + 2);
      if (end === -1) {
        break;
      }
      i = end + 2;
      continue;
    }

    out += ch;
    i += 1;
  }

  return out;
}

function splitTopLevelCommas(selectorList) {
  const parts = [];
  let buf = '';
  let parenDepth = 0;
  let bracketDepth = 0;
  let inString = null;

  for (let i = 0; i < selectorList.length; i += 1) {
    const ch = selectorList[i];
    if (inString) {
      buf += ch;
      if (ch === '\\' && i + 1 < selectorList.length) {
        buf += selectorList[i + 1];
        i += 1;
      } else if (ch === inString) {
        inString = null;
      }
      continue;
    }

    if (ch === '"' || ch === "'") {
      inString = ch;
      buf += ch;
    } else if (ch === '(') {
      parenDepth += 1;
      buf += ch;
    } else if (ch === ')') {
      parenDepth = Math.max(0, parenDepth - 1);
      buf += ch;
    } else if (ch === '[') {
      bracketDepth += 1;
      buf += ch;
    } else if (ch === ']') {
      bracketDepth = Math.max(0, bracketDepth - 1);
      buf += ch;
    } else if (ch === ',' && parenDepth === 0 && bracketDepth === 0) {
      const trimmed = buf.trim();
      if (trimmed) parts.push(trimmed);
      buf = '';
    } else {
      buf += ch;
    }
  }
  const tail = buf.trim();
  if (tail) parts.push(tail);
  return parts;
}

function parseCssStyleRules(cssText, atRuleContext = null) {
  const clean = stripCssComments(cssText);
  const rules = [];
  let i = 0;
  const len = clean.length;

  function findMatchingBrace(openIdx) {
    let depth = 0;
    let inString = null;
    for (let j = openIdx; j < len; j += 1) {
      const ch = clean[j];
      if (inString) {
        if (ch === '\\') {
          j += 1;
        } else if (ch === inString) {
          inString = null;
        }
        continue;
      }
      if (ch === '"' || ch === "'") {
        inString = ch;
      } else if (ch === '{') {
        depth += 1;
      } else if (ch === '}') {
        depth -= 1;
        if (depth === 0) {
          return j;
        }
      }
    }
    return -1;
  }

  while (i < len) {
    while (i < len && /\s/.test(clean[i])) i += 1;
    if (i >= len) break;

    const preludeStart = i;
    let inString = null;
    while (i < len) {
      const ch = clean[i];
      if (inString) {
        if (ch === '\\') {
          i += 2;
          continue;
        }
        if (ch === inString) inString = null;
        i += 1;
        continue;
      }
      if (ch === '"' || ch === "'") {
        inString = ch;
        i += 1;
        continue;
      }
      if (ch === '{' || ch === ';') {
        break;
      }
      i += 1;
    }

    if (i >= len) break;
    const prelude = clean.slice(preludeStart, i).trim();

    if (clean[i] === ';') {
      i += 1;
      continue;
    }

    const closeIdx = findMatchingBrace(i);
    assert.notEqual(closeIdx, -1, `Unclosed CSS block for prelude: ${prelude}`);
    const body = clean.slice(i + 1, closeIdx);
    i = closeIdx + 1;

    if (prelude.startsWith('@media') || prelude.startsWith('@supports') || prelude.startsWith('@layer')) {
      rules.push(...parseCssStyleRules(body, prelude));
    } else if (prelude.startsWith('@')) {
      continue;
    } else if (prelude) {
      rules.push({
        prelude,
        selectors: splitTopLevelCommas(prelude),
        body,
        atRule: atRuleContext,
      });
    }
  }

  return rules;
}

// ============================================================================
// Mock DOM & Chrome Extension API Factory for Isolated VM Simulations
// ============================================================================

function toKebabCase(prop) {
  return String(prop).replace(/[A-Z]/g, (m) => `-${m.toLowerCase()}`);
}

function toCamelCase(attrSuffix) {
  return String(attrSuffix).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase());
}

function matchesCompoundSelector(el, compound) {
  if (!el || !compound) return false;
  let rest = compound.trim();
  if (!rest) return false;
  if (rest === '*') return true;

  const tagMatch = rest.match(/^[a-zA-Z][a-zA-Z0-9_-]*/);
  if (tagMatch) {
    if (el.tagName.toLowerCase() !== tagMatch[0].toLowerCase()) {
      return false;
    }
    rest = rest.slice(tagMatch[0].length);
  }

  while (rest.length > 0) {
    if (rest[0] === '#') {
      const m = rest.match(/^#([a-zA-Z0-9_-]+)/);
      if (!m || el.id !== m[1]) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '.') {
      const m = rest.match(/^\.([a-zA-Z0-9_-]+)/);
      if (!m || !el.classList.contains(m[1])) return false;
      rest = rest.slice(m[0].length);
    } else if (rest[0] === '[') {
      const m = rest.match(/^\[([a-zA-Z0-9_-]+)(?:=(?:"([^"]*)"|'([^']*)'|([^\]]*)))?\]/);
      if (!m) return false;
      const attrName = m[1];
      const expectedVal = m[2] ?? m[3] ?? m[4];
      if (!el.hasAttribute(attrName)) return false;
      if (expectedVal !== undefined && el.getAttribute(attrName) !== expectedVal) {
        return false;
      }
      rest = rest.slice(m[0].length);
    } else {
      return false;
    }
  }

  return true;
}

function matchesSingleSelector(el, selector) {
  const parts = selector.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return false;
  if (!matchesCompoundSelector(el, parts[parts.length - 1])) {
    return false;
  }
  let cursor = el.parentElement;
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    let matched = false;
    while (cursor) {
      if (matchesCompoundSelector(cursor, parts[i])) {
        matched = true;
        cursor = cursor.parentElement;
        break;
      }
      cursor = cursor.parentElement;
    }
    if (!matched) return false;
  }
  return true;
}

function matchesSelectorList(el, selectorList) {
  const selectors = splitTopLevelCommas(selectorList);
  return selectors.some((sel) => matchesSingleSelector(el, sel));
}

function createMockBrowserEnv(options = {}) {
  const {
    initialLocalStorage = {},
    initialSyncStorage = {},
    initialLocalExtStorage = {},
    systemPrefersDark = false,
    withBody = true,
    readyState = withBody ? 'complete' : 'loading',
    syncThrows = null,
    localThrows = null,
    syncLastError = null,
    localLastError = null,
    promiseStorageApi = false,
    delaySyncGet = false,
    deferSet = false,
    omitChromeApi = false,
    omitSyncArea = false,
    omitLocalArea = false,
    uiLanguage = 'en-US',
    navigatorLanguage = uiLanguage,
    omitChromeI18n = false,
    chromeI18nThrows = false,
  } = options;

  const observers = new Set();
  const createdObservers = [];
  const rafQueue = [];
  const pendingTimers = new Set();
  let nextTimerId = 1;

  function isDescendantOf(node, ancestor) {
    let cur = node ? node.parentNode : null;
    while (cur) {
      if (cur === ancestor) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  function notifyObservers(record) {
    for (const obs of observers) {
      for (const targetEntry of obs._targets) {
        const { target, opts } = targetEntry;
        if (record.type === 'attributes' && opts.attributes) {
          const targetMatches =
            target === record.target || (opts.subtree && isDescendantOf(record.target, target));
          if (!targetMatches) continue;
          if (opts.attributeFilter && !opts.attributeFilter.includes(record.attributeName)) {
            continue;
          }
          obs._records.push(record);
        } else if (record.type === 'childList' && opts.childList) {
          const targetMatches =
            target === record.target || (opts.subtree && isDescendantOf(record.target, target));
          if (!targetMatches) continue;
          obs._records.push(record);
        }
      }
    }
  }

  class MockMutationObserver {
    constructor(callback) {
      this._callback = callback;
      this._targets = [];
      this._records = [];
      this._meta = {
        observer: this,
        observedTargets: [],
        disconnectCalls: 0,
        isDisconnected: false,
      };
      createdObservers.push(this._meta);
    }

    observe(target, opts = {}) {
      this._targets.push({ target, opts });
      this._meta.observedTargets.push(target);
      this._meta.isDisconnected = false;
      observers.add(this);
    }

    disconnect() {
      this._targets = [];
      this._records = [];
      this._meta.disconnectCalls += 1;
      this._meta.isDisconnected = true;
      observers.delete(this);
    }

    takeRecords() {
      const copy = this._records.slice();
      this._records.length = 0;
      return copy;
    }
  }

  function flushMutationObservers() {
    let rounds = 0;
    while (rounds < 25) {
      let ran = false;
      for (const obs of Array.from(observers)) {
        if (obs._records.length > 0) {
          const batch = obs.takeRecords();
          ran = true;
          obs._callback(batch, obs);
        }
      }
      if (!ran) break;
      rounds += 1;
    }
  }

  function flushRaf() {
    let safety = 0;
    while (rafQueue.length > 0 && safety < 25) {
      const batch = rafQueue.splice(0, rafQueue.length);
      for (const item of batch) {
        item.cb(Date.now());
      }
      safety += 1;
    }
  }

  class MockEventTarget {
    constructor() {
      this._listeners = new Map();
    }

    addEventListener(type, fn, opts) {
      if (!this._listeners.has(type)) {
        this._listeners.set(type, []);
      }
      const list = this._listeners.get(type);
      if (!list.some((entry) => entry.fn === fn)) {
        list.push({ fn, once: Boolean(opts && opts.once) });
      }
    }

    removeEventListener(type, fn) {
      const list = this._listeners.get(type);
      if (!list) return;
      const idx = list.findIndex((entry) => entry.fn === fn);
      if (idx !== -1) list.splice(idx, 1);
    }

    dispatchEvent(event) {
      const evt = event || {};
      if (!evt.type) {
        throw new Error('Event must have a type');
      }
      if (!('target' in evt)) evt.target = this;
      if (!('currentTarget' in evt)) evt.currentTarget = this;
      if (typeof evt.preventDefault !== 'function') {
        evt.defaultPrevented = false;
        evt.preventDefault = () => {
          evt.defaultPrevented = true;
        };
      }
      if (typeof evt.stopPropagation !== 'function') {
        evt.propagationStopped = false;
        evt.stopPropagation = () => {
          evt.propagationStopped = true;
        };
      }
      const list = this._listeners.get(evt.type);
      if (list) {
        for (const entry of list.slice()) {
          if (entry.once) {
            this.removeEventListener(evt.type, entry.fn);
          }
          entry.fn.call(this, evt);
        }
      }
      if (evt.bubbles && !evt.propagationStopped && this.parentElement) {
        this.parentElement.dispatchEvent(evt);
      }
      return !evt.defaultPrevented;
    }

    _listenerCount(type) {
      return (this._listeners.get(type) || []).length;
    }
  }

  class MockElement extends MockEventTarget {
    constructor(tagName, namespaceURI = null, ownerDocument = null) {
      super();
      this.nodeType = 1;
      this.tagName = namespaceURI ? tagName : tagName.toUpperCase();
      this.namespaceURI = namespaceURI;
      this.ownerDocument = ownerDocument;
      this._attrs = new Map();
      this.childNodes = [];
      this.parentNode = null;
      this.parentElement = null;
      this.textContent = '';
      this.hidden = false;
      this.checked = false;
      this.type = '';
      this.isContentEditable = false;

      const el = this;
      this.classList = {
        add(...tokens) {
          const set = new Set((el.getAttribute('class') || '').split(/\s+/).filter(Boolean));
          let changed = false;
          for (const t of tokens) {
            if (t && !set.has(t)) {
              set.add(t);
              changed = true;
            }
          }
          if (changed) {
            el.setAttribute('class', Array.from(set).join(' '));
          }
        },
        remove(...tokens) {
          const set = new Set((el.getAttribute('class') || '').split(/\s+/).filter(Boolean));
          let changed = false;
          for (const t of tokens) {
            if (set.delete(t)) changed = true;
          }
          if (changed) {
            el.setAttribute('class', Array.from(set).join(' '));
          }
        },
        contains(token) {
          const list = (el.getAttribute('class') || '').split(/\s+/).filter(Boolean);
          return list.includes(token);
        },
      };

      this.dataset = new Proxy(
        {},
        {
          get(_target, prop) {
            if (typeof prop !== 'string') return undefined;
            const attrName = `data-${toKebabCase(prop)}`;
            return el.hasAttribute(attrName) ? el.getAttribute(attrName) : undefined;
          },
          set(_target, prop, value) {
            if (typeof prop !== 'string') return false;
            const attrName = `data-${toKebabCase(prop)}`;
            el.setAttribute(attrName, String(value));
            return true;
          },
          has(_target, prop) {
            if (typeof prop !== 'string') return false;
            return el.hasAttribute(`data-${toKebabCase(prop)}`);
          },
          deleteProperty(_target, prop) {
            if (typeof prop !== 'string') return false;
            el.removeAttribute(`data-${toKebabCase(prop)}`);
            return true;
          },
          ownKeys() {
            const keys = [];
            for (const key of el._attrs.keys()) {
              if (key.startsWith('data-')) {
                keys.push(toCamelCase(key.slice(5)));
              }
            }
            return keys;
          },
        }
      );
    }

    get isConnected() {
      if (!this.ownerDocument) return false;
      let cur = this;
      while (cur) {
        if (cur === this.ownerDocument.documentElement) return true;
        cur = cur.parentNode;
      }
      return false;
    }

    get id() {
      return this._attrs.get('id') || '';
    }

    set id(val) {
      this.setAttribute('id', String(val));
    }

    get className() {
      return this._attrs.get('class') || '';
    }

    set className(val) {
      this.setAttribute('class', String(val));
    }

    get lang() {
      return this._attrs.get('lang') || '';
    }

    set lang(val) {
      this.setAttribute('lang', String(val));
    }

    get children() {
      return this.childNodes;
    }

    get firstChild() {
      return this.childNodes[0] || null;
    }

    getAttribute(name) {
      const key = String(name);
      return this._attrs.has(key) ? this._attrs.get(key) : null;
    }

    hasAttribute(name) {
      return this._attrs.has(String(name));
    }

    setAttribute(name, value) {
      const key = String(name);
      this._attrs.set(key, String(value));
      if (key === 'contenteditable') {
        this.isContentEditable = value === '' || value === 'true' || value === 'plaintext-only';
      }
      notifyObservers({
        type: 'attributes',
        target: this,
        attributeName: key,
      });
    }

    removeAttribute(name) {
      const key = String(name);
      if (this._attrs.delete(key)) {
        if (key === 'contenteditable') {
          this.isContentEditable = false;
        }
        notifyObservers({
          type: 'attributes',
          target: this,
          attributeName: key,
        });
      }
    }

    appendChild(child) {
      if (child.parentNode) {
        child.parentNode.removeChild(child);
      }
      child.parentNode = this;
      child.parentElement = this;
      this.childNodes.push(child);
      notifyObservers({
        type: 'childList',
        target: this,
        addedNodes: [child],
        removedNodes: [],
      });
      return child;
    }

    insertBefore(newNode, refNode) {
      if (newNode.parentNode) {
        newNode.parentNode.removeChild(newNode);
      }
      newNode.parentNode = this;
      newNode.parentElement = this;
      if (!refNode) {
        this.childNodes.push(newNode);
      } else {
        const idx = this.childNodes.indexOf(refNode);
        if (idx === -1) {
          this.childNodes.push(newNode);
        } else {
          this.childNodes.splice(idx, 0, newNode);
        }
      }
      notifyObservers({
        type: 'childList',
        target: this,
        addedNodes: [newNode],
        removedNodes: [],
      });
      return newNode;
    }

    removeChild(child) {
      const idx = this.childNodes.indexOf(child);
      if (idx !== -1) {
        this.childNodes.splice(idx, 1);
        child.parentNode = null;
        child.parentElement = null;
        notifyObservers({
          type: 'childList',
          target: this,
          addedNodes: [],
          removedNodes: [child],
        });
      }
      return child;
    }

    remove() {
      if (this.parentNode) {
        this.parentNode.removeChild(this);
      }
    }

    focus() {
      if (this.ownerDocument) {
        this.ownerDocument.activeElement = this;
      }
    }

    click(eventOverrides = {}) {
      return this.dispatchEvent({
        type: 'click',
        bubbles: true,
        isTrusted: true,
        ...eventOverrides,
      });
    }

    matches(selector) {
      return matchesSelectorList(this, selector);
    }

    closest(selector) {
      let cur = this;
      while (cur) {
        if (matchesSelectorList(cur, selector)) return cur;
        cur = cur.parentElement;
      }
      return null;
    }

    querySelectorAll(selector) {
      const results = [];
      const walk = (node) => {
        for (const child of node.childNodes) {
          if (matchesSelectorList(child, selector)) {
            results.push(child);
          }
          walk(child);
        }
      };
      walk(this);
      return results;
    }

    querySelector(selector) {
      const all = this.querySelectorAll(selector);
      return all[0] || null;
    }
  }

  const doc = new MockEventTarget();
  doc.readyState = readyState;
  doc.title = '';
  doc.documentElement = new MockElement('html', null, doc);
  doc.body = withBody ? new MockElement('body', null, doc) : null;
  if (doc.body) {
    doc.documentElement.appendChild(doc.body);
  }
  doc.activeElement = doc.body || doc.documentElement;
  doc.createElement = (tag) => new MockElement(tag, null, doc);
  doc.createElementNS = (ns, tag) => new MockElement(tag, ns, doc);
  doc.querySelectorAll = (selector) => doc.documentElement.querySelectorAll(selector);
  doc.querySelector = (selector) => doc.documentElement.querySelector(selector);
  doc.getElementById = (id) => {
    const walk = (node) => {
      if (!node) return null;
      if (node.id === id) return node;
      for (const child of node.childNodes) {
        const hit = walk(child);
        if (hit) return hit;
      }
      return null;
    };
    return walk(doc.documentElement);
  };

  // Mock localStorage
  const lsStore = new Map(Object.entries(initialLocalStorage));
  const localStorage = {
    getItem(k) {
      return lsStore.has(String(k)) ? lsStore.get(String(k)) : null;
    },
    setItem(k, v) {
      lsStore.set(String(k), String(v));
    },
    removeItem(k) {
      lsStore.delete(String(k));
    },
    clear() {
      lsStore.clear();
    },
    _dump() {
      return Object.fromEntries(lsStore.entries());
    },
  };

  // Mock matchMedia
  const mqlListeners = new Set();
  const mql = {
    media: '(prefers-color-scheme: dark)',
    matches: Boolean(systemPrefersDark),
    addEventListener(type, fn) {
      if (type === 'change') mqlListeners.add(fn);
    },
    removeEventListener(type, fn) {
      if (type === 'change') mqlListeners.delete(fn);
    },
    addListener(fn) {
      mqlListeners.add(fn);
    },
    _setMatches(nextMatches) {
      this.matches = Boolean(nextMatches);
      for (const fn of Array.from(mqlListeners)) {
        fn({ matches: this.matches, media: this.media });
      }
    },
  };

  // Mock chrome.storage
  const syncData = structuredClone(initialSyncStorage);
  const localData = structuredClone(initialLocalExtStorage);
  const onChangedListeners = [];
  const runtimeState = { lastError: null };
  let syncGetCalls = 0;
  let syncSetCalls = 0;
  let localGetCalls = 0;
  let localSetCalls = 0;
  let deferSetFlag = Boolean(deferSet);
  let deferredSyncGetResolver = null;
  const pendingSetOps = [];
  const writeLog = [];

  function makeStorageArea(areaName, backingStore, areaOpts) {
    return {
      get(key, cb) {
        if (areaName === 'sync') syncGetCalls += 1;
        else localGetCalls += 1;

        const produceResult = () => {
          const out = {};
          if (typeof key === 'string') {
            if (Object.prototype.hasOwnProperty.call(backingStore, key)) {
              out[key] = structuredClone(backingStore[key]);
            }
          } else if (Array.isArray(key)) {
            for (const k of key) {
              if (Object.prototype.hasOwnProperty.call(backingStore, k)) {
                out[k] = structuredClone(backingStore[k]);
              }
            }
          }
          return out;
        };

        if (areaOpts.throwsOnGet) {
          if (promiseStorageApi) {
            return Promise.reject(new Error(areaOpts.throwsOnGet));
          }
          throw new Error(areaOpts.throwsOnGet);
        }

        if (areaName === 'sync' && delaySyncGet) {
          if (promiseStorageApi) {
            return new Promise((resolve) => {
              deferredSyncGetResolver = () => resolve(produceResult());
            });
          }
          deferredSyncGetResolver = () => {
            runtimeState.lastError = areaOpts.lastError ? { message: areaOpts.lastError } : null;
            if (typeof cb === 'function') cb(produceResult());
            runtimeState.lastError = null;
          };
          return undefined;
        }

        if (promiseStorageApi) {
          if (areaOpts.lastError) {
            return Promise.reject(new Error(areaOpts.lastError));
          }
          return Promise.resolve(produceResult());
        }

        queueMicrotask(() => {
          runtimeState.lastError = areaOpts.lastError ? { message: areaOpts.lastError } : null;
          if (typeof cb === 'function') cb(produceResult());
          runtimeState.lastError = null;
        });
        return undefined;
      },

      set(payload, cb) {
        if (areaName === 'sync') syncSetCalls += 1;
        else localSetCalls += 1;

        if (areaOpts.throwsOnSet) {
          if (promiseStorageApi) {
            return Promise.reject(new Error(areaOpts.throwsOnSet));
          }
          throw new Error(areaOpts.throwsOnSet);
        }

        const clonedPayload = structuredClone(payload);
        const applyWrite = () => {
          for (const [k, v] of Object.entries(clonedPayload)) {
            backingStore[k] = structuredClone(v);
          }
          writeLog.push({ areaName, payload: structuredClone(clonedPayload) });
        };

        if (deferSetFlag) {
          if (promiseStorageApi) {
            return new Promise((resolve, reject) => {
              pendingSetOps.push({
                areaName,
                payload: clonedPayload,
                complete: () => {
                  if (areaOpts.lastError) {
                    reject(new Error(areaOpts.lastError));
                  } else {
                    applyWrite();
                    resolve();
                  }
                },
              });
            });
          }
          pendingSetOps.push({
            areaName,
            payload: clonedPayload,
            complete: () => {
              if (areaOpts.lastError) {
                runtimeState.lastError = { message: areaOpts.lastError };
              } else {
                applyWrite();
                runtimeState.lastError = null;
              }
              if (typeof cb === 'function') cb();
              runtimeState.lastError = null;
            },
          });
          return undefined;
        }

        if (promiseStorageApi) {
          if (areaOpts.lastError) {
            return Promise.reject(new Error(areaOpts.lastError));
          }
          applyWrite();
          return Promise.resolve();
        }

        queueMicrotask(() => {
          if (areaOpts.lastError) {
            runtimeState.lastError = { message: areaOpts.lastError };
          } else {
            applyWrite();
            runtimeState.lastError = null;
          }
          if (typeof cb === 'function') cb();
          runtimeState.lastError = null;
        });
        return undefined;
      },
    };
  }

  const syncAreaOpts = {
    throwsOnGet: syncThrows,
    throwsOnSet: syncThrows,
    lastError: syncLastError,
  };
  const localAreaOpts = {
    throwsOnGet: localThrows,
    throwsOnSet: localThrows,
    lastError: localLastError,
  };

  const chromeMock = omitChromeApi
    ? undefined
    : {
        runtime: runtimeState,
        ...(omitChromeI18n
          ? {}
          : {
              i18n: {
                getUILanguage() {
                  if (chromeI18nThrows) {
                    throw new Error('chrome.i18n unavailable');
                  }
                  return uiLanguage;
                },
              },
            }),
        storage: {
          ...(omitSyncArea ? {} : { sync: makeStorageArea('sync', syncData, syncAreaOpts) }),
          ...(omitLocalArea ? {} : { local: makeStorageArea('local', localData, localAreaOpts) }),
          onChanged: {
            addListener(fn) {
              onChangedListeners.push(fn);
            },
            removeListener(fn) {
              const idx = onChangedListeners.indexOf(fn);
              if (idx !== -1) onChangedListeners.splice(idx, 1);
            },
            _emit(changes, areaName = 'sync') {
              for (const fn of onChangedListeners.slice()) {
                fn(changes, areaName);
              }
            },
            _count() {
              return onChangedListeners.length;
            },
          },
        },
      };

  const windowTarget = new MockEventTarget();
  const sandbox = {
    document: doc,
    localStorage,
    navigator: navigatorLanguage === null ? undefined : { language: navigatorLanguage },
    matchMedia: () => mql,
    MutationObserver: MockMutationObserver,
    requestAnimationFrame(cb) {
      const id = nextTimerId++;
      rafQueue.push({ id, cb });
      return id;
    },
    cancelAnimationFrame(id) {
      const idx = rafQueue.findIndex((item) => item.id === id);
      if (idx !== -1) rafQueue.splice(idx, 1);
    },
    setTimeout(fn) {
      const id = nextTimerId++;
      pendingTimers.add({ id, fn });
      return id;
    },
    clearTimeout(id) {
      for (const item of pendingTimers) {
        if (item.id === id) {
          pendingTimers.delete(item);
          break;
        }
      }
    },
    addEventListener: windowTarget.addEventListener.bind(windowTarget),
    removeEventListener: windowTarget.removeEventListener.bind(windowTarget),
    dispatchEvent: windowTarget.dispatchEvent.bind(windowTarget),
    chrome: chromeMock,
    console,
    Date,
    Math,
    JSON,
    Promise,
    Error,
    Object,
    Array,
    Boolean,
    String,
    Number,
  };

  sandbox.window = sandbox;
  sandbox.self = sandbox;
  sandbox.globalThis = sandbox;

  const ctx = vm.createContext(sandbox);

  function runScript(source, filename) {
    const script = new vm.Script(source, { filename });
    return script.runInContext(ctx);
  }

  return {
    ctx,
    sandbox,
    document: doc,
    windowTarget,
    localStorage,
    mql,
    chrome: chromeMock,
    syncData,
    localData,
    syncAreaOpts,
    localAreaOpts,
    createdObservers,
    pendingSetOps,
    writeLog,
    setDeferSet(val) {
      deferSetFlag = Boolean(val);
    },
    stats: () => ({ syncGetCalls, syncSetCalls, localGetCalls, localSetCalls }),
    resolveDeferredSyncGet() {
      assert.ok(deferredSyncGetResolver, 'Expected a pending deferred sync.get call');
      const fn = deferredSyncGetResolver;
      deferredSyncGetResolver = null;
      fn();
    },
    flushMutationObservers,
    flushRaf,
    runScript,
  };
}

function buildPopupDom(doc) {
  const html = doc.documentElement;
  html.setAttribute('lang', 'en');
  html.setAttribute('data-popup-theme', 'dark');
  html.setAttribute('data-theme-preset', 'midnight');

  const brandTitle = doc.createElement('h1');
  brandTitle.className = 'brand-title';
  brandTitle.setAttribute('data-i18n', 'popupTitle');
  brandTitle.textContent = 'BiliBili Dark Mode';
  doc.body.appendChild(brandTitle);

  const statusPill = doc.createElement('span');
  statusPill.id = 'status-pill';
  statusPill.className = 'status-pill';
  statusPill.setAttribute('data-state', 'on');
  statusPill.textContent = 'On';
  doc.body.appendChild(statusPill);

  const modeLabel = doc.createElement('span');
  modeLabel.id = 'mode-label';
  modeLabel.className = 'section-label';
  modeLabel.setAttribute('data-i18n', 'sectionMode');
  modeLabel.textContent = 'Mode';
  doc.body.appendChild(modeLabel);

  const modeGroup = doc.createElement('div');
  modeGroup.id = 'mode-group';
  const modeButtons = {};
  const modeI18n = { on: 'modeOn', auto: 'modeAuto', off: 'modeOff' };
  for (const mode of ['on', 'auto', 'off']) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'seg-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', mode === 'on' ? 'true' : 'false');
    btn.setAttribute('tabindex', mode === 'on' ? '0' : '-1');
    btn.setAttribute('data-mode', mode);
    btn.setAttribute('data-i18n', modeI18n[mode]);
    modeGroup.appendChild(btn);
    modeButtons[mode] = btn;
  }
  doc.body.appendChild(modeGroup);

  const themeSection = doc.createElement('section');
  themeSection.id = 'theme-section';
  themeSection.setAttribute('data-inactive', 'false');

  const themeLabel = doc.createElement('span');
  themeLabel.id = 'theme-label';
  themeLabel.className = 'section-label';
  themeLabel.setAttribute('data-i18n', 'sectionTheme');
  themeLabel.textContent = 'Theme Style';
  themeSection.appendChild(themeLabel);

  const themeHint = doc.createElement('span');
  themeHint.id = 'theme-hint';
  themeHint.hidden = true;
  themeSection.appendChild(themeHint);

  const themeGroup = doc.createElement('div');
  themeGroup.id = 'theme-group';
  const themeButtons = {};
  const themeI18n = {
    midnight: ['themeMidnightName', 'themeMidnightDesc'],
    dim: ['themeDimName', 'themeDimDesc'],
    oled: ['themeOledName', 'themeOledDesc'],
  };
  for (const theme of ['midnight', 'dim', 'oled']) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'theme-card';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', theme === 'midnight' ? 'true' : 'false');
    btn.setAttribute('tabindex', theme === 'midnight' ? '0' : '-1');
    btn.setAttribute('data-theme', theme);
    const nameEl = doc.createElement('span');
    nameEl.className = 'theme-name';
    nameEl.setAttribute('data-i18n', themeI18n[theme][0]);
    const descEl = doc.createElement('span');
    descEl.className = 'theme-desc';
    descEl.setAttribute('data-i18n', themeI18n[theme][1]);
    btn.appendChild(nameEl);
    btn.appendChild(descEl);
    themeGroup.appendChild(btn);
    themeButtons[theme] = btn;
  }
  themeSection.appendChild(themeGroup);
  doc.body.appendChild(themeSection);

  const comfortLabel = doc.createElement('span');
  comfortLabel.id = 'comfort-label';
  comfortLabel.className = 'section-label';
  comfortLabel.setAttribute('data-i18n', 'sectionComfort');
  doc.body.appendChild(comfortLabel);

  const dimMediaInput = doc.createElement('input');
  dimMediaInput.id = 'toggle-dim-media';
  dimMediaInput.type = 'checkbox';
  dimMediaInput.checked = false;
  doc.body.appendChild(dimMediaInput);

  const quickToggleInput = doc.createElement('input');
  quickToggleInput.id = 'toggle-quick-toggle';
  quickToggleInput.type = 'checkbox';
  quickToggleInput.checked = true;
  doc.body.appendChild(quickToggleInput);

  const langLabel = doc.createElement('span');
  langLabel.id = 'lang-label';
  langLabel.className = 'lang-label';
  langLabel.setAttribute('data-i18n', 'sectionLanguage');
  langLabel.textContent = 'Language';
  doc.body.appendChild(langLabel);

  const langGroup = doc.createElement('div');
  langGroup.id = 'lang-group';
  const langButtons = {};
  const langI18n = { auto: 'langAuto', en: 'langEn', th: 'langTh' };
  for (const lang of ['auto', 'en', 'th']) {
    const btn = doc.createElement('button');
    btn.type = 'button';
    btn.className = 'lang-btn';
    btn.setAttribute('role', 'radio');
    btn.setAttribute('aria-checked', lang === 'auto' ? 'true' : 'false');
    btn.setAttribute('tabindex', lang === 'auto' ? '0' : '-1');
    btn.setAttribute('data-lang', lang);
    btn.setAttribute('data-i18n', langI18n[lang]);
    langGroup.appendChild(btn);
    langButtons[lang] = btn;
  }
  doc.body.appendChild(langGroup);

  const shortcutLabel = doc.createElement('span');
  shortcutLabel.className = 'shortcut-label';
  shortcutLabel.setAttribute('data-i18n', 'shortcutLabel');
  doc.body.appendChild(shortcutLabel);

  const resetBtn = doc.createElement('button');
  resetBtn.id = 'btn-reset';
  resetBtn.type = 'button';
  resetBtn.setAttribute('data-i18n', 'btnReset');
  doc.body.appendChild(resetBtn);

  const toast = doc.createElement('span');
  toast.id = 'toast';
  toast.className = 'toast';
  doc.body.appendChild(toast);

  return {
    html,
    brandTitle,
    statusPill,
    modeLabel,
    modeGroup,
    modeButtons,
    themeSection,
    themeLabel,
    themeHint,
    themeGroup,
    themeButtons,
    comfortLabel,
    dimMediaInput,
    quickToggleInput,
    langLabel,
    langGroup,
    langButtons,
    shortcutLabel,
    resetBtn,
    toast,
  };
}

// ============================================================================
// SUITE 1: Manifest & Packaging Integrity
// ============================================================================

suite('1. Manifest, Locales & Packaging Integrity', () => {
  let manifest;

  test('manifest.json is valid JSON with Manifest V3 required i18n fields', () => {
    const raw = fs.readFileSync(MANIFEST_PATH, 'utf8');
    manifest = JSON.parse(raw);
    assert.equal(typeof manifest, 'object');
    assert.notEqual(manifest, null);
    assert.equal(manifest.manifest_version, 3);
    assert.equal(manifest.default_locale, 'en');
    assert.equal(manifest.name, '__MSG_extName__');
    assert.equal(manifest.short_name, '__MSG_extShortName__');
    assert.equal(manifest.description, '__MSG_extDescription__');
    assert.ok(manifest.action, 'manifest.action must be defined');
    assert.equal(manifest.action.default_title, '__MSG_extName__');
    assert.equal(typeof manifest.version, 'string');
    assert.match(manifest.version, /^\d+\.\d+\.\d+/, 'version must be semver-like');
  });

  test('least-privilege permissions: only ["storage"] and no broad host permissions', () => {
    assert.deepEqual(manifest.permissions, ['storage']);
    assert.equal(manifest.host_permissions, undefined, 'host_permissions should not be requested');
    assert.equal(manifest.optional_permissions, undefined);
    assert.equal(manifest.optional_host_permissions, undefined);
  });

  test('strict extension_pages Content Security Policy', () => {
    assert.ok(manifest.content_security_policy, 'content_security_policy must be defined');
    assert.equal(
      manifest.content_security_policy.extension_pages,
      "script-src 'self'; object-src 'none'"
    );
  });

  test('[LOW-2] content_scripts matches strictly https://*.bilibili.tv/* with run_at document_start and i18n script order', () => {
    assert.ok(Array.isArray(manifest.content_scripts), 'content_scripts must be an array');
    assert.equal(manifest.content_scripts.length, 1);
    const cs = manifest.content_scripts[0];
    assert.deepEqual(cs.matches, ['https://*.bilibili.tv/*']);
    assert.equal(cs.run_at, 'document_start');
    assert.equal(cs.all_frames, false);
    assert.deepEqual(cs.js, ['shared/config.js', 'shared/i18n.js', 'content.js']);
    assert.deepEqual(cs.css, ['dark-mode.css']);
  });

  test('every referenced JS, CSS, HTML, locale, and icon file exists on disk and is non-empty', () => {
    const refs = new Set([
      '_locales/en/messages.json',
      '_locales/th/messages.json',
    ]);

    if (manifest.icons) {
      for (const rel of Object.values(manifest.icons)) refs.add(rel);
    }
    if (manifest.action) {
      if (manifest.action.default_popup) refs.add(manifest.action.default_popup);
      if (manifest.action.default_icon) {
        if (typeof manifest.action.default_icon === 'string') {
          refs.add(manifest.action.default_icon);
        } else {
          for (const rel of Object.values(manifest.action.default_icon)) refs.add(rel);
        }
      }
    }
    for (const cs of manifest.content_scripts || []) {
      for (const rel of cs.js || []) refs.add(rel);
      for (const rel of cs.css || []) refs.add(rel);
    }

    for (const m of POPUP_HTML_SRC.matchAll(/<link[^>]+href=["']([^"']+)["']/gi)) {
      refs.add(m[1]);
    }
    for (const m of POPUP_HTML_SRC.matchAll(/<script[^>]+src=["']([^"']+)["']/gi)) {
      refs.add(m[1]);
    }

    assert.ok(refs.size >= 11, `Expected at least 11 referenced files, found ${refs.size}`);

    for (const relPath of refs) {
      const fullPath = path.join(ROOT_DIR, relPath);
      assert.ok(fs.existsSync(fullPath), `Referenced file missing on disk: ${relPath}`);
      const stat = fs.statSync(fullPath);
      assert.ok(stat.isFile() && stat.size > 0, `Referenced file is empty or not a file: ${relPath}`);
    }
  });

  test('all 4 PNG icons (16, 32, 48, 128) have valid PNG signature and matching IHDR dimensions', () => {
    const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const expectedSizes = [16, 32, 48, 128];

    for (const size of expectedSizes) {
      const iconRel = manifest.icons[String(size)];
      assert.ok(iconRel, `manifest.icons missing size ${size}`);
      assert.equal(
        manifest.action.default_icon[String(size)],
        iconRel,
        `action.default_icon[${size}] should match manifest.icons[${size}]`
      );

      const buf = fs.readFileSync(path.join(ROOT_DIR, iconRel));
      assert.ok(buf.length >= 33, `${iconRel} too small to be a valid PNG`);
      assert.deepEqual(buf.subarray(0, 8), PNG_MAGIC, `${iconRel} invalid PNG signature`);

      const ihdrLen = buf.readUInt32BE(8);
      const ihdrType = buf.subarray(12, 16).toString('ascii');
      assert.equal(ihdrLen, 13, `${iconRel} IHDR length must be 13`);
      assert.equal(ihdrType, 'IHDR', `${iconRel} first chunk must be IHDR`);

      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      assert.equal(width, size, `${iconRel} width mismatch: got ${width}, expected ${size}`);
      assert.equal(height, size, `${iconRel} height mismatch: got ${height}, expected ${size}`);

      const iendType = buf.subarray(buf.length - 8, buf.length - 4).toString('ascii');
      assert.equal(iendType, 'IEND', `${iconRel} missing trailing IEND chunk`);
    }
  });

  test('_locales/en and _locales/th messages.json are valid JSON with identical 39 keys, non-empty values, and extDescription <= 132 chars', () => {
    const enMessages = JSON.parse(fs.readFileSync(LOCALE_EN_PATH, 'utf8'));
    const thMessages = JSON.parse(fs.readFileSync(LOCALE_TH_PATH, 'utf8'));

    assert.equal(typeof enMessages, 'object');
    assert.notEqual(enMessages, null);
    assert.equal(Array.isArray(enMessages), false);
    assert.equal(typeof thMessages, 'object');
    assert.notEqual(thMessages, null);
    assert.equal(Array.isArray(thMessages), false);

    const enKeys = Object.keys(enMessages).sort();
    const thKeys = Object.keys(thMessages).sort();
    assert.equal(enKeys.length, 39, `Expected 39 keys in _locales/en/messages.json, got ${enKeys.length}`);
    assert.equal(thKeys.length, 39, `Expected 39 keys in _locales/th/messages.json, got ${thKeys.length}`);
    assert.deepEqual(enKeys, thKeys, '_locales/en and _locales/th must have identical key sets');

    for (const [localeLabel, catalog] of [
      ['en', enMessages],
      ['th', thMessages],
    ]) {
      for (const key of enKeys) {
        const entry = catalog[key];
        assert.ok(entry && typeof entry === 'object', `${localeLabel}.${key} must be an object`);
        assert.equal(typeof entry.message, 'string', `${localeLabel}.${key}.message must be a string`);
        assert.ok(entry.message.trim().length > 0, `${localeLabel}.${key}.message must be non-empty`);
      }
      assert.ok(
        catalog.extDescription.message.length <= 132,
        `${localeLabel}.extDescription exceeds Chrome Web Store 132-char limit (${catalog.extDescription.message.length})`
      );
    }
  });

  test('all __MSG_<key>__ tokens referenced in manifest.json exist in both _locales/en and _locales/th', () => {
    const enMessages = JSON.parse(fs.readFileSync(LOCALE_EN_PATH, 'utf8'));
    const thMessages = JSON.parse(fs.readFileSync(LOCALE_TH_PATH, 'utf8'));
    const referencedKeys = new Set();

    function walkManifestStrings(node) {
      if (typeof node === 'string') {
        for (const match of node.matchAll(/__MSG_([A-Za-z0-9_@]+)__/g)) {
          referencedKeys.add(match[1]);
        }
      } else if (Array.isArray(node)) {
        for (const item of node) walkManifestStrings(item);
      } else if (node && typeof node === 'object') {
        for (const val of Object.values(node)) walkManifestStrings(val);
      }
    }

    walkManifestStrings(manifest);
    assert.ok(referencedKeys.size >= 3, `Expected at least 3 __MSG_*__ keys in manifest.json, found ${referencedKeys.size}`);
    for (const expectedKey of ['extName', 'extShortName', 'extDescription']) {
      assert.ok(referencedKeys.has(expectedKey), `manifest.json must reference __MSG_${expectedKey}__`);
    }

    for (const key of referencedKeys) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(enMessages, key) &&
          typeof enMessages[key].message === 'string' &&
          enMessages[key].message.trim().length > 0,
        `manifest.json token __MSG_${key}__ missing or empty in _locales/en/messages.json`
      );
      assert.ok(
        Object.prototype.hasOwnProperty.call(thMessages, key) &&
          typeof thMessages[key].message === 'string' &&
          thMessages[key].message.trim().length > 0,
        `manifest.json token __MSG_${key}__ missing or empty in _locales/th/messages.json`
      );
    }
  });
});

// ============================================================================
// SUITE 2: Static Security & CSP Audit
// ============================================================================

suite('2. Static Security & CSP Audit', () => {
  const runtimeJsFiles = [
    { rel: 'shared/config.js', src: CONFIG_SRC },
    { rel: 'shared/i18n.js', src: I18N_SRC },
    { rel: 'content.js', src: CONTENT_SRC },
    { rel: 'popup.js', src: POPUP_JS_SRC },
  ];

  const allRepoJsFiles = [
    ...runtimeJsFiles,
    {
      rel: 'scripts/generate_icons.mjs',
      src: fs.readFileSync(path.join(ROOT_DIR, 'scripts', 'generate_icons.mjs'), 'utf8'),
    },
    {
      rel: 'scripts/build_store_zip.mjs',
      src: fs.readFileSync(BUILD_ZIP_PATH, 'utf8'),
    },
  ];

  test('all .js/.mjs files (including shared/i18n.js and scripts/build_store_zip.mjs) contain zero dangerous DOM/eval/XSS sinks or remote script fetches', () => {
    const forbiddenPatterns = [
      { name: 'innerHTML', re: /\binnerHTML\b/ },
      { name: 'outerHTML', re: /\bouterHTML\b/ },
      { name: 'insertAdjacentHTML', re: /\binsertAdjacentHTML\b/ },
      { name: 'document.write', re: /\bdocument\.write\b/ },
      { name: 'eval(', re: /\beval\s*\(/ },
      { name: 'new Function', re: /\bnew\s+Function\b/ },
      { name: 'javascript:', re: /javascript:/i },
      { name: 'fetch(', re: /\bfetch\s*\(/ },
      { name: 'XMLHttpRequest', re: /\bXMLHttpRequest\b/ },
      { name: 'importScripts', re: /\bimportScripts\b/ },
    ];

    for (const file of allRepoJsFiles) {
      for (const rule of forbiddenPatterns) {
        assert.equal(
          rule.re.test(file.src),
          false,
          `${file.rel} contains forbidden pattern: ${rule.name}`
        );
      }

      const urls = file.src.match(/https?:\/\/[^\s'"`)]+/gi) || [];
      const allowedNamespaces = new Set([
        'http://www.w3.org/2000/svg',
        'http://www.w3.org/1999/xlink',
      ]);
      for (const u of urls) {
        assert.ok(allowedNamespaces.has(u), `${file.rel} contains unexpected remote URL: ${u}`);
      }
    }
  });

  test('classic extension scripts (shared/config.js, shared/i18n.js, content.js, popup.js) have zero ESM import/export and compile cleanly as classic scripts', () => {
    const esmRe = /(?:^|[\r\n;])\s*(?:import\s+(?:[\w*{}\s,'"]+\s+from\s+)?['"]|export\s+(?:default|const|let|var|function|class|\{|\*))/m;

    for (const file of runtimeJsFiles) {
      assert.equal(
        esmRe.test(file.src),
        false,
        `${file.rel} must not use ESM import/export syntax`
      );
      assert.doesNotThrow(
        () => new vm.Script(file.src, { filename: file.rel }),
        `${file.rel} failed classic script compilation`
      );
    }
  });

  test('popup.html loads strictly [shared/config.js, shared/i18n.js, popup.js], has zero inline scripts/handlers/external URLs, and validates all #lang-group and data-i18n hooks', () => {
    const openScriptCount = (POPUP_HTML_SRC.match(/<script\b/gi) || []).length;
    const scriptTags = [...POPUP_HTML_SRC.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)];
    assert.equal(scriptTags.length, openScriptCount, 'All <script> tags must be properly closed');
    const scriptSrcs = [];
    for (const [, attrs, body] of scriptTags) {
      assert.equal(body.trim(), '', 'popup.html must not contain inline <script> code');
      const srcMatch = attrs.match(/\bsrc=["']([^"']+)["']/i);
      assert.ok(srcMatch, 'Every <script> tag in popup.html must specify a local src');
      assert.equal(
        /^(?:https?:|\/\/|data:|javascript:)/i.test(srcMatch[1]),
        false,
        `Script src must be a local relative path, got: ${srcMatch[1]}`
      );
      scriptSrcs.push(srcMatch[1]);
    }
    assert.deepEqual(
      scriptSrcs,
      ['shared/config.js', 'shared/i18n.js', 'popup.js'],
      'popup.html scripts must be strictly ["shared/config.js", "shared/i18n.js", "popup.js"]'
    );

    for (const id of [
      'status-pill',
      'mode-group',
      'theme-section',
      'theme-hint',
      'theme-group',
      'toggle-dim-media',
      'toggle-quick-toggle',
      'lang-label',
      'lang-group',
      'btn-reset',
      'toast',
    ]) {
      assert.ok(
        new RegExp(`\\bid=["']${id}["']`).test(POPUP_HTML_SRC),
        `popup.html missing expected element id="${id}"`
      );
    }
    for (const mode of ['on', 'auto', 'off']) {
      assert.ok(POPUP_HTML_SRC.includes(`data-mode="${mode}"`));
    }
    for (const theme of ['midnight', 'dim', 'oled']) {
      assert.ok(POPUP_HTML_SRC.includes(`data-theme="${theme}"`));
    }
    for (const lang of ['auto', 'en', 'th']) {
      assert.ok(POPUP_HTML_SRC.includes(`data-lang="${lang}"`));
    }

    // Verify every data-i18n key in popup.html exists in BdmI18n.MESSAGES.en
    const i18nEnv = createMockBrowserEnv();
    i18nEnv.runScript(I18N_SRC, 'shared/i18n.js');
    const enTable = i18nEnv.sandbox.BdmI18n.MESSAGES.en;
    const dataI18nKeys = [...POPUP_HTML_SRC.matchAll(/\bdata-i18n=["']([^"']+)["']/g)].map((m) => m[1]);
    assert.ok(dataI18nKeys.length >= 20, `Expected at least 20 data-i18n hooks in popup.html, found ${dataI18nKeys.length}`);
    for (const key of dataI18nKeys) {
      assert.ok(
        Object.prototype.hasOwnProperty.call(enTable, key),
        `popup.html data-i18n="${key}" does not exist in BdmI18n.MESSAGES.en`
      );
    }

    assert.equal(
      /<[^>]+\s+on[a-z]+\s*=/i.test(POPUP_HTML_SRC),
      false,
      'popup.html must not contain inline on*= event attributes'
    );
    assert.equal(
      /\b(?:href|src)\s*=\s*["']\s*(?:https?:|\/\/)/i.test(POPUP_HTML_SRC),
      false,
      'popup.html must not reference external http(s):// or protocol-relative URLs'
    );
    assert.equal(/<style\b/i.test(POPUP_HTML_SRC), false, 'popup.html must not have inline <style>');
    assert.equal(
      /fonts\.googleapis\.com|fonts\.gstatic\.com|cdn\./i.test(POPUP_HTML_SRC),
      false,
      'popup.html must not load remote fonts or CDN resources'
    );
  });

  test('dark-mode.css and popup.css load zero external URLs or @import rules', () => {
    for (const [name, css] of [
      ['dark-mode.css', DARK_CSS_SRC],
      ['popup.css', POPUP_CSS_SRC],
    ]) {
      const clean = stripCssComments(css);
      assert.equal(/@import\b/i.test(clean), false, `${name} must not use @import`);
      assert.equal(
        /url\(\s*["']?\s*(?:https?:|\/\/)/i.test(clean),
        false,
        `${name} must not load remote url() assets`
      );
    }
  });
});

// ============================================================================
// SUITE 3: Unit Tests for shared/config.js & shared/i18n.js
// ============================================================================

suite('3. Unit Tests for shared/config.js & shared/i18n.js', () => {
  function loadConfigInVm(envOptions = {}) {
    const env = createMockBrowserEnv(envOptions);
    env.runScript(CONFIG_SRC, 'shared/config.js');
    return { env, config: env.sandbox.BdmConfig };
  }

  function loadI18nInVm(envOptions = {}) {
    const env = createMockBrowserEnv(envOptions);
    env.runScript(I18N_SRC, 'shared/i18n.js');
    return { env, i18n: env.sandbox.BdmI18n };
  }

  test('exports all expected constants and functions, with frozen 5-key schema objects including LANGS', () => {
    const { config } = loadConfigInVm();
    assert.ok(config, 'globalThis.BdmConfig must be defined');
    assert.equal(Object.isFrozen(config), true, 'BdmConfig export should be frozen');
    assert.equal(config.STORAGE_KEY, 'bdmSettings');
    assert.equal(config.CACHE_KEY, 'bdm_cached_state_v1');

    assert.deepEqual([...config.MODES], ['on', 'auto', 'off']);
    assert.equal(Object.isFrozen(config.MODES), true);

    assert.deepEqual([...config.THEMES], ['midnight', 'dim', 'oled']);
    assert.equal(Object.isFrozen(config.THEMES), true);

    assert.deepEqual([...config.LANGS], ['auto', 'en', 'th']);
    assert.equal(Object.isFrozen(config.LANGS), true);

    assert.deepEqual(
      { ...config.DEFAULTS },
      { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: true, lang: 'auto' }
    );
    assert.equal(Object.isFrozen(config.DEFAULTS), true);

    for (const fnName of [
      'sanitizeSettings',
      'resolveIsActive',
      'areSettingsEqual',
      'loadSettings',
      'saveSettings',
    ]) {
      assert.equal(typeof config[fnName], 'function', `${fnName} must be a function`);
    }

    const cjsSandbox = { module: { exports: {} } };
    cjsSandbox.globalThis = cjsSandbox;
    const cjsCtx = vm.createContext(cjsSandbox);
    new vm.Script(CONFIG_SRC, { filename: 'shared/config.js' }).runInContext(cjsCtx);
    assert.equal(cjsSandbox.module.exports.STORAGE_KEY, 'bdmSettings');
    assert.equal(cjsSandbox.module.exports.DEFAULTS.lang, 'auto');
  });

  test('sanitizeSettings returns ONLY the 5 clean keys, rejects invalid/XSS/extra inputs, and preserves legacy 4-key backward compatibility', () => {
    const { config } = loadConfigInVm();
    const expectedDefaults = {
      mode: 'on',
      theme: 'midnight',
      dimMedia: false,
      showQuickToggle: true,
      lang: 'auto',
    };

    for (const badInput of [
      null,
      undefined,
      [],
      ['on', 'oled'],
      'on',
      42,
      NaN,
      true,
      false,
      {},
      { mode: 'invalid', theme: 'neon', dimMedia: 'true', showQuickToggle: 0, lang: 'fr' },
      {
        mode: '<script>alert(1)</script>',
        theme: 'midnight" onload="alert(1)',
        dimMedia: 1,
        showQuickToggle: 'false',
        lang: '<img src=x onerror=alert(1)>',
      },
      { lang: 'TH' },
      { lang: 'en-US' },
      { lang: ['th'] },
      { lang: 123 },
    ]) {
      const sanitized = config.sanitizeSettings(badInput);
      assert.deepEqual({ ...sanitized }, expectedDefaults);
      assert.notEqual(sanitized, config.DEFAULTS);
    }

    // Legacy 4-key object (missing lang) cleanly defaults lang to 'auto'
    const legacy = config.sanitizeSettings({
      mode: 'auto',
      theme: 'dim',
      dimMedia: true,
      showQuickToggle: false,
    });
    assert.deepEqual(
      { ...legacy },
      { mode: 'auto', theme: 'dim', dimMedia: true, showQuickToggle: false, lang: 'auto' }
    );

    const valid = config.sanitizeSettings({
      mode: 'auto',
      theme: 'oled',
      dimMedia: true,
      showQuickToggle: false,
      lang: 'th',
      updatedAt: 999999,
      injectedKey: 'evil',
    });
    assert.deepEqual(
      { ...valid },
      { mode: 'auto', theme: 'oled', dimMedia: true, showQuickToggle: false, lang: 'th' }
    );
    assert.deepEqual(
      Object.keys(valid).sort(),
      ['dimMedia', 'lang', 'mode', 'showQuickToggle', 'theme'],
      'sanitizeSettings must return ONLY the 5 clean keys (no updatedAt or extra keys)'
    );
  });

  test('sanitizeSettings handles Object.create(null) and ignores prototype-inherited properties (including lang)', () => {
    const { config } = loadConfigInVm();

    const nullProto = Object.create(null);
    nullProto.mode = 'auto';
    nullProto.theme = 'dim';
    nullProto.dimMedia = true;
    nullProto.showQuickToggle = false;
    nullProto.lang = 'th';
    assert.deepEqual(
      { ...config.sanitizeSettings(nullProto) },
      { mode: 'auto', theme: 'dim', dimMedia: true, showQuickToggle: false, lang: 'th' }
    );

    const inheritedProto = {
      mode: 'off',
      theme: 'oled',
      dimMedia: true,
      showQuickToggle: false,
      lang: 'th',
    };
    const childObj = Object.create(inheritedProto);
    assert.deepEqual(
      { ...config.sanitizeSettings(childObj) },
      { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: true, lang: 'auto' }
    );
  });

  test('sanitizeSettings resists prototype-polluted JSON (including polluted lang) without polluting Object.prototype', () => {
    const { env, config } = loadConfigInVm();

    const hostPayload = JSON.parse(
      '{"__proto__":{"polluted":true,"lang":"th"},"mode":"oled","theme":"oled"}'
    );
    const resHost = config.sanitizeSettings(hostPayload);

    assert.equal(({}).polluted, undefined, 'Host Object.prototype must NOT be polluted');
    assert.equal(({}).lang, undefined, 'Host Object.prototype.lang must NOT be polluted');
    assert.equal(vm.runInContext('({}).polluted', env.ctx), undefined, 'VM Object.prototype must NOT be polluted');
    assert.deepEqual(
      { ...resHost },
      { mode: 'on', theme: 'oled', dimMedia: false, showQuickToggle: true, lang: 'auto' }
    );
    assert.deepEqual(
      Object.keys(resHost).sort(),
      ['dimMedia', 'lang', 'mode', 'showQuickToggle', 'theme']
    );

    const resVm = vm.runInContext(
      'BdmConfig.sanitizeSettings(JSON.parse(\'{"__proto__":{"polluted":true,"lang":"th"},"mode":"oled","theme":"oled"}\'))',
      env.ctx
    );
    assert.equal(vm.runInContext('({}).polluted', env.ctx), undefined);
    assert.equal(({}).polluted, undefined);
    assert.equal(resVm.mode, 'on');
    assert.equal(resVm.theme, 'oled');
    assert.equal(resVm.lang, 'auto');
  });

  test('resolveIsActive covers all 6 combinations of mode (on/auto/off) x systemPrefersDark (true/false)', () => {
    const { config } = loadConfigInVm();
    assert.equal(config.resolveIsActive({ mode: 'on' }, true), true);
    assert.equal(config.resolveIsActive({ mode: 'on' }, false), true);
    assert.equal(config.resolveIsActive({ mode: 'auto' }, true), true);
    assert.equal(config.resolveIsActive({ mode: 'auto' }, false), false);
    assert.equal(config.resolveIsActive({ mode: 'off' }, true), false);
    assert.equal(config.resolveIsActive({ mode: 'off' }, false), false);
    assert.equal(config.resolveIsActive(null, false), true);
  });

  test('areSettingsEqual compares all 5 sanitized settings accurately (including lang)', () => {
    const { config } = loadConfigInVm();
    assert.equal(config.areSettingsEqual(config.DEFAULTS, null), true);
    assert.equal(
      config.areSettingsEqual(
        { mode: 'auto', theme: 'dim', dimMedia: true, showQuickToggle: false, updatedAt: 123 },
        { showQuickToggle: false, dimMedia: true, theme: 'dim', mode: 'auto', lang: 'auto', updatedAt: 999 }
      ),
      true
    );
    assert.equal(
      config.areSettingsEqual(
        { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: true, lang: 'th' },
        { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: true, lang: 'th' }
      ),
      true
    );
    assert.equal(config.areSettingsEqual(config.DEFAULTS, { ...config.DEFAULTS, mode: 'off' }), false);
    assert.equal(config.areSettingsEqual(config.DEFAULTS, { ...config.DEFAULTS, theme: 'oled' }), false);
    assert.equal(config.areSettingsEqual(config.DEFAULTS, { ...config.DEFAULTS, dimMedia: true }), false);
    assert.equal(config.areSettingsEqual(config.DEFAULTS, { ...config.DEFAULTS, showQuickToggle: false }), false);
    assert.equal(config.areSettingsEqual(config.DEFAULTS, { ...config.DEFAULTS, lang: 'en' }), false);
    assert.equal(config.areSettingsEqual(config.DEFAULTS, { ...config.DEFAULTS, lang: 'th' }), false);
  });

  test('[HIGH-1] saveSettings writes monotonic updatedAt, mirrors to both sync and local, and returns clean 5-key settings', async () => {
    // Callback API
    const cb = loadConfigInVm({ promiseStorageApi: false });
    const saved1 = await cb.config.saveSettings({
      mode: 'off',
      theme: 'oled',
      dimMedia: true,
      showQuickToggle: false,
      lang: 'th',
      bogus: 'ignored',
    });
    assert.deepEqual(
      { ...saved1 },
      { mode: 'off', theme: 'oled', dimMedia: true, showQuickToggle: false, lang: 'th' }
    );
    assert.deepEqual(
      Object.keys(saved1).sort(),
      ['dimMedia', 'lang', 'mode', 'showQuickToggle', 'theme']
    );
    assert.equal(cb.env.stats().syncSetCalls, 1, 'Must write to sync');
    assert.equal(cb.env.stats().localSetCalls, 1, 'Must mirror write to local when sync succeeds');

    const ts1 = cb.env.syncData.bdmSettings.updatedAt;
    assert.equal(typeof ts1, 'number');
    assert.ok(Number.isFinite(ts1) && ts1 > 0, 'updatedAt must be a positive finite timestamp');
    assert.equal(cb.env.localData.bdmSettings.updatedAt, ts1, 'sync and local mirror must share identical updatedAt');
    assert.equal(cb.env.localData.bdmSettings.theme, 'oled');
    assert.equal(cb.env.syncData.bdmSettings.lang, 'th');
    assert.equal(cb.env.localData.bdmSettings.lang, 'th');

    // Immediate second save must have strictly higher monotonic updatedAt even within same ms
    await cb.config.saveSettings({
      mode: 'on',
      theme: 'dim',
      dimMedia: false,
      showQuickToggle: true,
      lang: 'en',
    });
    const ts2 = cb.env.syncData.bdmSettings.updatedAt;
    assert.ok(ts2 > ts1, `Expected monotonic updatedAt: ${ts2} > ${ts1}`);
    assert.equal(cb.env.localData.bdmSettings.updatedAt, ts2);
    assert.equal(cb.env.syncData.bdmSettings.lang, 'en');
    assert.equal(cb.env.localData.bdmSettings.lang, 'en');

    // Promise API
    const pr = loadConfigInVm({ promiseStorageApi: true });
    await pr.config.saveSettings({
      mode: 'auto',
      theme: 'dim',
      dimMedia: false,
      showQuickToggle: false,
      lang: 'th',
    });
    assert.equal(pr.env.stats().syncSetCalls, 1);
    assert.equal(pr.env.stats().localSetCalls, 1);
    assert.equal(pr.env.syncData.bdmSettings.theme, 'dim');
    assert.equal(pr.env.localData.bdmSettings.theme, 'dim');
    assert.equal(pr.env.syncData.bdmSettings.lang, 'th');
    assert.equal(pr.env.localData.bdmSettings.lang, 'th');
    assert.equal(pr.env.syncData.bdmSettings.updatedAt, pr.env.localData.bdmSettings.updatedAt);
  });

  test('[HIGH-1] loadSettings resolves split-brain by choosing strictly higher updatedAt and handles legacy 4-key stored objects', async () => {
    // Split-brain: newer local record beats stale sync record
    const splitNewerLocal = loadConfigInVm({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'en',
          updatedAt: 1000,
        },
      },
      initialLocalExtStorage: {
        bdmSettings: {
          mode: 'off',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: false,
          lang: 'th',
          updatedAt: 2000,
        },
      },
    });
    const winner1 = await splitNewerLocal.config.loadSettings();
    assert.equal(splitNewerLocal.env.stats().syncGetCalls, 1);
    assert.equal(splitNewerLocal.env.stats().localGetCalls, 1);
    assert.deepEqual(
      { ...winner1 },
      { mode: 'off', theme: 'oled', dimMedia: true, showQuickToggle: false, lang: 'th' }
    );
    assert.deepEqual(
      Object.keys(winner1).sort(),
      ['dimMedia', 'lang', 'mode', 'showQuickToggle', 'theme']
    );

    // Newer sync record beats stale local record (legacy 4-key record defaults lang to 'auto')
    const splitNewerSync = loadConfigInVm({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'auto',
          theme: 'dim',
          dimMedia: true,
          showQuickToggle: true,
          updatedAt: 5000,
        },
      },
      initialLocalExtStorage: {
        bdmSettings: {
          mode: 'off',
          theme: 'oled',
          dimMedia: false,
          showQuickToggle: false,
          lang: 'th',
          updatedAt: 3000,
        },
      },
    });
    const winner2 = await splitNewerSync.config.loadSettings();
    assert.deepEqual(
      { ...winner2 },
      { mode: 'auto', theme: 'dim', dimMedia: true, showQuickToggle: true, lang: 'auto' },
      'Legacy 4-key record missing lang must cleanly default lang to "auto"'
    );

    // Exact tie prefers sync
    const splitTie = loadConfigInVm({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'dim',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'en',
          updatedAt: 7000,
        },
      },
      initialLocalExtStorage: {
        bdmSettings: {
          mode: 'off',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: false,
          lang: 'th',
          updatedAt: 7000,
        },
      },
    });
    const winnerTie = await splitTie.config.loadSettings();
    assert.deepEqual(
      { ...winnerTie },
      { mode: 'on', theme: 'dim', dimMedia: false, showQuickToggle: true, lang: 'en' },
      'On equal updatedAt tie, loadSettings must prefer sync'
    );
  });

  test('[HIGH-1] partial storage failure resolves via surviving area; total failure or missing API rejects saveSettings', async () => {
    // 1. sync fails (lastError) -> local succeeds -> resolves
    const syncFails = loadConfigInVm({
      syncLastError: 'QUOTA_BYTES exceeded',
      initialLocalExtStorage: {
        bdmSettings: { mode: 'off', theme: 'dim', dimMedia: true, showQuickToggle: false, updatedAt: 10 },
      },
    });
    assert.deepEqual(
      { ...(await syncFails.config.loadSettings()) },
      { mode: 'off', theme: 'dim', dimMedia: true, showQuickToggle: false, lang: 'auto' }
    );
    const savedLocalOnly = await syncFails.config.saveSettings({
      mode: 'on',
      theme: 'oled',
      dimMedia: false,
      showQuickToggle: true,
      lang: 'th',
    });
    assert.equal(savedLocalOnly.theme, 'oled');
    assert.equal(savedLocalOnly.lang, 'th');
    assert.equal(syncFails.env.localData.bdmSettings.theme, 'oled');
    assert.equal(syncFails.env.localData.bdmSettings.lang, 'th');

    // 2. local fails (throws) -> sync succeeds -> resolves
    const localFails = loadConfigInVm({ localThrows: 'local disk error' });
    const savedSyncOnly = await localFails.config.saveSettings({
      mode: 'auto',
      theme: 'dim',
      dimMedia: true,
      showQuickToggle: false,
      lang: 'en',
    });
    assert.equal(savedSyncOnly.mode, 'auto');
    assert.equal(savedSyncOnly.lang, 'en');
    assert.equal(localFails.env.syncData.bdmSettings.mode, 'auto');

    // 3. BOTH sync and local fail -> loadSettings returns DEFAULTS, saveSettings REJECTS!
    const bothFail = loadConfigInVm({
      syncLastError: 'sync failure',
      localLastError: 'local failure',
    });
    assert.deepEqual({ ...(await bothFail.config.loadSettings()) }, { ...bothFail.config.DEFAULTS });
    await assert.rejects(
      () => bothFail.config.saveSettings({ mode: 'off', theme: 'oled' }),
      /local failure|Failed to save/i,
      'saveSettings MUST reject when all storage areas fail'
    );

    // 4. No chrome API at all -> loadSettings returns DEFAULTS, saveSettings REJECTS!
    const noChrome = loadConfigInVm({ omitChromeApi: true });
    assert.deepEqual({ ...(await noChrome.config.loadSettings()) }, { ...noChrome.config.DEFAULTS });
    await assert.rejects(
      () => noChrome.config.saveSettings({ mode: 'auto', theme: 'dim' }),
      /unavailable/i,
      'saveSettings MUST reject when storage API is unavailable'
    );

    // 5. chrome.storage exists but neither sync nor local exists -> saveSettings REJECTS!
    const noAreas = loadConfigInVm({ omitSyncArea: true, omitLocalArea: true });
    await assert.rejects(
      () => noAreas.config.saveSettings({ mode: 'on', theme: 'midnight' }),
      /unavailable/i
    );
  });

  test('BdmI18n exports deep-frozen objects and supports CommonJS export', () => {
    const { i18n } = loadI18nInVm();
    assert.ok(i18n, 'globalThis.BdmI18n must be defined');
    assert.equal(Object.isFrozen(i18n), true, 'BdmI18n export must be frozen');
    assert.equal(i18n.DEFAULT_LOCALE, 'en');
    assert.deepEqual([...i18n.SUPPORTED_LOCALES], ['en', 'th']);
    assert.equal(Object.isFrozen(i18n.SUPPORTED_LOCALES), true);
    assert.equal(Object.isFrozen(i18n.MESSAGES), true);
    assert.equal(Object.isFrozen(i18n.MESSAGES.en), true);
    assert.equal(Object.isFrozen(i18n.MESSAGES.th), true);

    for (const fnName of ['detectBrowserLocale', 'resolveLocale', 't']) {
      assert.equal(typeof i18n[fnName], 'function', `BdmI18n.${fnName} must be a function`);
    }

    const cjsSandbox = { module: { exports: {} } };
    cjsSandbox.globalThis = cjsSandbox;
    const cjsCtx = vm.createContext(cjsSandbox);
    new vm.Script(I18N_SRC, { filename: 'shared/i18n.js' }).runInContext(cjsCtx);
    assert.equal(cjsSandbox.module.exports.DEFAULT_LOCALE, 'en');
    assert.equal(Object.isFrozen(cjsSandbox.module.exports), true);
  });

  test('BdmI18n.MESSAGES has exact 1:1 key & message parity with _locales/en/messages.json and _locales/th/messages.json', () => {
    const { i18n } = loadI18nInVm();
    const enJson = JSON.parse(fs.readFileSync(LOCALE_EN_PATH, 'utf8'));
    const thJson = JSON.parse(fs.readFileSync(LOCALE_TH_PATH, 'utf8'));

    const enJsonKeys = Object.keys(enJson).sort();
    const thJsonKeys = Object.keys(thJson).sort();
    const enJsKeys = Object.keys(i18n.MESSAGES.en).sort();
    const thJsKeys = Object.keys(i18n.MESSAGES.th).sort();

    assert.deepEqual(enJsKeys, enJsonKeys, 'BdmI18n.MESSAGES.en keys must exactly match _locales/en/messages.json');
    assert.deepEqual(thJsKeys, thJsonKeys, 'BdmI18n.MESSAGES.th keys must exactly match _locales/th/messages.json');
    assert.equal(enJsKeys.length, 39);
    assert.equal(thJsKeys.length, 39);

    for (const key of enJsonKeys) {
      assert.equal(
        i18n.MESSAGES.en[key],
        enJson[key].message,
        `EN parity mismatch for key "${key}"`
      );
      assert.equal(
        i18n.MESSAGES.th[key],
        thJson[key].message,
        `TH parity mismatch for key "${key}"`
      );
    }
  });

  test('BdmI18n.resolveLocale and detectBrowserLocale resolve explicit overrides, Thai locales, and global English fallbacks', () => {
    const { i18n } = loadI18nInVm({ uiLanguage: 'en-US' });

    // Explicit overrides always win
    assert.equal(i18n.resolveLocale('en', 'th-TH'), 'en');
    assert.equal(i18n.resolveLocale('th', 'en-US'), 'th');

    // Auto + override browser language
    assert.equal(i18n.resolveLocale('auto', 'th-TH'), 'th');
    assert.equal(i18n.resolveLocale('auto', 'th'), 'th');
    assert.equal(i18n.resolveLocale('auto', '  TH-th  '), 'th');
    assert.equal(i18n.resolveLocale('auto', 'en-US'), 'en');
    assert.equal(i18n.resolveLocale('auto', 'id'), 'en');
    assert.equal(i18n.resolveLocale('auto', 'vi'), 'en');
    assert.equal(i18n.resolveLocale('auto', 'ja'), 'en');
    assert.equal(i18n.resolveLocale('auto', ''), 'en');

    // detectBrowserLocale() via chrome.i18n.getUILanguage()
    assert.equal(loadI18nInVm({ uiLanguage: 'th-TH' }).i18n.resolveLocale('auto'), 'th');
    assert.equal(loadI18nInVm({ uiLanguage: 'th' }).i18n.resolveLocale('auto'), 'th');
    assert.equal(loadI18nInVm({ uiLanguage: 'en-US' }).i18n.resolveLocale('auto'), 'en');
    assert.equal(loadI18nInVm({ uiLanguage: 'id' }).i18n.resolveLocale('auto'), 'en');

    // Fallback to navigator.language when chrome.i18n is absent or throws
    assert.equal(
      loadI18nInVm({ omitChromeI18n: true, navigatorLanguage: 'th-TH' }).i18n.detectBrowserLocale(),
      'th'
    );
    assert.equal(
      loadI18nInVm({ chromeI18nThrows: true, navigatorLanguage: 'th' }).i18n.detectBrowserLocale(),
      'th'
    );
    assert.equal(
      loadI18nInVm({ omitChromeApi: true, navigatorLanguage: 'vi-VN' }).i18n.detectBrowserLocale(),
      'en'
    );
    assert.equal(
      loadI18nInVm({ omitChromeApi: true, navigatorLanguage: null }).i18n.detectBrowserLocale(),
      'en'
    );
  });

  test('BdmI18n.t() is prototype-safe and returns localized EN/TH strings', () => {
    const { i18n } = loadI18nInVm({ uiLanguage: 'en-US' });

    // Prototype keys & invalid keys must safely return ''
    for (const unsafeKey of [
      '__proto__',
      'constructor',
      'toString',
      'valueOf',
      'hasOwnProperty',
      '',
      null,
      undefined,
      123,
      'nonExistentKey',
    ]) {
      assert.equal(i18n.t(unsafeKey, 'en'), '', `t(${String(unsafeKey)}, 'en') must return ""`);
      assert.equal(i18n.t(unsafeKey, 'th'), '', `t(${String(unsafeKey)}, 'th') must return ""`);
    }

    // Localized EN & TH lookups
    assert.equal(i18n.t('statusOn', 'en'), 'Active');
    assert.equal(i18n.t('statusOn', 'th'), 'เปิดอยู่');
    assert.equal(i18n.t('themeHintAutoLight', 'en'), 'System is in light mode');
    assert.equal(i18n.t('themeHintAutoLight', 'th'), 'ระบบกำลังใช้โหมดสว่าง');
    assert.equal(i18n.t('toastSaved', 'en'), 'Saved');
    assert.equal(i18n.t('toastSaved', 'th'), 'บันทึกแล้ว');
    assert.equal(i18n.t('headerToggleToLight', 'auto', 'en-US'), 'Switch to Light Mode (Alt+Shift+D)');
    assert.equal(i18n.t('headerToggleToLight', 'auto', 'th-TH'), 'สลับเป็นโหมดสว่าง (Alt+Shift+D)');
  });
});

// ============================================================================
// SUITE 4: CSS Structural & Safety Audit (dark-mode.css & popup.css)
// ============================================================================

suite('4. CSS Structural & Safety Audit (dark-mode.css & popup.css)', () => {
  test('balanced braces and zero unclosed/stray comments in dark-mode.css and popup.css', () => {
    for (const [label, css] of [
      ['dark-mode.css', DARK_CSS_SRC],
      ['popup.css', POPUP_CSS_SRC],
    ]) {
      const report = inspectCssCommentsAndBraces(css, label);
      assert.equal(report.unclosedCommentAt, -1, `${label} has unclosed comment at ${report.unclosedCommentAt}`);
      assert.equal(report.strayCloseCommentAt, -1, `${label} has stray */ at ${report.strayCloseCommentAt}`);
      assert.equal(report.unclosedString, null, `${label} has unclosed string ${report.unclosedString}`);
      assert.equal(report.negativeBraceAt, -1, `${label} has extra '}' at ${report.negativeBraceAt}`);
      assert.equal(report.finalBraceDepth, 0, `${label} has unbalanced braces (depth=${report.finalBraceDepth})`);
    }
  });

  test('every style selector in dark-mode.css is gated by html(:root)[data-bdm-active="true"] or toggle fallback', () => {
    const rules = parseCssStyleRules(DARK_CSS_SRC);
    assert.ok(rules.length >= 40, `Expected substantial rules in dark-mode.css, parsed ${rules.length}`);

    const ungated = [];
    for (const rule of rules) {
      for (const sel of rule.selectors) {
        const isDarkGated = /^html(?::root)?\[data-bdm-active="true"\]/.test(sel);
        const isToggleScoped =
          /^#bdm-header-toggle(?:\b|:|\s|$)/.test(sel) ||
          /^\.bdm-header-toggle(?:\b|:|\s|$)/.test(sel) ||
          /^html\.night-mode\s+#bdm-header-toggle(?:\b|:|\s|$)/.test(sel);
        if (!isDarkGated && !isToggleScoped) {
          ungated.push(sel);
        }
      }
    }

    assert.deepEqual(
      ungated,
      [],
      `Found ungated selectors in dark-mode.css that could leak into light mode: ${ungated.join(', ')}`
    );
  });

  test('zero global filter: invert targeting html, body, #app, video, canvas, or #bilibiliPlayer', () => {
    const rules = parseCssStyleRules(DARK_CSS_SRC);
    const forbiddenSubjects = new Set([
      '',
      'html',
      'body',
      '#app',
      'video',
      'canvas',
      '#bilibiliplayer',
      '.bstar-player',
      '*',
      'img',
    ]);

    const violations = [];
    for (const rule of rules) {
      if (!/filter\s*:[^;]*invert\s*\(/i.test(rule.body)) {
        continue;
      }
      for (const sel of rule.selectors) {
        const withoutGate = sel
          .replace(/^html(?::root)?\[data-bdm-active="true"\](?:\[[^\]]+\]|:not\([^)]+\))*\s*/i, '')
          .trim();
        const parts = withoutGate.split(/[\s>+~]+/).filter(Boolean);
        const subject = (parts[parts.length - 1] || '').toLowerCase();
        if (
          forbiddenSubjects.has(subject) ||
          /(?:^|[\s>+~])(?:body|#app|video|canvas|#bilibiliplayer)(?:$|[.:[\s>+~])/i.test(withoutGate)
        ) {
          violations.push(sel);
        }
      }
    }

    assert.deepEqual(
      violations,
      [],
      `Found unsafe filter: invert rules targeting root/media/player: ${violations.join(', ')}`
    );

    const hasPlayerFilterNone = rules.some(
      (r) =>
        /filter\s*:\s*none\s*!important/i.test(r.body) &&
        r.selectors.some((s) => /#bilibiliPlayer\b/.test(s)) &&
        r.selectors.some((s) => /\bvideo\b/.test(s)) &&
        r.selectors.some((s) => /\bcanvas\b/.test(s))
    );
    assert.equal(
      hasPlayerFilterNone,
      true,
      'dark-mode.css must explicitly enforce filter: none !important on #bilibiliPlayer, video, and canvas'
    );
  });

  test('[CSS Audit] dark-mode.css includes live-DOM selectors and has zero removed regression selectors', () => {
    const darkRules = parseCssStyleRules(DARK_CSS_SRC);
    const allDarkSelectors = darkRules.flatMap((r) => r.selectors);
    const cleanDarkCss = stripCssComments(DARK_CSS_SRC);

    // Required themes & dim-media
    for (const theme of ['midnight', 'dim', 'oled']) {
      const expected = `html[data-bdm-active="true"][data-bdm-theme="${theme}"]`;
      assert.ok(
        allDarkSelectors.some((s) => s.includes(expected)),
        `dark-mode.css missing theme selector: ${expected}`
      );
    }
    assert.ok(
      allDarkSelectors.some((s) => s.includes('html[data-bdm-active="true"][data-bdm-dim-media="true"]')),
      'dark-mode.css missing [data-bdm-dim-media="true"] selector'
    );

    // Required live-DOM hardened selectors
    for (const requiredToken of [
      '.bstar-header-user__btn',
      '.bstar-header-search__popup',
      '.bstar-popper__content',
      '.feedback-list',
      '.footer__container',
    ]) {
      assert.ok(
        allDarkSelectors.some((s) => s.includes(requiredToken)),
        `dark-mode.css missing required live-DOM selector: ${requiredToken}`
      );
    }
    assert.ok(
      allDarkSelectors.some((s) => /\bfooter\b/.test(s)),
      'dark-mode.css missing footer rule'
    );

    // Forbidden regressions MUST NOT exist in active CSS
    for (const forbidden of [
      '.bstar-header__popover',
      '.bstar-tooltip',
      '[class*="skeleton"]',
      'button[class*="login"]',
      'svg:not([fill="none"])',
    ]) {
      assert.equal(
        cleanDarkCss.includes(forbidden),
        false,
        `dark-mode.css contains forbidden regression selector: ${forbidden}`
      );
    }
    assert.equal(
      allDarkSelectors.some((s) => s.trim() === 'html[data-bdm-active="true"] *'),
      false,
      'dark-mode.css must NOT contain universal wildcard selector html[data-bdm-active="true"] *'
    );
  });

  test('[CSS Audit] popup.css uses html.bdm-ready transition gating, --control-border, and AA light tokens', () => {
    const popupRules = parseCssStyleRules(POPUP_CSS_SRC);
    const allPopupSelectors = popupRules.flatMap((r) => r.selectors);

    // html.bdm-ready gates root/body transition
    const readyTransitionRule = popupRules.find(
      (r) =>
        r.selectors.some((s) => s === 'html.bdm-ready') &&
        r.selectors.some((s) => s === 'html.bdm-ready body') &&
        /transition\s*:/.test(r.body)
    );
    assert.ok(readyTransitionRule, 'popup.css must gate html/body color transitions under html.bdm-ready');

    const bareHtmlBodyRule = popupRules.find(
      (r) => r.selectors.includes('html') && r.selectors.includes('body')
    );
    assert.ok(bareHtmlBodyRule, 'popup.css must define base html, body rule');
    assert.equal(
      /\btransition\s*:/.test(bareHtmlBodyRule.body),
      false,
      'Base html, body rule must not transition before html.bdm-ready'
    );

    // --control-border token defined & referenced
    const cleanPopupCss = stripCssComments(POPUP_CSS_SRC);
    assert.ok(cleanPopupCss.includes('--control-border:'), 'popup.css must define --control-border');
    assert.ok(cleanPopupCss.includes('var(--control-border)'), 'popup.css must reference var(--control-border)');

    // WCAG AA light-mode contrast tokens
    const lightRule = popupRules.find((r) => r.selectors.includes('html[data-popup-theme="light"]'));
    assert.ok(lightRule, 'popup.css missing html[data-popup-theme="light"] rule');
    assert.match(lightRule.body, /--accent\s*:\s*#0076a3\b/i, 'Light --accent must be #0076a3 (WCAG AA)');
    assert.match(lightRule.body, /--pill-on-text\s*:\s*#006890\b/i, 'Light --pill-on-text must be #006890 (WCAG AA)');
    assert.match(lightRule.body, /--toast-ok\s*:\s*#047857\b/i, 'Light --toast-ok must be #047857 (WCAG AA)');

    // Dark theme preset selectors exist
    assert.ok(allPopupSelectors.some((s) => s.includes('html[data-popup-theme="dark"][data-theme-preset="dim"]')));
    assert.ok(allPopupSelectors.some((s) => s.includes('html[data-popup-theme="dark"][data-theme-preset="oled"]')));
  });
});

// ============================================================================
// SUITE 5: Behavioral Simulation Tests (content.js & popup.js in VM mock DOM)
// ============================================================================

suite('5. Behavioral Simulation Tests (content.js & popup.js)', () => {
  function bootContent(envOptions = {}) {
    const env = createMockBrowserEnv(envOptions);
    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(CONTENT_SRC, 'content.js');
    return env;
  }

  function makeShortcutEvent(target, extra = {}) {
    return {
      type: 'keydown',
      isTrusted: true,
      isComposing: false,
      altKey: true,
      shiftKey: true,
      ctrlKey: false,
      metaKey: false,
      code: 'KeyD',
      repeat: false,
      target,
      ...extra,
    };
  }

  test('content.js: zero-FOUC synchronous apply from localStorage cache at document_start (before body & storage)', () => {
    const env = bootContent({
      withBody: false,
      delaySyncGet: true,
      initialLocalStorage: {
        bdm_cached_state_v1: JSON.stringify({
          mode: 'on',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: true,
        }),
      },
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });

    const html = env.document.documentElement;
    assert.equal(env.document.body, null);
    assert.equal(html.getAttribute('data-bdm-active'), 'true');
    assert.equal(html.getAttribute('data-bdm-theme'), 'oled');
    assert.equal(html.getAttribute('data-bdm-dim-media'), 'true');
    assert.equal(html.classList.contains('night-mode'), true);
    assert.equal(html.hasAttribute('data-bdm-native-night'), false);
  });

  test('content.js: tampered localStorage (corrupt JSON & prototype pollution) is safely sanitized', () => {
    const envCorrupt = bootContent({
      delaySyncGet: true,
      initialLocalStorage: { bdm_cached_state_v1: '{not valid json' },
    });
    const html1 = envCorrupt.document.documentElement;
    assert.equal(html1.getAttribute('data-bdm-active'), 'true');
    assert.equal(html1.getAttribute('data-bdm-theme'), 'midnight');
    assert.equal(html1.getAttribute('data-bdm-dim-media'), 'false');

    const envTampered = bootContent({
      delaySyncGet: true,
      initialLocalStorage: {
        bdm_cached_state_v1:
          '{"__proto__":{"polluted":true},"mode":"<script>","theme":"xss\\"","dimMedia":"yes","showQuickToggle":123}',
      },
    });
    const html2 = envTampered.document.documentElement;
    assert.equal(vm.runInContext('({}).polluted', envTampered.ctx), undefined);
    assert.equal(({}).polluted, undefined);
    assert.equal(html2.getAttribute('data-bdm-active'), 'true');
    assert.equal(html2.getAttribute('data-bdm-theme'), 'midnight');
    assert.equal(html2.getAttribute('data-bdm-dim-media'), 'false');
  });

  test('[MEDIUM-6] content.js: Symbol.for idempotency guard is immune to __bdmContentInstalled DOM clobbering and never adopts foreign #bdm-header-toggle', async () => {
    const env = createMockBrowserEnv({
      withBody: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });

    // Clobber legacy window.__bdmContentInstalled BEFORE content.js loads
    env.sandbox.__bdmContentInstalled = true;

    // Pre-insert a foreign spoofed element with id="bdm-header-toggle"
    const foreignContainer = env.document.createElement('div');
    foreignContainer.id = 'foreign-container';
    const foreignSpoof = env.document.createElement('div');
    foreignSpoof.id = 'bdm-header-toggle';
    foreignSpoof.setAttribute('data-foreign', 'yes');
    foreignContainer.appendChild(foreignSpoof);
    env.document.body.appendChild(foreignContainer);

    // Real header actions container
    const header = env.document.createElement('header');
    header.className = 'bstar-header';
    const actions = env.document.createElement('div');
    actions.className = 'bstar-header__actions';
    header.appendChild(actions);
    env.document.body.appendChild(header);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(CONTENT_SRC, 'content.js');
    await flushMicrotasks();

    assert.equal(
      vm.runInContext("globalThis[Symbol.for('bdm.content.installed')]", env.ctx),
      true,
      'Must set Symbol.for("bdm.content.installed") on globalThis'
    );
    assert.equal(env.document.documentElement.getAttribute('data-bdm-active'), 'true');

    // Foreign element must NOT be adopted or reparented into .bstar-header__actions
    assert.equal(foreignSpoof.parentElement, foreignContainer, 'Foreign #bdm-header-toggle must remain untouched');
    assert.equal(foreignSpoof.getAttribute('data-foreign'), 'yes');
    assert.equal(actions.children.length, 1, 'Extension must mount its own button inside .bstar-header__actions');
    const ownButton = actions.children[0];
    assert.notEqual(ownButton, foreignSpoof);
    assert.equal(ownButton.tagName, 'BUTTON');
    assert.equal(ownButton.className, 'bdm-header-toggle');

    // Turning showQuickToggle off must remove ONLY extension's own button, leaving foreign element untouched
    env.chrome.storage.onChanged._emit(
      {
        bdmSettings: {
          newValue: { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: false },
        },
      },
      'sync'
    );
    assert.equal(actions.children.length, 0);
    assert.equal(foreignSpoof.parentElement, foreignContainer, 'Foreign element must not be removed');

    // Re-executing content.js is blocked by Symbol.for guard
    const keydownBefore = env.windowTarget._listenerCount('keydown');
    const storageBefore = env.chrome.storage.onChanged._count();
    env.runScript(CONTENT_SRC, 'content.js');
    assert.equal(env.windowTarget._listenerCount('keydown'), keydownBefore);
    assert.equal(env.chrome.storage.onChanged._count(), storageBefore);
    assert.equal(keydownBefore, 1);
    assert.equal(storageBefore, 1);

    // Trusted Alt+Shift+D toggles once (on -> off), not twice
    const div = env.document.createElement('div');
    env.document.body.appendChild(div);
    env.windowTarget.dispatchEvent(makeShortcutEvent(div));
    assert.equal(env.document.documentElement.hasAttribute('data-bdm-active'), false);
  });

  test('[MEDIUM-1] content.js: untrusted synthetic click and untrusted Alt+Shift+D are IGNORED', async () => {
    const env = createMockBrowserEnv({
      withBody: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });
    const actions = env.document.createElement('div');
    actions.className = 'bstar-header__actions';
    env.document.body.appendChild(actions);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(CONTENT_SRC, 'content.js');
    await flushMicrotasks();

    const toggleBtn = actions.children[0];
    assert.ok(toggleBtn, 'Toggle button must be mounted');

    // 1. Untrusted synthetic click
    const untrustedClickEvt = { type: 'click', bubbles: true, isTrusted: false };
    toggleBtn.dispatchEvent(untrustedClickEvt);
    await flushMicrotasks();
    assert.equal(env.document.documentElement.getAttribute('data-bdm-active'), 'true');
    assert.equal(env.stats().syncSetCalls, 0, 'Untrusted click must NOT write sync storage');
    assert.equal(env.stats().localSetCalls, 0, 'Untrusted click must NOT write local storage');
    assert.equal(untrustedClickEvt.defaultPrevented, false);

    // 2. Untrusted synthetic Alt+Shift+D keydown
    const div = env.document.createElement('div');
    env.document.body.appendChild(div);
    const untrustedKeyEvt = makeShortcutEvent(div, { isTrusted: false });
    env.windowTarget.dispatchEvent(untrustedKeyEvt);
    await flushMicrotasks();
    assert.equal(env.document.documentElement.getAttribute('data-bdm-active'), 'true');
    assert.equal(env.stats().syncSetCalls, 0, 'Untrusted keydown must NOT write sync storage');
    assert.equal(env.stats().localSetCalls, 0, 'Untrusted keydown must NOT write local storage');
    assert.equal(untrustedKeyEvt.defaultPrevented, false);
  });

  test('[MEDIUM-2] content.js: rapid double toggle serializes writes via writeQueue and ignores stale self-echo while pendingWrites > 0', async () => {
    const env = bootContent({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });
    await flushMicrotasks();

    const div = env.document.createElement('div');
    env.document.body.appendChild(div);

    // Defer storage.set completions to deterministically observe writeQueue serialization
    env.setDeferSet(true);

    // Rapid double toggle: on -> off -> on
    env.windowTarget.dispatchEvent(makeShortcutEvent(div));
    env.windowTarget.dispatchEvent(makeShortcutEvent(div));
    await flushMicrotasks();

    // Only write #1 (mode: 'off') should have started in storage.sync so far
    assert.equal(env.pendingSetOps.length, 1, 'writeQueue must serialize writes one at a time');
    assert.equal(env.pendingSetOps[0].areaName, 'sync');
    assert.equal(env.pendingSetOps[0].payload.bdmSettings.mode, 'off');
    assert.equal(env.document.documentElement.getAttribute('data-bdm-active'), 'true');

    // Complete write #1 sync.set and immediately fire Chrome's stale onChanged self-echo for write #1
    const write1Sync = env.pendingSetOps.shift();
    write1Sync.complete();
    await flushMicrotasks();

    env.chrome.storage.onChanged._emit(
      { bdmSettings: { newValue: write1Sync.payload.bdmSettings } },
      'sync'
    );
    // Because pendingWrites > 0 (write #1 local + write #2 still pending), stale self-echo MUST be ignored!
    assert.equal(
      env.document.documentElement.getAttribute('data-bdm-active'),
      'true',
      'Stale self-echo (mode=off) must NOT clobber newer optimistic state (mode=on) while pendingWrites > 0'
    );

    // Complete write #1 local mirror
    assert.equal(env.pendingSetOps.length, 1);
    assert.equal(env.pendingSetOps[0].areaName, 'local');
    assert.equal(env.pendingSetOps[0].payload.bdmSettings.mode, 'off');
    env.pendingSetOps.shift().complete();
    await flushMicrotasks();

    // Now write #2 (mode: 'on') starts strictly AFTER write #1 completed
    assert.equal(env.pendingSetOps.length, 1);
    assert.equal(env.pendingSetOps[0].areaName, 'sync');
    assert.equal(env.pendingSetOps[0].payload.bdmSettings.mode, 'on');
    const write2Sync = env.pendingSetOps.shift();
    write2Sync.complete();
    await flushMicrotasks();

    assert.equal(env.pendingSetOps.length, 1);
    assert.equal(env.pendingSetOps[0].areaName, 'local');
    assert.equal(env.pendingSetOps[0].payload.bdmSettings.mode, 'on');
    env.pendingSetOps.shift().complete();
    await flushMicrotasks();

    assert.equal(env.pendingSetOps.length, 0);
    // Verify serialized write log order and strictly monotonic timestamps
    const syncWrites = env.writeLog.filter((w) => w.areaName === 'sync');
    assert.deepEqual(
      syncWrites.map((w) => w.payload.bdmSettings.mode),
      ['off', 'on']
    );
    assert.ok(
      syncWrites[1].payload.bdmSettings.updatedAt > syncWrites[0].payload.bdmSettings.updatedAt,
      'Second serialized write must have strictly greater updatedAt'
    );
    assert.equal(env.syncData.bdmSettings.mode, 'on');
    assert.equal(env.localData.bdmSettings.mode, 'on');
    assert.equal(env.document.documentElement.getAttribute('data-bdm-active'), 'true');
  });

  test('[MEDIUM-3] content.js: early toggle BEFORE loadSettings() resolves preserves authoritative theme/dimMedia/showQuickToggle/lang', async () => {
    // Untrusted/stale localStorage has different fields than authoritative chrome.storage
    const env = bootContent({
      delaySyncGet: true,
      initialLocalStorage: {
        bdm_cached_state_v1: JSON.stringify({
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
        }),
      },
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: false,
          lang: 'th',
          updatedAt: 500,
        },
      },
    });

    const div = env.document.createElement('div');
    env.document.body.appendChild(div);

    // User toggles mode BEFORE loadSettings() finishes
    env.windowTarget.dispatchEvent(makeShortcutEvent(div));
    await flushMicrotasks();

    // Immediate optimistic DOM response, and NO premature write of untrusted localStorage fields!
    assert.equal(env.document.documentElement.hasAttribute('data-bdm-active'), false);
    assert.equal(env.stats().syncSetCalls, 0, 'Must wait for hydration before persisting');

    // Now authoritative loadSettings() resolves
    env.resolveDeferredSyncGet();
    await flushMicrotasks();

    // Persisted record must have user's new mode ('off') + authoritative theme/dimMedia/showQuickToggle/lang!
    assert.equal(env.stats().syncSetCalls, 1);
    assert.equal(env.syncData.bdmSettings.mode, 'off');
    assert.equal(env.syncData.bdmSettings.theme, 'oled', 'Authoritative theme must be preserved');
    assert.equal(env.syncData.bdmSettings.dimMedia, true, 'Authoritative dimMedia must be preserved');
    assert.equal(
      env.syncData.bdmSettings.showQuickToggle,
      false,
      'Authoritative showQuickToggle must be preserved'
    );
    assert.equal(env.syncData.bdmSettings.lang, 'th', 'Authoritative lang must be preserved');
    assert.deepEqual(JSON.parse(env.localStorage.getItem('bdm_cached_state_v1')), {
      mode: 'off',
      theme: 'oled',
      dimMedia: true,
      showQuickToggle: false,
      lang: 'th',
    });
    assert.equal(env.document.documentElement.hasAttribute('data-bdm-active'), false);
  });

  test('[MEDIUM-5] content.js: pageshow with persisted: true reconciles from chrome.storage', async () => {
    const env = bootContent({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });
    await flushMicrotasks();

    const html = env.document.documentElement;
    assert.equal(html.getAttribute('data-bdm-theme'), 'midnight');
    const getsAfterInit = env.stats().syncGetCalls;

    // Simulate settings changing externally while page was frozen in bfcache
    env.syncData.bdmSettings = {
      mode: 'on',
      theme: 'oled',
      dimMedia: true,
      showQuickToggle: true,
      updatedAt: 900,
    };

    // Non-persisted pageshow should NOT re-read storage
    env.windowTarget.dispatchEvent({ type: 'pageshow', persisted: false });
    await flushMicrotasks();
    assert.equal(env.stats().syncGetCalls, getsAfterInit);
    assert.equal(html.getAttribute('data-bdm-theme'), 'midnight');

    // Persisted bfcache restore MUST reconcile from chrome.storage
    env.windowTarget.dispatchEvent({ type: 'pageshow', persisted: true });
    await flushMicrotasks();
    assert.equal(env.stats().syncGetCalls, getsAfterInit + 1);
    assert.equal(html.getAttribute('data-bdm-theme'), 'oled');
    assert.equal(html.getAttribute('data-bdm-dim-media'), 'true');
  });

  test('[LOW-4] content.js: native pre-existing html.night-mode sets data-bdm-native-night="true" while active and never strips night-mode on off', async () => {
    // Case A: Native night-mode present when starting active -> toggling off preserves night-mode
    const envNative = createMockBrowserEnv({
      initialLocalStorage: {
        bdm_cached_state_v1: JSON.stringify({
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
        }),
      },
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });
    envNative.document.documentElement.classList.add('night-mode');
    envNative.runScript(CONFIG_SRC, 'shared/config.js');
    envNative.runScript(I18N_SRC, 'shared/i18n.js');
    envNative.runScript(CONTENT_SRC, 'content.js');
    await flushMicrotasks();

    const htmlNative = envNative.document.documentElement;
    assert.equal(htmlNative.getAttribute('data-bdm-active'), 'true');
    assert.equal(
      htmlNative.getAttribute('data-bdm-native-night'),
      'true',
      'Must set data-bdm-native-night="true" when html.night-mode was pre-existing'
    );
    assert.equal(htmlNative.classList.contains('night-mode'), true);

    // Switch off -> data-bdm-* and data-bdm-native-night removed, native night-mode PRESERVED
    envNative.chrome.storage.onChanged._emit(
      { bdmSettings: { newValue: { mode: 'off', theme: 'midnight', dimMedia: false, showQuickToggle: true } } },
      'sync'
    );
    assert.equal(htmlNative.hasAttribute('data-bdm-active'), false);
    assert.equal(htmlNative.hasAttribute('data-bdm-theme'), false);
    assert.equal(htmlNative.hasAttribute('data-bdm-dim-media'), false);
    assert.equal(htmlNative.hasAttribute('data-bdm-native-night'), false);
    assert.equal(
      htmlNative.classList.contains('night-mode'),
      true,
      'Native pre-existing night-mode must NEVER be removed on off'
    );

    // Case B: Non-native page -> extension manages night-mode and removes it cleanly on off
    const envManaged = bootContent({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });
    await flushMicrotasks();
    const htmlManaged = envManaged.document.documentElement;
    assert.equal(htmlManaged.hasAttribute('data-bdm-native-night'), false);
    assert.equal(htmlManaged.classList.contains('night-mode'), true);

    envManaged.chrome.storage.onChanged._emit(
      { bdmSettings: { newValue: { mode: 'off', theme: 'oled', dimMedia: true, showQuickToggle: true } } },
      'sync'
    );
    assert.equal(htmlManaged.hasAttribute('data-bdm-active'), false);
    assert.equal(htmlManaged.classList.contains('night-mode'), false);
  });

  test('[LOW-5] content.js: Alt+Shift+D ignores isComposing, Shadow DOM Text node inside contentEditable, and INPUT/TEXTAREA', async () => {
    const env = bootContent({
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });
    await flushMicrotasks();

    const html = env.document.documentElement;
    const div = env.document.createElement('div');
    const input = env.document.createElement('input');
    const textarea = env.document.createElement('textarea');
    const editableHost = env.document.createElement('div');
    editableHost.setAttribute('contenteditable', 'true');
    const plaintextEditable = env.document.createElement('div');
    plaintextEditable.setAttribute('contenteditable', 'plaintext-only');
    // Mock Shadow DOM Text node (nodeType === 3) inside a contentEditable parent
    const shadowTextNode = { nodeType: 3, parentElement: editableHost };
    const shadowPlainTextNode = { nodeType: 3, parentElement: plaintextEditable };
    const shadowHostEl = env.document.createElement('div');

    env.document.body.appendChild(div);
    env.document.body.appendChild(input);
    env.document.body.appendChild(textarea);
    env.document.body.appendChild(editableHost);
    env.document.body.appendChild(plaintextEditable);
    env.document.body.appendChild(shadowHostEl);

    for (const [label, evt] of [
      ['isComposing=true', makeShortcutEvent(div, { isComposing: true })],
      [
        'Shadow DOM Text node inside contenteditable="true"',
        makeShortcutEvent(shadowHostEl, { composedPath: () => [shadowTextNode, editableHost, shadowHostEl] }),
      ],
      [
        'Shadow DOM Text node inside contenteditable="plaintext-only"',
        makeShortcutEvent(shadowHostEl, { composedPath: () => [shadowPlainTextNode, plaintextEditable] }),
      ],
      ['INPUT', makeShortcutEvent(input)],
      ['TEXTAREA', makeShortcutEvent(textarea)],
      ['contentEditable host', makeShortcutEvent(editableHost)],
      ['repeat=true', makeShortcutEvent(div, { repeat: true })],
      ['ctrlKey=true', makeShortcutEvent(div, { ctrlKey: true })],
    ]) {
      env.document.activeElement = div;
      env.windowTarget.dispatchEvent(evt);
      assert.equal(html.getAttribute('data-bdm-active'), 'true', `Shortcut must be ignored for ${label}`);
      assert.equal(evt.defaultPrevented, false, `preventDefault must not run for ${label}`);
    }

    // Trusted non-editable shortcut works: on -> off -> on
    env.document.activeElement = div;
    const toggleOff = makeShortcutEvent(div);
    env.windowTarget.dispatchEvent(toggleOff);
    await flushMicrotasks();
    assert.equal(toggleOff.defaultPrevented, true);
    assert.equal(html.hasAttribute('data-bdm-active'), false);
    assert.equal(env.syncData.bdmSettings.mode, 'off');

    const toggleOn = makeShortcutEvent(div);
    env.windowTarget.dispatchEvent(toggleOn);
    await flushMicrotasks();
    assert.equal(toggleOn.defaultPrevented, true);
    assert.equal(html.getAttribute('data-bdm-active'), 'true');
    assert.equal(env.syncData.bdmSettings.mode, 'on');
  });

  test('[MEDIUM-7] content.js: header toggle mounts in .bstar-header__actions, toggles on trusted click, and disconnects bodyObserver when showQuickToggle is false', async () => {
    const env = createMockBrowserEnv({
      withBody: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          updatedAt: 100,
        },
      },
    });

    const header = env.document.createElement('header');
    header.className = 'bstar-header';
    const actions = env.document.createElement('div');
    actions.className = 'bstar-header__actions';
    const download = env.document.createElement('div');
    download.className = 'bstar-header__download';
    actions.appendChild(download);
    header.appendChild(actions);
    env.document.body.appendChild(header);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(CONTENT_SRC, 'content.js');
    await flushMicrotasks();

    const toggleBtn = env.document.getElementById('bdm-header-toggle');
    assert.ok(toggleBtn);
    assert.equal(toggleBtn.parentElement, actions);
    assert.equal(actions.children[0], toggleBtn);
    assert.equal(toggleBtn.getAttribute('aria-pressed'), 'true');
    assert.equal(toggleBtn.getAttribute('data-bdm-state'), 'dark');

    const bodyObsList = env.createdObservers.filter((m) =>
      m.observedTargets.includes(env.document.body)
    );
    assert.equal(bodyObsList.length, 1, 'Expected one bodyObserver when showQuickToggle is true');
    assert.equal(bodyObsList[0].disconnectCalls, 0);
    assert.equal(bodyObsList[0].isDisconnected, false);

    // Trusted click toggles off
    toggleBtn.click({ isTrusted: true });
    await flushMicrotasks();
    assert.equal(env.document.documentElement.hasAttribute('data-bdm-active'), false);
    assert.equal(toggleBtn.getAttribute('aria-pressed'), 'false');
    assert.equal(toggleBtn.getAttribute('data-bdm-state'), 'light');
    assert.equal(env.syncData.bdmSettings.mode, 'off');

    // Set showQuickToggle: false -> button removed AND bodyObserver.disconnect() MUST be called!
    env.chrome.storage.onChanged._emit(
      {
        bdmSettings: {
          newValue: { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: false },
        },
      },
      'sync'
    );
    assert.equal(env.document.getElementById('bdm-header-toggle'), null);
    assert.equal(
      bodyObsList[0].disconnectCalls,
      1,
      'bodyObserver.disconnect() must be called when showQuickToggle becomes false'
    );
    assert.equal(bodyObsList[0].isDisconnected, true);

    // Re-enable showQuickToggle -> new bodyObserver attaches and mounts toggle again
    env.chrome.storage.onChanged._emit(
      {
        bdmSettings: {
          newValue: { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: true },
        },
      },
      'sync'
    );
    assert.ok(env.document.getElementById('bdm-header-toggle'));
    const bodyObsAfter = env.createdObservers.filter((m) =>
      m.observedTargets.includes(env.document.body)
    );
    assert.equal(bodyObsAfter.length, 2);
    assert.equal(bodyObsAfter[1].isDisconnected, false);

    // Late SPA header injection via DOMContentLoaded -> body MutationObserver
    const spaEnv = bootContent({
      withBody: false,
      readyState: 'loading',
      initialSyncStorage: {
        bdmSettings: { mode: 'on', theme: 'midnight', dimMedia: false, showQuickToggle: true, updatedAt: 10 },
      },
    });
    await flushMicrotasks();
    spaEnv.document.body = spaEnv.document.createElement('body');
    spaEnv.document.documentElement.appendChild(spaEnv.document.body);
    spaEnv.document.readyState = 'interactive';
    spaEnv.document.dispatchEvent({ type: 'DOMContentLoaded' });

    const lateActions = spaEnv.document.createElement('div');
    lateActions.className = 'bstar-header__actions';
    spaEnv.document.body.appendChild(lateActions);
    spaEnv.flushMutationObservers();
    spaEnv.flushRaf();
    assert.ok(spaEnv.document.getElementById('bdm-header-toggle'));
  });

  test('content.js: auto mode tracks matchMedia changes and root MutationObserver restores stripped attributes', async () => {
    const env = bootContent({
      systemPrefersDark: false,
      initialLocalStorage: {
        bdm_cached_state_v1: JSON.stringify({
          mode: 'auto',
          theme: 'dim',
          dimMedia: false,
          showQuickToggle: true,
        }),
      },
      initialSyncStorage: {
        bdmSettings: { mode: 'auto', theme: 'dim', dimMedia: false, showQuickToggle: true, updatedAt: 100 },
      },
    });
    await flushMicrotasks();

    const html = env.document.documentElement;
    assert.equal(html.hasAttribute('data-bdm-active'), false);

    env.mql._setMatches(true);
    assert.equal(html.getAttribute('data-bdm-active'), 'true');
    assert.equal(html.getAttribute('data-bdm-theme'), 'dim');

    html.removeAttribute('data-bdm-active');
    html.classList.remove('night-mode');
    env.flushMutationObservers();
    assert.equal(html.getAttribute('data-bdm-active'), 'true');
    assert.equal(html.classList.contains('night-mode'), true);

    env.mql._setMatches(false);
    assert.equal(html.hasAttribute('data-bdm-active'), false);
  });

  test('content.js: #bdm-header-toggle uses English globally by default, switches live to Thai via storage.onChanged, and preserves lang: th across toggles', async () => {
    const env = createMockBrowserEnv({
      withBody: true,
      uiLanguage: 'en-US',
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
          updatedAt: 100,
        },
      },
    });

    const header = env.document.createElement('header');
    header.className = 'bstar-header';
    const actions = env.document.createElement('div');
    actions.className = 'bstar-header__actions';
    header.appendChild(actions);
    env.document.body.appendChild(header);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(CONTENT_SRC, 'content.js');
    await flushMicrotasks();

    const toggleBtn = env.document.getElementById('bdm-header-toggle');
    assert.ok(toggleBtn, '#bdm-header-toggle must be mounted');
    assert.equal(toggleBtn.getAttribute('aria-label'), 'Toggle Dark/Light Mode (Alt+Shift+D)');
    assert.equal(toggleBtn.getAttribute('title'), 'Switch to Light Mode (Alt+Shift+D)');

    // Live switch to Thai via chrome.storage.onChanged
    env.chrome.storage.onChanged._emit(
      {
        bdmSettings: {
          newValue: {
            mode: 'on',
            theme: 'midnight',
            dimMedia: false,
            showQuickToggle: true,
            lang: 'th',
          },
        },
      },
      'sync'
    );
    assert.equal(toggleBtn.getAttribute('aria-label'), 'สลับโหมดมืด/สว่าง (Alt+Shift+D)');
    assert.equal(toggleBtn.getAttribute('title'), 'สลับเป็นโหมดสว่าง (Alt+Shift+D)');

    // Trusted click toggles dark mode off while preserving lang: 'th'
    toggleBtn.click({ isTrusted: true });
    await flushMicrotasks();

    assert.equal(env.document.documentElement.hasAttribute('data-bdm-active'), false);
    assert.equal(env.syncData.bdmSettings.mode, 'off');
    assert.equal(env.syncData.bdmSettings.lang, 'th', 'Toggling dark mode must preserve lang: "th" in sync');
    assert.equal(env.localData.bdmSettings.lang, 'th', 'Toggling dark mode must preserve lang: "th" in local');
    assert.equal(
      JSON.parse(env.localStorage.getItem('bdm_cached_state_v1')).lang,
      'th',
      'Toggling dark mode must preserve lang: "th" in localStorage cache'
    );
    assert.equal(toggleBtn.getAttribute('aria-label'), 'สลับโหมดมืด/สว่าง (Alt+Shift+D)');
    assert.equal(toggleBtn.getAttribute('title'), 'สลับเป็นโหมดมืด (Alt+Shift+D)');

    // Alt+Shift+D toggles back on and still preserves lang: 'th'
    const div = env.document.createElement('div');
    env.document.body.appendChild(div);
    env.windowTarget.dispatchEvent(makeShortcutEvent(div));
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.mode, 'on');
    assert.equal(env.syncData.bdmSettings.lang, 'th');
    assert.equal(toggleBtn.getAttribute('title'), 'สลับเป็นโหมดสว่าง (Alt+Shift+D)');
  });

  test('[INFO-4] popup.js: renders initial settings in English globally (en-US + lang: auto), marks theme-section inactive when auto+Light with contextual hint, and adds html.bdm-ready after init', async () => {
    const env = createMockBrowserEnv({
      uiLanguage: 'en-US',
      systemPrefersDark: false,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'auto',
          theme: 'dim',
          dimMedia: true,
          showQuickToggle: false,
          lang: 'auto',
          updatedAt: 100,
        },
      },
    });
    const dom = buildPopupDom(env.document);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(POPUP_JS_SRC, 'popup.js');
    // Before init resolves + RAF runs, bdm-ready is NOT set
    assert.equal(dom.html.classList.contains('bdm-ready'), false);

    await flushMicrotasks();
    env.flushRaf();
    assert.equal(dom.html.classList.contains('bdm-ready'), true, 'html.bdm-ready must be added after init() render');

    assert.equal(dom.html.lang, 'en');
    assert.equal(dom.html.dataset.popupTheme, 'light');
    assert.equal(dom.html.dataset.themePreset, 'dim');
    assert.equal(dom.statusPill.dataset.state, 'auto-light');
    assert.equal(dom.statusPill.textContent, 'Auto (Light)');

    assert.equal(dom.modeButtons.auto.getAttribute('aria-checked'), 'true');
    assert.equal(dom.modeButtons.auto.getAttribute('tabindex'), '0');
    assert.equal(dom.themeButtons.dim.getAttribute('aria-checked'), 'true');
    assert.equal(dom.langButtons.auto.getAttribute('aria-checked'), 'true');
    assert.equal(dom.dimMediaInput.checked, true);
    assert.equal(dom.quickToggleInput.checked, false);

    // INFO-4: auto + OS Light (!isActive) -> themeSection inactive + English contextual hint
    assert.equal(dom.themeSection.dataset.inactive, 'true');
    assert.equal(dom.themeHint.hidden, false);
    assert.equal(dom.themeHint.textContent, 'System is in light mode');

    // When OS switches to Dark while in auto -> active -> themeSection active & hint hidden
    env.mql._setMatches(true);
    assert.equal(dom.statusPill.dataset.state, 'auto-dark');
    assert.equal(dom.statusPill.textContent, 'Auto (Dark)');
    assert.equal(dom.themeSection.dataset.inactive, 'false');
    assert.equal(dom.themeHint.hidden, true);
    assert.equal(dom.themeHint.textContent, '');
  });

  test('[MEDIUM-4] popup.js: early click on mode "off" BEFORE loadSettings() resolves preserves all 5 saved keys (theme/dimMedia/showQuickToggle/lang)', async () => {
    const env = createMockBrowserEnv({
      delaySyncGet: true,
      uiLanguage: 'en-US',
      systemPrefersDark: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'oled',
          dimMedia: true,
          showQuickToggle: false,
          lang: 'th',
          updatedAt: 500,
        },
      },
    });
    const dom = buildPopupDom(env.document);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(POPUP_JS_SRC, 'popup.js');

    // Click mode: 'off' BEFORE loadSettings() resolves
    dom.modeButtons.off.click();
    await flushMicrotasks();
    assert.equal(env.stats().syncSetCalls, 0, 'writeQueue must wait for init() before saving');

    // Now resolve loadSettings()
    env.resolveDeferredSyncGet();
    await flushMicrotasks();

    // Persisted settings MUST preserve saved oled / dimMedia:true / showQuickToggle:false / lang:'th'
    assert.equal(env.stats().syncSetCalls, 1);
    assert.equal(env.syncData.bdmSettings.mode, 'off');
    assert.equal(env.syncData.bdmSettings.theme, 'oled', 'Saved theme must NOT be clobbered by DEFAULTS');
    assert.equal(env.syncData.bdmSettings.dimMedia, true, 'Saved dimMedia must NOT be clobbered by DEFAULTS');
    assert.equal(
      env.syncData.bdmSettings.showQuickToggle,
      false,
      'Saved showQuickToggle must NOT be clobbered by DEFAULTS'
    );
    assert.equal(env.syncData.bdmSettings.lang, 'th', 'Saved lang must NOT be clobbered by DEFAULTS');

    assert.equal(dom.html.lang, 'th');
    assert.equal(dom.modeButtons.off.getAttribute('aria-checked'), 'true');
    assert.equal(dom.themeButtons.oled.getAttribute('aria-checked'), 'true');
    assert.equal(dom.langButtons.th.getAttribute('aria-checked'), 'true');
    assert.equal(dom.dimMediaInput.checked, true);
    assert.equal(dom.quickToggleInput.checked, false);
    assert.equal(dom.themeSection.dataset.inactive, 'true');
    assert.equal(dom.themeHint.textContent, 'เปิดโหมดมืดเพื่อใช้งาน');
  });

  test('[HIGH-1 Rollback] popup.js: rolls back UI & 5-key settings (theme and lang) to lastSavedSettings and shows localized error toast when all storage areas fail', async () => {
    const env = createMockBrowserEnv({
      uiLanguage: 'en-US',
      systemPrefersDark: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
          updatedAt: 100,
        },
      },
    });
    const dom = buildPopupDom(env.document);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(POPUP_JS_SRC, 'popup.js');
    await flushMicrotasks();

    assert.equal(dom.themeButtons.midnight.getAttribute('aria-checked'), 'true');
    assert.equal(dom.html.dataset.themePreset, 'midnight');
    assert.equal(dom.html.lang, 'en');

    // Inject total storage write failure on both sync and local
    env.syncAreaOpts.lastError = 'QUOTA_BYTES exceeded';
    env.localAreaOpts.lastError = 'DISK_FULL';

    dom.themeButtons.oled.click();
    await flushMicrotasks();

    // Must roll back to lastSavedSettings ('midnight') and show localized error toast
    assert.equal(dom.themeButtons.midnight.getAttribute('aria-checked'), 'true', 'Must roll back radio to midnight');
    assert.equal(dom.themeButtons.oled.getAttribute('aria-checked'), 'false', 'Failed oled selection must be reverted');
    assert.equal(dom.html.dataset.themePreset, 'midnight', 'Root themePreset must roll back to midnight');
    assert.equal(dom.toast.classList.contains('is-visible'), true);
    assert.equal(dom.toast.dataset.tone, 'error');
    assert.equal(dom.toast.textContent, 'Failed to save, please try again');

    // Failed lang change must also roll back lang radio & document lang
    dom.langButtons.th.click();
    await flushMicrotasks();
    assert.equal(dom.langButtons.auto.getAttribute('aria-checked'), 'true', 'Must roll back lang radio to auto');
    assert.equal(dom.langButtons.th.getAttribute('aria-checked'), 'false', 'Failed th selection must be reverted');
    assert.equal(dom.html.lang, 'en', 'documentElement.lang must roll back to en');
    assert.equal(dom.toast.dataset.tone, 'error');
  });

  test('[LOW-3] popup.js: storage.onChanged ignores non-sync/local areas and reconciles via loadSettings() when newValue is undefined', async () => {
    const env = createMockBrowserEnv({
      uiLanguage: 'en-US',
      systemPrefersDark: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
          updatedAt: 100,
        },
      },
      initialLocalExtStorage: {
        bdmSettings: {
          mode: 'off',
          theme: 'dim',
          dimMedia: true,
          showQuickToggle: false,
          lang: 'th',
          updatedAt: 50,
        },
      },
    });
    const dom = buildPopupDom(env.document);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(POPUP_JS_SRC, 'popup.js');
    await flushMicrotasks();

    // 1. Non-sync/local areaName (e.g. 'managed') MUST be ignored
    env.chrome.storage.onChanged._emit(
      {
        bdmSettings: {
          newValue: { mode: 'off', theme: 'oled', dimMedia: true, showQuickToggle: false, lang: 'th' },
        },
      },
      'managed'
    );
    assert.equal(dom.modeButtons.on.getAttribute('aria-checked'), 'true');
    assert.equal(dom.themeButtons.midnight.getAttribute('aria-checked'), 'true');
    assert.equal(dom.langButtons.auto.getAttribute('aria-checked'), 'true');

    // 2. Sync key deleted (newValue === undefined) -> reconciles via loadSettings() and picks surviving local record
    delete env.syncData.bdmSettings;
    const getsBefore = env.stats().localGetCalls;
    env.chrome.storage.onChanged._emit(
      { bdmSettings: { oldValue: { mode: 'on' }, newValue: undefined } },
      'sync'
    );
    await flushMicrotasks();

    assert.equal(env.stats().localGetCalls, getsBefore + 1, 'Must reconcile via loadSettings()');
    assert.equal(dom.modeButtons.off.getAttribute('aria-checked'), 'true');
    assert.equal(dom.themeButtons.dim.getAttribute('aria-checked'), 'true');
    assert.equal(dom.langButtons.th.getAttribute('aria-checked'), 'true');
    assert.equal(dom.html.lang, 'th');
    assert.equal(dom.dimMediaInput.checked, true);
    assert.equal(dom.quickToggleInput.checked, false);

    // 3. Valid live update from sync updates UI immediately
    env.chrome.storage.onChanged._emit(
      {
        bdmSettings: {
          newValue: { mode: 'auto', theme: 'oled', dimMedia: false, showQuickToggle: true, lang: 'en' },
        },
      },
      'sync'
    );
    assert.equal(dom.modeButtons.auto.getAttribute('aria-checked'), 'true');
    assert.equal(dom.themeButtons.oled.getAttribute('aria-checked'), 'true');
    assert.equal(dom.langButtons.en.getAttribute('aria-checked'), 'true');
    assert.equal(dom.html.lang, 'en');
    assert.equal(dom.statusPill.dataset.state, 'auto-dark');
  });

  test('popup.js: clicking controls, keyboard nav (including #lang-group), and reset button persist and restore 5-key DEFAULTS', async () => {
    const env = createMockBrowserEnv({
      uiLanguage: 'en-US',
      systemPrefersDark: true,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'on',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
          updatedAt: 100,
        },
      },
    });
    const dom = buildPopupDom(env.document);

    env.runScript(CONFIG_SRC, 'shared/config.js');
    env.runScript(I18N_SRC, 'shared/i18n.js');
    env.runScript(POPUP_JS_SRC, 'popup.js');
    await flushMicrotasks();

    // Click mode: off
    dom.modeButtons.off.click();
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.mode, 'off');
    assert.equal(env.localData.bdmSettings.mode, 'off');
    assert.equal(dom.html.dataset.popupTheme, 'light');
    assert.equal(dom.statusPill.dataset.state, 'off');
    assert.equal(dom.toast.classList.contains('is-visible'), true);
    assert.equal(dom.toast.dataset.tone, 'ok');
    assert.equal(dom.toast.textContent, 'Saved');

    // Click theme: oled
    dom.themeButtons.oled.click();
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.theme, 'oled');
    assert.equal(dom.html.dataset.themePreset, 'oled');

    // ArrowRight wraps 'off' -> 'on'
    dom.modeGroup.dispatchEvent({ type: 'keydown', key: 'ArrowRight', target: dom.modeButtons.off });
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.mode, 'on');
    assert.equal(dom.modeButtons.on.getAttribute('aria-checked'), 'true');

    // Keyboard nav on #lang-group: ArrowLeft wraps 'auto' -> 'th'
    dom.langGroup.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', target: dom.langButtons.auto });
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.lang, 'th');
    assert.equal(dom.langButtons.th.getAttribute('aria-checked'), 'true');
    assert.equal(dom.html.lang, 'th');

    // Switches
    dom.dimMediaInput.checked = true;
    dom.dimMediaInput.dispatchEvent({ type: 'change' });
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.dimMedia, true);

    dom.quickToggleInput.checked = false;
    dom.quickToggleInput.dispatchEvent({ type: 'change' });
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.showQuickToggle, false);

    // Reset button restores all 5 DEFAULTS (including lang: 'auto' -> 'en' on en-US browser)
    dom.resetBtn.click();
    await flushMicrotasks();
    assert.equal(env.syncData.bdmSettings.mode, 'on');
    assert.equal(env.syncData.bdmSettings.theme, 'midnight');
    assert.equal(env.syncData.bdmSettings.dimMedia, false);
    assert.equal(env.syncData.bdmSettings.showQuickToggle, true);
    assert.equal(env.syncData.bdmSettings.lang, 'auto');
    assert.equal(dom.html.lang, 'en');
    assert.equal(dom.html.dataset.popupTheme, 'dark');
    assert.equal(dom.html.dataset.themePreset, 'midnight');
    assert.equal(dom.statusPill.dataset.state, 'on');
    assert.equal(dom.statusPill.textContent, 'Active');
    assert.equal(dom.langButtons.auto.getAttribute('aria-checked'), 'true');
    assert.equal(dom.dimMediaInput.checked, false);
    assert.equal(dom.quickToggleInput.checked, true);
    assert.equal(dom.toast.textContent, 'Defaults restored');
    assert.equal(dom.toast.dataset.tone, 'ok');
  });

  test('popup.js: Global EN/TH i18n (en-US auto -> EN, th-TH auto -> TH) and live language switch via #lang-group data-lang="th"', async () => {
    // 1. en-US + lang: 'auto' -> renders English; clicking #lang-group data-lang="th" switches DOM, pill, and toast to Thai
    const envEn = createMockBrowserEnv({
      uiLanguage: 'en-US',
      systemPrefersDark: false,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'auto',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
          updatedAt: 100,
        },
      },
    });
    const domEn = buildPopupDom(envEn.document);
    envEn.runScript(CONFIG_SRC, 'shared/config.js');
    envEn.runScript(I18N_SRC, 'shared/i18n.js');
    envEn.runScript(POPUP_JS_SRC, 'popup.js');
    await flushMicrotasks();

    assert.equal(domEn.html.lang, 'en');
    assert.equal(domEn.html.getAttribute('lang'), 'en');
    assert.equal(domEn.modeLabel.textContent, 'Mode');
    assert.equal(domEn.themeLabel.textContent, 'Dark Theme Style');
    assert.equal(domEn.langLabel.textContent, 'Language');
    assert.equal(domEn.resetBtn.textContent, 'Reset');
    assert.equal(domEn.statusPill.textContent, 'Auto (Light)');
    assert.equal(domEn.themeHint.textContent, 'System is in light mode');

    // Click #lang-group data-lang="th"
    domEn.langButtons.th.click();
    await flushMicrotasks();

    assert.equal(envEn.syncData.bdmSettings.lang, 'th');
    assert.equal(envEn.localData.bdmSettings.lang, 'th');
    assert.equal(domEn.html.lang, 'th');
    assert.equal(domEn.html.getAttribute('lang'), 'th');
    assert.equal(domEn.langButtons.th.getAttribute('aria-checked'), 'true');
    assert.equal(domEn.langButtons.auto.getAttribute('aria-checked'), 'false');
    assert.equal(domEn.modeLabel.textContent, 'โหมดการทำงาน');
    assert.equal(domEn.themeLabel.textContent, 'สไตล์ธีมมืด');
    assert.equal(domEn.comfortLabel.textContent, 'ตัวเลือกเสริม');
    assert.equal(domEn.langLabel.textContent, 'ภาษา');
    assert.equal(domEn.shortcutLabel.textContent, 'คีย์ลัดบนเว็บ');
    assert.equal(domEn.resetBtn.textContent, 'รีเซ็ตค่าเริ่มต้น');
    assert.equal(domEn.statusPill.textContent, 'ตามระบบ (สว่าง)');
    assert.equal(domEn.themeHint.textContent, 'ระบบกำลังใช้โหมดสว่าง');
    assert.equal(domEn.toast.classList.contains('is-visible'), true);
    assert.equal(domEn.toast.dataset.tone, 'ok');
    assert.equal(domEn.toast.textContent, 'บันทึกแล้ว');

    // 2. th-TH + lang: 'auto' -> renders Thai automatically out of the box
    const envTh = createMockBrowserEnv({
      uiLanguage: 'th-TH',
      systemPrefersDark: false,
      initialSyncStorage: {
        bdmSettings: {
          mode: 'auto',
          theme: 'midnight',
          dimMedia: false,
          showQuickToggle: true,
          lang: 'auto',
          updatedAt: 100,
        },
      },
    });
    const domTh = buildPopupDom(envTh.document);
    envTh.runScript(CONFIG_SRC, 'shared/config.js');
    envTh.runScript(I18N_SRC, 'shared/i18n.js');
    envTh.runScript(POPUP_JS_SRC, 'popup.js');
    await flushMicrotasks();

    assert.equal(domTh.html.lang, 'th');
    assert.equal(domTh.langButtons.auto.getAttribute('aria-checked'), 'true');
    assert.equal(domTh.modeLabel.textContent, 'โหมดการทำงาน');
    assert.equal(domTh.statusPill.textContent, 'ตามระบบ (สว่าง)');
    assert.equal(domTh.themeHint.textContent, 'ระบบกำลังใช้โหมดสว่าง');
    assert.equal(domTh.resetBtn.textContent, 'รีเซ็ตค่าเริ่มต้น');

    // Override to English on Thai browser, then reset back to Thai auto
    domTh.langButtons.en.click();
    await flushMicrotasks();
    assert.equal(domTh.html.lang, 'en');
    assert.equal(domTh.statusPill.textContent, 'Auto (Light)');
    assert.equal(domTh.toast.textContent, 'Saved');

    domTh.resetBtn.click();
    await flushMicrotasks();
    assert.equal(envTh.syncData.bdmSettings.lang, 'auto');
    assert.equal(domTh.html.lang, 'th');
    assert.equal(domTh.toast.textContent, 'รีเซ็ตเป็นค่าเริ่มต้นแล้ว');
  });
});

// ============================================================================
// SUITE 6: Store Package & Promo Assets Verification
// ============================================================================

suite('6. Store Package & Promo Assets Verification', () => {
  test('dist/bilibili-dark-mode-v1.0.0.zip exists, starts with PK\\x03\\x04, and contains exact 14 runtime files with POSIX / paths and zero forbidden entries', () => {
    const zipPath = path.join(DIST_DIR, 'bilibili-dark-mode-v1.0.0.zip');
    assert.ok(fs.existsSync(zipPath), `Store ZIP missing at ${zipPath}`);

    const buf = fs.readFileSync(zipPath);
    assert.ok(buf.length >= 22, 'Store ZIP too small to be a valid archive');

    // Leading Local File Header magic PK\x03\x04
    assert.deepEqual(
      buf.subarray(0, 4),
      Buffer.from([0x50, 0x4b, 0x03, 0x04]),
      'ZIP must start with PK\\x03\\x04 magic bytes'
    );

    // Locate End of Central Directory (EOCD signature 0x06054b50)
    const minEocdOffset = Math.max(0, buf.length - 22 - 65535);
    let eocdOffset = -1;
    for (let pos = buf.length - 22; pos >= minEocdOffset; pos -= 1) {
      if (buf.readUInt32LE(pos) === 0x06054b50) {
        const commentLen = buf.readUInt16LE(pos + 20);
        if (pos + 22 + commentLen === buf.length) {
          eocdOffset = pos;
          break;
        }
      }
    }
    assert.notEqual(eocdOffset, -1, 'ZIP missing valid End of Central Directory record');

    const totalEntries = buf.readUInt16LE(eocdOffset + 10);
    const centralDirSize = buf.readUInt32LE(eocdOffset + 12);
    const centralDirOffset = buf.readUInt32LE(eocdOffset + 16);
    assert.equal(totalEntries, 14, `Expected exactly 14 entries in store ZIP, got ${totalEntries}`);
    assert.ok(
      centralDirOffset + centralDirSize <= eocdOffset,
      'Central directory bounds exceed EOCD offset'
    );

    const forbiddenPrefixes = ['tests/', 'scripts/', 'store/', 'dist/', '.git/'];
    const forbiddenExact = new Set(['README.md', '.gitignore', 'package.json']);
    const expectedFiles = [
      '_locales/en/messages.json',
      '_locales/th/messages.json',
      'content.js',
      'dark-mode.css',
      'icons/icon128.png',
      'icons/icon16.png',
      'icons/icon32.png',
      'icons/icon48.png',
      'manifest.json',
      'popup.css',
      'popup.html',
      'popup.js',
      'shared/config.js',
      'shared/i18n.js',
    ];

    const actualEntries = [];
    let cursor = centralDirOffset;
    for (let i = 0; i < totalEntries; i += 1) {
      assert.equal(
        buf.readUInt32LE(cursor),
        0x02014b50,
        `Invalid Central Directory header signature at entry ${i}`
      );
      const method = buf.readUInt16LE(cursor + 10);
      const compSize = buf.readUInt32LE(cursor + 20);
      const uncompSize = buf.readUInt32LE(cursor + 24);
      const nameLen = buf.readUInt16LE(cursor + 28);
      const extraLen = buf.readUInt16LE(cursor + 30);
      const commentLen = buf.readUInt16LE(cursor + 32);
      const localOffset = buf.readUInt32LE(cursor + 42);

      const entryName = buf.subarray(cursor + 46, cursor + 46 + nameLen).toString('utf8');
      cursor += 46 + nameLen + extraLen + commentLen;

      assert.equal(entryName.includes('\\'), false, `ZIP entry must use POSIX / separators, got: ${entryName}`);
      assert.equal(entryName.startsWith('/'), false, `ZIP entry must be relative, got: ${entryName}`);
      assert.equal(entryName.includes('..'), false, `ZIP entry must not contain "..", got: ${entryName}`);
      assert.equal(
        forbiddenExact.has(entryName) || forbiddenPrefixes.some((p) => entryName.startsWith(p)),
        false,
        `ZIP must not contain non-runtime file: ${entryName}`
      );

      // Verify local header and inflate payload matches file on disk byte-for-byte
      assert.equal(buf.readUInt32LE(localOffset), 0x04034b50, `Invalid local header for ${entryName}`);
      const localNameLen = buf.readUInt16LE(localOffset + 26);
      const localExtraLen = buf.readUInt16LE(localOffset + 28);
      const dataStart = localOffset + 30 + localNameLen + localExtraLen;
      const payload = buf.subarray(dataStart, dataStart + compSize);
      const inflated = method === 8 ? zlib.inflateRawSync(payload) : method === 0 ? payload : null;
      assert.ok(inflated, `Unsupported ZIP compression method ${method} on ${entryName}`);
      assert.equal(inflated.length, uncompSize, `Uncompressed size mismatch for ${entryName}`);

      const diskData = fs.readFileSync(path.join(ROOT_DIR, ...entryName.split('/')));
      assert.equal(
        Buffer.compare(inflated, diskData),
        0,
        `ZIP payload for ${entryName} does not match file on disk`
      );

      actualEntries.push(entryName);
    }

    assert.deepEqual(
      actualEntries.slice().sort(),
      expectedFiles,
      'Store ZIP must contain the exact 14 runtime files'
    );
  });

  test('all 3 Store PNG assets have valid PNG headers, exact dimensions, and 24-bit RGB (bitDepth=8, colorType=2, NO alpha)', () => {
    const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
    const expectedAssets = [
      { file: 'screenshot-1280x800.png', width: 1280, height: 800 },
      { file: 'promo-small-440x280.png', width: 440, height: 280 },
      { file: 'promo-marquee-1400x560.png', width: 1400, height: 560 },
    ];

    for (const spec of expectedAssets) {
      const fullPath = path.join(STORE_DIR, spec.file);
      assert.ok(fs.existsSync(fullPath), `Store PNG missing: store/${spec.file}`);

      const buf = fs.readFileSync(fullPath);
      assert.ok(buf.length >= 33, `store/${spec.file} too small to be a valid PNG`);
      assert.deepEqual(buf.subarray(0, 8), PNG_MAGIC, `store/${spec.file} invalid PNG signature`);

      const ihdrLen = buf.readUInt32BE(8);
      const ihdrType = buf.subarray(12, 16).toString('ascii');
      assert.equal(ihdrLen, 13, `store/${spec.file} IHDR chunk length must be 13`);
      assert.equal(ihdrType, 'IHDR', `store/${spec.file} first chunk must be IHDR`);

      const width = buf.readUInt32BE(16);
      const height = buf.readUInt32BE(20);
      const bitDepth = buf[24];
      const colorType = buf[25];

      assert.equal(width, spec.width, `store/${spec.file} width mismatch: got ${width}, expected ${spec.width}`);
      assert.equal(height, spec.height, `store/${spec.file} height mismatch: got ${height}, expected ${spec.height}`);
      assert.equal(bitDepth, 8, `store/${spec.file} bitDepth must be 8 (24-bit RGB), got ${bitDepth}`);
      assert.equal(
        colorType,
        2,
        `store/${spec.file} colorType must be 2 (24-bit RGB, NO alpha), got ${colorType}`
      );

      // Walk PNG chunks to verify integrity, NO tRNS alpha chunk, and proper IEND termination
      let offset = 8;
      let sawIend = false;
      while (offset + 12 <= buf.length) {
        const chunkLen = buf.readUInt32BE(offset);
        const chunkType = buf.subarray(offset + 4, offset + 8).toString('ascii');
        assert.notEqual(chunkType, 'tRNS', `store/${spec.file} must not contain a tRNS transparency chunk`);
        offset += 12 + chunkLen;
        if (chunkType === 'IEND') {
          sawIend = true;
          break;
        }
      }
      assert.equal(sawIend, true, `store/${spec.file} missing valid IEND chunk`);
      assert.equal(offset, buf.length, `store/${spec.file} has trailing garbage after IEND`);
    }
  });
});

// ============================================================================
// Execute All Suites
// ============================================================================

async function main() {
  let passed = 0;
  let failed = 0;
  const startMs = Date.now();

  for (const s of suites) {
    console.log(`\n[${s.name}]`);
    for (const t of s.tests) {
      try {
        await t.fn();
        passed += 1;
        console.log(`  PASS  ${t.name}`);
      } catch (err) {
        failed += 1;
        console.error(`  FAIL  ${t.name}`);
        console.error(`        ${err && err.stack ? err.stack.replace(/\n/g, '\n        ') : err}`);
      }
    }
  }

  const elapsedMs = Date.now() - startMs;
  const total = passed + failed;

  console.log('\n' + '='.repeat(68));
  console.log(`Test Summary: ${passed}/${total} passed, ${failed} failed (${elapsedMs}ms)`);
  console.log('='.repeat(68));

  if (failed > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error('Fatal test runner error:', err);
  process.exitCode = 1;
});
