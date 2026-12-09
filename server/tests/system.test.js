const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });

// Bảo đảm test tích hợp dùng Neon nếu có NEON_DATABASE_URL trong .env
if (!process.env.DATABASE_URL && process.env.NEON_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.NEON_DATABASE_URL;
}

const { calculateEmployeePayroll } = require('../services/payrollService');
const { isManagerPosition, isManagerRole, assertSingleDepartmentManager } = require('../utils/departmentManagerGuard');
const { buildPayslipContent, getBaseAppUrl, getSmtpStatus } = require('../services/emailService');
const { buildLightweightCandidates } = require('../services/faceRecognitionService');
const { ONE_TO_MANY_THRESHOLD, ONE_TO_MANY_MARGIN, ONE_TO_ONE_THRESHOLD } = require('../services/attendanceService');
const pool = require('../config/db');
const Contract = require('../models/Contract');
const Leave = require('../models/Leave');
const User = require('../models/User');

test('Payroll: tính lương chuẩn 26 ngày công + phụ cấp + BHXH 10.5%', () => {
  const res = calculateEmployeePayroll({
    baseSalary: 20000000,
    actualWorkDays: 26,
    standardDays: 26,
    weightedOtHours: 0,
    position: 'Nhân viên',
  });
  assert.equal(res.salaryByDays, 20000000);
  assert.equal(res.allowance, 800000);
  assert.equal(res.insuranceDeduction, 2100000);
  assert.equal(res.netSalary, 18700000);
});

test('Payroll: trừ BHXH 10.5% trên mức lương đóng BHXH 5.000.000đ (= 525.000đ) và thử việc 85%', () => {
  const official = calculateEmployeePayroll({
    baseSalary: 15000000,
    actualWorkDays: 26,
    standardDays: 26,
    position: 'Nhân viên',
    insuranceSalary: 5000000,
    salaryPercentage: 100,
  });
  assert.equal(official.insuranceDeduction, 525000);
  assert.equal(official.netSalary, 15000000 + 800000 - 525000);

  const probation = calculateEmployeePayroll({
    baseSalary: 10000000,
    actualWorkDays: 26,
    standardDays: 26,
    position: 'Nhân viên',
    insuranceSalary: 0,
    salaryPercentage: 85,
  });
  assert.equal(probation.effectiveBaseSalary, 8500000);
  assert.equal(probation.insuranceDeduction, 0);
  assert.equal(probation.netSalary, 8500000 + 800000);
});

test('Payroll: nhân viên 0 ngày công có lương theo ngày công bằng 0', () => {
  const res = calculateEmployeePayroll({
    baseSalary: 16000000,
    actualWorkDays: 0,
    standardDays: 26,
    weightedOtHours: 0,
    position: 'Nhân viên',
  });
  assert.equal(res.salaryByDays, 0);
});

test('Payroll: Trưởng phòng hưởng phụ cấp 1.500.000 đ và tiền OT đúng hệ số', () => {
  const res = calculateEmployeePayroll({
    baseSalary: 20800000, // 100.000đ/giờ (26 * 8 = 208h)
    actualWorkDays: 26,
    standardDays: 26,
    weightedOtHours: 3, // vd 2h * 1.5 = 3
    position: 'Trưởng phòng',
  });
  assert.equal(res.allowance, 1500000);
  assert.equal(res.otPay, 300000);
});

test('Guard: nhận diện đúng chức vụ Trưởng phòng / Quản lý và role manager', () => {
  assert.equal(isManagerPosition('Trưởng phòng'), true);
  assert.equal(isManagerPosition('Quản lý bộ phận'), true);
  assert.equal(isManagerPosition('Nhân viên'), false);
  assert.equal(isManagerRole('manager'), true);
  assert.equal(isManagerRole('employee'), false);
});

test('EmailService: escape HTML chống XSS và chuẩn hóa URL khi deploy', () => {
  const { html, monthLabel } = buildPayslipContent({
    month: '2026-12',
    employeeName: '<script>alert(1)</script>Mai',
    employeeCode: 'NV004',
    departmentName: 'Kinh doanh',
    position: 'Nhân viên',
    baseSalary: 16000000,
    workDays: 20,
    otHours: 2,
    otPay: 230000,
    allowance: 800000,
    insuranceDeduction: 1680000,
    netSalary: 11657692,
  });
  assert.equal(monthLabel, '12/2026');
  assert.equal(html.includes('<script>alert(1)</script>'), false);
  assert.equal(html.includes('&lt;script&gt;'), true);

  assert.equal(getBaseAppUrl('https://visionhr.vercel.app/'), 'https://visionhr.vercel.app');
  assert.equal(getBaseAppUrl('https://abc.trycloudflare.com').includes('trycloudflare.com'), false);
});

test('EmailService: getSmtpStatus nhận diện GAS_EMAIL_URL và trả connected=true', async () => {
  const prev = process.env.GAS_EMAIL_URL;
  process.env.GAS_EMAIL_URL = 'https://script.google.com/macros/s/demo/exec';
  try {
    const status = await getSmtpStatus();
    assert.equal(status.connected, true);
    assert.equal(status.isConfigured, true);
    assert.equal(status.provider, 'gas');
  } finally {
    if (prev === undefined) delete process.env.GAS_EMAIL_URL;
    else process.env.GAS_EMAIL_URL = prev;
  }
});

test('Integration (Neon DB): đồng bộ sequence 12 bảng, guard 1 quản lý, login không phân biệt hoa/thường & cô lập hợp đồng', {
  skip: !pool.isPostgres,
}, async () => {
  // 1. Kiểm tra sequence của các bảng chính không bao giờ nhỏ hơn MAX(id)
  const tables = [
    ['nhan_vien', 'ma_nhan_vien'],
    ['tai_khoan', 'ma_tai_khoan'],
    ['hop_dong_lao_dong', 'ma_hop_dong'],
    ['cham_cong', 'ma_cham_cong'],
    ['phong_ban', 'ma_phong_ban'],
  ];
  for (const [table, pk] of tables) {
    const [[maxRow]] = await pool.query(`SELECT COALESCE(MAX("${pk}"), 0) AS "maxId" FROM "${table}"`);
    const [[seqNameRow]] = await pool.query('SELECT pg_get_serial_sequence(?, ?) AS seq', [table, pk]);
    const [[seqState]] = await pool.query(`SELECT last_value, is_called FROM ${seqNameRow.seq}`);
    const nextVal = seqState.is_called ? Number(seqState.last_value) + 1 : Number(seqState.last_value);
    assert.ok(
      nextVal > Number(maxRow.maxId),
      `Sequence của ${table} (${nextVal}) phải lớn hơn MAX(${pk}) = ${maxRow.maxId}`
    );
  }

  // 2. Guard chặn thêm quản lý thứ 2 vào phòng IT (dept 1)
  await assert.rejects(
    () => assertSingleDepartmentManager({ departmentId: 1, position: 'Trưởng phòng', accountRole: 'manager' }),
    (err) => err.status === 400
  );

  // Cho phép cập nhật chính NV001 (id=1) hoặc thêm nhân viên thường
  await assertSingleDepartmentManager({
    departmentId: 1,
    position: 'Trưởng phòng',
    accountRole: 'manager',
    excludeEmployeeId: 1,
    excludeUserId: 3,
  });
  await assertSingleDepartmentManager({ departmentId: 1, position: 'Nhân viên', accountRole: 'employee' });

  // 3. Cô lập hợp đồng cho employee
  const empContracts = await Contract.findAll({ employeeId: 999999 });
  const empStats = await Contract.getStats({ employeeId: 999999 });
  assert.equal(empContracts.length, 0);
  assert.equal(Number(empStats.total), 0);

  // 4. Đăng nhập không phân biệt hoa/thường email
  const adminUpper = await User.findByEmail('ADMIN@VISIONHR.VN');
  assert.ok(adminUpper && adminUpper.email.toLowerCase() === 'admin@visionhr.vn');

  // 5. Thống kê Hợp đồng và Bộ lọc trạng thái khớp 100%
  const [cStats, cActive, cExpiring, cExpired, cTerminated] = await Promise.all([
    Contract.getStats(),
    Contract.findAll({ status: 'hieu_luc' }),
    Contract.findAll({ status: 'sap_het_han' }),
    Contract.findAll({ status: 'het_han' }),
    Contract.findAll({ status: 'da_cham_dut' }),
  ]);
  assert.equal(cActive.length, Number(cStats.active));
  assert.equal(cExpiring.length, Number(cStats.expiringSoon));
  assert.equal(cExpired.length, Number(cStats.expired));
  assert.equal(cTerminated.length, Number(cStats.terminated));

  // 6. Quỹ phép năm theo Hợp đồng (12 ngày/năm mặc định cho NV có hợp đồng)
  const leaveSummary = await Leave.getAnnualLeaveSummary(1);
  assert.ok(Number.isFinite(leaveSummary.annualQuota) && leaveSummary.annualQuota > 0);
  assert.equal(
    leaveSummary.remainingAnnualDays,
    Math.max(0, leaveSummary.annualQuota - leaveSummary.usedAnnualDays)
  );
});

test('FaceRecognition 1:N: giữ ngưỡng cân bằng 0.45 / margin 0.08 và rút gọn payload embedding', () => {
  assert.equal(ONE_TO_MANY_THRESHOLD, 0.45);
  assert.equal(ONE_TO_MANY_MARGIN, 0.08);
  assert.equal(ONE_TO_ONE_THRESHOLD, 0.40);

  const emb = Array.from({ length: 512 }, (_, i) => (i === 0 ? 1 : 0));
  const lightweight = buildLightweightCandidates([
    { id: 1, code: 'NV001', name: 'A', face_data: JSON.stringify({ image: 'data:image/jpeg;base64,HEAVY_BASE64', embedding: emb }) },
    { id: 2, code: 'NV002', name: 'B', face_data: JSON.stringify({ image: 'data:image/jpeg;base64,LEGACY_ONLY' }) },
  ]);

  assert.equal(lightweight[0].face_data.image, undefined);
  assert.equal(lightweight[0].face_data.embedding.length, 512);
  assert.ok(String(lightweight[1].face_data).includes('LEGACY_ONLY'));
});

test.after(async () => {
  await pool.end().catch(() => {});
});
