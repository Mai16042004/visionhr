const pool = require('../config/db');
const axios = require('axios');
const Employee = require('../models/Employee');
const { getVNParts, formatVNDateDisplay } = require('../utils/vnTime');
const { getLaborPolicy } = require('./laborPolicyService');

// Xóa dấu tiếng Việt để tìm kiếm từ khóa linh hoạt
function removeAccents(str) {
  if (!str) return '';
  return str
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();
}

/**
 * Gọi mô hình Large Language Model (Google Gemini AI)
 * Cho phép trả lời BẤT KỲ CÂU HỎI NÀO trên thế giới kết hợp dữ liệu nhân sự nội bộ (RAG)
 */
async function callGeminiLLM(question, context) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;

  const models = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash', 'gemini-2.5-flash-lite'];
  const prompt = `
Bạn là Trợ lý Chat AI thông minh của Hệ thống Quản lý Nhân sự & Chấm công Khuôn mặt VisionHR.
Bạn có quyền năng giải đáp BẤT KỲ CÂU HỎI NÀO của người dùng: từ tra cứu dữ liệu nhân sự trong hệ thống, giải đáp luật lao động, soạn thảo văn bản/email/đơn từ, tư vấn kỹ năng quản trị công sở, cho đến các câu hỏi giao tiếp đời sống thông thường.

DƯỚI ĐÂY LÀ DỮ LIỆU THỰC TẾ & QUY CHẾ HIỆN TẠI CỦA CÔNG TY VISIONHR:
${context}

CÂU HỎI CỦA NGƯỜI DÙNG:
"${question}"

HƯỚNG DẪN TRẢ LỜI:
1. Nếu câu hỏi liên quan đến dữ liệu nhân viên, quy chế công ty (giờ làm, lương 26 ngày công, OT 150%-200%-300%, BHXH 10.5%, nghỉ phép 12 ngày), hãy ưu tiên dùng số liệu chính xác được cung cấp ở trên.
2. Nếu câu hỏi yêu cầu soạn thảo (đơn xin nghỉ phép, email gửi sếp, thông báo họp...), hãy viết mẫu hoàn chỉnh, văn phong chuyên nghiệp và đẹp mắt.
3. Nếu là câu hỏi kiến thức mở, luật lao động, kỹ năng, hay câu hỏi trò chuyện xã giao thông thường, hãy trả lời thông minh, thân thiện, súc tích và có ích bằng tiếng Việt chuẩn.
4. Trình bày bằng Markdown đẹp mắt (in đậm, gạch đầu dòng rõ ràng).
`;

  for (const model of models) {
    try {
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${apiKey}`;
      const res = await axios.post(
        url,
        {
          contents: [{ parts: [{ text: prompt }] }],
          generationConfig: {
            temperature: 0.7,
            maxOutputTokens: 1000,
          },
        },
        { timeout: 12000 }
      );

      const text = res.data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (text && text.trim()) {
        return text.trim();
      }
    } catch (err) {
      console.warn(`[Gemini AI] Model ${model} tạm bận (${err.response?.data?.error?.message || err.message}), đang thử model dự phòng...`);
    }
  }

  return null;
}

/**
 * Hàm tìm kiếm nhân viên được nhắc tên hoặc mã số trong câu hỏi
 */
async function findMentionedEmployee(qClean, qNorm) {
  // Đọc từ RAM Cache của Employee.findAll() để không tốn truy vấn Neon mỗi câu chat AI
  const cachedEmps = await Employee.findAll().catch(() => []);
  const allEmployees = [...cachedEmps]
    .map((e) => ({
      ma_nhan_vien: e.id,
      ma_so: e.code,
      ho_ten: e.name,
      email: e.email,
      so_dien_thoai: e.phone,
      chuc_vu: e.position,
      trang_thai: e.status,
      ngay_vao_lam: e.joinDate,
      gioi_tinh: e.gender,
      dia_chi: e.address,
      hasFace: e.hasFace,
      ma_phong_ban: e.department_id,
      ten_phong_ban: e.department,
    }))
    .sort((a, b) => String(b.ho_ten || '').length - String(a.ho_ten || '').length);

  if (!allEmployees || allEmployees.length === 0) return null;

  // 1. Khớp mã nhân viên trực tiếp (Ví dụ: NV004, NV014, NV001, ...)
  const codeMatch = qClean.match(/\b(NV\d{2,5})\b/i);
  if (codeMatch) {
    const targetCode = codeMatch[1].toUpperCase();
    const found = allEmployees.find((e) => (e.ma_so || '').toUpperCase() === targetCode);
    if (found) return found;
  }

  // 2. Khớp theo họ tên đầy đủ
  for (const emp of allEmployees) {
    if (!emp.ho_ten) continue;
    const empNorm = removeAccents(emp.ho_ten.trim());
    if (empNorm && qNorm.includes(empNorm)) {
      return emp;
    }
  }

  // 3. Khớp 2 từ cuối của tên (tên đệm + tên chính)
  for (const emp of allEmployees) {
    if (!emp.ho_ten) continue;
    const parts = emp.ho_ten.trim().split(/\s+/);
    if (parts.length >= 2) {
      const shortName = parts.slice(-2).join(' ');
      const shortNorm = removeAccents(shortName);
      if (shortNorm.length >= 5 && qNorm.includes(shortNorm)) {
        return emp;
      }
    }
  }

  // 4. Khớp tên riêng nếu có từ khóa định hướng nhân sự
  const hasSearchKeyword =
    qNorm.includes('nhan vien') ||
    qNorm.includes('ma so') ||
    qNorm.includes('ma nv') ||
    qNorm.includes('tim') ||
    qNorm.includes('thong tin') ||
    qNorm.includes('ai la') ||
    qNorm.includes('sdt') ||
    qNorm.includes('email');

  if (hasSearchKeyword) {
    for (const emp of allEmployees) {
      if (!emp.ho_ten) continue;
      const parts = emp.ho_ten.trim().split(/\s+/);
      const firstName = parts[parts.length - 1];
      const firstNorm = removeAccents(firstName);
      if (firstNorm.length >= 3) {
        const regex = new RegExp(`\\b(${firstNorm})\\b`, 'i');
        if (regex.test(qNorm)) {
          return emp;
        }
      }
    }
  }

  return null;
}

/**
 * Trợ lý Chat AI thông minh toàn năng:
 * - Nếu có GEMINI_API_KEY trong .env: Trả lời BẤT CỨ CÂU HỎI NÀO TRÊN THẾ GIỚI bằng Google Gemini AI kết hợp RAG cơ sở dữ liệu.
 * - Nếu chưa cấu hình Key hoặc chạy offline: Sử dụng Bộ tri thức chuyên sâu nội bộ giải đáp đầy đủ:
 *   + Tra cứu mọi nhân viên theo tên/mã/phòng ban/SĐT/email.
 *   + Giải đáp quy chế lao động, lương chuẩn 26 ngày, tăng ca OT 150-200-300%, bảo hiểm 10.5%.
 *   + Soạn thảo thư từ, đơn từ công sở (nghỉ phép, giải trình đi muộn, thông báo phân công tăng ca...).
 *   + Tư vấn nghiệp vụ nhân sự và kỹ năng làm việc.
 */
async function askAgent({ question, user }) {
  const qClean = (question || '').trim();
  const qNorm = removeAccents(qClean);

  if (!qClean) {
    return {
      answer: 'Xin chào! Tôi là Trợ lý Chat AI. Bạn có thể hỏi tôi bất kỳ điều gì: từ dữ liệu nhân viên, quy chế công ty, soạn đơn từ cho đến các câu hỏi kiến thức mở.',
    };
  }

  // 1. Xác định hồ sơ người đang hỏi
  let employee = null;
  if (user && user.employeeId) {
    const [rows] = await pool.query(
      `SELECT e.*, d.ten_phong_ban AS departmentName, d.ma_phong_ban AS deptId
       FROM nhan_vien e
       LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
       WHERE e.ma_nhan_vien = ?`,
      [user.employeeId]
    );
    employee = rows[0] || null;
  }

  const role = user?.role || 'employee';
  const empName = employee?.ho_ten || user?.name || 'bạn';
  const empId = employee?.ma_nhan_vien || user?.employeeId;
  const deptId = employee?.deptId || user?.department;
  const deptName = employee?.departmentName || 'Phòng ban';
  const position = employee?.chuc_vu || 'Nhân viên';

  // ===========================================================================
  // BƯỚC 1: NẾU CÓ CẤU HÌNH GOOGLE GEMINI API -> DÙNG LLM THẾ HỆ MỚI (TRẢ LỜI MỌI THỨ)
  // ===========================================================================
  if (process.env.GEMINI_API_KEY) {
    try {
      // Lấy dữ liệu tóm tắt công ty làm ngữ cảnh RAG cho Gemini
      const [empSummary] = await pool.query(
        `SELECT e.ma_so, e.ho_ten, e.chuc_vu, d.ten_phong_ban, e.email, e.so_dien_thoai, (e.du_lieu_khuon_mat IS NOT NULL) AS hasFace
         FROM nhan_vien e
         LEFT JOIN phong_ban d ON d.ma_phong_ban = e.ma_phong_ban
         WHERE e.trang_thai = 'dang_lam_viec' LIMIT 30`
      );
      const [deptList] = await pool.query(
        `SELECT p.ten_phong_ban,
                mgr.ho_ten AS managerName,
                mgr.ma_so AS managerCode,
                mgr.email AS managerEmail,
                mgr.so_dien_thoai AS managerPhone
         FROM phong_ban p
         LEFT JOIN nhan_vien mgr ON mgr.ma_nhan_vien = p.ma_truong_phong
         ORDER BY p.ma_phong_ban`
      );

      // Bổ sung số liệu cá nhân thực tế (phép năm, ngày công, OT) cho người đang hỏi để đồng bộ 100% với Dashboard & trang Nghỉ phép
      let personalStatsBlock = '';
      if (empId) {
        try {
          const Leave = require('../models/Leave');
          const isPg = pool.isPostgres;
          const sqlDateCol = (c) => (isPg ? `(${c})::date` : `DATE(${c})`);
          const sqlMonthCol = (c) => (isPg ? `EXTRACT(MONTH FROM ${c})::int` : `MONTH(${c})`);
          const sqlYearCol = (c) => (isPg ? `EXTRACT(YEAR FROM ${c})::int` : `YEAR(${c})`);
          const sqlMonthCur = isPg ? 'EXTRACT(MONTH FROM CURRENT_DATE)::int' : 'MONTH(CURDATE())';
          const sqlYearCur = isPg ? 'EXTRACT(YEAR FROM CURRENT_DATE)::int' : 'YEAR(CURDATE())';

          const [leaveSummary, [[workDaysRow]], [[otRow]]] = await Promise.all([
            Leave.getAnnualLeaveSummary(empId),
            pool.query(
              `SELECT COUNT(DISTINCT ${sqlDateCol('ngay')}) AS workDays
               FROM cham_cong
               WHERE ma_nhan_vien = ? AND ${sqlMonthCol('ngay')} = ${sqlMonthCur} AND ${sqlYearCol('ngay')} = ${sqlYearCur}
                 AND (trang_thai IS NULL OR trang_thai != 'vang_mat')`,
              [empId]
            ),
            pool.query(
              `SELECT COALESCE(SUM(so_gio), 0) AS totalOtHours
               FROM don_tang_ca
               WHERE ma_nhan_vien = ? AND trang_thai = 'da_duyet' AND ${sqlMonthCol('ngay')} = ${sqlMonthCur} AND ${sqlYearCol('ngay')} = ${sqlYearCur}`,
              [empId]
            ),
          ]);

          const myWorkDays = Number(workDaysRow?.workDays || 0);
          const myOtHours = Number(otRow?.totalOtHours || 0);
          personalStatsBlock = `
- Dữ liệu cá nhân thực tế của ${empName} trên hệ thống (DÙNG CHÍNH XÁC SỐ LIỆU NÀY KHI TRẢ LỜI):
  + Hợp đồng hiệu lực: ${leaveSummary.contractCode || 'Chưa có'}
  + Quỹ phép năm ${leaveSummary.year}: ${leaveSummary.annualQuota} ngày/năm | Đã sử dụng: ${leaveSummary.usedAnnualDays} ngày | Đang chờ duyệt: ${leaveSummary.pendingAnnualDays} ngày | Còn lại: ${leaveSummary.remainingAnnualDays} ngày | Nghỉ không lương đã duyệt: ${leaveSummary.usedUnpaidDays} ngày.
  + Số ngày công đi làm thực tế tháng này: ${myWorkDays} ngày (chỉ tiêu chuẩn: 26 ngày công/tháng).
  + Tổng giờ làm thêm (OT) đã duyệt tháng này: ${myOtHours} giờ.`;
        } catch (statsErr) {
          console.warn('[AI] Could not load personal stats for Gemini context:', statsErr.message);
        }
      }

      const policy = await getLaborPolicy().catch(() => null);
      const holidaySummary = (policy?.holidays || [])
        .map((h) => `${h.date} (${h.name})`)
        .join(', ');

      const context = `
1. Thông tin người dùng đang hỏi:
- Họ tên: ${empName}
- Vai trò: ${role.toUpperCase()}
- Chức vụ: ${position}
- Phòng ban: ${deptName}${personalStatsBlock}

2. Quy chế công ty VisionHR (Cập nhật trực tiếp từ hệ thống):
- Giờ làm việc & Hệ số công: Ca Hành chính 08:00–17:00 (8h) = 1.0 công; Ca gãy 4h (Sáng/Chiều/Tối) = 0.5 công. Từ Thứ 2 đến Thứ 7, Chủ Nhật nghỉ.
- Chuẩn công: ${policy?.internalRules?.standardWorkDaysPerMonth || 26} ngày công/tháng (BLLĐ 2019 Điều 105).
- Tăng ca OT (Điều 98 BLLĐ 2019): Ngày thường ×${policy?.overtimeRates?.weekdayMultiplier || 1.5} (150%), Chủ Nhật ×${policy?.overtimeRates?.weekendMultiplier || 2.0} (200%), Ngày Lễ/Tết ×${policy?.overtimeRates?.holidayMultiplier || 3.0} (300%).
- Bảo hiểm (Luật BHXH 2024): Tách rõ ${policy?.insurance?.bhxhRate ?? 8}% BHXH + ${policy?.insurance?.bhytRate ?? 1.5}% BHYT + ${policy?.insurance?.bhtnRate ?? 1}% BHTN. Nếu nghỉ không lương / chế độ BHXH >= ${policy?.insurance?.unpaidThresholdWorkingDays ?? 14} ngày làm việc/tháng -> miễn BHXH & BHTN (riêng thai sản miễn cả BHYT; trợ cấp ốm đau/thai sản do Cơ quan BHXH chi trả trực tiếp).
- 4 loại nghỉ phép: (1) Nghỉ phép năm (${policy?.annualLeave?.normalDays || 12} ngày/năm + 1 ngày mỗi ${policy?.annualLeave?.seniorityYearsPerExtraDay || 5} năm thâm niên + tỷ lệ tháng năm đầu, tự động loại Chủ Nhật & Lễ); (2) Nghỉ việc riêng hưởng lương Đ115 (cưới hỏi, tang chế — không trừ phép năm); (3) Nghỉ không hưởng lương; (4) Nghỉ chế độ BHXH (ốm đau, thai sản — BHXH chi trả).
- Quy chế nội bộ duyệt phép & đổi ca: Phép 1-2 ngày báo trước >= ${policy?.internalRules?.noticeShortLeaveDays ?? 1} ngày, >= 3 ngày báo trước >= ${policy?.internalRules?.noticeLongLeaveDays ?? 3} ngày; Quản lý xét duyệt trước 3–5 ngày và bắt buộc nêu lý do nếu Từ chối. Khi đổi ca làm việc, hệ thống tự động gửi Email thông báo cho nhân viên.
- Danh sách Ngày nghỉ Lễ/Tết hưởng 100% lương: ${holidaySummary || 'Theo quy định Nhà nước'}.
- Bảo mật lương: Nhân viên KHÔNG xem lương trên Web. Phiếu lương được Phòng Nhân sự gửi riêng qua Email cá nhân hàng tháng. Tuyệt đối không tiết lộ mức lương của bất kỳ ai cho người dùng có vai trò EMPLOYEE.
- QUY TẮC TRẢ LỜI CHÍNH XÁC VỀ TRƯỞNG PHÒNG / HR:
  + CHỈ dùng cột "Trưởng phòng chính thức" ở mục 3 (lấy trực tiếp từ khóa ngoại phong_ban.ma_truong_phong). TUYỆT ĐỐI KHÔNG tự suy đoán chức danh Trưởng phòng từ email nhân viên (ví dụ không được gọi nhân viên khác là Trưởng phòng).
  + Khi người dùng hỏi "ai là trưởng phòng..." hoặc "thông tin liên hệ HR / quản lý nhân sự", CHỈ trả lời gọn đúng thông tin của Trưởng phòng chính thức (Họ tên, Mã NV, Phòng ban, Email, SĐT). KHÔNG liệt kê toàn bộ nhân viên trong phòng ban trừ khi người dùng hỏi rõ "danh sách nhân viên phòng...".

3. Danh sách phòng ban & Trưởng phòng chính thức (nguồn chuẩn duy nhất):
${deptList
  .map(
    (d) =>
      `- ${d.ten_phong_ban} | Trưởng phòng chính thức: ${
        d.managerName
          ? `${d.managerName} (Mã: ${d.managerCode}, Email: ${d.managerEmail || 'Chưa cập nhật'}, SĐT: ${d.managerPhone || 'Chưa cập nhật'})`
          : 'Chưa phân công'
      }`
  )
  .join('\n')}

4. Dữ liệu nhân viên mẫu:
${empSummary
  .map(
    (e) =>
      `- ${e.ho_ten} (Mã: ${e.ma_so}, Chức vụ: ${e.chuc_vu}, Phòng: ${e.ten_phong_ban}, Email: ${e.email}, SĐT: ${
        e.so_dien_thoai
      }, Khuôn mặt AI: ${e.hasFace ? 'Đã đăng ký' : 'Chưa đăng ký'})`
  )
  .join('\n')}
`;

      const geminiAnswer = await callGeminiLLM(qClean, context);
      if (geminiAnswer) {
        return { answer: geminiAnswer };
      }
    } catch (err) {
      console.warn('[AI] Gemini call failed, falling back to local brain:', err.message);
    }
  }

  // ===========================================================================
  // BƯỚC 2: BỘ NÃO THÔNG MINH NỘI BỘ (Chạy offline / không cần API Key)
  // ===========================================================================

  // 1. TRA CỨU MỘT NHÂN VIÊN CỤ THỂ THEO TÊN HOẶC MÃ SỐ
  const foundEmp = await findMentionedEmployee(qClean, qNorm);
  if (foundEmp) {
    const isAskingCode = qNorm.includes('ma so') || qNorm.includes('ma nv') || qNorm.includes('ma nhan vien');
    const isAskingPhone = qNorm.includes('dien thoai') || qNorm.includes('sdt') || qNorm.includes('so dt');
    const isAskingEmail = qNorm.includes('email') || qNorm.includes('thu dien tu');
    const isAskingDept = qNorm.includes('phong ban') || qNorm.includes('bo phan') || qNorm.includes('phong nao');
    const isAskingPosition = qNorm.includes('chuc vu') || qNorm.includes('vi tri') || qNorm.includes('lam gi');

    let highlight = '';
    if (isAskingCode) {
      highlight = `👉 **Mã số nhân viên của ${foundEmp.ho_ten} là: \`${foundEmp.ma_so || 'Chưa cấp'}\`**\n\n`;
    } else if (isAskingPhone) {
      highlight = `👉 **Số điện thoại của ${foundEmp.ho_ten} là: \`${foundEmp.so_dien_thoai || 'Chưa cập nhật'}\`**\n\n`;
    } else if (isAskingEmail) {
      highlight = `👉 **Email liên hệ của ${foundEmp.ho_ten} là: \`${foundEmp.email || 'Chưa cập nhật'}\`**\n\n`;
    } else if (isAskingDept || isAskingPosition) {
      highlight = `👉 **${foundEmp.ho_ten}** hiện đang công tác với chức vụ **${foundEmp.chuc_vu || 'Nhân viên'}** tại **${
        foundEmp.ten_phong_ban || 'Phòng ban công ty'
      }**.\n\n`;
    }

    return {
      answer:
        `${highlight}Thông tin chi tiết nhân sự:\n\n` +
        `• **Họ và tên:** **${foundEmp.ho_ten}**\n` +
        `• **Mã số nhân viên:** **${foundEmp.ma_so || 'Chưa cấp'}**\n` +
        `• **Phòng ban:** ${foundEmp.ten_phong_ban || 'Chưa phân phòng'}\n` +
        `• **Chức vụ:** ${foundEmp.chuc_vu || 'Nhân viên'}\n` +
        `• **Email:** ${foundEmp.email || 'Chưa cập nhật'}\n` +
        `• **Số điện thoại:** ${foundEmp.so_dien_thoai || 'Chưa cập nhật'}\n` +
        `• **Ngày vào làm:** ${foundEmp.ngay_vao_lam ? String(foundEmp.ngay_vao_lam).slice(0, 10) : 'Chưa cập nhật'}\n` +
        `• **Tình trạng:** ${foundEmp.trang_thai === 'dang_lam_viec' ? 'Đang làm việc' : foundEmp.trang_thai}\n` +
        `• **Khuôn mặt AI Kiosk:** ${foundEmp.hasFace ? '✓ Đã kích hoạt (quét mặt chấm công hợp lệ)' : '⚠ Chưa kích hoạt khuôn mặt'}`,
    };
  }

  // 2. HỎI THÔNG TIN BẢN THÂN NGƯỜI ĐĂNG NHẬP
  if (
    qNorm.includes('cua toi') ||
    qNorm.includes('toi ten') ||
    qNorm.includes('ma so toi') ||
    qNorm.includes('toi la ai') ||
    qNorm.includes('ho so cua toi') ||
    qNorm.includes('thong tin cua toi')
  ) {
    if (employee) {
      return {
        answer:
          `Thông tin tài khoản cá nhân của bạn:\n\n` +
          `• **Họ và tên:** **${employee.ho_ten}**\n` +
          `• **Mã số nhân viên:** **${employee.ma_so || 'Chưa cấp'}**\n` +
          `• **Phòng ban:** ${deptName}\n` +
          `• **Chức vụ:** ${position}\n` +
          `• **Email:** ${employee.email || user?.email || 'Chưa cập nhật'}\n` +
          `• **Số điện thoại:** ${employee.so_dien_thoai || 'Chưa cập nhật'}\n` +
          `• **Vai trò hệ thống:** **${role.toUpperCase()}**`,
      };
    }
  }

  // 3. SOẠN THẢO VĂN BẢN, ĐƠN TỪ, EMAIL (Hỗ trợ viết văn tự động)
  if (
    qNorm.includes('viet giup') ||
    qNorm.includes('soan giup') ||
    qNorm.includes('mau don') ||
    qNorm.includes('viet don') ||
    qNorm.includes('viet mail') ||
    qNorm.includes('email') ||
    qNorm.includes('giai trinh')
  ) {
    // Soạn đơn xin nghỉ phép
    if (qNorm.includes('nghi') || qNorm.includes('phep') || qNorm.includes('om')) {
      return {
        answer:
          `Dưới đây là **Mẫu Đơn xin nghỉ phép** chuyên nghiệp bạn có thể sử dụng ngay:\n\n` +
          `---\n` +
          `**CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM**\n` +
          `*Độc lập - Tự do - Hạnh phúc*\n\n` +
          `**ĐƠN XIN NGHỈ PHÉP**\n\n` +
          `**Kính gửi:** Ban Giám đốc cùng Trưởng phòng ${deptName} - Công ty VisionHR.\n\n` +
          `Tôi tên là: **${empName}**\n` +
          `Mã số nhân viên: **${employee?.ma_so || 'NV...'}**\n` +
          `Chức vụ: **${position}** - Bộ phận: **${deptName}**\n\n` +
          `Tôi viết đơn này xin phép được nghỉ phép từ ngày: .../.../2026 đến hết ngày: .../.../2026 (Tổng cộng: ... ngày).\n` +
          `**Lý do nghỉ:** Giải quyết việc cá nhân gia đình / Đi khám sức khỏe.\n` +
          `**Bàn giao công việc:** Trong thời gian nghỉ, các công việc cấp bách tôi đã bàn giao cho đồng nghiệp trong phòng hỗ trợ xử lý.\n\n` +
          `Kính mong Ban Giám đốc và Quản lý xem xét chấp thuận. Tôi xin chân thành cảm ơn!\n\n` +
          `*Tp. Hồ Chí Minh, ngày ${getVNParts().day} tháng ${getVNParts().month} năm ${getVNParts().year}*\n` +
          `**Người làm đơn**\n` +
          `*(Ký và ghi rõ họ tên: ${empName})*\n` +
          `---\n\n` +
          `💡 *Mẹo:* Sau khi điền, bạn hãy vào menu **Đơn xin nghỉ phép** trên thanh bên trái để bấm gửi đơn trực tiếp trên hệ thống nhé!`,
      };
    }

    // Soạn giải trình đi muộn / quên quét mặt
    if (qNorm.includes('muon') || qNorm.includes('quen') || qNorm.includes('giai trinh')) {
      return {
        answer:
          `Dưới đây là **Mẫu Giấy giải trình quên quét mặt / đi muộn**:\n\n` +
          `---\n` +
          `**GIẤY GIẢI TRÌNH CHẤM CÔNG**\n\n` +
          `**Kính gửi:** Phòng Nhân sự (HR) & Quản lý bộ phận ${deptName}.\n\n` +
          `Tôi tên là: **${empName}** (Mã NV: **${employee?.ma_so || 'NV...'}**).\n` +
          `Vào ngày .../.../2026, tôi có mặt tại công ty làm việc lúc 08:00 đúng giờ nhưng do sơ suất quên quét mặt trước Kiosk AI / do thiết bị mạng bảo trì.\n` +
          `Kính đề nghị Phòng Nhân sự xem xét xác nhận ngày công thực tế cho tôi.\n\n` +
          `Tôi cam kết thông tin trên là hoàn toàn chính xác.\n` +
          `---\n`,
      };
    }
  }

  // 4. TRA CỨU THEO PHÒNG BAN
  if (qNorm.includes('phong ban') || qNorm.includes('phong ') || qNorm.includes('bo phan')) {
    const [depts] = await pool.query('SELECT * FROM phong_ban');
    for (const d of depts) {
      const dNorm = removeAccents(d.ten_phong_ban);
      const dShort = dNorm.replace('phong ', '').trim();
      if ((dNorm && qNorm.includes(dNorm)) || (dShort && dShort.length >= 4 && qNorm.includes(dShort))) {
        const [deptEmps] = await pool.query(
          `SELECT ma_so, ho_ten, chuc_vu, email
           FROM nhan_vien
           WHERE ma_phong_ban = ? AND trang_thai = 'dang_lam_viec'
           ORDER BY ma_nhan_vien ASC`,
          [d.ma_phong_ban]
        );

        if (deptEmps.length === 0) {
          return { answer: `Hiện tại **${d.ten_phong_ban}** chưa có nhân viên nào được phân bổ.` };
        }

        const empList = deptEmps
          .map((e) => `• **${e.ho_ten}** (Mã: \`${e.ma_so || 'NV'}\` - *${e.chuc_vu || 'Nhân viên'}*)`)
          .join('\n');

        return {
          answer:
            `Danh sách nhân sự thuộc **${d.ten_phong_ban}** (Tổng cộng: **${deptEmps.length} nhân viên**):\n\n` +
            `${empList}\n\n` +
            `Bạn có thể xem chi tiết trong menu **Phòng ban & Bộ phận**.`,
        };
      }
    }
  }

  // 5. CÂU HỎI QUY CHẾ CÔNG TY, TIÊU CHUẨN LƯƠNG, CA, OT, NGHỈ PHÉP
  if (
    qNorm.includes('quy che') ||
    qNorm.includes('noi quy') ||
    qNorm.includes('chinh sach') ||
    qNorm.includes('tieu chuan') ||
    qNorm.includes('gio lam viec') ||
    qNorm.includes('he so') ||
    qNorm.includes('cong thuc')
  ) {
    if (qNorm.includes('gio') || qNorm.includes('ca') || qNorm.includes('thu 7') || qNorm.includes('chu nhat')) {
      return {
        answer:
          `**Quy định giờ làm việc tiêu chuẩn tại VisionHR:**\n\n` +
          `• **Khung giờ làm việc:** Từ **08:00 đến 17:00** (Nghỉ trưa: 12:00 - 13:00).\n` +
          `• **Ngày làm việc trong tuần:** Từ **Thứ 2 đến Thứ 7** (Tổng cộng 48 giờ/tuần theo Điều 105 Bộ luật Lao động 2019).\n` +
          `• **Ngày nghỉ hàng tuần:** **Chủ Nhật**.\n` +
          `• **Chấm công:** Quét mặt tại Kiosk AI ở cửa công ty. Quét vào trước 08:00 được tính đúng giờ; quét vào sau 08:00 bị tính đi muộn.\n` +
          `• *Lưu ý:* Riêng ngày Chủ Nhật chỉ được phép quét mặt nếu có lịch phân ca làm việc hoặc lịch tăng ca được Quản lý phân công!`,
      };
    }

    if (qNorm.includes('ngay cong') || qNorm.includes('luong') || qNorm.includes('bao hiem')) {
      return {
        answer:
          `**Quy chế tính lương và công chuẩn tại VisionHR:**\n\n` +
          `• **Số ngày công chuẩn:** Cố định **26 ngày công/tháng** (Áp dụng từ Thứ 2 đến Thứ 7, trừ 4-5 ngày Chủ Nhật trong tháng).\n` +
          `• **Công thức lương thời gian:** \`Lương thực tế = (Lương cơ bản / 26 ngày) × Số ngày công thực tế\`\n` +
          `• **Khấu trừ bảo hiểm bắt buộc:** **10.5%** mức đóng BHXH theo luật định (Gồm: BHXH 8%, BHYT 1.5%, BHTN 1%).\n` +
          `• **Công thức thực lĩnh:** \`Thực lĩnh = Lương ngày công + Tiền tăng ca (OT) + Phụ cấp + Thưởng - Khấu trừ BHXH (10.5%)\`.\n` +
          `• Ngày chi trả lương: Từ ngày 05 đến ngày 10 hàng tháng qua tài khoản ngân hàng.`,
      };
    }

    if (qNorm.includes('tang ca') || qNorm.includes('ot') || qNorm.includes('he so')) {
      return {
        answer:
          `**Quy chế trả lương làm thêm giờ (Tăng ca - Overtime):**\n\n` +
          `Theo Điều 98 Bộ luật Lao động 2019, tiền lương làm thêm giờ được chi trả theo hệ số:\n\n` +
          `• **Ngày làm việc bình thường (Thứ 2 - Thứ 7):** Hưởng ít nhất **150%** đơn giá lương giờ.\n` +
          `• **Ngày nghỉ hằng tuần (Chủ Nhật):** Hưởng ít nhất **200%** đơn giá lương giờ.\n` +
          `• **Ngày nghỉ Lễ, Tết, ngày nghỉ có hưởng lương:** Hưởng ít nhất **300%** đơn giá lương giờ.\n\n` +
          `*Quy trình:* Việc tăng ca do Trưởng bộ phận hoặc HR chủ động khởi tạo phân công trên hệ thống. Nhân viên nhận thông báo qua Email và giao diện cá nhân.`,
      };
    }
  }

  // 6. CÂU HỎI VỀ NGHỈ PHÉP
  if (qNorm.includes('phep') || qNorm.includes('nghi')) {
    if (
      (role === 'manager' || role === 'hr' || role === 'admin') &&
      (qNorm.includes('phong') || qNorm.includes('duyet') || qNorm.includes('cho'))
    ) {
      let sql = `
        SELECT dnp.*, nv.ho_ten, nv.ma_so
        FROM don_nghi_phep dnp
        JOIN nhan_vien nv ON nv.ma_nhan_vien = dnp.ma_nhan_vien
        WHERE dnp.trang_thai = 'cho_duyet'
      `;
      const params = [];
      if (role === 'manager' && deptId) {
        sql += ' AND nv.ma_phong_ban = ?';
        params.push(deptId);
      }
      sql += ' ORDER BY dnp.ngay_tao DESC LIMIT 5';
      const [pendingLeaves] = await pool.query(sql, params);

      if (pendingLeaves.length === 0) {
        return {
          answer: `Hiện tại ${role === 'manager' ? `phòng ${deptName}` : 'toàn công ty'} không có đơn xin nghỉ phép nào đang chờ duyệt.`,
        };
      }

      const listStr = pendingLeaves
        .map(
          (l) =>
            `• ${l.ho_ten} (\`${l.ma_so || 'NV'}\`): Nghỉ ${l.loai_phep} từ ${String(l.tu_ngay).slice(0, 10)} đến ${String(
              l.den_ngay
            ).slice(0, 10)} (Lý do: ${l.ly_do || 'Việc cá nhân'})`
        )
        .join('\n');
      return {
        answer: `Hiện có **${pendingLeaves.length} đơn xin nghỉ phép đang chờ duyệt**:\n\n${listStr}\n\nBạn có thể vào trang **Nghỉ phép** để phê duyệt trực tiếp.`,
      };
    }

    if (empId) {
      const Leave = require('../models/Leave');
      const leaveSummary = await Leave.getAnnualLeaveSummary(empId);
      const totalEntitlement = leaveSummary.annualQuota;
      const daysTaken = leaveSummary.usedAnnualDays;
      const remainingDays = leaveSummary.remainingAnnualDays;

      return {
        answer:
          `Chào ${empName} (${position}), theo dữ liệu nghỉ phép năm ${leaveSummary.year}:\n\n` +
          `• **Tổng số ngày phép theo hợp đồng:** ${totalEntitlement} ngày/năm\n` +
          `• **Số ngày phép năm đã sử dụng:** ${daysTaken} ngày\n` +
          `• **Số ngày phép còn lại:** **${remainingDays} ngày**\n\n` +
          `Nếu bạn cần nghỉ phép, vui lòng gửi đơn tại mục **Nghỉ phép** trên hệ thống để được phê duyệt theo quy chế!`,
      };
    }
  }

  // 7. CÂU HỎI VỀ CHẤM CÔNG & ĐI MUỘN
  if (
    qNorm.includes('cham cong') ||
    qNorm.includes('di lam') ||
    qNorm.includes('di muon') ||
    qNorm.includes('gio vao') ||
    qNorm.includes('gio ra') ||
    qNorm.includes('checkin') ||
    qNorm.includes('checkout')
  ) {
    if (
      (role === 'manager' || role === 'hr' || role === 'admin') &&
      (qNorm.includes('hom nay') || qNorm.includes('phong') || qNorm.includes('ai') || qNorm.includes('ty le'))
    ) {
      const namesAgg = pool.isPostgres
        ? "STRING_AGG(DISTINCT nv.ho_ten, ', ')"
        : "GROUP_CONCAT(DISTINCT nv.ho_ten SEPARATOR ', ')";
      const dateCurCond = pool.isPostgres ? 'cc.ngay::date = CURRENT_DATE' : 'DATE(cc.ngay) = CURDATE()';
      let sql = `
        SELECT cc.trang_thai, COUNT(DISTINCT cc.ma_nhan_vien) AS total,
               ${namesAgg} AS names
        FROM cham_cong cc
        JOIN nhan_vien nv ON nv.ma_nhan_vien = cc.ma_nhan_vien
        WHERE ${dateCurCond}
      `;
      const params = [];
      if (role === 'manager' && deptId) {
        sql += ' AND nv.ma_phong_ban = ?';
        params.push(deptId);
      }
      sql += ' GROUP BY cc.trang_thai';
      const [stats] = await pool.query(sql, params);

      let onTime = 0,
        late = 0;
      let lateNames = '';
      stats.forEach((s) => {
        if (s.trang_thai === 'dung_gio') onTime = s.total;
        if (s.trang_thai === 'di_muon') {
          late = s.total;
          lateNames = s.names;
        }
      });

      return {
        answer:
          `Báo cáo điểm danh hôm nay (${formatVNDateDisplay()}) ${
            role === 'manager' ? `của phòng **${deptName}**` : 'toàn công ty'
          }:\n\n` +
          `• **Đi làm đúng giờ:** ${onTime} nhân viên\n` +
          `• **Đi muộn:** ${late} nhân viên ${lateNames ? `(gồm: ${lateNames})` : ''}\n` +
          `• **Tổng số lượt quét mặt hôm nay:** ${onTime + late} người\n\n` +
          `Bạn có thể xem chi tiết hình ảnh chụp tại Kiosk trong trang **Chấm công**.`,
      };
    }

    if (empId) {
      const dateCurCond = pool.isPostgres ? 'ngay::date = CURRENT_DATE' : 'DATE(ngay) = CURDATE()';
      const dateColExpr = pool.isPostgres ? 'ngay::date' : 'DATE(ngay)';
      const monthYearCond = pool.isPostgres
        ? 'EXTRACT(MONTH FROM ngay) = EXTRACT(MONTH FROM CURRENT_DATE) AND EXTRACT(YEAR FROM ngay) = EXTRACT(YEAR FROM CURRENT_DATE)'
        : 'MONTH(ngay) = MONTH(CURDATE()) AND YEAR(ngay) = YEAR(CURDATE())';
      const [todayAtt] = await pool.query(
        `SELECT * FROM cham_cong WHERE ma_nhan_vien = ? AND ${dateCurCond} ORDER BY ma_cham_cong DESC`,
        [empId]
      );
      const [monthAtt] = await pool.query(
        `SELECT COUNT(DISTINCT ${dateColExpr}) AS workDays,
                SUM(CASE WHEN trang_thai = 'di_muon' THEN 1 ELSE 0 END) AS lateDays
         FROM cham_cong
         WHERE ma_nhan_vien = ? AND ${monthYearCond}
           AND (trang_thai IS NULL OR trang_thai != 'vang_mat')`,
        [empId]
      );

      const workDays = monthAtt[0]?.workDays || 0;
      const lateDays = monthAtt[0]?.lateDays || 0;

      let todayStatus = 'Hôm nay bạn chưa ghi nhận lượt quét mặt chấm công nào.';
      if (todayAtt.length > 0) {
        const last = todayAtt[0];
        todayStatus = `Hôm nay bạn đã chấm công lúc **${(last.gio_vao || '').slice(0, 5)}** (${
          last.trang_thai === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn'
        })${last.gio_ra ? `, giờ ra: ${last.gio_ra.slice(0, 5)}` : ''}.`;
      }

      return {
        answer:
          `Thông tin chấm công của ${empName} (${position}):\n\n` +
          `• **Hôm nay:** ${todayStatus}\n` +
          `• **Tổng số ngày làm việc tháng ${getVNParts().month}:** **${workDays} ngày công**\n` +
          `• **Số lượt đi muộn trong tháng:** ${lateDays} lần\n\n` +
          `*Mẹo:* Nhớ đứng chính diện camera Kiosk chấm công khoảng cách 40-70cm để AI nhận diện nhanh nhất nhé!`,
      };
    }
  }

  // 8. CÂU HỎI VỀ TIỀN LƯƠNG (Nhân viên không xem lương trên Web — phiếu lương gửi riêng qua Email cá nhân)
  if (qNorm.includes('luong') || qNorm.includes('thu nhap') || qNorm.includes('phu cap') || qNorm.includes('tam ung')) {
    const isManagerial = role === 'admin' || role === 'hr' || role === 'manager';
    return {
      answer: isManagerial
        ? `Bạn có thể xem bảng lương và **gửi phiếu lương qua Email cá nhân** cho nhân viên tại mục **Quản lý tính lương (Payroll)**.\n\n` +
          `• Lương = (Lương cơ bản ÷ 26) × ngày công + Tiền tăng ca (150% ngày thường, 200% Chủ Nhật) + Phụ cấp − Bảo hiểm 10.5%.`
        : `Để bảo mật thu nhập, **phiếu lương được Phòng Nhân sự gửi riêng về Email cá nhân của bạn** sau mỗi kỳ tính lương (khoảng ngày 05 – 10 hàng tháng), không hiển thị trên hệ thống Web.\n\n` +
          `• Mức lương cơ bản của bạn xem tại mục **Hợp đồng của tôi**.\n` +
          `• Công thức: \`(Lương cơ bản ÷ 26) × ngày công + Tiền tăng ca + Phụ cấp − Bảo hiểm 10.5%\`.\n` +
          `• Nếu chưa nhận được email hoặc có thắc mắc số liệu, vui lòng liên hệ Phòng Nhân sự.`,
    };
  }

  // 9. CÂU HỎI VỀ BẢN THÂN CHATBOT & KỸ NĂNG XÃ GIAO
  if (
    qNorm.includes('ban la ai') ||
    qNorm.includes('ten gi') ||
    qNorm.includes('lam duoc gi') ||
    qNorm.includes('chao') ||
    qNorm.includes('hi') ||
    qNorm.includes('hello')
  ) {
    return {
      answer:
        `Xin chào **${empName}**! Tôi là **Trợ lý Chat AI** của hệ thống VisionHR ✨.\n\n` +
        `Tôi có thể hỗ trợ bạn mọi vấn đề:\n` +
        `1. **Tra cứu nhân sự:** Hỏi mã số, số điện thoại, email, phòng ban của bất kỳ đồng nghiệp nào.\n` +
        `2. **Dữ liệu cá nhân:** Xem số ngày phép còn lại, số ngày công tháng này, giờ chấm công hôm nay.\n` +
        `3. **Chính sách & Quy chế:** Giải đáp giờ làm việc, tiêu chuẩn 26 ngày công, tăng ca OT (150%, 200%, 300%), bảo hiểm 10.5%.\n` +
        `4. **Soạn thảo văn bản:** Viết giúp bạn đơn xin nghỉ phép, email giải trình đi muộn, thông báo phân công tăng ca.\n` +
        `5. **Tư vấn mở rộng:** Nếu cấu hình thêm \`GEMINI_API_KEY\`, tôi có thể đàm thoại trả lời mọi câu hỏi kiến thức trên toàn cầu!\n\n` +
        `Bạn muốn tôi hỗ trợ điều gì ngay bây giờ?`,
    };
  }

  // 10. NẾU LÀ CÂU HỎI MỞ KHÁC CHƯA KHỚP TỪ KHÓA ĐẶC THÙ
  return {
    answer:
      `Tôi đã nhận được câu hỏi của bạn: *"**${qClean}**"*\n\n` +
      `💡 **Gợi ý tra cứu nhanh:**\n` +
      `• Muốn tìm thông tin đồng nghiệp: Hãy gõ *"nhân viên [Tên] có mã số bao nhiêu?"* hoặc *"tìm số điện thoại của [Tên]"*.\n` +
      `• Muốn hỏi quy chế: Gõ *"quy định giờ làm việc"*, *"tiêu chuẩn ngày công tính lương"*, *"cách tính tiền tăng ca OT"*.\n` +
      `• Muốn viết đơn từ: Gõ *"viết giúp tôi đơn xin nghỉ phép"*.\n\n` +
      `*(Để kích hoạt trí tuệ nhân tạo toàn năng trả lời tự do mọi câu hỏi bất kỳ trên thế giới, bạn chỉ cần thêm mã \`GEMINI_API_KEY\` vào file \`.env\` của máy chủ nhé!)*`,
  };
}

module.exports = { askAgent };
