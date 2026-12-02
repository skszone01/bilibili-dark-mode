# Publishing Guide — Chrome Web Store & Microsoft Edge Add-ons

คู่มือขั้นตอนการแพ็กไฟล์และอัปโหลด **BiliBili Dark Mode** ขึ้น **Chrome Web Store** (รองรับ Chrome, Brave, Vivaldi, Opera, Arc) และ **Microsoft Edge Add-ons** (ฟรี \$0) พร้อมเวอร์ชันภาษาอังกฤษ

---

## Step 1: Verify Tests & Build the Clean Store ZIP / ขั้นตอนที่ 1: ทดสอบและสร้างไฟล์ ZIP สำหรับอัปโหลด

Run both commands from `d:\DEV\bilibili-dark-mode`:

```powershell
# 1. Run automated test suite / รันชุดทดสอบอัตโนมัติให้ผ่าน 100%
node tests/run_tests.mjs

# 2. Build the zero-dependency store ZIP / สร้างไฟล์ ZIP ที่มีเฉพาะไฟล์ runtime 14 ไฟล์
node scripts/build_store_zip.mjs
```

Expected output / ผลลัพธ์ที่ได้:
- File created: `dist/bilibili-dark-mode-v1.0.0.zip`
- Contains **only** the 14 runtime files (`manifest.json`, `_locales/en/messages.json`, `_locales/th/messages.json`, `shared/config.js`, `shared/i18n.js`, `content.js`, `dark-mode.css`, `popup.html`, `popup.css`, `popup.js`, and 4 PNG icons).
- Automatically verified for `PK\x03\x04` magic bytes, UTF-8 POSIX `/` paths, CRC32 integrity, and zero dev/test files (`tests/`, `scripts/`, `store/`, `dist/`, `README.md`).

> **Tip / เคล็ดลับ:** You can test the unpacked ZIP directly before uploading by extracting `dist/bilibili-dark-mode-v1.0.0.zip` to a temporary folder and loading it via `chrome://extensions` → **Load unpacked**.

---

## Step 2: Host Privacy Policy & Prepare Store Graphics / ขั้นตอนที่ 2: เตรียมลิงก์นโยบายความเป็นส่วนตัวและภาพโปรโมต

### 2.1 Public HTTPS Privacy Policy URL
Both Chrome Web Store and Microsoft Edge Add-ons require a public HTTPS URL for your privacy policy:
1. Push this repository (including `store/PRIVACY_POLICY.md`) to a public GitHub repository.
2. Use either:
   - GitHub Blob/Raw link: `https://github.com/<your-username>/<repo>/blob/main/store/PRIVACY_POLICY.md`
   - Or GitHub Pages URL: `https://<your-username>.github.io/<repo>/store/PRIVACY_POLICY.html`

### 2.2 Required 24-bit RGB PNG Store Graphics (No Alpha)
Verify the generated promotional images inside `store/` before uploading:
- **Screenshot (`1280 × 800` px)** — 24-bit RGB PNG (no transparency)
- **Small Promo Tile (`440 × 280` px)** — 24-bit RGB PNG (no transparency)
- **Marquee Promo Tile (`1400 × 560` px)** — 24-bit RGB PNG (optional, recommended for featuring)
- **Store Icon (`128 × 128` px)** — `icons/icon128.png`

> **หมายเหตุสำคัญสำหรับ Chrome Web Store:** ภาพ Screenshot และ Promo Tile ต้องเป็นไฟล์ PNG แบบ **24-bit RGB (ไม่มีพื้นหลังโปร่งใส/Alpha channel)** หรือ JPEG เท่านั้น มิฉะนั้นระบบจะแจ้งเตือนตอนอัปโหลด

---

## Step 3: Publish to Chrome Web Store / ขั้นตอนที่ 3: เผยแพร่บน Chrome Web Store

Publishing on Chrome Web Store automatically serves **Google Chrome, Brave, Vivaldi, Opera, Arc**, and most Chromium browsers.

1. Open the Chrome Web Store Developer Dashboard:  
   `https://chrome.google.com/webstore/devconsole`
2. **Developer Account Setup / สมัครบัญชีนักพัฒนา:**
   - Sign in with a Google account with **2-Step Verification (2FA)** enabled.
   - Pay the one-time **\$5 USD** registration fee (จ่ายครั้งเดียวตลอดชีพ ลงได้สูงสุด 20 ส่วนเสริม) and fill out your verified contact email in the **Account** tab.
3. **Upload Package / อัปโหลดไฟล์ ZIP:**
   - Click **+ New Item** → upload `dist/bilibili-dark-mode-v1.0.0.zip`.
4. **Store Listing Tab / แท็บข้อมูลหน้าร้านค้า:**
   - Copy English (`en`) primary title, short description, and detailed description from `store/STORE_LISTING.md`.
   - Add Thai (`th`) localized listing from `store/STORE_LISTING.md` (Chrome Web Store detects `_locales/en` and `_locales/th` automatically).
   - Select Category: **Make Chrome Yours → Appearance** *(or Accessibility)*.
   - Upload `icons/icon128.png`, the `1280×800` screenshot, `440×280` small promo tile, and `1400×560` marquee promo tile.
5. **Privacy Practices Tab / แท็บความเป็นส่วนตัว:**
   - Paste **Single Purpose Description** from `store/STORE_LISTING.md`.
   - Paste justifications for **`storage`** and **`https://*.bilibili.tv/*`**.
   - Select **`No, I am not using Remote code`**.
   - Under Data Usage, check **"I do not collect or use user data"** and tick the 3 Limited Use certifications.
   - Paste your public HTTPS URL to `store/PRIVACY_POLICY.md`.
6. **Submit for Review / ส่งตรวจสอบ:**
   - Click **Save Draft** → **Submit for Review**.
   - Typical review time: **1–3 business days** (ใช้เวลาตรวจโดยทั่วไป 1–3 วันทำการ).

---

## Step 4: Publish to Microsoft Edge Add-ons (FREE \$0) / ขั้นตอนที่ 4: เผยแพร่บน Microsoft Edge Add-ons (ฟรีไม่เสียค่าธรรมเนียม)

Microsoft Edge Add-ons accepts the **exact same MV3 ZIP package** and has **\$0 developer registration fee**!

1. Open Microsoft Partner Center for Edge Add-ons:  
   `https://partner.microsoft.com/dashboard/microsoftedge`
2. Sign in with a Microsoft account and enroll in the **Microsoft Edge Program** (**FREE / \$0**, no credit card required).
3. Click **Create new extension** → upload `dist/bilibili-dark-mode-v1.0.0.zip`.
4. **Properties / คุณสมบัติ:**
   - Select Category: **Accessibility** *(or Appearance)*.
   - Paste your public HTTPS **Privacy Policy URL**.
5. **Store Listings / ข้อมูลหน้าร้าน:**
   - Add **English (United States)** as primary listing and **Thai (Thailand)** as localized listing using the exact copy from `store/STORE_LISTING.md`.
   - Upload the `1280×800` screenshot and `440×280` promotional tile.
6. **Availability & Review Notes / การเผยแพร่และหมายเหตุผู้ตรวจ:**
   - Set visibility to **Public** (All markets).
   - In **Notes for certification**, mention:
     ```text
     To test: Visit https://www.bilibili.tv (no login required). The dark theme applies immediately at document_start. Click the toolbar icon to switch modes (Always On / Auto / Off), choose between 3 dark themes (Midnight / Soft Dim / OLED Black), toggle thumbnails dimming or header quick-toggle, or switch popup language (Auto / EN / TH). Press Alt+Shift+D on bilibili.tv to toggle dark mode via keyboard.
     ```
7. Click **Publish**. Review typically takes **1–5 business days**.

---

## Step 5: Optional GitHub Releases & Future Updates / ขั้นตอนที่ 5: แจกจ่ายผ่าน GitHub Releases และวิธีอัปเดตเวอร์ชันใหม่

### Optional: Distribute via GitHub Releases
If you also want power users or Brave/Chromium users to download releases directly from GitHub:
1. Create a Git tag matching `manifest.json` (e.g., `v1.0.0`).
2. Create a GitHub Release and attach `dist/bilibili-dark-mode-v1.0.0.zip`.
3. Include SHA-256 checksum (`Get-FileHash dist\bilibili-dark-mode-v1.0.0.zip -Algorithm SHA256`) in release notes for transparency.

### Future Release Checklist / เช็กลิสต์เมื่อออกเวอร์ชันใหม่ (เช่น v1.1.0)
1. Update `"version"` in `manifest.json` (e.g., `"1.1.0"`).
2. Run `node tests/run_tests.mjs` and confirm 100% pass.
3. Run `node scripts/build_store_zip.mjs` to produce `dist/bilibili-dark-mode-v1.1.0.zip`.
4. Upload the new ZIP under **Package → Upload new package** in both Chrome Web Store Developer Dashboard and Microsoft Partner Center.
