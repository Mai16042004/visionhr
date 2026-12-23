
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const Employee = require('../models/Employee');
const User = require('../models/User');
const { detectFace, checkDuplicateFace } = require('../services/faceRecognitionService');
const { sendOnboardingEmail } = require('../services/emailService');
const { logAudit } = require('../utils/auditLogger');
const { notifyEmployee, notifyManagersAndHR } = require('../services/notificationService');
const {
  assertSingleDepartmentManager,
  syncDepartmentManager,
} = require('../utils/departmentManagerGuard');
const pool = require('../config/db');

function computeImageHash(base64Str) {
  if (!base64Str) return '';
  const clean = base64Str.includes(',') ? base64Str.split(',')[1] : base64Str;
  return crypto.createHash('sha256').update(clean.trim()).digest('hex');
}

function validateContactFields(phone, idCard, dob, email) {
  if (email !== undefined && email !== null && String(email).trim() !== '') {
    const cleanEmail = String(email).trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
      return 'Địa chỉ Email không đúng định dạng.';
    }
  }
  if (phone !== undefined && phone !== null && String(phone).trim() !== '') {
    const cleanPhone = String(phone).replace(/\s+/g, '');
    if (!/^\d{10,11}$/.test(cleanPhone)) {
      return 'Số điện thoại không hợp lệ (chỉ gồm 10 đến 11 chữ số, không chứa chữ cái).';
    }
  }
  if (idCard !== undefined && idCard !== null && String(idCard).trim() !== '') {
    const cleanIdCard = String(idCard).replace(/\s+/g, '');
    if (!/^(\d{9}|\d{12})$/.test(cleanIdCard)) {
      return 'Số CCCD / CMND không hợp lệ (phải gồm đúng 9 hoặc 12 chữ số, không chứa chữ cái).';
    }
  }
  if (dob !== undefined && dob !== null && String(dob).trim() !== '') {
    const birthDate = new Date(String(dob).slice(0, 10));
    const today = new Date();
    if (Number.isNaN(birthDate.getTime()) || birthDate > today) {
      return 'Ngày sinh không hợp lệ (không được vượt quá ngày hiện tại).';
    }
    let age = today.getFullYear() - birthDate.getFullYear();
    const m = today.getMonth() - birthDate.getMonth();
    if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) {
      age--;
    }
    if (age < 15) {
      return 'Nhân viên phải đủ từ 15 tuổi trở lên theo Bộ luật Lao động 2019.';
    }
  }
  return null;
}

async function checkUniquePhoneAndIdCard(phone, idCard, excludeEmployeeId = null) {
  if (phone) {
    const dupPhone = await Employee.findByPhone(phone, excludeEmployeeId);
    if (dupPhone) {
      return `Số điện thoại "${phone}" đã được sử dụng cho nhân viên "${dupPhone.name}" (${dupPhone.code}).`;
    }
  }
  if (idCard) {
    const dupIdCard = await Employee.findByIdCard(idCard, excludeEmployeeId);
    if (dupIdCard) {
      return `Số CCCD / CMND "${idCard}" đã tồn tại trên hệ thống cho nhân viên "${dupIdCard.name}" (${dupIdCard.code}).`;
    }
  }
  return null;
}

async function getEmployees(req, res) {
  try {
    let employees = await Employee.findAll();
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        employees = employees.filter((e) => Number(e.department_id) === Number(mgrDept.departmentId));
      }
    }
    res.json(employees);
  } catch (err) {
    console.error('[EmployeeController] getEmployees error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy danh sách nhân viên: ' + err.message });
  }
}

async function getEmployeeById(req, res) {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên.' });
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId && Number(employee.department_id) !== Number(mgrDept.departmentId)) {
        return res.status(403).json({ message: 'Bạn chỉ được phép xem và quản lý nhân viên thuộc phòng ban của mình.' });
      }
    }
    res.json(employee);
  } catch (err) {
    console.error('[EmployeeController] getEmployeeById error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy chi tiết nhân viên: ' + err.message });
  }
}

async function getUnlinkedAccounts(req, res) {
  try {
    const { currentEmployeeId } = req.query;
    const accounts = await User.getUnlinkedAccounts(currentEmployeeId ? Number(currentEmployeeId) : null);
    res.json(accounts);
  } catch (err) {
    console.error('[EmployeeController] getUnlinkedAccounts error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy danh sách tài khoản: ' + err.message });
  }
}

async function createEmployee(req, res) {
  try {
    const {
      code,
      name,
      email,
      accountAction,
      linkAccountId,
      newAccountEmail,
      newAccountRole,
      newAccountPassword,
    } = req.body;

    if (!name || !email) {
      return res.status(400).json({ message: 'Vui lòng điền đầy đủ Họ tên và Email.' });
    }
    if (!req.body.phone || !String(req.body.phone).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập Số điện thoại nhân viên.' });
    }
    if (!req.body.dob || !String(req.body.dob).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập Ngày sinh nhân viên.' });
    }
    if (!req.body.idCard || !String(req.body.idCard).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập Số CCCD / CMND nhân viên.' });
    }
    if (!req.body.address || !String(req.body.address).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập Địa chỉ thường trú / Nơi ở hiện tại.' });
    }

    const contactErr = validateContactFields(req.body.phone, req.body.idCard, req.body.dob, email);
    if (contactErr) {
      return res.status(400).json({ message: contactErr });
    }
    if (req.body.phone) req.body.phone = String(req.body.phone).replace(/\s+/g, '');
    if (req.body.idCard) req.body.idCard = String(req.body.idCard).replace(/\s+/g, '');

    const dupContactErr = await checkUniquePhoneAndIdCard(req.body.phone, req.body.idCard, null);
    if (dupContactErr) {
      return res.status(400).json({ message: dupContactErr });
    }

    // Nếu là Quản lý phòng ban, bắt buộc nhân viên mới phải thuộc phòng ban của quản lý đó
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        req.body.departmentId = mgrDept.departmentId;
      }
    }

    let cleanCode = code ? code.trim() : '';
    if (!cleanCode || cleanCode.toUpperCase() === 'AUTO') {
      cleanCode = await Employee.getNextCode();
      req.body.code = cleanCode;
    } else {
      // Kiểm tra trùng mã nhân viên nếu người dùng tự nhập
      const existingCode = await Employee.findByCode(cleanCode);
      if (existingCode) {
        return res.status(400).json({ message: `Mã nhân viên "${cleanCode}" đã tồn tại trên hệ thống (${existingCode.name}).` });
      }
    }

    const cleanEmail = email.trim().toLowerCase();

    // Kiểm tra trùng email nhân viên và email tài khoản trước khi chèn vào DB
    const existingEmail = await Employee.findByEmail(cleanEmail);
    if (existingEmail) {
      return res.status(400).json({ message: `Email "${cleanEmail}" đã được sử dụng cho nhân viên "${existingEmail.name}".` });
    }

    if (accountAction === 'create') {
      if (!newAccountPassword || !newAccountPassword.trim()) {
        return res.status(400).json({ message: 'Vui lòng nhập mật khẩu cho tài khoản đăng nhập mới.' });
      }
      const accEmail = (newAccountEmail || cleanEmail).trim().toLowerCase();
      const existingUser = await User.findByEmail(accEmail);
      if (existingUser) {
        return res.status(400).json({ message: `Email tài khoản "${accEmail}" đã được sử dụng bởi một tài khoản khác.` });
      }
    }

    // Ràng buộc mỗi phòng ban chỉ có tối đa 1 Trưởng phòng / Quản lý (Manager)
    const targetRole = accountAction === 'create' ? newAccountRole || 'employee' : null;
    await assertSingleDepartmentManager({
      departmentId: req.body.departmentId,
      position: req.body.position,
      accountRole: targetRole,
    });

    const employee = await Employee.create(req.body);

    // Xử lý liên kết hoặc tạo tài khoản nếu có yêu cầu
    if (accountAction === 'link' && linkAccountId) {
      const linkedAcc = await User.findById(Number(linkAccountId));
      await assertSingleDepartmentManager({
        departmentId: req.body.departmentId,
        position: req.body.position,
        accountRole: linkedAcc?.role || null,
        excludeEmployeeId: employee.id,
        excludeUserId: Number(linkAccountId),
      });
      await User.linkAccountToEmployee(Number(linkAccountId), employee.id);
      await syncDepartmentManager({
        departmentId: employee.department_id || req.body.departmentId,
        employeeId: employee.id,
        position: employee.position || req.body.position,
        accountRole: linkedAcc?.role || null,
      });
    } else if (accountAction === 'create') {
      const accEmail = (newAccountEmail || cleanEmail).trim().toLowerCase();
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(newAccountPassword.trim(), salt);
      await User.create({
        name: name.trim(),
        email: accEmail,
        passwordHash,
        role: newAccountRole || 'employee',
        employeeId: employee.id,
      });
      await syncDepartmentManager({
        departmentId: employee.department_id || req.body.departmentId,
        employeeId: employee.id,
        position: employee.position || req.body.position,
        accountRole: newAccountRole || 'employee',
      });

      // Tự động gửi Email thật cấp tài khoản cho nhân viên (giới hạn 5 giây để không treo lưu hồ sơ nếu SMTP bị chặn)
      try {
        const empCode = employee.code || req.body.code;
        const empDept = employee.department || 'VisionHR';
        const emailPromise = sendOnboardingEmail({
          to: accEmail,
          employeeName: name.trim(),
          employeeCode: empCode,
          position: req.body.position || 'Nhân viên',
          department: empDept,
          tempPassword: newAccountPassword.trim(),
          reqOrigin: req.headers.origin,
        });
        const timeoutPromise = new Promise((_, reject) =>
          setTimeout(() => reject(new Error('Kết nối dịch vụ Email vượt quá 12 giây (đã lưu nhân viên thành công).')), 12000)
        );
        const emailRes = await Promise.race([emailPromise, timeoutPromise]);
        employee.emailDelivery = emailRes;
      } catch (emailErr) {
        console.warn(`[EmployeeController] Auto email warning:`, emailErr.message);
        employee.emailDelivery = { success: false, message: emailErr.message };
      }
    } else {
      await syncDepartmentManager({
        departmentId: employee.department_id || req.body.departmentId,
        employeeId: employee.id,
        position: employee.position || req.body.position,
        accountRole: null,
      });
    }

    Employee.invalidateCache();
    const result = await Employee.findById(employee.id);
    if (employee.emailDelivery) {
      result.emailDelivery = employee.emailDelivery;
    }
    res.status(201).json(result);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ message: err.message });
    }
    console.error('[EmployeeController] createEmployee error:', err);
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      const msg = `${err.message || ''} ${err.detail || ''} ${err.constraint || ''}`;
      if (msg.includes('ma_so')) {
        return res.status(400).json({ message: 'Mã nhân viên này đã tồn tại.' });
      }
      if (msg.includes('email')) {
        return res.status(400).json({ message: 'Email này đã tồn tại trong hệ thống.' });
      }
    }
    res.status(500).json({ message: 'Lỗi khi tạo nhân viên: ' + err.message });
  }
}

async function updateEmployee(req, res) {
  try {
    const targetId = Number(req.params.id);
    const employee = await Employee.findById(targetId);
    if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên.' });

    // Nếu là Quản lý phòng ban, chỉ được sửa nhân viên thuộc phòng ban mình quản lý
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId) {
        if (Number(employee.department_id) !== Number(mgrDept.departmentId)) {
          return res.status(403).json({ message: 'Bạn chỉ được phép chỉnh sửa nhân viên thuộc phòng ban của mình.' });
        }
        req.body.departmentId = mgrDept.departmentId;
      }
    }

    const { code, email } = req.body;
    const contactErr = validateContactFields(req.body.phone, req.body.idCard, req.body.dob, email);
    if (contactErr) {
      return res.status(400).json({ message: contactErr });
    }
    if (req.body.phone) req.body.phone = String(req.body.phone).replace(/\s+/g, '');
    if (req.body.idCard) req.body.idCard = String(req.body.idCard).replace(/\s+/g, '');

    const dupContactErr = await checkUniquePhoneAndIdCard(req.body.phone, req.body.idCard, targetId);
    if (dupContactErr) {
      return res.status(400).json({ message: dupContactErr });
    }
    if (code) {
      const cleanCode = code.trim();
      const existingCode = await Employee.findByCode(cleanCode, targetId);
      if (existingCode) {
        return res.status(400).json({ message: `Mã nhân viên "${cleanCode}" đã tồn tại trên hệ thống (${existingCode.name}).` });
      }
    }

    if (email) {
      const cleanEmail = email.trim().toLowerCase();
      const existingEmail = await Employee.findByEmail(cleanEmail, targetId);
      if (existingEmail) {
        return res.status(400).json({ message: `Email "${cleanEmail}" đã được sử dụng cho nhân viên khác.` });
      }
    }

    // Kiểm tra ràng buộc 1 Quản lý / Trưởng phòng duy nhất trên 1 phòng ban trước khi cập nhật
    const {
      accountAction, // 'unlink', 'link', 'create', 'update', 'none'
      linkAccountId,
      newAccountEmail,
      newAccountRole,
      newAccountPassword,
      currentAccountRole,
      currentAccountPassword,
    } = req.body;

    const effectiveDeptId = req.body.departmentId !== undefined ? req.body.departmentId : employee.department_id;
    const effectivePosition = req.body.position !== undefined ? req.body.position : employee.position;
    let effectiveRole = employee.accountRole || null;
    if (accountAction === 'create') effectiveRole = newAccountRole || 'employee';
    else if (accountAction === 'update') effectiveRole = currentAccountRole || employee.accountRole || 'employee';
    else if (accountAction === 'unlink') effectiveRole = null;

    await assertSingleDepartmentManager({
      departmentId: effectiveDeptId,
      position: effectivePosition,
      accountRole: effectiveRole,
      excludeEmployeeId: targetId,
      excludeUserId: employee.accountId || null,
    });

    await Employee.update(targetId, req.body);

    if (accountAction === 'unlink') {
      await User.unlinkEmployee(targetId);
    } else if (accountAction === 'link' && linkAccountId) {
      const linkedAcc = await User.findById(Number(linkAccountId));
      await assertSingleDepartmentManager({
        departmentId: effectiveDeptId,
        position: effectivePosition,
        accountRole: linkedAcc?.role || null,
        excludeEmployeeId: targetId,
        excludeUserId: Number(linkAccountId),
      });
      await User.unlinkEmployee(targetId);
      await User.linkAccountToEmployee(Number(linkAccountId), targetId);
      effectiveRole = linkedAcc?.role || effectiveRole;
    } else if (accountAction === 'create') {
      if (!newAccountPassword || !newAccountPassword.trim()) {
        return res.status(400).json({ message: 'Vui lòng nhập mật khẩu cho tài khoản mới.' });
      }
      const accEmail = (newAccountEmail || req.body.email || employee.email).trim().toLowerCase();
      const existingUser = await User.findByEmail(accEmail);
      if (existingUser) {
        return res.status(400).json({ message: `Email tài khoản "${accEmail}" đã được sử dụng bởi một tài khoản khác.` });
      }
      const salt = await bcrypt.genSalt(10);
      const passwordHash = await bcrypt.hash(newAccountPassword.trim(), salt);
      await User.create({
        name: (req.body.name || employee.name).trim(),
        email: accEmail,
        passwordHash,
        role: newAccountRole || 'employee',
        employeeId: targetId,
      });
    } else if (accountAction === 'update' && employee.accountId) {
      let pwdHash = null;
      if (currentAccountPassword && currentAccountPassword.trim()) {
        const salt = await bcrypt.genSalt(10);
        pwdHash = await bcrypt.hash(currentAccountPassword.trim(), salt);
      }
      await User.update(employee.accountId, {
        name: (req.body.name || employee.name).trim(),
        email: employee.accountEmail,
        passwordHash: pwdHash,
        role: currentAccountRole || employee.accountRole || 'employee',
        employeeId: targetId,
      });
    }

    // Nếu chuyển nhân viên sang phòng khác -> gỡ slot trưởng phòng ở phòng cũ (nếu có)
    if (employee.department_id && Number(employee.department_id) !== Number(effectiveDeptId)) {
      await pool.query(
        'UPDATE phong_ban SET ma_truong_phong = NULL WHERE ma_phong_ban = ? AND ma_truong_phong = ?',
        [employee.department_id, targetId]
      );
    }
    await syncDepartmentManager({
      departmentId: effectiveDeptId,
      employeeId: targetId,
      position: effectivePosition,
      accountRole: effectiveRole,
    });

    Employee.invalidateCache();
    const updated = await Employee.findById(targetId);

    // Gửi thông báo realtime (lưu DB) tới nhân viên khi Quản trị / HR / Quản lý cập nhật hồ sơ
    const actorName = req.user?.name || 'Phòng Nhân sự';
    notifyEmployee(targetId, {
      title: 'Hồ sơ nhân sự được cập nhật',
      message: `${actorName} vừa cập nhật thông tin hồ sơ nhân sự của bạn.`,
      type: 'account',
      link: '/my-profile',
      excludeUserId: req.user?.id,
    }).catch(() => {});

    res.json(updated);
  } catch (err) {
    if (err.status === 400) {
      return res.status(400).json({ message: err.message });
    }
    console.error('[EmployeeController] updateEmployee error:', err);
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      const msg = `${err.message || ''} ${err.detail || ''} ${err.constraint || ''}`;
      if (msg.includes('ma_so')) {
        return res.status(400).json({ message: 'Mã nhân viên này đã tồn tại.' });
      }
      if (msg.includes('email')) {
        return res.status(400).json({ message: 'Email này đã tồn tại trong hệ thống.' });
      }
    }
    res.status(500).json({ message: 'Lỗi khi cập nhật nhân viên: ' + err.message });
  }
}

async function deleteEmployee(req, res) {
  try {
    const employee = await Employee.findById(req.params.id);
    if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên.' });
    if (req.user && req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      if (mgrDept && mgrDept.departmentId && Number(employee.department_id) !== Number(mgrDept.departmentId)) {
        return res.status(403).json({ message: 'Bạn chỉ được phép xóa nhân viên thuộc phòng ban của mình.' });
      }
    }
    await Employee.delete(req.params.id);
    res.json({ message: 'Đã xóa nhân viên.' });
  } catch (err) {
    console.error('[EmployeeController] deleteEmployee error:', err);
    res.status(500).json({ message: 'Lỗi khi xóa nhân viên: ' + err.message });
  }
}

// Đăng ký / cập nhật dữ liệu khuôn mặt cho nhân viên (kiểm tra trùng hash + so khớp vector AI)
async function enrollFace(req, res) {
  try {
    const { imageBase64, employeeId } = req.body;
    let targetId;
    if (req.user?.role === 'employee') {
      if (!req.user.employeeId) {
        return res.status(400).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên trong hệ thống.' });
      }
      targetId = Number(req.user.employeeId);
    } else {
      targetId = Number(req.params.id || employeeId || req.user?.employeeId);
    }

    if (!targetId) {
      return res.status(400).json({ message: 'Không xác định được nhân viên cần đăng ký khuôn mặt.' });
    }

    if (!imageBase64) return res.status(400).json({ message: 'Thiếu dữ liệu ảnh khuôn mặt.' });

    const employee = await Employee.findById(targetId);
    if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên.' });

    // 1. Kiểm tra ảnh có đúng 1 khuôn mặt hợp lệ hay không
    const detection = await detectFace(imageBase64);
    if (!detection.faceDetected) {
      return res.status(400).json({
        message:
          detection.message ||
          'Không phát hiện khuôn mặt hợp lệ trong ảnh. Vui lòng chụp rõ mặt chính diện, đủ ánh sáng và không bị che khuất.',
        multipleFaces: Boolean(detection.multipleFaces),
        faceCount: detection.faceCount || 0,
      });
    }

    // Ảnh crop (AI đã cắt vùng khuôn mặt) dùng để lưu vào DB và so khớp khi chấm công
    const faceToSave = detection.croppedFace || imageBase64;
    // Hash của ảnh gốc để check trùng nhanh
    const originalHash = computeImageHash(imageBase64);
    // Hash của ảnh crop để check trùng chính xác
    const cropHash = computeImageHash(faceToSave);

    // 2. Kiểm tra trùng lặp khuôn mặt ở DB TRƯỚC (nhanh, không cần AI)
    const registeredEmployees = await Employee.findWithRegisteredFace();
    const otherEmployees = registeredEmployees.filter((e) => Number(e.id) !== targetId);

    // 2a. Kiểm tra nhanh bằng hash ảnh gốc và hash ảnh crop tại các nhân viên khác
    for (const other of otherEmployees) {
      let rawFace = other.face_data;
      let savedData = null;
      if (typeof rawFace === 'string') {
        try { savedData = JSON.parse(rawFace); } catch { savedData = { image: rawFace }; }
      } else if (typeof rawFace === 'object') {
        savedData = rawFace;
      }
      if (!savedData) continue;

      // Kiểm tra hash gốc
      if (savedData.originalHash && (savedData.originalHash === originalHash || savedData.originalHash === cropHash)) {
        return res.status(400).json({
          message: `Khuôn mặt này đã được đăng ký cho nhân viên "${other.name}" (Mã NV: ${other.code}). Mỗi khuôn mặt chỉ được liên kết với DUY NHẤT 1 nhân viên!`,
          duplicateEmployee: { id: other.id, code: other.code, name: other.name },
        });
      }
      // Kiểm tra hash crop
      if (savedData.cropHash && (savedData.cropHash === cropHash || savedData.cropHash === originalHash)) {
        return res.status(400).json({
          message: `Khuôn mặt này đã được đăng ký cho nhân viên "${other.name}" (Mã NV: ${other.code}). Mỗi khuôn mặt chỉ được liên kết với DUY NHẤT 1 nhân viên!`,
          duplicateEmployee: { id: other.id, code: other.code, name: other.name },
        });
      }
    }

    // 2b. Kiểm tra bằng AI (so sánh vector đặc trưng khuôn mặt - phát hiện cùng người dùng ảnh khác)
    if (otherEmployees.length > 0) {
      const dupCheck = await checkDuplicateFace(faceToSave, otherEmployees, targetId);
      if (dupCheck.isDuplicate) {
        const dup = dupCheck.duplicateWith;
        return res.status(400).json({
          message: `Khuôn mặt này đã được đăng ký cho nhân viên "${dup.name}" (Mã NV: ${dup.code}). Mỗi khuôn mặt chỉ được liên kết với DUY NHẤT 1 nhân viên trong hệ thống!`,
          duplicateEmployee: dup,
        });
      }
    }

    // 3. Gán khuôn mặt độc quyền cho nhân viên này
    const faceData = {
      image: faceToSave,           // Ảnh crop (dùng để so khớp khi chấm công)
      embedding: detection.embedding || null, // Vector ArcFace 512-dim để so khớp siêu tốc
      originalHash,                // Hash ảnh gốc (check trùng nhanh)
      cropHash,                    // Hash ảnh crop (check trùng nhanh)
      registered_at: new Date().toISOString(),
      employeeId: employee.id,
      employeeCode: employee.code,
      employeeName: employee.name,
      department: employee.department || 'Chưa phân phòng',
      position: employee.position || 'Nhân viên',
    };

    await Employee.saveFaceEmbedding(targetId, faceData);

    // Ghi nhật ký hệ thống (Audit Log)
    const operatorName = req.user?.name || req.user?.email || 'Quản trị viên';
    await logAudit(
      req.user?.id || null,
      `${operatorName} đã đăng ký dữ liệu khuôn mặt nhận diện Vision AI cho nhân viên ${employee.name} (${employee.code})`,
      'Sinh trắc học Khuôn mặt'
    );

    return res.json({
      message: `Đã đăng ký và gán khuôn mặt thành công cho nhân viên: ${employee.name} (${employee.code}).`,
      faceData,
    });
  } catch (err) {
    console.error('[EmployeeController] enrollFace error:', err);
    return res.status(500).json({ message: 'Lỗi hệ thống khi xử lý đăng ký khuôn mặt: ' + err.message });
  }
}

// Xóa dữ liệu sinh trắc học khuôn mặt đã đăng ký của nhân viên
async function deleteFaceEnrollment(req, res) {
  try {
    const targetId = req.params.id;
    const employee = await Employee.findById(targetId);
    if (!employee) return res.status(404).json({ message: 'Không tìm thấy nhân viên.' });

    await Employee.deleteFaceEmbedding(targetId);

    // Ghi nhật ký hệ thống (Audit Log)
    const operatorName = req.user?.name || req.user?.email || 'Quản trị viên';
    await logAudit(
      req.user?.id || null,
      `${operatorName} đã xóa dữ liệu khuôn mặt nhận diện của nhân viên ${employee.name} (${employee.code})`,
      'Sinh trắc học Khuôn mặt'
    );

    res.json({ message: `Đã xóa dữ liệu khuôn mặt của nhân viên ${employee.name}.` });
  } catch (err) {
    console.error('[EmployeeController] deleteFaceEnrollment error:', err);
    res.status(500).json({ message: 'Lỗi khi xóa dữ liệu khuôn mặt: ' + err.message });
  }
}

async function getMyProfile(req, res) {
  try {
    let employee = null;
    if (req.user && req.user.employeeId) {
      employee = await Employee.findById(req.user.employeeId);
    }
    if (!employee && req.user && req.user.id) {
      employee = await Employee.findByAccountId(req.user.id);
    }
    if (!employee) {
      return res.status(404).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên nào trong hệ thống.' });
    }
    res.json(employee);
  } catch (err) {
    console.error('[EmployeeController] getMyProfile error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy thông tin hồ sơ cá nhân: ' + err.message });
  }
}

async function updateMyProfile(req, res) {
  try {
    let employee = null;
    if (req.user && req.user.employeeId) {
      employee = await Employee.findById(req.user.employeeId);
    }
    if (!employee && req.user && req.user.id) {
      employee = await Employee.findByAccountId(req.user.id);
    }
    if (!employee) {
      return res.status(404).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên nào trong hệ thống.' });
    }

    const { phone, address, dob, gender, idCard, education, major, cv } = req.body;

    const contactErr = validateContactFields(phone, idCard, dob, null);
    if (contactErr) {
      return res.status(400).json({ message: contactErr });
    }
    const cleanPhone = phone !== undefined && phone !== null ? String(phone).replace(/\s+/g, '') : employee.phone;
    const cleanIdCard = idCard !== undefined && idCard !== null ? String(idCard).replace(/\s+/g, '') : employee.idCard;

    const dupContactErr = await checkUniquePhoneAndIdCard(cleanPhone, cleanIdCard, employee.id);
    if (dupContactErr) {
      return res.status(400).json({ message: dupContactErr });
    }

    const updatePayload = {
      code: employee.code,
      name: employee.name,
      email: employee.email,
      phone: cleanPhone,
      departmentId: employee.department_id,
      position: employee.position,
      status: employee.status,
      joinDate: employee.joinDate,
      education: education !== undefined ? education : employee.education,
      major: major !== undefined ? major : employee.major,
      dob: dob !== undefined ? dob : employee.dob,
      gender: gender !== undefined ? gender : employee.gender,
      idCard: cleanIdCard,
      address: address !== undefined ? address : employee.address,
      cv: cv !== undefined ? cv : employee.cv,
    };

    await Employee.update(employee.id, updatePayload);

    // Lưu vào nhật ký hệ thống
    await logAudit(req.user.id, `Nhân viên ${employee.name} (${employee.code}) cập nhật thông tin hồ sơ cá nhân`, 'Hồ sơ cá nhân');

    // Liệt kê các trường nhân viên vừa thay đổi để thông báo tới HR / Quản lý / Admin
    const changedLabels = [];
    if (phone !== undefined && String(cleanPhone || '') !== String(employee.phone || '')) changedLabels.push('Số điện thoại');
    if (idCard !== undefined && String(cleanIdCard || '') !== String(employee.idCard || '')) changedLabels.push('Số CCCD');
    if (dob !== undefined && String(dob || '').slice(0, 10) !== String(employee.dob || '').slice(0, 10)) changedLabels.push('Ngày sinh');
    if (gender !== undefined && String(gender || '') !== String(employee.gender || '')) changedLabels.push('Giới tính');
    if (address !== undefined && String(address || '').trim() !== String(employee.address || '').trim()) changedLabels.push('Địa chỉ');
    if (education !== undefined && String(education || '') !== String(employee.education || '')) changedLabels.push('Trình độ học vấn');
    if (major !== undefined && String(major || '').trim() !== String(employee.major || '').trim()) changedLabels.push('Chuyên ngành');
    if (cv !== undefined && JSON.stringify(cv || null) !== JSON.stringify(employee.cv || null)) changedLabels.push('Tệp CV');

    const detailText = changedLabels.length > 0 ? changedLabels.join(', ') : 'thông tin hồ sơ cá nhân';
    notifyManagersAndHR(employee.department_id, {
      title: 'Nhân viên chỉnh sửa hồ sơ cá nhân',
      message: `${employee.name} (${employee.code}) vừa cập nhật: ${detailText}.`,
      type: 'account',
      link: `/employees/${employee.id}`,
      excludeUserId: req.user?.id,
    }).catch(() => {});

    // Gửi thêm thông báo xác nhận ngay trên chuông của chính nhân viên vừa cập nhật
    notifyEmployee(employee.id, {
      title: 'Đã cập nhật hồ sơ cá nhân',
      message: `Bạn vừa cập nhật thành công: ${detailText}. Thông tin đã được gửi báo về Quản lý & Phòng Nhân sự.`,
      type: 'account',
      link: '/my-profile',
    }).catch(() => {});

    const updated = await Employee.findById(employee.id);
    res.json(updated);
  } catch (err) {
    console.error('[EmployeeController] updateMyProfile error:', err);
    res.status(500).json({ message: 'Lỗi khi cập nhật hồ sơ cá nhân: ' + err.message });
  }
}

async function getMyWorkHistory(req, res) {
  try {
    let employee = null;
    if (req.user && req.user.employeeId) {
      employee = await Employee.findById(req.user.employeeId);
    }
    if (!employee && req.user && req.user.id) {
      employee = await Employee.findByAccountId(req.user.id);
    }
    if (!employee) {
      return res.status(404).json({ message: 'Tài khoản chưa được liên kết với hồ sơ nhân viên nào trong hệ thống.' });
    }

    const Attendance = require('../models/Attendance');
    const Leave = require('../models/Leave');
    const Overtime = require('../models/Overtime');

    const [attendance, leaves, overtimes] = await Promise.all([
      Attendance.findByEmployeeId(employee.id),
      Leave.findByEmployeeId(employee.id),
      Overtime.findByEmployeeId(employee.id),
    ]);

    res.json({
      employee,
      attendance,
      leaves,
      overtimes,
    });
  } catch (err) {
    console.error('[EmployeeController] getMyWorkHistory error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy lịch sử làm việc: ' + err.message });
  }
}

async function getNextEmployeeCode(req, res) {
  try {
    const nextCode = await Employee.getNextCode();
    res.json({ nextCode });
  } catch (err) {
    console.error('[EmployeeController] getNextEmployeeCode error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy mã nhân viên tự động: ' + err.message });
  }
}

async function sendEmployeeOnboardingEmail(req, res) {
  try {
    const { to, employeeName, employeeCode, position, department, tempPassword, loginUrl } = req.body;
    if (!to) {
      return res.status(400).json({ message: 'Vui lòng cung cấp địa chỉ email người nhận.' });
    }

    const result = await sendOnboardingEmail({
      to,
      employeeName: employeeName || 'Nhân viên',
      employeeCode: employeeCode || 'NV',
      position,
      department,
      tempPassword,
      loginUrl: loginUrl || undefined,
      reqOrigin: req.headers.origin,
    });

    res.json(result);
  } catch (err) {
    console.error('[EmployeeController] sendEmployeeOnboardingEmail error:', err);
    res.status(400).json({ success: false, message: 'Không thể gửi email: ' + err.message });
  }
}

module.exports = {
  getEmployees,
  getEmployeeById,
  getNextEmployeeCode,
  getUnlinkedAccounts,
  createEmployee,
  updateEmployee,
  deleteEmployee,
  enrollFace,
  deleteFaceEnrollment,
  getMyProfile,
  updateMyProfile,
  getMyWorkHistory,
  sendEmployeeOnboardingEmail,
};
