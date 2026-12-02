/**
 * Lightweight client-side i18n (Thai / English / Simplified Chinese)
 * Stores user selection in localStorage ('h1ls_lang') and translates
 * static DOM text nodes, attributes, and shared navigation items.
 */
(function (root) {
  'use strict';

  var STORAGE_KEY = 'h1ls_lang';

  var EN = {
    // Navigation
    'กรอกยอด': 'Production Entry',
    'Daily Check': 'Daily Check',
    '5ส.': '5S',
    'Inbox': 'Inbox',
    'แจ้งซ่อม': 'Maintenance',
    'วางแผนการผลิต': 'Job Orders',
    'รับวัตถุดิบ': 'Raw Material',
    'คัดแยก': 'Sorting',
    'ทิ้งขยะ': 'Waste',
    'Alarm': 'Alarm',
    'เครื่องจักร': 'Machines',
    'Dashboard': 'Dashboard',
    'ต้นทุน': 'Cost',
    'ค่าแรง': 'Labor',
    'จัดการ': 'Admin',
    'ออกจากระบบ': 'Logout',
    'เพิ่มเติม': 'More',
    'เมนูเพิ่มเติม': 'More Menu',
    'แท็บใหม่': 'New Tab',
    'เปิดแท็บใหม่': 'Open new tab',
    'ปิดแท็บ': 'Close tab',

    // Filter bar & status
    'วันนี้': 'Today',
    'สัปดาห์': 'Week',
    'เดือน': 'Month',
    'ทั้งหมด': 'All',
    'ข้อมูลทั้งหมดตั้งแต่เริ่มบันทึก': 'All data since first record',
    'กำลังโหลด...': 'Loading...',
    'กำลังรอข้อมูล...': 'Waiting for data...',
    'ทุกกะ (A/B)': 'All Shifts (A/B)',
    'กะ A': 'Shift A',
    'กะ B': 'Shift B',
    'ทุกช่วงเวลา (Day/Night)': 'All Periods (Day/Night)',
    'ทุกรุ่นสินค้า': 'All Products',
    'ทุก Job Order': 'All Job Orders',
    'Auto refresh ทุก 60 วินาที': 'Auto refresh every 60s',

    // KPIs
    'ยอดผลิต': 'Output (FG)',
    '% OEE': '% OEE',
    '% NG (พาร์ท)': '% NG (Parts)',

    // Report card
    'Auto Generated Report': 'Auto Generated Report',
    'Generate now': 'Generate now',
    'Download PDF': 'Download PDF',
    'PowerPoint': 'PowerPoint',
    'ยังไม่มีรายงาน': 'No report yet',
    'สร้างไฟล์ PowerPoint สำหรับนำเสนอผู้บริหาร / ลูกค้า': 'Export PowerPoint presentation',

    // Charts & Trend
    'ยอดผลิตแยกเครื่องจักร': 'Output by Machine',
    'สัดส่วนผลิตภัณฑ์': 'Product Mix',
    'กะการทำงาน': 'By Shift',
    'แนวโน้มการผลิต': 'Production Trend',
    'ทุกเครื่อง (รวม)': 'All Machines (Combined)',
    'ดูรายการคำนวณ': 'Calculation Details',
    'ป้าย:': 'Markers:',
    'Job Order เปิด/ปิด': 'Job Order Open/Close',
    'ผลิตจริง (FG)': 'Actual (FG)',
    'ผลิตจริง': 'Actual',
    'แผน': 'Plan',
    'เป้าหมาย': 'Target',
    'Capacity ต่อชั่วโมง (pcs/hr)': 'Capacity / hr (pcs/hr)',
    '% OEE vs Capacity': '% OEE vs Capacity',
    '% สะสม': 'Cumulative %',

    // NG Symptom Trend
    'Trend อาการ NG': 'NG Symptom Trend',
    '% เทียบยอดผลิต': '% of Output',
    'จำนวน NG (pcs)': 'NG Qty (pcs)',
    'แยกตามอาการ': 'By Symptom',
    'แยกตาม Lug / Screw': 'By Lug / Screw',
    'ทุกเครื่อง': 'All Machines',
    'แสดงทั้งหมด': 'Show All',
    '🔧 จุดแก้ไข': '🔧 Repair Markers',
    'แสดงเส้นวันที่แก้ไขงานซ่อมเสร็จ': 'Show repair completion date lines',
    'กราฟบนแสดง NG ตามอาการ กราฟล่างแสดงยอดผลิตจริงแบบซ้อนตามรุ่นสินค้า โดยใช้แกนวันที่เดียวกัน': 'Top: NG by symptom · Bottom: Actual output stacked by product on the same date axis',

    // Fix tracking
    'ติดตามผลการแก้ไข': 'Repair Effectiveness Tracking',
    'วันที่แก้เสร็จ': 'Fixed Date',
    'เครื่อง / ปัญหา': 'Machine / Issue',
    'วิธีแก้': 'Action Taken',
    'อาการที่ติดตาม': 'Tracked Symptom',
    'NG ก่อน → หลัง': 'NG Before → After',
    'ผล': 'Result',
    'หายไป': 'Resolved',
    'ไม่ได้ผล': 'Ineffective',
    'กลับมาซ้ำ': 'Recurred',
    'ไม่ชัด': 'Unclear',
    'รอข้อมูล': 'Pending',
    'ข้อมูลก่อนแก้ไม่พอ': 'Insufficient pre-fix data',
    'ได้ผล': 'Effective',

    // NG Pareto & Part NG
    'NG Pareto (สาเหตุหลักของเสีย)': 'NG Pareto (Top Defect Causes)',
    'แต่ละแท่งแยกสีตามพาร์ทที่เสีย (Lug / Screw; ชิ้นที่เสียทั้งคู่นับ Lug 1 + Screw 1) เรียงจากอาการที่พบมากที่สุดไปน้อยที่สุด เส้นสีเทาเข้มคือ % สะสม (หลัก Pareto 80/20)': 'Each bar is split by defective part (Lug / Screw; both = Lug 1 + Screw 1), sorted by frequency with cumulative % line (Pareto 80/20).',
    'NG รายพาร์ท (Lug / Screw)': 'NG by Part (Lug / Screw)',
    'เครื่อง': 'Machine',
    'งานดี (set)': 'Good (set)',
    'Lug เสีย': 'Lug NG',
    '% Lug': '% Lug',
    'Screw เสีย': 'Screw NG',
    '% Screw': '% Screw',
    '% NG พาร์ท': '% NG (Parts)',
    'ไม่ระบุ': 'Unspecified',
    'ไม่ระบุพาร์ท': 'Unspecified Part',
    '1 ชิ้นงาน = 1 Lug + 1 Screw นับของเสียตามพาร์ทที่เสีย ชิ้นที่เสียทั้งคู่นับเป็น Lug 1 + Screw 1 (รวมอยู่ในยอด Lug เสียและ Screw เสียแล้ว) | % Lug = Lug เสีย ÷ (Lug เสีย + งานดี) | % Screw = Screw เสีย ÷ (Screw เสีย + งานดี) | % NG พาร์ท = (Lug เสีย + Screw เสีย) ÷ (Lug เสีย + Screw เสีย + งานดี × 2) | ทุกกราฟและตารางที่แสดง % NG ใช้สูตรเดียวกันนี้ | "ไม่ระบุ" = NG ที่ไม่ได้ระบุพาร์ท ไม่นำมาคิด %': '1 set = 1 Lug + 1 Screw. Defective both = Lug 1 + Screw 1. % Lug = Lug NG / (Lug NG + Good); % Screw = Screw NG / (Screw NG + Good); % NG Parts = (Lug NG + Screw NG) / (Lug NG + Screw NG + Good × 2). "Unspecified" is excluded from %.',

    // NG by symptom & component
    'NG แยกตามอาการและชนิดชิ้นงาน (Lug / Screw)': 'NG by Symptom & Component (Lug / Screw)',
    'อาการ': 'Symptom',
    'รวม': 'Total',
    'แยกจากรายละเอียดของเสียที่บันทึกต่อชิ้นงาน นับเป็นพาร์ท: ชิ้นที่เสียทั้งคู่นับเป็น Lug 1 + Screw 1 | ไม่ระบุ = ไม่ได้ระบุว่าเป็น Lug หรือ Screw | รวมงานปรับยอดจากการคัดแยก': 'Breakdown by part per defect record (both = Lug 1 + Screw 1), including sorting adjustments.',
    'งานปีนเกลียว': 'Cross-threading',
    'งานตกในเครื่อง': 'Dropped in machine',
    'งานเก่าใต้เครื่อง': 'Old parts under machine',
    'งานทดสอบ': 'Test run',
    'งานบ๊อคเหลือง': 'Yellow bin',
    'อื่นๆ': 'Other',
    'ไม่ระบุอาการ': 'Unspecified',

    // Product Summary & Production Data
    'สรุปยอดผลิตแยกรุ่น': 'Production Summary by Product',
    'รุ่นสินค้า': 'Product',
    'ผลิตได้ (FG)': 'Good (FG)',
    '% Yield': '% Yield',
    '% NG': '% NG',
    'Lug เสีย (%)': 'Lug NG (%)',
    'Screw เสีย (%)': 'Screw NG (%)',
    'ข้อมูลการผลิต': 'Production Log',
    'เวลา': 'Time',
    'สินค้า': 'Product',
    'ผลิต': 'Output',
    'ผู้บันทึก': 'Operator',

    // Job Order Summary
    'สรุปความคืบหน้า Job Order': 'Job Order Progress',
    'วันที่/เครื่อง': 'Date / Machine',
    'ผลิตได้': 'Output',
    'คัดแล้ว': 'Sorted',
    'ความคืบหน้า': 'Progress',

    // Daily Check, Manpower, Maintenance, NG Export
    'สรุป Daily Check (ตรวจ Lug & Screw รายชั่วโมง)': 'Daily Check Summary (Hourly Lug & Screw)',
    'ไปหน้า Daily Check': 'Open Daily Check',
    '% ตรวจครบ = ชั่วโมงที่มีการผลิตและตรวจแล้ว ÷ ชั่วโมงที่มีการผลิตทั้งหมด (เครื่องที่ไม่ได้เดินไม่นับ)': '% Checked = Checked production hours ÷ Total production hours (idle machines excluded)',
    'Manpower (เข้างาน / OT)': 'Manpower (Attendance / OT)',
    'สรุปการซ่อมบำรุง': 'Maintenance Summary',
    'ส่งออกรายการ NG (QC)': 'Export NG List (QC)',
    'รายการของเสียจากการผลิตและจากการคัดแยก แยกรายตัวต่อของเสีย พร้อมสรุปตามอาการ Lug/Screw/Lug+Screw': 'Production & sorting defect records with Lug/Screw/Lug+Screw symptom summary',
    'ถึง': 'to',
    'ตามวันที่ทำงาน (Date)': 'By Work Date (Date)',
    'ตามเวลาที่บันทึกจริง (Timestamp)': 'By Entry Time (Timestamp)',
    'ส่งออก CSV': 'Export CSV',
    'ตามวันที่ทำงาน = วันที่ที่รายการถูกบันทึกไว้ (Date, อาจถูกแก้ไขย้อนหลังสำหรับงานคัดแยก) | ตามเวลาที่บันทึกจริง = วันปฏิทินที่กดบันทึกจริง (Timestamp)': 'Work Date = recorded work date; Entry Time = actual calendar timestamp',

    // Modals
    'สร้าง PowerPoint นำเสนอ': 'Export PowerPoint',
    'ภาษาในไฟล์': 'Presentation Language',
    'รวมข้อมูลงานคัดแยก (Sorting)': 'Include Sorting data',
    'ใช้ช่วงวันที่และตัวกรองเดียวกับที่ Dashboard แสดงอยู่ · กราฟในไฟล์แก้ต่อใน PowerPoint ได้': 'Uses the current Dashboard date range & filters · Charts remain editable in PowerPoint',
    'ยกเลิก': 'Cancel',
    'สร้างไฟล์': 'Generate',
    'บันทึก': 'Save',
    'Event วันที่': 'Events on',
    'ระบุ event สำคัญ เช่น เปลี่ยน Die, หยุดสาย...': 'Enter key event (e.g. Die change, Line stop)...',
    'กดที่แท่งกราฟเพื่อเพิ่ม/แก้ไข event ของแต่ละวัน': 'Click a chart bar to add/edit daily events',

    // ChartTools & Trend Meta & Projections
    'วัน': 'Day',
    'ไตรมาส': 'Quarter',
    'ปี': 'Year',
    'ทุกกราฟ': 'All charts',
    'สลับช่วงทุกกราฟพร้อมกัน': 'Sync period across all charts',
    '🔢 ตัวเลข: เปิด': '🔢 Labels: On',
    '🔢 ตัวเลข: ปิด': '🔢 Labels: Off',
    '⛶ ขยาย': '⛶ Expand',
    '✕ ย่อ': '✕ Collapse',
    'ขยายกราฟเต็มจอ': 'Expand chart fullscreen',
    'ย่อกลับ (Esc)': 'Exit fullscreen (Esc)',
    'Ctrl + ล้อเมาส์ = ซูม · ลาก = เลื่อน': 'Ctrl + wheel = zoom · Drag = pan',
    'FG รวม': 'Total FG',
    'NG รวม': 'Total NG',
    'OEE เฉลี่ย': 'Avg OEE',
    'ช่วงคาดการณ์ 95% (FG)': '95% Forecast Band (FG)',
    'ช่วงคาดการณ์ 95% (% NG)': '95% Forecast Band (% NG)',
    'ช่วงคาดการณ์ 95% (NG)': '95% Forecast Band (NG)',
    'ช่วงคาดการณ์ 95% (ยอดผลิต)': '95% Forecast Band (Output)',
    'Projection % NG รวม': 'Projection Total % NG',
    'Projection NG รวม': 'Projection Total NG',
    'Projection ยอดผลิต': 'Projection Output'
  };

  var ZH = {
    // Navigation
    'กรอกยอด': '生产录入',
    'Daily Check': '每日点检',
    '5ส.': '5S管理',
    'Inbox': '收件箱',
    'แจ้งซ่อม': '设备报修',
    'วางแผนการผลิต': '生产计划',
    'รับวัตถุดิบ': '原料入库',
    'คัดแยก': '分选作业',
    'ทิ้งขยะ': '废料处理',
    'Alarm': '报警记录',
    'เครื่องจักร': '机台管理',
    'Dashboard': '数据看板',
    'ต้นทุน': '成本核算',
    'ค่าแรง': '人工成本',
    'จัดการ': '系统管理',
    'ออกจากระบบ': '退出登录',
    'เพิ่มเติม': '更多',
    'เมนูเพิ่มเติม': '更多菜单',
    'แท็บใหม่': '新标签页',
    'เปิดแท็บใหม่': '打开新标签页',
    'ปิดแท็บ': '关闭标签页',

    // Filter bar & status
    'วันนี้': '今天',
    'สัปดาห์': '本周',
    'เดือน': '本月',
    'ทั้งหมด': '全部',
    'ข้อมูลทั้งหมดตั้งแต่เริ่มบันทึก': '自首次记录以来的全部数据',
    'กำลังโหลด...': '加载中...',
    'กำลังรอข้อมูล...': '等待数据...',
    'ทุกกะ (A/B)': '全部班次 (A/B)',
    'กะ A': 'A班',
    'กะ B': 'B班',
    'ทุกช่วงเวลา (Day/Night)': '全部时段 (白班/夜班)',
    'ทุกรุ่นสินค้า': '全部型号',
    'ทุก Job Order': '全部工单',
    'Auto refresh ทุก 60 วินาที': '每 60 秒自动刷新',

    // KPIs
    'ยอดผลิต': '良品产量 (FG)',
    '% OEE': 'OEE %',
    '% NG (พาร์ท)': '不良率 % (零件)',

    // Report card
    'Auto Generated Report': '自动生成报告',
    'Generate now': '立即生成',
    'Download PDF': '下载 PDF',
    'PowerPoint': '导出 PPT',
    'ยังไม่มีรายงาน': '暂无报告',
    'สร้างไฟล์ PowerPoint สำหรับนำเสนอผู้บริหาร / ลูกค้า': '生成汇报用 PowerPoint 文件',

    // Charts & Trend
    'ยอดผลิตแยกเครื่องจักร': '各机台产量',
    'สัดส่วนผลิตภัณฑ์': '产品占比',
    'กะการทำงาน': '各班次对比',
    'แนวโน้มการผลิต': '生产趋势',
    'ทุกเครื่อง (รวม)': '全部机台 (汇总)',
    'ดูรายการคำนวณ': '查看计算明细',
    'ป้าย:': '标记：',
    'Job Order เปิด/ปิด': '工单开始/结束',
    'ผลิตจริง (FG)': '实际良品 (FG)',
    'ผลิตจริง': '实际产量',
    'แผน': '计划',
    'เป้าหมาย': '目标',
    'Capacity ต่อชั่วโมง (pcs/hr)': '小时产能 (pcs/hr)',
    '% OEE vs Capacity': 'OEE % vs 产能',
    '% สะสม': '累计 %',

    // NG Symptom Trend
    'Trend อาการ NG': '不良原因趋势',
    '% เทียบยอดผลิต': '占产量 %',
    'จำนวน NG (pcs)': '不良数量 (件)',
    'แยกตามอาการ': '按不良原因',
    'แยกตาม Lug / Screw': '按 Lug / Screw',
    'ทุกเครื่อง': '全部机台',
    'แสดงทั้งหมด': '显示全部',
    '🔧 จุดแก้ไข': '🔧 维修节点',
    'แสดงเส้นวันที่แก้ไขงานซ่อมเสร็จ': '显示维修完成日期标线',
    'กราฟบนแสดง NG ตามอาการ กราฟล่างแสดงยอดผลิตจริงแบบซ้อนตามรุ่นสินค้า โดยใช้แกนวันที่เดียวกัน': '上图：按原因统计不良；下图：按产品型号堆叠实际产量（共用日期轴）',

    // Fix tracking
    'ติดตามผลการแก้ไข': '维修效果追踪',
    'วันที่แก้เสร็จ': '完成日期',
    'เครื่อง / ปัญหา': '机台 / 故障',
    'วิธีแก้': '处理方式',
    'อาการที่ติดตาม': '追踪不良项',
    'NG ก่อน → หลัง': '维修前 → 后 NG',
    'ผล': '效果',
    'หายไป': '已消除',
    'ไม่ได้ผล': '无效',
    'กลับมาซ้ำ': '复发',
    'ไม่ชัด': '不明显',
    'รอข้อมูล': '待观察',
    'ข้อมูลก่อนแก้ไม่พอ': '修前数据不足',
    'ได้ผล': '有效',

    // NG Pareto & Part NG
    'NG Pareto (สาเหตุหลักของเสีย)': 'NG 柏拉图 (主要不良原因)',
    'แต่ละแท่งแยกสีตามพาร์ทที่เสีย (Lug / Screw; ชิ้นที่เสียทั้งคู่นับ Lug 1 + Screw 1) เรียงจากอาการที่พบมากที่สุดไปน้อยที่สุด เส้นสีเทาเข้มคือ % สะสม (หลัก Pareto 80/20)': '柱状图按不良零件配色（Lug/Screw；双不良各计 1），按频次降序排列，深灰线为累计百分比（80/20 柏拉图）。',
    'NG รายพาร์ท (Lug / Screw)': '分零件不良统计 (Lug / Screw)',
    'เครื่อง': '机台',
    'งานดี (set)': '良品 (套)',
    'Lug เสีย': 'Lug 不良',
    '% Lug': 'Lug %',
    'Screw เสีย': 'Screw 不良',
    '% Screw': 'Screw %',
    '% NG พาร์ท': '零件不良率 %',
    'ไม่ระบุ': '未注明',
    'ไม่ระบุพาร์ท': '未注明零件',
    '1 ชิ้นงาน = 1 Lug + 1 Screw นับของเสียตามพาร์ทที่เสีย ชิ้นที่เสียทั้งคู่นับเป็น Lug 1 + Screw 1 (รวมอยู่ในยอด Lug เสียและ Screw เสียแล้ว) | % Lug = Lug เสีย ÷ (Lug เสีย + งานดี) | % Screw = Screw เสีย ÷ (Screw เสีย + งานดี) | % NG พาร์ท = (Lug เสีย + Screw เสีย) ÷ (Lug เสีย + Screw เสีย + งานดี × 2) | ทุกกราฟและตารางที่แสดง % NG ใช้สูตรเดียวกันนี้ | "ไม่ระบุ" = NG ที่ไม่ได้ระบุพาร์ท ไม่นำมาคิด %': '1 套 = 1 Lug + 1 Screw；双不良计为 Lug 1 + Screw 1；“未注明”不计入不良率。',

    // NG by symptom & component
    'NG แยกตามอาการและชนิดชิ้นงาน (Lug / Screw)': '按不良原因与零件类型统计',
    'อาการ': '不良原因',
    'รวม': '合计',
    'แยกจากรายละเอียดของเสียที่บันทึกต่อชิ้นงาน นับเป็นพาร์ท: ชิ้นที่เสียทั้งคู่นับเป็น Lug 1 + Screw 1 | ไม่ระบุ = ไม่ได้ระบุว่าเป็น Lug หรือ Screw | รวมงานปรับยอดจากการคัดแยก': '按零件明细统计（含分选调整记录）',
    'งานปีนเกลียว': '错牙',
    'งานตกในเครื่อง': '机台内掉落',
    'งานเก่าใต้เครื่อง': '机台底部旧料',
    'งานทดสอบ': '试机',
    'งานบ๊อคเหลือง': '黄色隔离盒',
    'อื่นๆ': '其他',
    'ไม่ระบุอาการ': '未注明原因',

    // Product Summary & Production Data
    'สรุปยอดผลิตแยกรุ่น': '各型号产量汇总',
    'รุ่นสินค้า': '产品型号',
    'ผลิตได้ (FG)': '良品 (FG)',
    '% Yield': '良率 %',
    '% NG': '不良率 %',
    'Lug เสีย (%)': 'Lug 不良 (%)',
    'Screw เสีย (%)': 'Screw 不良 (%)',
    'ข้อมูลการผลิต': '生产记录明细',
    'เวลา': '时间',
    'สินค้า': '产品',
    'ผลิต': '产量',
    'ผู้บันทึก': '操作员',

    // Job Order Summary
    'สรุปความคืบหน้า Job Order': '工单进度汇总',
    'วันที่/เครื่อง': '日期 / 机台',
    'ผลิตได้': '已生产',
    'คัดแล้ว': '已分选',
    'ความคืบหน้า': '进度',

    // Daily Check, Manpower, Maintenance, NG Export
    'สรุป Daily Check (ตรวจ Lug & Screw รายชั่วโมง)': '每日点检汇总 (每小时 Lug & Screw)',
    'ไปหน้า Daily Check': '前往点检页面',
    '% ตรวจครบ = ชั่วโมงที่มีการผลิตและตรวจแล้ว ÷ ชั่วโมงที่มีการผลิตทั้งหมด (เครื่องที่ไม่ได้เดินไม่นับ)': '点检完成率 = 已点检生产小时 ÷ 总生产小时（停机不计）',
    'Manpower (เข้างาน / OT)': '人员出勤 / 加班 (OT)',
    'สรุปการซ่อมบำรุง': '设备维修汇总',
    'ส่งออกรายการ NG (QC)': '导出不良明细 (QC)',
    'รายการของเสียจากการผลิตและจากการคัดแยก แยกรายตัวต่อของเสีย พร้อมสรุปตามอาการ Lug/Screw/Lug+Screw': '生产与分选不良明细（含 Lug/Screw/双不良原因汇总）',
    'ถึง': '至',
    'ตามวันที่ทำงาน (Date)': '按工作日期 (Date)',
    'ตามเวลาที่บันทึกจริง (Timestamp)': '按实际录入时间 (Timestamp)',
    'ส่งออก CSV': '导出 CSV',
    'ตามวันที่ทำงาน = วันที่ที่รายการถูกบันทึกไว้ (Date, อาจถูกแก้ไขย้อนหลังสำหรับงานคัดแยก) | ตามเวลาที่บันทึกจริง = วันปฏิทินที่กดบันทึกจริง (Timestamp)': '工作日期 = 记录归属日期；实际录入时间 = 实际操作时间戳',

    // Modals
    'สร้าง PowerPoint นำเสนอ': '导出 PowerPoint 汇报',
    'ภาษาในไฟล์': '文件语言',
    'รวมข้อมูลงานคัดแยก (Sorting)': '包含分选作业 (Sorting) 数据',
    'ใช้ช่วงวันที่และตัวกรองเดียวกับที่ Dashboard แสดงอยู่ · กราฟในไฟล์แก้ต่อใน PowerPoint ได้': '使用当前看板的日期范围与筛选条件 · 图表可在 PowerPoint 中继续编辑',
    'ยกเลิก': '取消',
    'สร้างไฟล์': '生成文件',
    'บันทึก': '保存',
    'Event วันที่': '事件日期',
    'ระบุ event สำคัญ เช่น เปลี่ยน Die, หยุดสาย...': '输入重要事件（如更换模具、停线等）...',
    'กดที่แท่งกราฟเพื่อเพิ่ม/แก้ไข event ของแต่ละวัน': '点击柱状图添加或编辑每日事件',

    // ChartTools & Trend Meta & Projections
    'วัน': '日',
    'ไตรมาส': '季',
    'ปี': '年',
    'ทุกกราฟ': '全部图表',
    'สลับช่วงทุกกราฟพร้อมกัน': '同步切换所有图表周期',
    '🔢 ตัวเลข: เปิด': '🔢 数值：开',
    '🔢 ตัวเลข: ปิด': '🔢 数值：关',
    '⛶ ขยาย': '⛶ 全屏',
    '✕ ย่อ': '✕ 退出',
    'ขยายกราฟเต็มจอ': '全屏显示图表',
    'ย่อกลับ (Esc)': '退出全屏 (Esc)',
    'Ctrl + ล้อเมาส์ = ซูม · ลาก = เลื่อน': 'Ctrl + 滚轮 = 缩放 · 拖动 = 平移',
    'FG รวม': 'FG 合计',
    'NG รวม': 'NG 合计',
    'OEE เฉลี่ย': '平均 OEE',
    'ช่วงคาดการณ์ 95% (FG)': '95% 预测区间 (FG)',
    'ช่วงคาดการณ์ 95% (% NG)': '95% 预测区间 (% NG)',
    'ช่วงคาดการณ์ 95% (NG)': '95% 预测区间 (NG)',
    'ช่วงคาดการณ์ 95% (ยอดผลิต)': '95% 预测区间 (产量)',
    'Projection % NG รวม': '预测总不良率 %',
    'Projection NG รวม': '预测总不良数',
    'Projection ยอดผลิต': '预测产量'
  };

  var DICT = { en: EN, zh: ZH };
  var SKIP_TAGS = { SCRIPT: 1, STYLE: 1, NOSCRIPT: 1, TEXTAREA: 1, CANVAS: 1 };

  function getLang() {
    try {
      var v = localStorage.getItem(STORAGE_KEY);
      if (v === 'en' || v === 'zh' || v === 'th') return v;
    } catch (e) {}
    return 'th';
  }

  function setLang(lang) {
    var next = (lang === 'en' || lang === 'zh') ? lang : 'th';
    try { localStorage.setItem(STORAGE_KEY, next); } catch (e) {}
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = next;
    }
    return next;
  }

  function t(th) {
    var lang = getLang();
    if (lang === 'th') return th;
    var d = DICT[lang];
    return (d && d[th]) ? d[th] : th;
  }

  function translateText(raw, lang) {
    if (lang === 'th') return raw;
    var d = DICT[lang];
    if (!d) return raw;
    var trimmed = raw.trim();
    if (!trimmed) return raw;
    if (d[trimmed]) {
      return raw.replace(trimmed, d[trimmed]);
    }
    // Dynamic patterns
    var m;
    if ((m = trimmed.match(/^อัปเดตล่าสุด:\s*(.+)$/))) {
      return raw.replace(trimmed, (lang === 'zh' ? '最后更新：' : 'Last updated: ') + m[1]);
    }
    if ((m = trimmed.match(/^เครื่อง\s+([^\s|]+)$/))) {
      return raw.replace(trimmed, (lang === 'zh' ? '机台 ' : 'Machine ') + m[1]);
    }
    if ((m = trimmed.match(/^OEE เฉลี่ย\s+([0-9.]+%)(?:\s*\(ไม่คิด\s+(\d+)\s+วันที่ไม่มีผลิต(?:\/ของหมด)?\))?$/))) {
      var avg = (lang === 'zh' ? '平均 OEE ' : 'Avg OEE ') + m[1];
      if (m[2]) {
        avg += lang === 'zh' ? '（不含 ' + m[2] + ' 天无生产/缺料）' : ' (excl. ' + m[2] + ' idle/stockout days)';
      }
      return raw.replace(trimmed, avg);
    }
    return raw;
  }

  function apply(rootEl) {
    var target = rootEl || (typeof document !== 'undefined' ? document.body : null);
    if (!target) return;
    var lang = getLang();

    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.lang = lang;
    }

    var walker = document.createTreeWalker(target, NodeFilter.SHOW_TEXT, {
      acceptNode: function (node) {
        var p = node.parentElement;
        if (!p || SKIP_TAGS[p.tagName]) return NodeFilter.FILTER_REJECT;
        if (p.id === 'reportContent' || p.closest('#reportContent') || p.closest('.notranslate')) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      }
    });

    var node;
    while ((node = walker.nextNode())) {
      if (node._i18nOrig == null) {
        node._i18nOrig = node.nodeValue;
      }
      var nextVal = translateText(node._i18nOrig, lang);
      if (node.nodeValue !== nextVal) node.nodeValue = nextVal;
    }

    var attrs = ['placeholder', 'title', 'aria-label'];
    var els = target.querySelectorAll('[placeholder], [title], [aria-label]');
    for (var i = 0; i < els.length; i++) {
      var el = els[i];
      if (el.closest('.notranslate')) continue;
      if (!el._i18nAttrOrig) el._i18nAttrOrig = {};
      for (var j = 0; j < attrs.length; j++) {
        var a = attrs[j];
        if (!el.hasAttribute(a)) continue;
        if (el._i18nAttrOrig[a] == null) el._i18nAttrOrig[a] = el.getAttribute(a);
        var nextAttr = translateText(el._i18nAttrOrig[a], lang);
        if (el.getAttribute(a) !== nextAttr) el.setAttribute(a, nextAttr);
      }
    }
  }

  root.I18N = {
    getLang: getLang,
    setLang: setLang,
    t: t,
    apply: apply
  };
})(typeof window !== 'undefined' ? window : globalThis);
