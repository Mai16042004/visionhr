const nodemailer = require('nodemailer');
const fs = require('fs');
const path = require('path');
const os = require('os');
const pool = require('../config/db');
const configFilePath = path.join(__dirname, '../config/smtp.json');

async function logEmailSent({ to, subject, content = '', type = 'thong_bao', status = 'thanh_cong', error = null }) {
  try {
    await pool.query(
      `INSERT INTO nhat_ky_email (nguoi_nhan, tieu_de, noi_dung, loai_email, trang_thai, loi)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [to, subject, String(content).substring(0, 500), type, status, error ? String(error).substring(0, 255) : null]
    );
  } catch (err) {
    console.warn('[EmailService] Failed to write email audit log:', err.message);
  }
}

function getLocalIpAddress() {
  try {
    const interfaces = os.networkInterfaces();
    for (const name of Object.keys(interfaces)) {
      for (const iface of interfaces[name]) {
        if (iface.family === 'IPv4' && !iface.internal && !iface.address.startsWith('169.254')) {
          return iface.address;
        }
      }
    }
  } catch (err) {
    console.warn('[EmailService] Error getting IP:', err);
  }
  return 'localhost';
}

function getBaseAppUrl() {
  if (process.env.APP_URL && !process.env.APP_URL.includes('trycloudflare.com')) {
    return process.env.APP_URL.replace(/\/+$/, '');
  }
  const ip = getLocalIpAddress();
  return ip !== 'localhost' ? `http://${ip}:5173` : 'http://localhost:5173';
}

function loadStoredSmtpConfig() {
  try {
    if (fs.existsSync(configFilePath)) {
      const data = JSON.parse(fs.readFileSync(configFilePath, 'utf8'));
      return data;
    }
  } catch (err) {
    console.warn('[EmailService] Could not read smtp.json:', err.message);
  }
  return null;
}

function saveSmtpConfigToFile(cfg) {
  try {
    const dir = path.dirname(configFilePath);
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(configFilePath, JSON.stringify(cfg, null, 2), 'utf8');
  } catch (err) {
    console.error('[EmailService] Failed to write smtp.json:', err.message);
  }
}

// Khởi tạo Transporter
async function getTransporter() {
  const stored = loadStoredSmtpConfig() || {};
  const user = (stored.user || process.env.EMAIL_USER || process.env.SMTP_USER || '').trim();
  const pass = (stored.pass || process.env.EMAIL_PASS || process.env.SMTP_PASS || '').trim().replace(/\s+/g, '');
  const host = (stored.host || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(stored.port || process.env.SMTP_PORT) || 587;
  const secure = stored.secure === true || process.env.SMTP_SECURE === 'true' || port === 465;

  const timeoutOpts = {
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 7000,
  };

  if (user && pass) {
    return {
      transporter: nodemailer.createTransport({
        host,
        port,
        secure,
        ...timeoutOpts,
        auth: { user, pass },
      }),
      isConfigured: true,
      senderEmail: user,
    };
  }

  // Nếu chưa cấu hình SMTP, sử dụng Ethereal Test Account để tạo preview email thực tế
  console.log('[EmailService] SMTP credentials not found. Creating Ethereal test inbox...');
  const testAccount = await nodemailer.createTestAccount();
  return {
    transporter: nodemailer.createTransport({
      host: 'smtp.ethereal.email',
      port: 587,
      secure: false,
      ...timeoutOpts,
      auth: {
        user: testAccount.user,
        pass: testAccount.pass,
      },
    }),
    isConfigured: false,
    senderEmail: 'no-reply@visionhr.vn',
  };
}

function getSmtpStatus() {
  const stored = loadStoredSmtpConfig() || {};
  const user = (stored.user || process.env.EMAIL_USER || process.env.SMTP_USER || '').trim();
  const host = (stored.host || process.env.SMTP_HOST || 'smtp.gmail.com').trim();
  const port = Number(stored.port || process.env.SMTP_PORT) || 587;
  const isConfigured = Boolean(user && (stored.pass || process.env.EMAIL_PASS || process.env.SMTP_PASS));
  const networkIp = getLocalIpAddress();
  const baseAppUrl = getBaseAppUrl();
  return {
    isConfigured,
    user: user ? `${user.slice(0, 3)}***@${user.split('@')[1] || ''}` : '',
    rawUser: user,
    host,
    port,
    networkIp,
    appUrl: baseAppUrl,
  };
}

async function verifyAndSaveSmtp({ host = 'smtp.gmail.com', port = 587, user, pass }) {
  if (!user || !pass) {
    throw new Error('Vui lòng nhập đầy đủ Email gửi và Mật khẩu ứng dụng (App Password).');
  }
  const cleanUser = user.trim();
  const cleanPass = pass.trim().replace(/\s+/g, '');
  const numPort = Number(port) || 587;
  const secure = numPort === 465;

  const testTransporter = nodemailer.createTransport({
    host: host.trim(),
    port: numPort,
    secure,
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 7000,
    auth: { user: cleanUser, pass: cleanPass },
  });

  await testTransporter.verify();

  // Lưu vào file cấu hình
  saveSmtpConfigToFile({
    host: host.trim(),
    port: numPort,
    secure,
    user: cleanUser,
    pass: cleanPass,
    updatedAt: new Date().toISOString(),
  });

  process.env.EMAIL_USER = cleanUser;
  process.env.EMAIL_PASS = cleanPass;
  process.env.SMTP_HOST = host.trim();
  process.env.SMTP_PORT = String(numPort);

  return { success: true, message: `Kết nối máy chủ Gmail SMTP thành công với tài khoản ${cleanUser}!` };
}

// Gửi Email Onboarding (Chào mừng & Cấp tài khoản nhân viên mới)
async function sendOnboardingEmail({
  to,
  employeeName,
  employeeCode,
  position = 'Nhân viên',
  department = 'Công ty',
  tempPassword = 'VisionHR@2026',
  loginUrl,
}) {
  if (!to || !to.includes('@')) {
    throw new Error('Địa chỉ email nhận không hợp lệ.');
  }

  const baseAppUrl = getBaseAppUrl();
  let finalLoginUrl = loginUrl || `${baseAppUrl}/login`;

  const { transporter, isConfigured, senderEmail } = await getTransporter();

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8">
      <title>Thư mời nhận việc & Cấp tài khoản VisionHR</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; color: #1e293b; }
        .container { max-width: 600px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 12px rgba(0,0,0,0.06); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #1e3a8a, #3b82f6); color: #ffffff; padding: 28px 24px; text-align: center; }
        .header h1 { margin: 0; font-size: 22px; font-weight: 700; }
        .header p { margin: 6px 0 0; opacity: 0.9; font-size: 13px; }
        .content { padding: 28px 24px; }
        .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 18px; margin: 20px 0; }
        .card-row { margin-bottom: 8px; font-size: 14px; }
        .card-row:last-child { margin-bottom: 0; }
        .label { font-weight: 600; color: #475569; width: 150px; display: inline-block; }
        .value { color: #0f172a; font-weight: 600; }
        .btn { display: inline-block; background: #2563eb; color: #ffffff !important; padding: 12px 24px; border-radius: 6px; text-decoration: none; font-weight: 600; font-size: 14px; margin-top: 14px; text-align: center; }
        .steps { margin: 20px 0; padding-left: 20px; font-size: 13.5px; color: #334155; line-height: 1.6; }
        .footer { background: #f8fafc; padding: 18px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>VisionHR - Chào Mừng Nhân Viên Mới</h1>
          <p>Hệ thống Quản trị Nhân sự & Chấm công Thông minh Vision AI</p>
        </div>
        <div class="content">
          <p style="font-size: 15px; margin-top: 0;">Kính gửi <strong>${employeeName}</strong>,</p>
          <p style="font-size: 14px; line-height: 1.6; color: #334155;">
            Chúc mừng bạn đã chính thức gia nhập đội ngũ VisionHR với vai trò <strong>${position}</strong> thuộc phòng ban <strong>${department}</strong>.
            Dưới đây là thông tin tài khoản đăng nhập hệ thống nội bộ của bạn:
          </p>
          
          <div class="card">
            <div class="card-row"><span class="label">Mã nhân viên:</span> <span class="value" style="color: #2563eb;">${employeeCode}</span></div>
            <div class="card-row"><span class="label">Tên đăng nhập (Email):</span> <span class="value">${to}</span></div>
            <div class="card-row"><span class="label">Mật khẩu tạm thời:</span> <span class="value" style="color: #d97706; background: #fef3c7; padding: 2px 6px; border-radius: 4px;">${tempPassword}</span></div>
            <div class="card-row"><span class="label">Trang đăng nhập:</span> <span class="value"><a href="${finalLoginUrl}" target="_blank" style="color: #2563eb;">${finalLoginUrl}</a></span></div>
          </div>

          <div style="text-align: center;">
            <a href="${finalLoginUrl}" target="_blank" class="btn">Đăng nhập vào hệ thống ngay</a>
          </div>

          <h3 style="font-size: 14px; margin-top: 24px; margin-bottom: 8px; color: #0f172a;">Các bước cần thực hiện trong ngày làm việc đầu tiên:</h3>
          <ol class="steps">
            <li>Truy cập link đăng nhập, điền tài khoản và đổi lại mật khẩu cá nhân.</li>
            <li>Kiểm tra và hoàn thiện thông tin hồ sơ (CCCD, Địa chỉ, Số điện thoại liên hệ).</li>
            <li>Vào mục <strong>"Cá nhân -> Đăng ký khuôn mặt"</strong> để kích hoạt nhận diện khuôn mặt Vision AI phục vụ việc chấm công Kiosk hàng ngày.</li>
          </ol>
        </div>
        <div class="footer">
          <p style="margin: 0;">Email này được gửi tự động từ Hệ thống Quản lý Nhân sự VisionHR.</p>
          <p style="margin: 4px 0 0;">Nếu cần hỗ trợ kỹ thuật hoặc cấp lại thông tin, vui lòng liên hệ Bộ phận Nhân sự (HR).</p>
        </div>
      </div>
    </body>
    </html>
  `;

  const info = await transporter.sendMail({
    from: `"Phòng Nhân Sự VisionHR" <${senderEmail}>`,
    to: to.trim(),
    subject: `[VisionHR] Thư mời nhận việc & Cấp tài khoản nhân sự cho ${employeeName} (${employeeCode})`,
    text: `Chào mừng ${employeeName} gia nhập VisionHR. Tài khoản đăng nhập của bạn: Email: ${to}, Mật khẩu tạm: ${tempPassword}, Link đăng nhập: ${finalLoginUrl}`,
    html: htmlContent,
  });

  await logEmailSent({
    to: to.trim(),
    subject: `[VisionHR] Thư mời nhận việc & Cấp tài khoản nhân sự cho ${employeeName} (${employeeCode})`,
    content: `Cấp tài khoản nhân sự và gửi thư mời làm việc cho ${employeeName} (${employeeCode})`,
    type: 'thu_moi_nhan_viec',
    status: 'thanh_cong',
  });

  const previewUrl = nodemailer.getTestMessageUrl(info) || null;

  console.log(`[EmailService] Sent onboarding email to ${to}. MessageId: ${info.messageId}`);
  if (previewUrl) {
    console.log(`[EmailService] Preview URL (Ethereal): ${previewUrl}`);
  }

  return {
    success: true,
    isConfigured,
    messageId: info.messageId,
    previewUrl,
    message: isConfigured
      ? `Đã gửi email chào mừng thành công tới hòm thư thật ${to}.`
      : `Email đã được gửi qua máy chủ thử nghiệm (Ethereal). Xem hộp thư ảo tại: ${previewUrl}`,
  };
}

// Gửi Email Cảnh báo Bảo mật khi Đổi Mật khẩu
async function sendPasswordChangedEmail({
  to,
  userName,
  changeTime = new Date().toLocaleString('vi-VN'),
}) {
  if (!to || !to.includes('@')) return { success: false, message: 'Email không hợp lệ.' };

  const { transporter, senderEmail } = await getTransporter();

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8">
      <title>Cảnh báo bảo mật tài khoản VisionHR</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; color: #334155; }
        .container { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #1e3a8a 0%, #1e40af 100%); padding: 28px 24px; text-align: center; color: #ffffff; }
        .content { padding: 28px 24px; }
        .alert-box { background: #fef2f2; border: 1px solid #fecaca; border-radius: 8px; padding: 16px; margin: 20px 0; font-size: 13px; color: #991b1b; }
        .card { background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 16px; margin: 16px 0; }
        .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 24px; font-size: 12px; color: #64748b; text-align: center; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2 style="margin: 0; font-size: 20px; font-weight: 700;">VisionHR Security Alert</h2>
          <p style="margin: 6px 0 0; opacity: 0.9; font-size: 14px;">Thông báo thay đổi mật khẩu tài khoản</p>
        </div>
        <div class="content">
          <p>Xin chào <strong>${userName || 'bạn'}</strong>,</p>
          <p>Mật khẩu đăng nhập cho tài khoản VisionHR của bạn vừa được thay đổi thành công vào lúc: <strong style="color: #0f172a;">${changeTime}</strong>.</p>
          
          <div class="card">
            <div style="font-size: 13px; margin-bottom: 6px;"><strong>Email tài khoản:</strong> ${to}</div>
            <div style="font-size: 13px;"><strong>Thời gian ghi nhận:</strong> ${changeTime}</div>
          </div>

          <p style="font-size: 13px; color: #475569;">Nếu bạn chính là người vừa thực hiện thao tác này, bạn hoàn toàn có thể an tâm bỏ qua thông báo này.</p>

          <div class="alert-box">
            <strong>⚠️ Bạn không thực hiện thay đổi này?</strong><br/>
            Nếu bạn không hề yêu cầu đổi mật khẩu, tài khoản của bạn có thể đã bị truy cập trái phép. Vui lòng liên hệ ngay với <strong>Quản trị viên hệ thống (Admin)</strong> hoặc <strong>Phòng Nhân sự</strong> để tiến hành khóa tài khoản khẩn cấp!
          </div>
        </div>
        <div class="footer">
          <p style="margin: 0;">Email bảo mật tự động từ Hệ thống Quản trị Nhân sự VisionHR.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const info = await transporter.sendMail({
      from: `"Bảo Mật Hệ Thống VisionHR" <${senderEmail}>`,
      to: to.trim(),
      subject: `[VisionHR] Cảnh báo bảo mật: Mật khẩu tài khoản của bạn vừa được thay đổi`,
      text: `Xin chào ${userName}, Mật khẩu tài khoản ${to} của bạn vừa được đổi thành công lúc ${changeTime}. Nếu không phải bạn thực hiện, vui lòng liên hệ Admin ngay lập tức.`,
      html: htmlContent,
    });
    await logEmailSent({
      to: to.trim(),
      subject: '[VisionHR] Cảnh báo bảo mật: Mật khẩu tài khoản của bạn vừa được thay đổi',
      content: `Thông báo đổi mật khẩu tài khoản ${to} lúc ${changeTime}`,
      type: 'doi_mat_khau',
      status: 'thanh_cong',
    });
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.warn('[EmailService] Failed to send password changed email:', err.message);
    await logEmailSent({
      to: to.trim(),
      subject: '[VisionHR] Cảnh báo bảo mật: Mật khẩu tài khoản của bạn vừa được thay đổi',
      content: `Lỗi gửi email đổi mật khẩu: ${err.message}`,
      type: 'doi_mat_khau',
      status: 'that_bai',
      error: err.message,
    });
    return { success: false, error: err.message };
  }
}

// Gửi Email Cấp lại Mật khẩu tạm khi Quên Mật Khẩu
async function sendForgotPasswordEmail({
  to,
  userName,
  tempPassword,
}) {
  if (!to || !to.includes('@')) return { success: false, message: 'Email không hợp lệ.' };

  const baseAppUrl = getBaseAppUrl();
  const { transporter, senderEmail } = await getTransporter();

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8">
      <title>Khôi phục mật khẩu tài khoản VisionHR</title>
      <style>
        body { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; color: #334155; }
        .container { max-width: 580px; margin: 0 auto; background: #ffffff; border-radius: 12px; overflow: hidden; box-shadow: 0 4px 6px -1px rgba(0, 0, 0, 0.1); border: 1px solid #e2e8f0; }
        .header { background: linear-gradient(135deg, #184a8c 0%, #2563eb 100%); padding: 28px 24px; text-align: center; color: #ffffff; }
        .content { padding: 28px 24px; }
        .password-box { background: #fef3c7; border: 1px dashed #d97706; border-radius: 8px; padding: 16px; margin: 20px 0; text-align: center; }
        .footer { background: #f8fafc; border-top: 1px solid #e2e8f0; padding: 16px 24px; font-size: 12px; color: #64748b; text-align: center; }
        .btn { display: inline-block; background-color: #184a8c; color: #ffffff; text-decoration: none; padding: 11px 22px; border-radius: 6px; font-weight: bold; margin-top: 16px; font-size: 14px; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h2 style="margin: 0; font-size: 20px; font-weight: 700;">VisionHR Security</h2>
          <p style="margin: 6px 0 0; opacity: 0.9; font-size: 14px;">Yêu cầu cấp lại mật khẩu đăng nhập</p>
        </div>
        <div class="content">
          <p>Xin chào <strong>${userName || 'bạn'}</strong>,</p>
          <p>Hệ thống nhận được yêu cầu khôi phục mật khẩu cho tài khoản: <strong>${to}</strong>.</p>
          
          <div class="password-box">
            <div style="font-size: 13px; color: #92400e; margin-bottom: 6px; font-weight: 600;">MẬT KHẨU TẠM THỜI MỚI CỦA BẠN:</div>
            <div style="font-size: 24px; font-weight: 800; color: #1e3a8a; letter-spacing: 1.5px; font-family: monospace;">${tempPassword}</div>
          </div>

          <p style="font-size: 13px; color: #475569;">
            Vui lòng sử dụng mật khẩu này để đăng nhập vào hệ thống. Để bảo vệ an toàn, sau khi đăng nhập hãy vào <strong>Hồ sơ của tôi -> Đổi mật khẩu</strong> để đặt lại mật khẩu bí mật của riêng bạn.
          </p>

          <div style="text-align: center;">
            <a href="${baseAppUrl}/login" target="_blank" class="btn">Đăng nhập vào VisionHR ngay</a>
          </div>

          <p style="font-size: 12px; color: #94a3b8; margin-top: 24px; text-align: center;">
            Nếu bạn không hề gửi yêu cầu này, vui lòng bỏ qua thư hoặc thông báo ngay cho quản trị viên.
          </p>
        </div>
        <div class="footer">
          <p style="margin: 0;">Email bảo mật tự động từ Hệ thống Quản trị Nhân sự VisionHR.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const info = await transporter.sendMail({
      from: `"Bảo Mật Hệ Thống VisionHR" <${senderEmail}>`,
      to: to.trim(),
      subject: `[VisionHR] Mật khẩu đăng nhập mới cho tài khoản của bạn`,
      text: `Xin chào ${userName}, Mật khẩu tạm thời mới của bạn là: ${tempPassword}. Link đăng nhập: ${baseAppUrl}/login`,
      html: htmlContent,
    });
    await logEmailSent({
      to: to.trim(),
      subject: '[VisionHR] Mật khẩu đăng nhập mới cho tài khoản của bạn',
      content: `Gửi mật khẩu tạm cấp lại cho tài khoản ${to}`,
      type: 'quen_mat_khau',
      status: 'thanh_cong',
    });
    return { success: true, messageId: info.messageId };
  } catch (err) {
    console.warn('[EmailService] Failed to send forgot password email:', err.message);
    await logEmailSent({
      to: to.trim(),
      subject: '[VisionHR] Mật khẩu đăng nhập mới cho tài khoản của bạn',
      content: `Lỗi gửi mật khẩu tạm: ${err.message}`,
      type: 'quen_mat_khau',
      status: 'that_bai',
      error: err.message,
    });
    return { success: false, error: err.message };
  }
}

// Gửi Email Thông báo Lệnh Phân công Tăng ca (OT) từ Quản lý cho Nhân viên
async function sendOvertimeAssignmentEmail({
  to,
  employeeName,
  employeeCode = 'NV',
  department = 'Phòng ban',
  date,
  hours,
  reason = 'Thực hiện công việc tăng ca theo phân công của Quản lý bộ phận',
  assignedBy = 'Ban Quản lý / Trưởng bộ phận',
}) {
  if (!to || !to.includes('@')) {
    return { success: false, message: 'Nhân viên chưa có địa chỉ email hợp lệ để nhận thông báo.' };
  }

  const baseAppUrl = getBaseAppUrl();
  const portalUrl = `${baseAppUrl}/overtime`;
  const { transporter, isConfigured, senderEmail } = await getTransporter();

  const cleanDate = String(date || '').slice(0, 10);
  const [y, m, d] = cleanDate.split('-');
  const displayDate = d && m && y ? `${d}/${m}/${y}` : cleanDate;

  const htmlContent = `
    <!DOCTYPE html>
    <html lang="vi">
    <head>
      <meta charset="UTF-8">
      <title>Lệnh Phân công Tăng ca (OT) - VisionHR</title>
      <style>
        body { font-family: 'Segoe UI', Arial, sans-serif; background-color: #f1f5f9; margin: 0; padding: 24px; color: #1e293b; }
        .container { max-width: 620px; margin: 0 auto; background: #ffffff; border-radius: 14px; overflow: hidden; box-shadow: 0 8px 20px rgba(15, 23, 42, 0.08); border: 1px solid #dbeafe; }
        .header { background: linear-gradient(135deg, #1e3a8a, #2563eb); color: #ffffff; padding: 26px 24px; text-align: center; }
        .header h1 { margin: 0; font-size: 20px; font-weight: 700; }
        .header p { margin: 6px 0 0; opacity: 0.92; font-size: 13px; }
        .content { padding: 26px 24px; }
        .card { background: #f8fafc; border: 1px solid #cbd5e1; border-left: 4px solid #2563eb; border-radius: 10px; padding: 18px; margin: 18px 0; }
        .row { margin-bottom: 10px; font-size: 14px; line-height: 1.5; }
        .row:last-child { margin-bottom: 0; }
        .label { font-weight: 600; color: #475569; width: 165px; display: inline-block; }
        .value { color: #0f172a; font-weight: 700; }
        .task-box { background: #fffbeb; border: 1px solid #fde68a; border-radius: 8px; padding: 14px; margin-top: 14px; font-size: 13.5px; color: #92400e; }
        .btn { display: inline-block; background: #2563eb; color: #ffffff !important; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 700; font-size: 14px; margin-top: 16px; }
        .footer { background: #f8fafc; padding: 16px 24px; text-align: center; font-size: 12px; color: #64748b; border-top: 1px solid #e2e8f0; }
      </style>
    </head>
    <body>
      <div class="container">
        <div class="header">
          <h1>THÔNG BÁO LỆNH PHÂN CÔNG TĂNG CA (OT)</h1>
          <p>Hệ thống Quản trị Nhân sự & Chấm công Khuôn mặt AI — VisionHR</p>
        </div>
        <div class="content">
          <p style="font-size: 15px; margin-top: 0;">Kính gửi nhân viên <strong>${employeeName}</strong> (Mã NV: <strong>${employeeCode}</strong>),</p>
          <p style="font-size: 14px; line-height: 1.6; color: #334155;">
            Quản lý bộ phận <strong>${department}</strong> vừa ban hành lệnh phân công làm thêm giờ (Overtime - OT) trên hệ thống Web VisionHR cho bạn với thông tin chi tiết như sau:
          </p>
          <div class="card">
            <div class="row"><span class="label">Người giao việc / Quản lý:</span> <span class="value">${assignedBy}</span></div>
            <div class="row"><span class="label">Bộ phận trực thuộc:</span> <span class="value">${department}</span></div>
            <div class="row"><span class="label">Ngày thực hiện tăng ca:</span> <span class="value" style="color: #2563eb;">${displayDate}</span></div>
            <div class="row"><span class="label">Thời lượng được phép OT:</span> <span class="value" style="color: #d97706;">+${hours} giờ (Hệ số lương 150%)</span></div>
            <div class="task-box">
              <strong>📋 Nội dung công việc được giao:</strong><br/>
              ${reason}
            </div>
          </div>
          <p style="font-size: 13.5px; color: #475569; line-height: 1.6;">
            Vui lòng thực hiện công việc đúng tiến độ và quét khuôn mặt tại <strong>Kiosk Chấm công AI</strong> khi kết thúc giờ làm thêm để hệ thống tự động cộng giờ OT vào bảng lương tháng.
          </p>
          <div style="text-align: center;">
            <a href="${portalUrl}" target="_blank" class="btn">Xem chi tiết trên Cổng thông tin Web VisionHR</a>
          </div>
        </div>
        <div class="footer">
          <p style="margin: 0;">Email điều động công tác tự động từ Hệ thống Quản lý Nhân sự VisionHR.</p>
        </div>
      </div>
    </body>
    </html>
  `;

  try {
    const info = await transporter.sendMail({
      from: `"Ban Quản Lý VisionHR" <${senderEmail}>`,
      to: to.trim(),
      subject: `[VisionHR] Lệnh Phân công Tăng ca (+${hours}h ngày ${displayDate}) - ${employeeName} (${employeeCode})`,
      text: `Thông báo phân công tăng ca cho ${employeeName} (${employeeCode}): Ngày ${displayDate}, Thời lượng +${hours} giờ. Công việc: ${reason}. Người giao: ${assignedBy}. Xem tại: ${portalUrl}`,
      html: htmlContent,
    });
    const previewUrl = nodemailer.getTestMessageUrl(info) || null;
    return {
      success: true,
      isConfigured,
      messageId: info.messageId,
      previewUrl,
      to,
      message: isConfigured
        ? `Đã gửi Email thông báo lệnh tăng ca trực tiếp tới hộp thư ${to} của nhân viên!`
        : `Đã phát hành Email thông báo lệnh tăng ca tới ${to} (Hộp thư điện tử).`,
    };
  } catch (err) {
    console.warn('[EmailService] sendOvertimeAssignmentEmail error:', err.message);
    return { success: false, message: err.message };
  }
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatMoney(n) {
  const num = Number(n) || 0;
  return `${Math.round(num).toLocaleString('vi-VN')} đ`;
}

// Dựng nội dung Phiếu lương (HTML + text) — dùng chung cho gửi 1 người & gửi hàng loạt
function buildPayslipContent(slip) {
  const month = escapeHtml(slip.month);
  const [yy, mm] = String(slip.month || '').split('-');
  const monthLabel = yy && mm ? `${mm}/${yy}` : String(slip.month || '');
  const standardDays = 26;
  const baseSalary = Number(slip.baseSalary) || 0;
  const workDays = Number(slip.workDays) || 0;
  const salaryByDays = Math.round((baseSalary / standardDays) * workDays);
  const otNormal = Number(slip.otNormalHours) || 0;
  const otSunday = Number(slip.otSundayHours) || 0;
  const otTotal = Number(slip.otHours) || otNormal + otSunday;
  const otDetail =
    otSunday > 0 || otNormal > 0
      ? `${otNormal}h ngày thường (150%) + ${otSunday}h Chủ Nhật (200%)`
      : `${otTotal} giờ`;
  const allowance = Number(slip.allowance) || 0;
  const insurance = Number(slip.insuranceDeduction) || 0;
  const otPay = Number(slip.otPay) || 0;
  const netSalary = Number(slip.netSalary) || 0;

  const rows = [
    ['Lương cơ bản (theo Hợp đồng)', formatMoney(baseSalary), '#0f172a'],
    [`Lương ngày công (${workDays}/${standardDays} công)`, formatMoney(salaryByDays), '#0f172a'],
    [`Lương tăng ca OT — ${otDetail}`, `+${formatMoney(otPay)}`, '#d97706'],
    ['Phụ cấp (ăn trưa, trách nhiệm)', `+${formatMoney(allowance)}`, '#0f172a'],
    ['Khấu trừ BHXH 8% + BHYT 1.5% + BHTN 1%', `-${formatMoney(insurance)}`, '#dc2626'],
  ];

  const rowsHtml = rows
    .map(
      ([label, value, color]) => `
        <tr>
          <td style="padding:10px 14px;border-bottom:1px solid #f1f5f9;font-size:13.5px;color:#475569;">${escapeHtml(label)}</td>
          <td style="padding:10px 14px;border-bottom:1px solid #f1f5f9;font-size:13.5px;text-align:right;font-weight:700;color:${color};white-space:nowrap;">${escapeHtml(value)}</td>
        </tr>`
    )
    .join('');

  const html = `
    <!DOCTYPE html>
    <html lang="vi">
    <head><meta charset="UTF-8"><title>Phiếu lương tháng ${escapeHtml(monthLabel)} - VisionHR</title></head>
    <body style="font-family:'Segoe UI',Arial,sans-serif;background:#f1f5f9;margin:0;padding:24px;color:#1e293b;">
      <div style="max-width:620px;margin:0 auto;background:#ffffff;border-radius:14px;overflow:hidden;border:1px solid #dbeafe;box-shadow:0 8px 20px rgba(15,23,42,0.08);">
        <div style="background:linear-gradient(135deg,#1e3a8a,#2563eb);color:#ffffff;padding:26px 24px;text-align:center;">
          <div style="font-size:11px;letter-spacing:1px;text-transform:uppercase;opacity:0.9;">VisionHR • Phòng Nhân sự</div>
          <h1 style="margin:6px 0 0;font-size:21px;">PHIẾU LƯƠNG THÁNG ${escapeHtml(monthLabel)}</h1>
        </div>
        <div style="padding:24px;">
          <p style="margin:0 0 14px;font-size:15px;">Kính gửi <strong>${escapeHtml(slip.employeeName)}</strong>,</p>
          <p style="margin:0 0 16px;font-size:13.5px;line-height:1.6;color:#334155;">
            Phòng Nhân sự gửi bạn phiếu lương chi tiết kỳ <strong>${month}</strong>. Thông tin này được gửi riêng cho cá nhân bạn, vui lòng không chia sẻ cho người khác.
          </p>
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:10px;padding:14px 16px;margin-bottom:16px;font-size:13.5px;line-height:1.8;">
            <div><span style="color:#64748b;">Mã nhân viên:</span> <strong style="color:#2563eb;">${escapeHtml(slip.employeeCode || 'NV')}</strong></div>
            <div><span style="color:#64748b;">Phòng ban:</span> <strong>${escapeHtml(slip.departmentName || 'Công ty')}</strong></div>
            <div><span style="color:#64748b;">Chức vụ:</span> <strong>${escapeHtml(slip.position || 'Nhân viên')}</strong></div>
          </div>
          <table style="width:100%;border-collapse:collapse;border:1px solid #e2e8f0;border-radius:10px;overflow:hidden;">
            ${rowsHtml}
            <tr style="background:#f0fdf4;">
              <td style="padding:14px;font-size:15px;font-weight:800;color:#166534;">THỰC LĨNH</td>
              <td style="padding:14px;font-size:18px;font-weight:800;color:#16a34a;text-align:right;white-space:nowrap;">${escapeHtml(formatMoney(netSalary))}</td>
            </tr>
          </table>
          <p style="margin:16px 0 0;font-size:12.5px;line-height:1.6;color:#64748b;">
            Công thức: Thực lĩnh = (Lương cơ bản ÷ 26) × ngày công + Lương OT + Phụ cấp − Khấu trừ bảo hiểm (10.5%).
            Nếu có thắc mắc về số liệu, vui lòng liên hệ trực tiếp Phòng Nhân sự trong vòng 05 ngày làm việc.
          </p>
        </div>
        <div style="background:#f8fafc;padding:14px 24px;text-align:center;font-size:12px;color:#64748b;border-top:1px solid #e2e8f0;">
          Email tự động từ Hệ thống Quản lý Nhân sự VisionHR — Thông tin mật, chỉ dành cho người nhận.
        </div>
      </div>
    </body>
    </html>`;

  const text =
    `PHIẾU LƯƠNG THÁNG ${monthLabel} - ${slip.employeeName} (${slip.employeeCode || 'NV'})\n` +
    `Lương cơ bản: ${formatMoney(baseSalary)}\n` +
    `Lương ngày công (${workDays}/${standardDays}): ${formatMoney(salaryByDays)}\n` +
    `Lương OT (${otDetail}): ${formatMoney(otPay)}\n` +
    `Phụ cấp: ${formatMoney(allowance)}\n` +
    `Khấu trừ bảo hiểm (10.5%): -${formatMoney(insurance)}\n` +
    `THỰC LĨNH: ${formatMoney(netSalary)}`;

  return { html, text, monthLabel };
}

// Gửi Phiếu lương cho 1 hoặc nhiều nhân viên (dùng chung 1 kết nối SMTP, gửi tuần tự để không bị Gmail chặn)
async function sendPayslipEmails(slips = [], { sentBy = 'Phòng Nhân sự' } = {}) {
  const { transporter, isConfigured, senderEmail } = await getTransporter();
  const results = [];

  for (const slip of slips) {
    const to = String(slip.employeeEmail || '').trim();
    const base = { employeeId: slip.employeeId, employeeName: slip.employeeName, employeeCode: slip.employeeCode, to };

    if (!to || !to.includes('@')) {
      results.push({ ...base, success: false, skipped: true, message: 'Nhân viên chưa có email hợp lệ.' });
      continue;
    }

    const { html, text, monthLabel } = buildPayslipContent(slip);
    const subject = `[VisionHR] Phiếu lương tháng ${monthLabel} - ${slip.employeeName} (${slip.employeeCode || 'NV'})`;

    try {
      const info = await transporter.sendMail({
        from: `"${sentBy} VisionHR" <${senderEmail}>`,
        to,
        subject,
        text,
        html,
      });
      const accepted = Array.isArray(info.accepted) ? info.accepted.length > 0 : true;
      if (!accepted) throw new Error('Máy chủ email từ chối địa chỉ người nhận.');

      await logEmailSent({
        to,
        subject,
        content: `Gửi phiếu lương tháng ${monthLabel} cho ${slip.employeeName} (${slip.employeeCode || 'NV'})`,
        type: 'phieu_luong',
        status: 'thanh_cong',
      });
      results.push({
        ...base,
        success: true,
        messageId: info.messageId,
        previewUrl: nodemailer.getTestMessageUrl(info) || null,
        message: `Đã gửi phiếu lương tới ${to}`,
      });
    } catch (err) {
      console.warn('[EmailService] sendPayslipEmails error:', err.message);
      await logEmailSent({
        to,
        subject,
        content: `Lỗi gửi phiếu lương: ${err.message}`,
        type: 'phieu_luong',
        status: 'that_bai',
        error: err.message,
      });
      results.push({ ...base, success: false, message: err.message });
    }
  }

  return { isConfigured, results };
}

module.exports = {
  sendOnboardingEmail,
  sendPasswordChangedEmail,
  sendForgotPasswordEmail,
  sendOvertimeAssignmentEmail,
  sendPayslipEmails,
  buildPayslipContent,
  getTransporter,
  getSmtpStatus,
  verifyAndSaveSmtp,
};
