# BiliBili Dark Mode

**Global Dark Mode Browser Extension (Manifest V3) for `bilibili.tv`**  
[English](#english) · [ภาษาไทย](#ภาษาไทย) · [Download Latest Release](https://github.com/skszone01/bilibili-dark-mode/releases/latest) · [Privacy Policy](store/PRIVACY_POLICY.md)

![BiliBili Dark Mode Banner](store/promo-marquee-1400x560.png)

---

## English

A lightweight, privacy-first **Manifest V3** browser extension that brings a refined dark interface to **BiliBili** (`https://*.bilibili.tv/*`) with **Zero-FOUC** (no white flash), true-color video playback, BiliBili's signature `#06B6F2` accent, and built-in **English / Thai** localization.

![BiliBili Dark Mode Watch Page & Popup Preview](store/screenshot-1280x800.png)

### Key Features

- **3 Curated Dark Themes**
  - **Midnight (`#121418`)** — Crisp deep dark gray with signature cyan accents *(default)*.
  - **Soft Dim (`#1a1d24`)** — Gentle blue-gray palette crafted for comfortable long viewing sessions.
  - **OLED Black (`#000000`)** — Pure pitch-black theme tailored for OLED displays.
- **3 Operating Modes**: Switch seamlessly between **Always On**, **Auto** *(tracks your OS Dark/Light preference in real time)*, and **Off**.
- **Zero-FOUC (No White Flash)**: Applies styling synchronously at `document_start` using a tiny pre-paint state cache so pages never flash bright white during loads or navigation.
- **True-Color Video & Subtitles**: Never applies global CSS `invert` filters to `#bilibiliPlayer`, `<video>`, `<canvas>`, or subtitles. Includes a separate **Dim Thumbnails** toggle to soften cover brightness without affecting video playback.
- **Fast Switching Everywhere**: Optional **Header Quick Toggle** button directly inside the BiliBili navbar plus an instant **`Alt + Shift + D`** keyboard shortcut.
- **Global English + Thai i18n**: Follows your browser language automatically via Chrome's `_locales` (`en` default + `th`) and includes an instant **Auto / EN / ไทย** language switcher directly in the popup.
- **Least-Privilege MV3 Architecture**: Zero background service worker, zero external scripts or fonts, zero analytics, and zero network requests.

### Supported Scope

Active strictly on **`https://*.bilibili.tv/*`** (HTTPS only), covering:
- Home & localized landing pages (`/en`, `/th`, etc.)
- Anime & video playback pages (`/play/...`, `/video/...`)
- Playlists, anime categories, and search pages

### Installation

#### Option 1: Download from GitHub Releases *(Free — Chrome, Brave, Edge, Vivaldi, Opera)*
1. Go to [**Releases**](https://github.com/skszone01/bilibili-dark-mode/releases/latest) and download `bilibili-dark-mode-v1.0.0.zip`.
2. Unzip the archive to a permanent folder on your computer.
3. Open your browser's extensions page:
   - **Chrome**: `chrome://extensions`
   - **Brave**: `brave://extensions`
   - **Edge**: `edge://extensions`
4. Enable **Developer mode** (top right).
5. Click **Load unpacked** and select the unzipped folder.
6. Pin **BiliBili Dark Mode** to your toolbar and open/refresh `https://www.bilibili.tv`.

#### Option 2: Clone & Load Locally *(Development)*
```bash
git clone https://github.com/skszone01/bilibili-dark-mode.git
```
Then load the cloned folder via **Load unpacked** in `chrome://extensions`, `brave://extensions`, or `edge://extensions`.

### Usage

- **Settings Popup**: Click the toolbar icon to switch modes (**Always On** / **Auto** / **Off**), choose a dark theme (**Midnight** / **Soft Dim** / **OLED Black**), toggle **Dim Thumbnails** or **Header Quick Toggle**, switch UI language (**Auto** / **EN** / **ไทย**), or click **Reset to defaults**.
- **Header Quick Toggle**: Click the sun/moon button in the BiliBili top navbar to toggle dark mode instantly.
- **Keyboard Shortcut**: Press **`Alt + Shift + D`** on any `bilibili.tv` page to toggle dark mode (syncs immediately with the popup).

### Development, Testing & Store Packaging

Requires Node.js (zero npm dependencies):

```powershell
# Run the full automated test suite
node tests/run_tests.mjs

# Build the clean Chrome Web Store & Edge Add-ons ZIP package
node scripts/build_store_zip.mjs

# Regenerate all 4 PNG extension icons (16 / 32 / 48 / 128 px)
node scripts/generate_icons.mjs
```

`node scripts/build_store_zip.mjs` generates `dist/bilibili-dark-mode-v<version>.zip` containing strictly the 14 runtime files with verified POSIX `/` paths, UTF-8 flags, and CRC32 checksums.

### Project Structure

| Path | Role |
|---|---|
| `manifest.json` | Manifest V3 declaration (`default_locale: "en"`, least-privilege permissions, strict CSP) |
| `_locales/en/messages.json` | Chrome i18n messages — English (Global primary) |
| `_locales/th/messages.json` | Chrome i18n messages — Thai |
| `shared/config.js` | Defaults, strict schema sanitization, and split-brain-safe storage read/write |
| `shared/i18n.js` | Locale resolution (`auto` / `en` / `th`) and shared runtime translations |
| `dark-mode.css` | Scoped dark theme styles for Midnight, Soft Dim, and OLED Black |
| `content.js` | `document_start` Zero-FOUC applier, navbar quick toggle, and `Alt+Shift+D` shortcut |
| `popup.html` / `popup.css` / `popup.js` | Settings popup with adaptive dark/light UI and instant EN/TH switcher |
| `icons/` | PNG extension icons (16, 32, 48, and 128 px) |
| `scripts/build_store_zip.mjs` | Zero-dependency Store ZIP packager with built-in archive verifier |
| `scripts/generate_icons.mjs` | Zero-dependency PNG icon generator |
| `store/` | Store listing copy, bilingual Privacy Policy, publishing guide, and promo graphics |
| `tests/run_tests.mjs` | Zero-dependency automated security, CSS, config, i18n, and DOM simulation test suite |

### Security & Privacy

- **Strict HTTPS Scope (`https://*.bilibili.tv/*`)**: Never runs on non-BiliBili sites or insecure HTTP pages.
- **Minimal Permissions (`storage` only)**: Stores only your 5 UI preference values locally (`mode`, `theme`, `dimMedia`, `showQuickToggle`, `lang`).
- **Zero Network Requests & Zero Tracking**: No telemetry, no analytics, no remote scripts, no external CDN fonts.
- **Strict CSP & DOM Hygiene**: `script-src 'self'; object-src 'none'`, zero inline scripts, and zero `innerHTML`.
- Read the full bilingual privacy policy in [`store/PRIVACY_POLICY.md`](store/PRIVACY_POLICY.md).

---

## ภาษาไทย

ส่วนเสริมเบราว์เซอร์ (**Manifest V3**) ที่เบา รวดเร็ว และเน้นความเป็นส่วนตัว สำหรับเปลี่ยนเว็บไซต์ **BiliBili** (`https://*.bilibili.tv/*`) เป็นโหมดมืดที่อ่านสบายตา คงสีจริงของเครื่องเล่นวิดีโอและอัตลักษณ์สีฟ้า `#06B6F2` พร้อมระบบป้องกันหน้าจอกะพริบขาว (**Zero-FOUC**) และรองรับภาษา **อังกฤษ / ไทย** เต็มรูปแบบ

### คุณสมบัติเด่น

- **3 สไตล์โทนมืด**:
  - **Midnight (`#121418`)** — ดำเทาเข้มคมชัด *(ค่าเริ่มต้น)*
  - **Soft Dim (`#1a1d24`)** — โทนเทาอมน้ำเงินนุ่มนวลถนอมสายตา
  - **OLED Black (`#000000`)** — ดำสนิทเหมาะสำหรับหน้าจอ OLED
- **3 โหมดการทำงาน**: เลือก **เปิดตลอด**, **ตามระบบ (OS Dark/Light Mode)** หรือ **ปิด** ได้ทันที
- **Zero-FOUC (ไม่กะพริบขาว)**: ทำงานตั้งแต่ `document_start` ด้วยแคชสถานะขนาดเล็ก เพื่อลดอาการหน้าจอกะพริบสีขาวขณะโหลดหรือเปลี่ยนหน้า
- **คงสีจริงของวิดีโอและคำบรรยาย**: ไม่ใช้ฟิลเตอร์กลับสี (`invert`) กับตัวเล่นวิดีโอและซับไตเติล พร้อมตัวเลือก **ลดความสว่างภาพปก** แยกต่างหาก
- **สลับโหมดทันใจทุกที่**: มีปุ่มสลับโหมดด่วนบนแถบหัวเว็บของ BiliBili (เปิด/ปิดการแสดงผลได้) และคีย์ลัด **`Alt + Shift + D`**
- **รองรับ 2 ภาษาอัตโนมัติ + สลับได้ทันที**: ตรวจจับภาษาเบราว์เซอร์อัตโนมัติผ่าน `_locales` (`en` / `th`) พร้อมปุ่มสลับภาษา **อัตโนมัติ / EN / ไทย** ในหน้าต่าง Popup
- **ปลอดภัยและเป็นส่วนตัว (MV3)**: ไม่มี Background Service Worker ไม่มีสคริปต์ภายนอก ไม่ติดตามผู้ใช้ และไม่มีการส่งข้อมูลออกนอกเครื่อง

### วิธีติดตั้ง (ฟรีจาก GitHub Releases — Chrome / Brave / Edge)

1. ไปที่หน้า [**Releases**](https://github.com/skszone01/bilibili-dark-mode/releases/latest) แล้วดาวน์โหลดไฟล์ `bilibili-dark-mode-v1.0.0.zip`
2. แตกไฟล์ `.zip` เก็บไว้ในโฟลเดอร์ถาวรบนเครื่อง
3. เปิดหน้าจัดการส่วนเสริมของเบราว์เซอร์:
   - **Brave**: `brave://extensions`
   - **Chrome**: `chrome://extensions`
   - **Edge**: `edge://extensions`
4. เปิดสวิตช์ **Developer mode (โหมดนักพัฒนาซอฟต์แวร์)** ที่มุมขวาบน
5. กดปุ่ม **Load unpacked (โหลดส่วนขยายที่แตกไฟล์แล้ว)** แล้วเลือกโฟลเดอร์ที่แตกไฟล์ไว้
6. ปักหมุดไอคอน **BiliBili Dark Mode** บนแถบเครื่องมือ แล้วเปิดหรือรีเฟรช `https://www.bilibili.tv`

### คำสั่งสำหรับพัฒนา ทดสอบ และแพ็กขึ้น Store

```powershell
# รันชุดทดสอบอัตโนมัติ (50 เคส)
node tests/run_tests.mjs

# แพ็กไฟล์ ZIP สำหรับปล่อย Release หรืออัปโหลดขึ้น Store
node scripts/build_store_zip.mjs

# สร้างไฟล์ไอคอน PNG ทั้ง 4 ขนาด (16 / 32 / 48 / 128 px) ใหม่
node scripts/generate_icons.mjs
```

ดูรายละเอียดขั้นตอนการอัปโหลดขึ้น **Chrome Web Store** และ **Microsoft Edge Add-ons** เพิ่มเติมได้ที่ [`store/PUBLISH_GUIDE.md`](store/PUBLISH_GUIDE.md), นโยบายความเป็นส่วนตัวที่ [`store/PRIVACY_POLICY.md`](store/PRIVACY_POLICY.md) และสัญญาอนุญาตใช้งานที่ [`LICENSE`](LICENSE) (MIT License)
