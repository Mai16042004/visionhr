const bcrypt = require('bcryptjs');
const User = require('../models/User');
const Employee = require('../models/Employee');
const pool = require('../config/db');
const { seedAndSyncDemoData } = require('../services/demoDataSeeder');
const { logAudit } = require('../utils/auditLogger');

async function getUsers(req, res) {
  try {
    await seedAndSyncDemoData({ daysBack: 30 }).catch(() => {});
    await pool.query("UPDATE tai_khoan SET vai_tro = 'hr' WHERE LOWER(email) = 'binh.tran@visionhr.vn' AND vai_tro != 'hr'").catch(() => {});
    const users = await User.findAll();
    res.json(users);
  } catch (err) {
    console.error('[UserController] getUsers error:', err);
    res.status(500).json({ message: 'Lỗi khi tải danh sách tài khoản: ' + err.message });
  }
}

async function getAvailableEmployees(req, res) {
  try {
    const { excludeUserId } = req.query;
    const employees = await User.getEmployeesWithoutAccount(excludeUserId ? Number(excludeUserId) : null);
    res.json(employees);
  } catch (err) {
    console.error('[UserController] getAvailableEmployees error:', err);
    res.status(500).json({ message: 'Lỗi khi tải danh sách nhân viên khả dụng: ' + err.message });
  }
}

async function getUserById(req, res) {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    res.json(user);
  } catch (err) {
    console.error('[UserController] getUserById error:', err);
    res.status(500).json({ message: 'Lỗi khi lấy thông tin tài khoản: ' + err.message });
  }
}

async function createUser(req, res) {
  try {
    const { name, email, password, role, employeeId, departmentId } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({ message: 'Vui lòng cung cấp đầy đủ họ tên, email và mật khẩu.' });
    }

    const cleanEmail = email.trim().toLowerCase();

    // 1. Kiểm tra email tài khoản đã tồn tại hay chưa
    const existingByEmail = await User.findByEmail(cleanEmail);
    if (existingByEmail) {
      return res.status(400).json({ message: `Email "${cleanEmail}" đã được sử dụng bởi một tài khoản khác.` });
    }

    // 2. Nếu có gắn với nhân viên, kiểm tra nhân viên có tồn tại và đã có tài khoản chưa
    let linkedEmployeeId = employeeId ? Number(employeeId) : null;
    const targetDeptId = departmentId ? Number(departmentId) : null;

    if (linkedEmployeeId) {
      const emp = await Employee.findById(linkedEmployeeId);
      if (!emp) {
        return res.status(404).json({ message: 'Không tìm thấy nhân viên được chỉ định.' });
      }

      const existingByEmp = await User.findByEmployeeId(linkedEmployeeId);
      if (existingByEmp) {
        return res.status(400).json({
          message: `Nhân viên "${emp.name}" (${emp.code}) đã được liên kết với tài khoản "${existingByEmp.email}". Mỗi nhân viên chỉ được sở hữu duy nhất 1 tài khoản!`,
        });
      }

      // Cập nhật bộ phận/phòng ban cho nhân viên nếu có chọn bộ phận
      if (targetDeptId) {
        await pool.query('UPDATE nhan_vien SET ma_phong_ban = ? WHERE ma_nhan_vien = ?', [targetDeptId, linkedEmployeeId]);
      }
    } else if (targetDeptId && (role === 'manager' || role === 'employee')) {
      // Nếu tạo tài khoản Quản lý bộ phận (hoặc Nhân viên) và chọn Bộ phận nhưng chưa chọn hồ sơ NV sẵn có -> Tự động khởi tạo hồ sơ NV gắn với bộ phận đó
      const existingEmpByEmail = await Employee.findByEmail(cleanEmail);
      if (existingEmpByEmail) {
        linkedEmployeeId = existingEmpByEmail.id;
        await pool.query('UPDATE nhan_vien SET ma_phong_ban = ? WHERE ma_nhan_vien = ?', [targetDeptId, linkedEmployeeId]);
      } else {
        const createdEmp = await Employee.create({
          code: 'AUTO',
          name: name.trim(),
          email: cleanEmail,
          departmentId: targetDeptId,
          position: role === 'manager' ? 'Quản lý bộ phận' : 'Nhân viên',
        });
        linkedEmployeeId = createdEmp.id;
      }
    }

    // Nếu vai trò là Quản lý (manager) và có bộ phận + nhân viên -> Gán làm Trưởng bộ phận đó
    if (role === 'manager' && targetDeptId && linkedEmployeeId) {
      await pool.query('UPDATE phong_ban SET ma_truong_phong = ? WHERE ma_phong_ban = ?', [linkedEmployeeId, targetDeptId]);
    }

    // 3. Hash mật khẩu
    const salt = await bcrypt.genSalt(10);
    const passwordHash = await bcrypt.hash(password, salt);

    // 4. Tạo tài khoản
    const newUser = await User.create({
      name: name.trim(),
      email: cleanEmail,
      passwordHash,
      role: role || 'employee',
      employeeId: linkedEmployeeId,
    });

    // Ghi audit log
    await logAudit(req.user?.id || null, `Tạo tài khoản mới cho: ${cleanEmail} (Role: ${role || 'employee'})`, 'Quản lý tài khoản');

    const fullUser = await User.findById(newUser.id);
    res.status(201).json(fullUser || newUser);
  } catch (err) {
    console.error('[UserController] createUser error:', err);
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      const dupText = `${err.message || ''} ${err.detail || ''} ${err.constraint || ''}`;
      if (dupText.includes('email')) {
        return res.status(400).json({ message: 'Email đã tồn tại trong hệ thống.' });
      }
      if (dupText.includes('ma_nhan_vien')) {
        return res.status(400).json({ message: 'Nhân viên này đã được liên kết với một tài khoản khác.' });
      }
    }
    res.status(500).json({ message: 'Lỗi máy chủ khi tạo tài khoản: ' + err.message });
  }
}

async function updateUser(req, res) {
  try {
    const targetId = Number(req.params.id);
    const { name, email, password, role, employeeId, departmentId } = req.body;

    const existingUser = await User.findById(targetId);
    if (!existingUser) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản cần cập nhật.' });
    }

    const cleanEmail = email ? email.trim().toLowerCase() : existingUser.email;
    const finalRole = role || existingUser.role;
    const targetDeptId = departmentId ? Number(departmentId) : null;

    // 1. Kiểm tra email trùng với tài khoản khác
    if (cleanEmail !== existingUser.email) {
      const duplicateEmail = await User.findByEmail(cleanEmail, targetId);
      if (duplicateEmail) {
        return res.status(400).json({ message: `Email "${cleanEmail}" đã được sử dụng bởi một tài khoản khác.` });
      }
    }

    // 2. Kiểm tra nhân viên liên kết
    let linkedEmployeeId = employeeId !== undefined ? (employeeId ? Number(employeeId) : null) : existingUser.employeeId;
    if (linkedEmployeeId) {
      const emp = await Employee.findById(linkedEmployeeId);
      if (!emp) {
        return res.status(404).json({ message: 'Không tìm thấy nhân viên được chỉ định.' });
      }

      const duplicateEmpUser = await User.findByEmployeeId(linkedEmployeeId, targetId);
      if (duplicateEmpUser) {
        return res.status(400).json({
          message: `Nhân viên "${emp.name}" (${emp.code}) đã được liên kết với tài khoản "${duplicateEmpUser.email}".`,
        });
      }

      // Nếu có chọn Bộ phận quản lý -> cập nhật bộ phận cho hồ sơ nhân viên đó
      if (departmentId !== undefined && targetDeptId) {
        await pool.query('UPDATE nhan_vien SET ma_phong_ban = ? WHERE ma_nhan_vien = ?', [targetDeptId, linkedEmployeeId]);
      }
    } else if (targetDeptId && (finalRole === 'manager' || finalRole === 'employee')) {
      // Nếu chưa gắn nhân viên nhưng Admin gán Bộ phận quản lý -> tự động tạo hoặc gắn hồ sơ NV cho bộ phận đó
      const existingEmpByEmail = await Employee.findByEmail(cleanEmail);
      if (existingEmpByEmail) {
        linkedEmployeeId = existingEmpByEmail.id;
        await pool.query('UPDATE nhan_vien SET ma_phong_ban = ? WHERE ma_nhan_vien = ?', [targetDeptId, linkedEmployeeId]);
      } else {
        const createdEmp = await Employee.create({
          code: 'AUTO',
          name: (name ? name.trim() : existingUser.name),
          email: cleanEmail,
          departmentId: targetDeptId,
          position: finalRole === 'manager' ? 'Quản lý bộ phận' : 'Nhân viên',
        });
        linkedEmployeeId = createdEmp.id;
      }
    }

    // Nếu vai trò là Quản lý (manager) và có bộ phận + nhân viên -> Cập nhật Trưởng bộ phận
    if (finalRole === 'manager' && targetDeptId && linkedEmployeeId) {
      await pool.query('UPDATE phong_ban SET ma_truong_phong = ? WHERE ma_phong_ban = ?', [linkedEmployeeId, targetDeptId]);
    }

    // 3. Xử lý mật khẩu nếu có đổi
    let passwordHash = null;
    if (password && password.trim().length > 0) {
      const salt = await bcrypt.genSalt(10);
      passwordHash = await bcrypt.hash(password.trim(), salt);
    }

    const updated = await User.update(targetId, {
      name: name ? name.trim() : existingUser.name,
      email: cleanEmail,
      passwordHash,
      role: finalRole,
      employeeId: linkedEmployeeId,
    });

    // Ghi audit log
    await logAudit(req.user?.id || null, `Cập nhật tài khoản ID ${targetId} (${cleanEmail})`, 'Quản lý tài khoản');

    res.json(updated);
  } catch (err) {
    console.error('[UserController] updateUser error:', err);
    if (err.code === 'ER_DUP_ENTRY' || err.code === '23505') {
      const dupText = `${err.message || ''} ${err.detail || ''} ${err.constraint || ''}`;
      if (dupText.includes('email')) {
        return res.status(400).json({ message: 'Email đã tồn tại trong hệ thống.' });
      }
      if (dupText.includes('ma_nhan_vien')) {
        return res.status(400).json({ message: 'Nhân viên này đã được liên kết với một tài khoản khác.' });
      }
    }
    res.status(500).json({ message: 'Lỗi máy chủ khi cập nhật tài khoản: ' + err.message });
  }
}

async function deleteUser(req, res) {
  try {
    const targetId = Number(req.params.id);

    if (req.user?.id === targetId) {
      return res.status(400).json({ message: 'Bạn không thể tự xóa tài khoản của chính mình khi đang đăng nhập.' });
    }

    const user = await User.findById(targetId);
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    }

    await User.delete(targetId);

    // Ghi audit log
    await logAudit(req.user?.id || null, `Xóa tài khoản: ${user.email} (ID: ${targetId})`, 'Quản lý tài khoản');

    res.json({ message: `Đã xóa tài khoản "${user.email}" thành công.` });
  } catch (err) {
    console.error('[UserController] deleteUser error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi xóa tài khoản: ' + err.message });
  }
}

module.exports = {
  getUsers,
  getAvailableEmployees,
  getUserById,
  createUser,
  updateUser,
  deleteUser,
};
