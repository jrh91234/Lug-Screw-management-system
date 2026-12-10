# H1 Lug&Screw Production Management System

ระบบจัดการการผลิตสำหรับไลน์ H1 Lug&Screw

**Frontend**: GitHub Pages (สวย ไม่มีแถบแจ้งเตือน)
**Backend API**: Google Apps Script
**Database**: Google Sheets

---

## Features

| ระบบ | รายละเอียด |
|------|-----------|
| กรอกยอดผลิต | เลือกเครื่อง > เลือกสินค้า > กรอกจำนวน (default 1,300) |
| แจ้งซ่อมเครื่องจักร | เลือกเครื่อง > ประเภทปัญหา > ระดับเร่งด่วน |
| Authorization | Login ด้วยรหัส + PIN, 4 roles |
| Dashboard | กราฟ, KPI, แนวโน้ม, Export CSV, **TV Mode** (จอ TV เต็มจอ ยอดผลิตวันนี้ + กราฟยอดลงรายชั่วโมง รีเฟรชทุก 5 นาที เปิดตรงด้วย `pages/dashboard.html?tv=1`) |
| Job Order | สร้าง/ติดตามแผนงานกลาง เชื่อมยอดผลิต งานคัด และ Dashboard |
| Sorting | คลิกหัวตารางเพื่อเรียงข้อมูล |
| สถิติ Alarm (ORC) | บันทึก Alarm จาก HMI > สถิติ Pareto, ตามเครื่อง/กะ, Downtime, แนวโน้มรายวัน |
| Daily Check | ตรวจ Lug & Screw ทุกต้นชั่วโมง (แทนใบ DOMAE sub assy inspection record) > เลือกเครื่อง > ช่วงเวลา > ✓/✗ 2 หัวข้อ, ช่องที่บันทึกแล้วเป็นสีเขียว, พิมพ์ใบตรวจได้, สรุปใน Dashboard |
| OK 1st Part | แท็บที่ 2 ในหน้า Daily Check (แทนใบ Ok 1st Part Workstation Check list, THPLSTL-QA-FRM0-3434) > เลือกเครื่อง > บันทึกก่อนเริ่มงานทุกกะและทุกครั้งที่เปลี่ยนรุ่น 10 หัวข้อ OK/NOK/N/A + ชิ้นงานตัวสุดท้าย, NOK ต้องกรอก recovery plan, หัวหน้ากดยืนยัน, พิมพ์ใบรายเดือนได้ (ชีท Ok1stPartLog) |
| Daily Check Machine | แท็บที่ 3 ในหน้า Daily Check (แทน Google Form "AM : B-TSU09 — Lug & Screw") > เลือกเครื่อง > กะเช้า/ดึก > ตอบ 4 หัวข้อตามฟอร์มเป๊ะ (1. Emergency Stop (AM2), 2. Photo Sensor (AM3), 3. ระบบลม 5-7 bar สเกล 0–8, 4. ระบบลม 1-3 bar สเกล 1–3) + สิ่งผิดปกติ + ผลการตรวจ PASS/FAIL (มีข้อผิดปกติหรือค่าลมนอกสเปค = FAIL อัตโนมัติ) + รหัสพนักงานผู้ตรวจจากผู้ล็อกอิน, ตรวจได้เครื่องละ 1 ครั้งต่อกะ (แก้ได้เฉพาะผู้ตรวจ/หัวหน้า), ดูใบตรวจรายเดือนเครื่องเดียวหรือทุกเครื่องและพิมพ์ได้ · หัวหน้า/แอดมิน **แนบรูปตัวอย่าง** แต่ละหัวข้อได้ (ใช้กับทุกเครื่อง หรือเฉพาะเครื่อง — รูปของเครื่องนั้นใช้ก่อน) ให้คนตรวจเห็นว่าต้องดูจุดไหน กดรูปเพื่อดูขนาดใหญ่ (ชีท MachineCheckLog, MachineCheckPhotos · รูปเก็บใน Drive โฟลเดอร์ MachineCheck) |
| 5ส. ดูดฝุ่น | ตารางเวรตายตัว จ.–ส. ตามกะ (ไม่ระบุชื่อคน) กะละ 1 เครื่อง/วัน (กะ B เยื้องกะ A 3 เครื่อง → ทุกเครื่องได้ 2 ครั้ง/สัปดาห์) > ทำเสร็จถ่ายรูปจากกล้องในหน้าเท่านั้น (แนบไฟล์ไม่ได้, รูปประทับเครื่อง/กะ/เวลา/ชื่อ) > Leader ตรวจรูปแล้วยืนยันหรือตีกลับให้ทำใหม่ (สิทธิ์ `fivesConfirm`), แก้/พิมพ์ตารางเวรได้ · **5ส. หลังเลิกงาน** ทุกกะ จ.–ส. ถ่ายรูปบังคับ 3 รูป (พื้นที่เครื่องจักร / ทางเดิน-จุดถังขยะ / พื้นที่วางของ-พาเลท) จากกล้องในหน้า แล้ว Leader ยืนยันหรือตีกลับเหมือนงานดูดฝุ่น · Leader **ให้คะแนน 0–10** ทุกงานตอนยืนยัน (งานที่ยืนยันก่อนมีระบบคะแนนให้คะแนนย้อนหลัง/แก้คะแนนได้) และดูสรุปคะแนนรายเดือนแยกกะ/รายบุคคล (เฉลี่ย, ไม่ได้ทำ, สุทธิ) ในแท็บตารางเวร (ชีท FiveSSchedule, FiveSLog, FiveSEndLog — คอลัมน์ Score) |
| สถานะเครื่องจักร | Real-time, auto-refresh 60 วินาที |
| Admin Panel | จัดการพนักงาน/เครื่องจักร/สินค้า |

## Roles

| Role | สิทธิ์ |
|------|-------|
| viewer | ดู Dashboard เท่านั้น |
| operator | กรอกยอด, แจ้งซ่อม, ดูสถานะเครื่อง |
| maintenance | + อัพเดทสถานะซ่อม |
| supervisor | + Dashboard, Export CSV, จัดการ Job Order |
| admin | + จัดการพนักงาน/เครื่องจักร/สินค้า/Job Order |

## Products (BOM)

| Level | Part Number | Description | Supplier |
|-------|------------|-------------|----------|
| **FG** | **51207611A(BOI)-S** | **Terminal Lug&Screw 25A Assy (BOI)** | |
| L1 | GHC11115A-BOI | TERMINAL LUG 25A | SSVF (JMT Kelin) and SINO Thailand |
| L1 | GHC11118A | Therminal screw 25A | Thai Union |
| **FG** | **51207611A(NON)-S** | **Terminal Lug&Screw 25A Assy (NON)** | |
| L1 | GHC11115A | TERMINAL LUG 25A | SINO Thailand and Patterer |
| L1 | GHC11118A | Therminal screw 25A | Thai Union |

## Machines

Lug & Screw 4, 5, 6, 7, 8, 9, 10, 11 (8 เครื่อง)

---

## Setup Guide (ทำครั้งเดียว)

### ขั้นที่ 1: สร้าง Google Spreadsheet

1. เปิด Google Sheets สร้าง Spreadsheet ใหม่
2. คัดลอก **Spreadsheet ID** จาก URL

### ขั้นที่ 2: สร้าง Google Apps Script (Backend API)

1. เปิด https://script.google.com > **New Project**
2. คัดลอกไฟล์ `.gs` จากโฟลเดอร์ `src/` เข้าไป:

| ไฟล์ | สร้างใน Apps Script |
|------|-------------------|
| `src/Code.gs` | ใช้ไฟล์ `Code.gs` ที่มีอยู่ |
| `src/Auth.gs` | กด + > Script > ตั้งชื่อ `Auth` |
| `src/SheetHelper.gs` | กด + > Script > ตั้งชื่อ `SheetHelper` |
| `src/Utils.gs` | กด + > Script > ตั้งชื่อ `Utils` |
| `src/ProductionService.gs` | กด + > Script > ตั้งชื่อ `ProductionService` |
| `src/MaintenanceService.gs` | กด + > Script > ตั้งชื่อ `MaintenanceService` |
| `src/MachineService.gs` | กด + > Script > ตั้งชื่อ `MachineService` |
| `src/ProductService.gs` | กด + > Script > ตั้งชื่อ `ProductService` |
| `src/DashboardService.gs` | กด + > Script > ตั้งชื่อ `DashboardService` |
| `src/JobOrderService.gs` | กด + > Script > ตั้งชื่อ `JobOrderService` |
| `src/DailyCheckService.gs` | กด + > Script > ตั้งชื่อ `DailyCheckService` |
| `src/MachineCheckService.gs` | กด + > Script > ตั้งชื่อ `MachineCheckService` |

3. ตั้งค่า Script Properties:
   - ไปที่ **Project Settings** (เกียร์) > **Script Properties**
   - เพิ่ม `SPREADSHEET_ID` = ID จากขั้นที่ 1

4. รัน `initializeSystem()` ครั้งเดียว (สร้าง sheets + seed data)

5. Deploy:
   - กด **Deploy** > **New deployment**
   - Type: **Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - คัดลอก **URL** ที่ได้

### ขั้นที่ 3: เปิดใช้ GitHub Pages (Frontend)

1. ไปที่ Settings ของ repo บน GitHub
2. เลือก **Pages** > Source: **Deploy from a branch**
3. Branch: เลือก branch นี้ > Folder: `/docs`
4. กด **Save**
5. รอ 1-2 นาที จะได้ URL: `https://<username>.github.io/Lug-Screw-management-system/`

### ขั้นที่ 4: เริ่มใช้งาน

1. เปิด GitHub Pages URL จากมือถือ
2. **ครั้งแรก**: วาง Apps Script URL ที่ได้จากขั้นที่ 2
3. **ก่อนใช้งานครั้งแรก** ตั้งค่า Script Properties:
   - `INITIAL_ADMIN_EMPLOYEE_ID`
   - `INITIAL_ADMIN_PIN`
4. Login ด้วยรหัส Admin ที่ตั้งไว้
5. เพิ่มพนักงานในหน้า Admin
6. แจก URL ให้พนักงาน!

> หมายเหตุสำหรับระบบเก่า: หากชีท `Users` ยังไม่มีคอลัมน์ `Permissions` ระบบจะเพิ่มคอลัมน์นี้ให้อัตโนมัติเมื่อมีการใช้งานเมนูผู้ใช้
>
> สำหรับวัตถุดิบที่มีหลายรหัสบนฉลาก (เช่น Numeric Code vs Supplier Code) ให้จัดการที่ชีท `MaterialAlias` โดยใส่ `AliasCode` → `CanonicalCode` ระบบจะใช้ mapping นี้ตอนตรวจ BOM อัตโนมัติ

---

## Architecture

```
GitHub Pages (Frontend)          Google Apps Script (Backend)
┌──────────────────────┐        ┌────────────────────────┐
│  index.html (Login)  │        │  Code.gs (API Router)  │
│  pages/              │  HTTP  │  Auth.gs               │
│    production.html   │◄──────►│  ProductionService.gs  │
│    joborders.html    │  HTTP  │  JobOrderService.gs    │
│    maintenance.html  │  JSON  │  MaintenanceService.gs │
│    machines.html     │        │  MachineService.gs     │
│    dashboard.html    │        │  ProductService.gs     │
│    admin.html        │        │  DashboardService.gs   │
│  css/style.css       │        │  SheetHelper.gs        │
│  js/api.js           │        │  Utils.gs              │
│  js/auth.js          │        └─────────┬──────────────┘
│  js/ui.js            │                  │
└──────────────────────┘                  ▼
                                ┌────────────────────┐
                                │   Google Sheets    │
                                │  (Database)        │
                                └────────────────────┘
```

## File Structure

```
├── docs/                    ← GitHub Pages Frontend
│   ├── index.html           # Login + API URL config
│   ├── css/style.css        # All styles
│   ├── js/
│   │   ├── api.js           # API communication layer
│   │   ├── auth.js          # Session management
│   │   └── ui.js            # Toast, Loading, Navigation
│   └── pages/
│       ├── production.html  # กรอกยอดผลิต
│       ├── joborders.html   # สร้างและติดตาม Job Order
│       ├── maintenance.html # แจ้งซ่อม
│       ├── dailycheck.html  # Daily Check รายชั่วโมง
│       ├── machines.html    # สถานะเครื่องจักร
│       ├── dashboard.html   # Dashboard + Charts
│       └── admin.html       # Admin Panel
│
├── src/                     ← Google Apps Script Backend
│   ├── Code.gs              # API Router (doGet/doPost)
│   ├── Auth.gs              # Authentication
│   ├── SheetHelper.gs       # Database layer
│   ├── Utils.gs             # Utilities
│   ├── ProductionService.gs # Production CRUD
│   ├── MaintenanceService.gs# Maintenance tickets
│   ├── MachineService.gs    # Machine management
│   ├── ProductService.gs    # Product & BOM
│   ├── DashboardService.gs  # Analytics
│   ├── JobOrderService.gs   # Job Order master + progress
│   ├── DailyCheckService.gs # Daily Check รายชั่วโมง (ชีท DailyCheckLog) + OK 1st Part (ชีท Ok1stPartLog)
│   └── MachineCheckService.gs # Daily Check Machine (AM) รายกะ (ชีท MachineCheckLog)
│
└── appsscript.json          # Apps Script manifest
```
