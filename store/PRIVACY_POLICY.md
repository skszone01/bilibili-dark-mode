# Privacy Policy — BiliBili Dark Mode

**Effective Date:** December 2026  
**Applies to:** BiliBili Dark Mode Browser Extension (Chrome Web Store, Microsoft Edge Add-ons, and Chromium-based browsers)  
**Supported Scope:** `https://*.bilibili.tv/*`

---

## English (Primary)

### 1. Summary
**BiliBili Dark Mode** respects your privacy completely. The extension operates **100% locally** in your browser. It does **not** collect, transmit, sell, or share any personal data, browsing activity, or analytics.

### 2. Data We Do NOT Collect
We do **not** collect, store remotely, or process any of the following:
- Personal identifiable information (name, email, account ID, IP address)
- Browsing history, watched videos, search queries, or page contents
- Authentication credentials, session tokens, or cookies
- Telemetry, analytics, crash logs, or usage statistics

### 3. Network Requests & Third Parties
- **Zero Network Requests:** The extension makes **no** outbound network calls (`fetch`, `XMLHttpRequest`, beacons, remote scripts, or external font/CDN requests).
- **Zero Remote Code:** All code and styles are bundled inside the signed extension package under a strict Content Security Policy (`script-src 'self'; object-src 'none'`).
- **Zero Third-Party Sharing:** Because no user data is ever collected, nothing is ever sold, transferred, or shared with third parties.

### 4. Local Preferences Stored on Your Device
To remember your theme choices across sessions and prevent white-screen flicker (Zero-FOUC), the extension stores **only** non-personal UI preferences:

| Storage Area | Key | Data Stored | Purpose |
|---|---|---|---|
| `chrome.storage.sync` & `chrome.storage.local` | `bdmSettings` | `mode` (`on`/`auto`/`off`), `theme` (`midnight`/`dim`/`oled`), `dimMedia` (boolean), `showQuickToggle` (boolean), `lang` (`auto`/`en`/`th`), `updatedAt` (timestamp) | Persist and synchronize your dark mode settings across your browser profile. |
| `bilibili.tv` `localStorage` | `bdm_cached_state_v1` | Non-personal visual & UI state (`mode`, `theme`, `dimMedia`, `showQuickToggle`, `lang`) | Synchronous pre-paint cache at `document_start` to eliminate white flash while loading pages. |

### 5. Permissions Explained
- **`storage`**: Used exclusively to save and load your extension preferences (`bdmSettings`).
- **Content script access to `https://*.bilibili.tv/*`**: Used exclusively to apply dark mode CSS, render the optional navbar quick-toggle button, and listen for the `Alt + Shift + D` keyboard shortcut on HTTPS BiliBili pages. The extension never runs on any other website.

### 6. Data Deletion & User Control
You remain in full control of your local settings at all times:
- Click **Reset** in the extension popup to restore default settings.
- Uninstall the extension from your browser to delete `chrome.storage` data immediately.
- Clear browser site data for `bilibili.tv` to remove the `bdm_cached_state_v1` pre-paint cache.

### 7. Policy Updates & Contact
If this privacy policy is updated in a future release, the revised version will be published in the project repository before release. For privacy questions or bug reports, please open an issue in the extension's official repository or use the support link on the store listing page.

---

## ภาษาไทย (Thai)

### 1. สรุปภาพรวม
ส่วนเสริม **BiliBili Dark Mode** ให้ความสำคัญกับความเป็นส่วนตัวของผู้ใช้เป็นอันดับแรก ตัวส่วนเสริมทำงาน **ภายในเบราว์เซอร์ของคุณ 100%** โดย **ไม่มี** การเก็บข้อมูลส่วนบุคคล ไม่ติดตามพฤติกรรมการใช้งาน ไม่ส่งข้อมูลออกนอกเครื่อง และไม่แบ่งปันข้อมูลใด ๆ กับบุคคลที่สาม

### 2. ข้อมูลที่เรา "ไม่" เก็บ
ส่วนเสริมนี้ **ไม่เก็บ ไม่บันทึกส่งออก และไม่เข้าถึง** ข้อมูลต่อไปนี้:
- ข้อมูลระบุตัวตนส่วนบุคคล (ชื่อ อีเมล บัญชีผู้ใช้ หมายเลข IP)
- ประวัติการเข้าชม วิดีโอที่ดู คำค้นหา หรือเนื้อหาหน้าเว็บ
- รหัสผ่าน โทเค็นการเข้าสู่ระบบ หรือคุกกี้ของเว็บไซต์
- ข้อมูลสถิติการใช้งาน (Analytics / Telemetry) หรือรายงานข้อผิดพลาดอัตโนมัติ

### 3. การเชื่อมต่อเครือข่ายและบุคคลที่สาม
- **ไม่มีการส่งคำขอเครือข่าย (Zero Network Requests):** ไม่มีการเรียก API ภายนอก ไม่โหลดฟอนต์หรือสคริปต์จาก CDN ภายนอก
- **ไม่มีโค้ดระยะไกล (Zero Remote Code):** โค้ดและสไตล์ทั้งหมดอยู่ในแพ็กเกจส่วนเสริมภายใต้ Content Security Policy ที่เข้มงวด (`script-src 'self'; object-src 'none'`)
- **ไม่ขายหรือส่งต่อข้อมูล:** เนื่องจากไม่มีการเก็บข้อมูลผู้ใช้ จึงไม่มีการขาย โอน หรือแบ่งปันข้อมูลให้บุคคลที่สามใด ๆ ทั้งสิ้น

### 4. การจัดเก็บค่าตั้งค่าเฉพาะในเครื่อง
ส่วนเสริมจะบันทึกเฉพาะค่าตั้งค่าหน้าตาที่ผู้ใช้เลือกไว้ เพื่อให้จดจำธีมและป้องกันอาการหน้าจอกะพริบขาว (Zero-FOUC):
- **`chrome.storage.sync` และ `chrome.storage.local`** (คีย์ `bdmSettings`): เก็บเฉพาะค่า `mode`, `theme`, `dimMedia`, `showQuickToggle`, `lang` และเวลาอัปเดตล่าสุด (`updatedAt`)
- **`localStorage` ของโดเมน `bilibili.tv`** (คีย์ `bdm_cached_state_v1`): เก็บแคชสถานะหน้าตาแบบไม่ระบุตัวตน (`mode`, `theme`, `dimMedia`, `showQuickToggle`, `lang`) เพื่อใช้สลับสีทันทีตั้งแต่ `document_start` ก่อนหน้าเว็บจะเรนเดอร์

### 5. คำอธิบายสิทธิ์ที่ขอใช้งาน
- **`storage`**: ใช้สำหรับบันทึกและอ่านค่าตั้งค่าของส่วนเสริมเท่านั้น
- **ขอบเขตเว็บ `https://*.bilibili.tv/*`**: ใช้สำหรับแสดงผลโหมดมืด ปุ่มสลับโหมดบนแถบหัวเว็บ และคีย์ลัด `Alt + Shift + D` เฉพาะบนเว็บไซต์ BiliBili ที่เป็น HTTPS เท่านั้น ไม่ทำงานบนเว็บไซต์อื่นใด

### 6. การลบข้อมูลและการควบคุมโดยผู้ใช้
- กดปุ่ม **รีเซ็ตค่าเริ่มต้น** ในหน้าต่าง Popup เพื่อล้างค่ากลับเป็นค่าเริ่มต้นได้ทุกเมื่อ
- ถอนการติดตั้งส่วนเสริมเพื่อลบข้อมูลใน `chrome.storage` ออกจากเบราว์เซอร์ทันที
- ล้าง Site Data ของ `bilibili.tv` เพื่อลบแคช `bdm_cached_state_v1`
