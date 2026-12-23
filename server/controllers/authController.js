const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const User = require('../models/User');
const { logAudit } = require('../utils/auditLogger');
require('dotenv').config();

async function login(req, res) {
  const { email, password } = req.body;

  try {
    const user = await User.findByEmail(email);
    if (!user) {
      return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng.' });
    }

    const isMatch = await bcrypt.compare(password, user.password_hash);
    if (!isMatch) {
      return res.status(401).json({ message: 'Email hoặc mật khẩu không đúng.' });
    }

    const payload = {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      employeeId: user.employee_id,
      employeeCode: user.employee_code || null,
      department: user.department_id,
      departmentId: user.department_id,
      departmentName: user.department_name || null,
    };

    const token = jwt.sign(payload, process.env.JWT_SECRET, { expiresIn: '8h' });

    // Ghi nhật ký đăng nhập hệ thống (Audit Trail)
    const clientIp = req.headers['x-forwarded-for'] || req.socket.remoteAddress || '';
    await logAudit(
      user.id,
      `Đăng nhập hệ thống thành công (Email: ${user.email}, Quyền: ${user.role}, IP: ${clientIp})`,
      'Xác thực'
    );

    res.json({ user: payload, token });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi máy chủ khi đăng nhập.', error: err.message });
  }
}

async function getMe(req, res) {
  try {
    if (!req.user || !req.user.id) {
      return res.status(401).json({ message: 'Chưa đăng nhập.' });
    }
    const u = await User.findById(req.user.id);
    if (!u) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản.' });
    }
    res.json({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      employeeId: u.employeeId,
      employeeCode: u.employeeCode || null,
      department: u.departmentId,
      departmentId: u.departmentId,
      departmentName: u.departmentName || null,
    });
  } catch (err) {
    res.status(500).json({ message: 'Lỗi máy chủ.', error: err.message });
  }
}

const pool = require('../config/db');
const { sendPasswordChangedEmail, sendForgotPasswordEmail } = require('../services/emailService');
const { createNotification } = require('../services/notificationService');

async function changePassword(req, res) {
  try {
    const userId = req.user?.id;
    const { currentPassword, newPassword, confirmPassword } = req.body;

    if (!currentPassword || !newPassword) {
      return res.status(400).json({ message: 'Vui lòng cung cấp mật khẩu hiện tại và mật khẩu mới.' });
    }

    if (newPassword.length < 6) {
      return res.status(400).json({ message: 'Mật khẩu mới phải có tối thiểu 6 ký tự.' });
    }

    if (confirmPassword && newPassword !== confirmPassword) {
      return res.status(400).json({ message: 'Xác nhận mật khẩu mới không khớp.' });
    }

    if (currentPassword === newPassword) {
      return res.status(400).json({ message: 'Mật khẩu mới không được trùng với mật khẩu hiện tại.' });
    }

    const [users] = await pool.query('SELECT ma_tai_khoan, ho_ten, email, mat_khau_hash FROM tai_khoan WHERE ma_tai_khoan = ?', [userId]);
    const user = users[0];
    if (!user) {
      return res.status(404).json({ message: 'Không tìm thấy tài khoản người dùng.' });
    }

    const isMatch = await bcrypt.compare(currentPassword, user.mat_khau_hash);
    if (!isMatch) {
      return res.status(400).json({ message: 'Mật khẩu hiện tại không chính xác. Vui lòng kiểm tra lại!' });
    }

    const salt = await bcrypt.genSalt(10);
    const newHash = await bcrypt.hash(newPassword, salt);

    await pool.query('UPDATE tai_khoan SET mat_khau_hash = ? WHERE ma_tai_khoan = ?', [newHash, userId]);

    // Ghi nhật ký hệ thống
    await logAudit(userId, `Người dùng ${user.ho_ten} (${user.email}) tự đổi mật khẩu tài khoản`, 'Bảo mật tài khoản');

    // Gửi email cảnh báo bảo mật (chạy bất đồng bộ, có sẵn catch bên trong)
    const vnChangeTime = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
    sendPasswordChangedEmail({
      to: user.email,
      userName: user.ho_ten,
      changeTime: vnChangeTime,
    }).catch(() => {});

    // Gửi thông báo xác nhận đổi mật khẩu vào chuông của chính tài khoản vừa thao tác
    createNotification({
      userId,
      title: 'Đổi mật khẩu thành công',
      message: `Mật khẩu tài khoản của bạn đã được cập nhật lúc ${vnChangeTime}.`,
      type: 'account',
      link: '/my-profile',
    }).catch(() => {});

    res.json({
      message: 'Đổi mật khẩu thành công! Email thông báo bảo mật đã được gửi đến bạn.',
    });
  } catch (err) {
    console.error('[AuthController] changePassword error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi đổi mật khẩu: ' + err.message });
  }
}

async function forgotPassword(req, res) {
  try {
    const { email } = req.body;
    if (!email || !email.trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập địa chỉ email tài khoản của bạn.' });
    }

    const cleanEmail = email.trim().toLowerCase();
    const [users] = await pool.query('SELECT ma_tai_khoan, ho_ten, email, mat_khau_hash FROM tai_khoan WHERE LOWER(email) = ?', [cleanEmail]);
    const user = users[0];

    if (!user) {
      return res.status(404).json({ message: `Không tìm thấy tài khoản nào gắn với email "${cleanEmail}". Vui lòng kiểm tra lại!` });
    }

    // Sinh mật khẩu tạm ngẫu nhiên mới: VisionHR@ + 4 chữ số
    const randomDigits = Math.floor(1000 + Math.random() * 9000);
    const tempPassword = `VisionHR@${randomDigits}`;

    const salt = await bcrypt.genSalt(10);
    const hash = await bcrypt.hash(tempPassword, salt);

    // Gửi email trước khi ghi đè mật khẩu mới để tránh khóa tài khoản nếu gửi mail thất bại
    const emailRes = await sendForgotPasswordEmail({
      to: user.email,
      userName: user.ho_ten,
      tempPassword,
      reqOrigin: req.headers.origin,
    });

    if (!emailRes || !emailRes.success) {
      return res.status(502).json({
        message: `Không thể gửi email khôi phục mật khẩu: ${emailRes?.message || emailRes?.error || 'Máy chủ gửi mail chưa sẵn sàng.'} Mật khẩu cũ của bạn vẫn được giữ nguyên; vui lòng liên hệ Quản trị viên nếu cần hỗ trợ.`,
      });
    }

    await pool.query('UPDATE tai_khoan SET mat_khau_hash = ? WHERE ma_tai_khoan = ?', [hash, user.ma_tai_khoan]);

    // Ghi nhật ký hệ thống
    await logAudit(user.ma_tai_khoan, `Khôi phục cấp lại mật khẩu qua Email cho tài khoản ${cleanEmail}`, 'Quên mật khẩu');

    res.json({
      message: `Mật khẩu tạm thời mới đã được gửi đến email ${cleanEmail}. Vui lòng kiểm tra hộp thư đến (hoặc Spam)!`,
    });
  } catch (err) {
    console.error('[AuthController] forgotPassword error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi khôi phục mật khẩu: ' + err.message });
  }
}

module.exports = { login, getMe, changePassword, forgotPassword };
