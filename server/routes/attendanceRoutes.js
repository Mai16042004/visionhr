const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const {
  getKioskEmployees,
  getAttendanceRecords,
  getAttendanceById,
  faceCheckIn,
  createManualAttendance,
  submitAttendanceCorrectionRequest,
  seedDemoAttendanceData,
} = require('../controllers/attendanceController');

const router = express.Router();

const KIOSK_DEVICE_KEY = process.env.KIOSK_DEVICE_KEY || 'VISIONHR-GATE-KIOSK-2026';

function requireKioskKey(req, res, next) {
  const providedKey = req.headers['x-kiosk-key'];
  if (!providedKey || String(providedKey).trim() !== KIOSK_DEVICE_KEY) {
    return res.status(403).json({
      message: 'Thiết bị chưa được cấp quyền Chấm công nhận diện khuôn mặt tại cổng công ty.',
    });
  }
  return next();
}

// Admin cấp quyền cho trình duyệt/máy đặt tại cổng công ty
router.get('/kiosk-authorize', auth, role(['admin']), (req, res) => {
  res.json({ kioskKey: KIOSK_DEVICE_KEY });
});

// Kiosk terminal hoạt động độc lập tại cổng công ty (bắt buộc có Kiosk Key hợp lệ)
router.get('/kiosk-employees', requireKioskKey, getKioskEmployees);
router.post('/face-checkin', requireKioskKey, faceCheckIn);

router.use(auth);
router.post('/correction-request', submitAttendanceCorrectionRequest);
router.post('/manual', role(['admin', 'hr', 'manager']), createManualAttendance);
router.post('/seed-demo', role(['admin']), seedDemoAttendanceData);
router.get('/', getAttendanceRecords);
router.get('/:id', getAttendanceById);

module.exports = router;
