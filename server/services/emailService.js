const nodemailer = require('nodemailer');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const os = require('os');
const pool = require('../config/db');

const configFilePath = path.join(__dirname, '../config/smtp.json');
const EMAIL_TIMEOUT_MS = 12000;
let configTableReady = false;
let cachedDbEmailConfig = null;

async function ensureConfigTable() {
  if (configTableReady) return;
  try {
    await pool.query(
      `CREATE TABLE IF NOT EXISTS cau_hinh_he_thong (
        config_key VARCHAR(100) PRIMARY KEY,
        config_value TEXT,
        updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
      )`
    );
    configTableReady = true;
  } catch (err) {
    console.warn('[EmailService] Could not ensure cau_hinh_he_thong table:', err.message);
  }
}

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

function getBaseAppUrl(reqOrigin = null) {
  const candidates = [
    process.env.APP_URL,
    reqOrigin,
    ...(process.env.CORS_ORIGIN || '').split(','),
  ]
    .map((u) => String(u || '').trim().replace(/\/+$/, ''))
    .filter((u) => u && !u.includes('trycloudflare.com'));

  const publicUrl = candidates.find((u) => !u.includes('localhost') && !u.includes('127.0.0.1'));
  if (publicUrl) return publicUrl;
  if (candidates[0]) return candidates[0];

  if (process.env.RENDER) {
    return 'https://visionhr.vercel.app';
  }
  const ip = getLocalIpAddress();
  return ip !== 'localhost' ? `http://${ip}:5173` : 'http://localhost:5173';
}

function loadStoredSmtpConfig() {
  try {
    if (fs.existsSync(configFilePath)) {
      return JSON.parse(fs.readFileSync(configFilePath, 'utf8'));
    }
  } catch (err) {
    console.warn('[EmailService] Could not read smtp.json:', err.message);
  }
  return null;
}

async function loadDbEmailConfig() {
  if (cachedDbEmailConfig) return cachedDbEmailConfig;
  try {
    await ensureConfigTable();
    const [rows] = await pool.query('SELECT config_value FROM cau_hinh_he_thong WHERE config_key = ? LIMIT 1', ['email_config']);
    if (rows[0]?.config_value) {
      cachedDbEmailConfig = JSON.parse(rows[0].config_value);
      return cachedDbEmailConfig;
    }
  } catch (err) {
    console.warn('[EmailService] Could not load DB email config:', err.message);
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

async function saveDbEmailConfig(cfg) {
  cachedDbEmailConfig = cfg;
  try {
    await ensureConfigTable();
    const serialized = JSON.stringify(cfg);
    if (pool.isPostgres) {
      await pool.query(
        `INSERT INTO cau_hinh_he_thong (config_key, config_value, updated_at)
         VALUES (?, ?, CURRENT_TIMESTAMP)
         ON CONFLICT (config_key) DO UPDATE SET config_value = EXCLUDED.config_value, updated_at = CURRENT_TIMESTAMP`,
        ['email_config', serialized]
      );
    } else {
      await pool.query(
        `INSERT INTO cau_hinh_he_thong (config_key, config_value)
         VALUES (?, ?)
         ON DUPLICATE KEY UPDATE config_value = VALUES(config_value)`,
        ['email_config', serialized]
      );
    }
  } catch (err) {
    console.warn('[EmailService] Could not persist email config to DB:', err.message);
  }
}

async function resolveEffectiveConfig() {
  const fileCfg = loadStoredSmtpConfig() || {};
  const dbCfg = (await loadDbEmailConfig()) || {};
  const merged = { ...fileCfg, ...dbCfg };

  const brevoApiKey = (process.env.BREVO_API_KEY || merged.brevoApiKey || '').trim();
  const resendApiKey = (process.env.RESEND_API_KEY || merged.resendApiKey || '').trim();
  const gasWebhookUrl = (process.env.GAS_EMAIL_URL || merged.gasWebhookUrl || '').trim();

  const user = (process.env.EMAIL_USER || process.env.SMTP_USER || merged.user || '').trim();
  const pass = (process.env.EMAIL_PASS || process.env.SMTP_PASS || merged.pass || '').trim().replace(/\s+/g, '');
  const host = (process.env.SMTP_HOST || merged.host || 'smtp.gmail.com').trim();
  const port = Number(process.env.SMTP_PORT || merged.port) || 587;
  const secure = process.env.SMTP_SECURE === 'true' || merged.secure === true || port === 465;
  const from = (process.env.EMAIL_FROM || merged.from || user || 'no-reply@visionhr.vn').trim();

  let provider = 'none';
  if (brevoApiKey) provider = 'brevo';
  else if (resendApiKey) provider = 'resend';
  else if (gasWebhookUrl) provider = 'gas';
  else if (user && pass) provider = 'smtp';

  return {
    provider,
    isConfigured: provider !== 'none',
    brevoApiKey,
    resendApiKey,
    gasWebhookUrl,
    user,
    pass,
    host,
    port,
    secure,
    from,
  };
}

function formatRenderSmtpHint(errMsg) {
  const msg = String(errMsg || '');
  const isNetworkBlock =
    /ETIMEDOUT|ECONNREFUSED|ENETUNREACH|EHOSTUNREACH|timeout|greeting never received|vượt quá/i.test(msg);
  if (process.env.RENDER && isNetworkBlock) {
    return `${msg} — Lưu ý: Render gói Free chặn cổng SMTP (25/465/587). Để gửi mail thật trên Render, hãy dùng API HTTPS (cổng 443) như BREVO_API_KEY, RESEND_API_KEY hoặc GAS_EMAIL_URL.`;
  }
  return msg;
}

function withTimeout(promise, ms, timeoutMessage) {
  let timer;
  const timeoutPromise = new Promise((_, reject) => {
    timer = setTimeout(() => reject(new Error(timeoutMessage)), ms);
  });
  return Promise.race([promise, timeoutPromise]).finally(() => clearTimeout(timer));
}

// Khởi tạo Transporter SMTP
async function getTransporter(cfg = null) {
  const effective = cfg || (await resolveEffectiveConfig());
  const timeoutOpts = {
    connectionTimeout: 5000,
    greetingTimeout: 5000,
    socketTimeout: 7000,
  };

  if (effective.user && effective.pass) {
    return {
      transporter: nodemailer.createTransport({
        host: effective.host,
        port: effective.port,
        secure: effective.secure,
        ...timeoutOpts,
        auth: { user: effective.user, pass: effective.pass },
      }),
      isConfigured: true,
      senderEmail: effective.user,
    };
  }

  if (process.env.RENDER) {
    throw new Error(
      'Chưa cấu hình dịch vụ gửi Email trên server Render (và Render Free chặn cổng SMTP 465/587). Hãy thêm BREVO_API_KEY, RESEND_API_KEY hoặc GAS_EMAIL_URL.'
    );
  }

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

function parseFromEmail(fromStr, fallbackEmail) {
  const match = String(fromStr || '').match(/<([^>]+)>/);
  if (match) return match[1].trim();
  if (String(fromStr || '').includes('@')) return String(fromStr).trim();
  return fallbackEmail || 'no-reply@visionhr.vn';
}

async function sendViaHttpsProvider(cfg, { to, subject, text, html, fromName }) {
  const cleanTo = to.trim();
  const senderAddress = parseFromEmail(cfg.from, cfg.user || 'no-reply@visionhr.vn');
  const displayName = fromName || 'Phòng Nhân Sự VisionHR';

  if (cfg.provider === 'brevo') {
    const res = await axios.post(
      'https://api.brevo.com/v3/smtp/email',
      {
        sender: { name: displayName, email: senderAddress },
        to: [{ email: cleanTo }],
        subject,
        htmlContent: html,
        textContent: text,
      },
      {
        headers: {
          'api-key': cfg.brevoApiKey,
          'Content-Type': 'application/json',
        },
        timeout: 6000,
      }
    );
    return { messageId: res.data?.messageId || 'brevo-ok', previewUrl: null };
  }

  if (cfg.provider === 'resend') {
    const fromHeader = cfg.from && cfg.from.includes('@') ? cfg.from : `VisionHR <onboarding@resend.dev>`;
    const res = await axios.post(
      'https://api.resend.com/emails',
      {
        from: fromHeader,
        to: [cleanTo],
        subject,
        html,
        text,
      },
      {
        headers: {
          Authorization: `Bearer ${cfg.resendApiKey}`,
          'Content-Type': 'application/json',
        },
        timeout: 6000,
      }
    );
    return { messageId: res.data?.id || 'resend-ok', previewUrl: null };
  }

  if (cfg.provider === 'gas') {
    const payload = {
      to: cleanTo,
      subject,
      html,
      text,
      senderName: displayName,
    };
    let data;
    if (typeof fetch === 'function') {
      const resp = await fetch(cfg.gasWebhookUrl, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        redirect: 'follow',
        signal: AbortSignal.timeout(11000),
      });
      const rawText = await resp.text();
      try {
        data = JSON.parse(rawText);
      } catch {
        if (!resp.ok) throw new Error(`Google Apps Script lỗi HTTP ${resp.status}`);
        data = { success: true };
      }
      if (!resp.ok) {
        throw new Error(data?.message || `Google Apps Script trả về mã ${resp.status}`);
      }
    } else {
      const res = await axios.post(cfg.gasWebhookUrl, payload, {
        headers: { 'Content-Type': 'application/json' },
        timeout: 11000,
        maxRedirects: 5,
      });
      data = res.data;
    }
    if (data && data.success === false) {
      throw new Error(data.message || 'Google Apps Script trả về lỗi.');
    }
    return { messageId: data?.messageId || 'gas-ok', previewUrl: null };
  }

  return null;
}

/**
 * Hàm gửi email dùng chung: ưu tiên HTTPS API (Brevo / Resend / Google Apps Script), fallback SMTP,
 * luôn giới hạn thời gian và ghi đầy đủ vào nhat_ky_email kể cả khi thất bại.
 */
async function dispatchMail({ to, subject, text, html, fromName, type, logContent, existingTransporter = null }) {
  const cleanTo = String(to || '').trim();
  const cfg = await resolveEffectiveConfig();

  try {
    let sendResult;
    if (cfg.provider === 'brevo' || cfg.provider === 'resend' || cfg.provider === 'gas') {
      sendResult = await withTimeout(
        sendViaHttpsProvider(cfg, { to: cleanTo, subject, text, html, fromName }),
        EMAIL_TIMEOUT_MS,
        'Kết nối dịch vụ Email HTTPS vượt quá thời gian cho phép.'
      );
    } else {
      const { transporter, isConfigured, senderEmail } =
        existingTransporter || (await withTimeout(getTransporter(cfg), EMAIL_TIMEOUT_MS, 'Không thể khởi tạo kết nối SMTP.'));
      const info = await withTimeout(
        transporter.sendMail({
          from: `"${fromName || 'Phòng Nhân Sự VisionHR'}" <${senderEmail}>`,
          to: cleanTo,
          subject,
          text,
          html,
        }),
        EMAIL_TIMEOUT_MS,
        'Kết nối SMTP vượt quá 7 giây.'
      );
      const accepted = Array.isArray(info.accepted) ? info.accepted.length > 0 : true;
      if (!accepted) {
        throw new Error('Máy chủ email từ chối địa chỉ người nhận.');
      }
      sendResult = {
        messageId: info.messageId,
        previewUrl: nodemailer.getTestMessageUrl(info) || null,
        isConfigured,
      };
    }

    await logEmailSent({
      to: cleanTo,
      subject,
      content: logContent || subject,
      type,
      status: 'thanh_cong',
    });

    return {
      success: true,
      provider: cfg.provider,
      isConfigured: sendResult.isConfigured ?? cfg.isConfigured,
      messageId: sendResult.messageId,
      previewUrl: sendResult.previewUrl || null,
    };
  } catch (err) {
    const detailedErr = formatRenderSmtpHint(err.message);
    await logEmailSent({
      to: cleanTo,
      subject,
      content: `Lỗi gửi email: ${detailedErr}`,
      type,
      status: 'that_bai',
      error: detailedErr,
    });
    const wrapped = new Error(detailedErr);
    wrapped.cause = err;
    throw wrapped;
  }
}

async function getSmtpStatus() {
  const cfg = await resolveEffectiveConfig();
  const networkIp = getLocalIpAddress();
  const baseAppUrl = getBaseAppUrl();
  const maskedUser = cfg.user ? `${cfg.user.slice(0, 3)}***@${cfg.user.split('@')[1] || ''}` : '';

  return {
    connected: cfg.isConfigured,
    isConfigured: cfg.isConfigured,
    provider: cfg.provider,
    isRender: Boolean(process.env.RENDER),
    user: maskedUser,
    rawUser: cfg.user,
    host: cfg.host,
    port: cfg.port,
    networkIp,
    appUrl: baseAppUrl,
    config: {
      host: cfg.host,
      port: cfg.port,
      secure: cfg.secure,
      user: cfg.user,
      pass: '',
      from: cfg.from,
      hasPass: Boolean(cfg.pass),
    },
  };
}

async function verifyAndSaveSmtp({ host = 'smtp.gmail.com', port = 587, user, pass, from = '' }) {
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

  try {
    await withTimeout(testTransporter.verify(), EMAIL_TIMEOUT_MS, 'Kết nối kiểm tra SMTP vượt quá thời gian cho phép.');
  } catch (err) {
    throw new Error(formatRenderSmtpHint(err.message));
  }

  const savedCfg = {
    host: host.trim(),
    port: numPort,
    secure,
    user: cleanUser,
    pass: cleanPass,
    from: from.trim(),
    updatedAt: new Date().toISOString(),
  };

  saveSmtpConfigToFile(savedCfg);
  await saveDbEmailConfig(savedCfg);

  process.env.EMAIL_USER = cleanUser;
  process.env.EMAIL_PASS = cleanPass;
  process.env.SMTP_HOST = host.trim();
  process.env.SMTP_PORT = String(numPort);
  if (from.trim()) process.env.EMAIL_FROM = from.trim();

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
  reqOrigin = null,
}) {
  if (!to || !to.includes('@')) {
    throw new Error('Địa chỉ email nhận không hợp lệ.');
  }

  const baseAppUrl = getBaseAppUrl(reqOrigin);
  const finalLoginUrl = loginUrl || `${baseAppUrl}/login`;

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

  const subject = `[VisionHR] Thư mời nhận việc & Cấp tài khoản nhân sự cho ${employeeName} (${employeeCode})`;
  const text = `Chào mừng ${employeeName} gia nhập VisionHR. Tài khoản đăng nhập của bạn: Email: ${to}, Mật khẩu tạm: ${tempPassword}, Link đăng nhập: ${finalLoginUrl}`;

  const result = await dispatchMail({
    to,
    subject,
    text,
    html: htmlContent,
    fromName: 'Phòng Nhân Sự VisionHR',
    type: 'thu_moi_nhan_viec',
    logContent: `Cấp tài khoản nhân sự và gửi thư mời làm việc cho ${employeeName} (${employeeCode})`,
  });

  return {
    ...result,
    message: result.isConfigured
      ? `Đã gửi email chào mừng thành công tới hòm thư thật ${to}.`
      : `Email đã được gửi qua máy chủ thử nghiệm (Ethereal). Xem hộp thư ảo tại: ${result.previewUrl}`,
  };
}

// Gửi Email Cảnh báo Bảo mật khi Đổi Mật khẩu (luôn chuẩn múi giờ Việt Nam UTC+7)
async function sendPasswordChangedEmail({
  to,
  userName,
  changeTime = new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }),
}) {
  if (!to || !to.includes('@')) return { success: false, message: 'Email không hợp lệ.' };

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
            <strong>Cảnh báo: Bạn không thực hiện thay đổi này?</strong><br/>
            Nếu bạn không hề yêu cầu đổi mật khẩu, tài khoản của bạn có thể đã bị truy cập trái phép. Vui lòng liên hệ ngay với <strong>Quản trị viên hệ thống (Admin)</strong> hoặc <strong>Phòng Nhân sự</strong> để tiến hành khóa tài khoản khẩn cấp!
          </div>
        </div>
        <div class="footer"><p style="margin: 0;">Email bảo mật tự động từ Hệ thống Quản trị Nhân sự VisionHR.</p></div>
      </div>
    </body>
    </html>
  `;

  try {
    return await dispatchMail({
      to,
      subject: '[VisionHR] Cảnh báo bảo mật: Mật khẩu tài khoản của bạn vừa được thay đổi',
      text: `Xin chào ${userName}, Mật khẩu tài khoản ${to} của bạn vừa được đổi thành công lúc ${changeTime}. Nếu không phải bạn thực hiện, vui lòng liên hệ Admin ngay lập tức.`,
      html: htmlContent,
      fromName: 'Bảo Mật Hệ Thống VisionHR',
      type: 'doi_mat_khau',
      logContent: `Thông báo đổi mật khẩu tài khoản ${to} lúc ${changeTime}`,
    });
  } catch (err) {
    console.warn('[EmailService] Failed to send password changed email:', err.message);
    return { success: false, error: err.message };
  }
}

// Gửi Email Cấp lại Mật khẩu tạm khi Quên Mật Khẩu
async function sendForgotPasswordEmail({ to, userName, tempPassword, reqOrigin = null }) {
  if (!to || !to.includes('@')) return { success: false, message: 'Email không hợp lệ.' };

  const baseAppUrl = getBaseAppUrl(reqOrigin);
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
          <div style="text-align: center;"><a href="${baseAppUrl}/login" target="_blank" class="btn">Đăng nhập vào VisionHR ngay</a></div>
          <p style="font-size: 12px; color: #94a3b8; margin-top: 24px; text-align: center;">Nếu bạn không hề gửi yêu cầu này, vui lòng bỏ qua thư hoặc thông báo ngay cho quản trị viên.</p>
        </div>
        <div class="footer"><p style="margin: 0;">Email bảo mật tự động từ Hệ thống Quản trị Nhân sự VisionHR.</p></div>
      </div>
    </body>
    </html>
  `;

  try {
    return await dispatchMail({
      to,
      subject: '[VisionHR] Mật khẩu đăng nhập mới cho tài khoản của bạn',
      text: `Xin chào ${userName}, Mật khẩu tạm thời mới của bạn là: ${tempPassword}. Link đăng nhập: ${baseAppUrl}/login`,
      html: htmlContent,
      fromName: 'Bảo Mật Hệ Thống VisionHR',
      type: 'quen_mat_khau',
      logContent: `Gửi mật khẩu tạm cấp lại cho tài khoản ${to}`,
    });
  } catch (err) {
    console.warn('[EmailService] Failed to send forgot password email:', err.message);
    return { success: false, error: err.message, message: err.message };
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
  timeRange = '',
  reason = 'Thực hiện công việc tăng ca theo phân công của Quản lý bộ phận',
  assignedBy = 'Ban Quản lý / Trưởng bộ phận',
  reqOrigin = null,
}) {
  if (!to || !to.includes('@')) {
    return { success: false, message: 'Nhân viên chưa có địa chỉ email hợp lệ để nhận thông báo.' };
  }

  const baseAppUrl = getBaseAppUrl(reqOrigin);
  const portalUrl = `${baseAppUrl}/overtime`;
  const cleanDate = String(date || '').slice(0, 10);
  const [y, m, d] = cleanDate.split('-');
  const displayDate = d && m && y ? `${d}/${m}/${y}` : cleanDate;
  const isSunday = y && m && d ? new Date(Number(y), Number(m) - 1, Number(d), 12, 0, 0).getDay() === 0 : false;
  const rateLabel = isSunday ? '200% Chủ Nhật' : '150% Ngày thường';

  let resolvedTimeRange = String(timeRange || '').trim();
  if (!resolvedTimeRange) {
    const mRange = String(reason || '').match(/(\d{2}:\d{2}\s*-\s*\d{2}:\d{2})/);
    if (mRange) resolvedTimeRange = mRange[1].replace(/\s+/g, ' ');
    else resolvedTimeRange = isSunday ? (Number(hours) === 2 ? '08:00 - 10:00' : '08:00 - 12:00') : (Number(hours) === 2 ? '17:30 - 19:30' : '17:30 - 21:30');
  }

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
            <div class="row"><span class="label">Khung giờ tăng ca:</span> <span class="value" style="color: #1d4ed8;">${resolvedTimeRange}</span></div>
            <div class="row"><span class="label">Thời lượng được phép OT:</span> <span class="value" style="color: #d97706;">+${hours} giờ (Hệ số lương ${rateLabel})</span></div>
            <div class="task-box"><strong>Nội dung công việc được giao:</strong><br/>${reason}</div>
          </div>
          <p style="font-size: 13.5px; color: #475569; line-height: 1.6;">
            Vui lòng thực hiện công việc đúng khung giờ <strong>${resolvedTimeRange}</strong> và quét khuôn mặt tại <strong>Kiosk Chấm công AI</strong> khi kết thúc giờ làm thêm để hệ thống tự động cộng giờ OT vào bảng lương tháng.
          </p>
          <div style="text-align: center;"><a href="${portalUrl}" target="_blank" class="btn">Xem chi tiết trên Cổng thông tin Web VisionHR</a></div>
        </div>
        <div class="footer"><p style="margin: 0;">Email điều động công tác tự động từ Hệ thống Quản lý Nhân sự VisionHR.</p></div>
      </div>
    </body>
    </html>
  `;

  try {
    const result = await dispatchMail({
      to,
      subject: `[VisionHR] Lệnh Phân công Tăng ca (+${hours}h, ${resolvedTimeRange} ngày ${displayDate}) - ${employeeName} (${employeeCode})`,
      text: `Thông báo phân công tăng ca cho ${employeeName} (${employeeCode}): Ngày ${displayDate}, Khung giờ ${resolvedTimeRange}, Thời lượng +${hours} giờ (${rateLabel}). Công việc: ${reason}. Người giao: ${assignedBy}. Xem tại: ${portalUrl}`,
      html: htmlContent,
      fromName: 'Ban Quản Lý VisionHR',
      type: 'phan_cong_ot',
      logContent: `Phân công OT +${hours}h (${resolvedTimeRange}) ngày ${displayDate} cho ${employeeName} (${employeeCode})`,
    });
    return {
      ...result,
      to,
      message: result.isConfigured
        ? `Đã gửi Email thông báo lệnh tăng ca trực tiếp tới hộp thư ${to} của nhân viên!`
        : `Đã phát hành Email thông báo lệnh tăng ca tới ${to} (Hộp thư thử nghiệm Ethereal).`,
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

// Dựng nội dung Phiếu lương (HTML + text)
function buildPayslipContent(slip) {
  const month = escapeHtml(slip.month);
  const [yy, mm] = String(slip.month || '').split('-');
  const monthLabel = yy && mm ? `${mm}/${yy}` : String(slip.month || '');
  const standardDays = Number(slip.standardDays) || 26;
  const baseSalary = Number(slip.baseSalary) || 0;
  const workDays = Number(slip.workDays) || 0;
  const allowanceRaw = Number(slip.allowance) || 0;
  const insuranceRaw = Number(slip.insuranceDeduction) || 0;
  const otPayRaw = Number(slip.otPay) || 0;
  // Lương ngày công suy ra từ các khoản đã lưu trong bang_luong để phiếu lương luôn khớp với thực lĩnh
  // (đúng cả khi hợp đồng có % lương hưởng 85% hoặc công chuẩn khác 26)
  const salaryByDays =
    slip.netSalary !== undefined && slip.netSalary !== null
      ? Math.max(0, Math.round(Number(slip.netSalary) + insuranceRaw - otPayRaw - allowanceRaw))
      : Math.round((baseSalary / standardDays) * workDays);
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

// Gửi Phiếu lương (fail-fast nếu lỗi kết nối để không treo hàng loạt 40+ người)
async function sendPayslipEmails(slips = [], { sentBy = 'Phòng Nhân sự' } = {}) {
  const cfg = await resolveEffectiveConfig();
  let sharedSmtp = null;
  if (cfg.provider !== 'brevo' && cfg.provider !== 'resend' && cfg.provider !== 'gas') {
    sharedSmtp = await withTimeout(getTransporter(cfg), EMAIL_TIMEOUT_MS, 'Không thể khởi tạo kết nối SMTP.');
  }

  const results = [];
  let fatalTransportError = null;

  for (const slip of slips) {
    const to = String(slip.employeeEmail || '').trim();
    const base = { employeeId: slip.employeeId, employeeName: slip.employeeName, employeeCode: slip.employeeCode, to };

    if (!to || !to.includes('@')) {
      results.push({ ...base, success: false, skipped: true, message: 'Nhân viên chưa có email hợp lệ.' });
      continue;
    }

    if (fatalTransportError) {
      results.push({ ...base, success: false, message: fatalTransportError });
      continue;
    }

    const { html, text, monthLabel } = buildPayslipContent(slip);
    const subject = `[VisionHR] Phiếu lương tháng ${monthLabel} - ${slip.employeeName} (${slip.employeeCode || 'NV'})`;

    try {
      const res = await dispatchMail({
        to,
        subject,
        text,
        html,
        fromName: `${sentBy} VisionHR`,
        type: 'phieu_luong',
        logContent: `Gửi phiếu lương tháng ${monthLabel} cho ${slip.employeeName} (${slip.employeeCode || 'NV'})`,
        existingTransporter: sharedSmtp,
      });
      results.push({
        ...base,
        success: true,
        messageId: res.messageId,
        previewUrl: res.previewUrl,
        message: `Đã gửi phiếu lương tới ${to}`,
      });
    } catch (err) {
      console.warn('[EmailService] sendPayslipEmails error:', err.message);
      results.push({ ...base, success: false, message: err.message });
      if (/ETIMEDOUT|ECONNREFUSED|ENETUNREACH|vượt quá|Chưa cấu hình|Render Free/i.test(err.message)) {
        fatalTransportError = err.message;
      }
    }
  }

  return { isConfigured: cfg.isConfigured, results };
}

// Gửi Email tự động khi HR/Quản lý phân ca hoặc đổi ca cho nhân viên
async function sendShiftChangeEmail({
  to,
  employeeName,
  employeeCode,
  dateLabel,
  shiftName,
  shiftTime = '',
  note = '',
  changedBy = 'Quản lý / Phòng Nhân sự',
  isSunday = false,
  reqOrigin,
}) {
  if (!to || !to.includes('@')) {
    return { success: false, message: 'Nhân viên chưa có email hợp lệ.' };
  }
  const scheduleUrl = `${getBaseAppUrl(reqOrigin)}/my-schedule`;
  const subject = `[VisionHR] Thông báo ${isSunday ? 'phân công ca Chủ Nhật (OT 200%)' : 'điều chỉnh / đổi ca làm việc'} — ${dateLabel}`;
  const html = `
    <!DOCTYPE html>
    <html lang="vi">
    <head><meta charset="UTF-8" /></head>
    <body style="font-family: 'Segoe UI', Arial, sans-serif; background:#f1f5f9; padding:24px; color:#1e293b;">
      <div style="max-width:580px; margin:0 auto; background:#ffffff; border-radius:12px; overflow:hidden; border:1px solid #e2e8f0;">
        <div style="background:linear-gradient(135deg,#184a8c,#2563eb); color:#fff; padding:22px 24px;">
          <h2 style="margin:0; font-size:19px;">Thông Báo Thay Đổi Lịch Làm Việc</h2>
          <p style="margin:4px 0 0; font-size:13px; opacity:0.9;">Hệ thống Quản trị Nhân sự & Chấm công AI — VisionHR</p>
        </div>
        <div style="padding:24px;">
          <p style="margin-top:0;">Xin chào <strong>${employeeName || 'Nhân viên'}</strong> (${employeeCode || 'NV'}),</p>
          <p style="line-height:1.6;">Lịch làm việc của bạn vừa được <strong>${changedBy}</strong> cập nhật với thông tin chi tiết sau:</p>
          <div style="background:#f8fafc; border:1px solid #e2e8f0; border-radius:8px; padding:16px; margin:16px 0; font-size:14px; line-height:1.7;">
            <div><strong>Thời gian áp dụng:</strong> ${dateLabel}</div>
            <div><strong>Ca làm việc mới:</strong> <span style="color:#1d4ed8; font-weight:700;">${shiftName}</span>${shiftTime ? ` (${shiftTime})` : ''}</div>
            ${isSunday ? '<div style="color:#c2410c; font-weight:700;">Chế độ: Ca Chủ Nhật — hưởng lương tăng ca 200%</div>' : ''}
            ${note ? `<div><strong>Ghi chú / Lý do:</strong> ${note}</div>` : ''}
          </div>
          <p style="font-size:13px; color:#475569;">Vui lòng kiểm tra lại lịch làm việc và chấm công đúng giờ trên Kiosk VisionHR AI.</p>
          <div style="text-align:center; margin-top:18px;">
            <a href="${scheduleUrl}" style="display:inline-block; background:#2563eb; color:#fff; text-decoration:none; padding:10px 22px; border-radius:8px; font-weight:600; font-size:13.5px;">Xem Lịch Làm Việc Của Tôi</a>
          </div>
        </div>
      </div>
    </body>
    </html>
  `;
  const text = `Xin chào ${employeeName}, lịch làm việc của bạn (${dateLabel}) vừa được ${changedBy} cập nhật sang ${shiftName}${shiftTime ? ` (${shiftTime})` : ''}. ${note ? `Ghi chú: ${note}` : ''}`;

  return dispatchMail({
    to,
    subject,
    text,
    html,
    fromName: 'Phòng Nhân Sự VisionHR',
    type: 'thong_bao_doi_ca',
    logContent: `Thông báo đổi ca (${shiftName}, ${dateLabel}) cho ${employeeName} (${employeeCode || 'NV'})`,
  });
}

module.exports = {
  sendOnboardingEmail,
  sendPasswordChangedEmail,
  sendForgotPasswordEmail,
  sendOvertimeAssignmentEmail,
  sendShiftChangeEmail,
  sendPayslipEmails,
  buildPayslipContent,
  getTransporter,
  getSmtpStatus,
  verifyAndSaveSmtp,
  getBaseAppUrl,
};
