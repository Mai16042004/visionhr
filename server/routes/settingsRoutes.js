const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const { getSmtpStatus, verifyAndSaveSmtp, sendOnboardingEmail, getBaseAppUrl } = require('../services/emailService');
const { getAiServiceUrl, setAiServiceUrl } = require('../services/aiEndpointStore');

const router = express.Router();

// Endpoint bảo mật bằng khóa để script BAT_AI_VA_TUNNEL.bat tự động đồng bộ link Cloudflare Tunnel lên Render mà không cần rebuild
router.post('/ai-tunnel', (req, res) => {
  const expectedSecret = (process.env.AI_TUNNEL_SECRET || process.env.JWT_SECRET || '').trim();
  const providedSecret = String(req.headers['x-tunnel-secret'] || req.body?.secret || '').trim();
  if (!expectedSecret || providedSecret !== expectedSecret) {
    return res.status(401).json({ message: 'Khóa xác thực Tunnel không hợp lệ.' });
  }
  const { url } = req.body || {};
  if (!url) {
    return res.status(400).json({ message: 'Thiếu đường dẫn AI Tunnel URL.' });
  }
  try {
    const saved = setAiServiceUrl(url);
    console.log(`[AI Tunnel] Đã tự động cập nhật AI_SERVICE_URL động -> ${saved}`);
    res.json({ success: true, aiServiceUrl: saved });
  } catch (err) {
    res.status(400).json({ message: err.message });
  }
});

router.use(auth);

router.get('/ai-tunnel', role(['admin', 'hr']), (req, res) => {
  res.json({ aiServiceUrl: getAiServiceUrl() });
});

// Lấy trạng thái cấu hình SMTP
router.get('/smtp', role(['admin', 'hr']), async (req, res) => {
  try {
    const status = await getSmtpStatus();
    res.json(status);
  } catch (err) {
    res.status(500).json({ message: 'Lỗi khi kiểm tra SMTP: ' + err.message });
  }
});

// Lưu và kiểm tra cấu hình SMTP mới
router.post('/smtp', role(['admin', 'hr']), async (req, res) => {
  try {
    const { host, port, user, pass, from } = req.body;
    const result = await verifyAndSaveSmtp({ host, port, user, pass, from });
    res.json(result);
  } catch (err) {
    console.error('[SettingsRoutes] SMTP verification failed:', err);
    res.status(400).json({
      message: 'Xác thực SMTP thất bại: ' + (err.message || 'Kiểm tra lại tài khoản hoặc App Password.'),
    });
  }
});

// Gửi email thử nghiệm
router.post('/test-email', role(['admin', 'hr']), async (req, res) => {
  try {
    const { to } = req.body;
    if (!to) {
      return res.status(400).json({ message: 'Vui lòng cung cấp email người nhận.' });
    }
    const appBaseUrl = getBaseAppUrl(req.headers.origin);
    const result = await sendOnboardingEmail({
      to,
      employeeName: 'Nhân viên Thử nghiệm',
      employeeCode: 'TEST001',
      position: 'Kỹ sư Thử nghiệm Email',
      department: 'Phòng Kỹ thuật & CNTT',
      tempPassword: 'Test@' + Math.floor(1000 + Math.random() * 9000),
      loginUrl: `${appBaseUrl}/login`,
      reqOrigin: req.headers.origin,
    });
    res.json(result);
  } catch (err) {
    console.error('[SettingsRoutes] Test email failed:', err);
    res.status(400).json({ success: false, message: 'Không thể gửi email thử nghiệm: ' + err.message });
  }
});

module.exports = router;
