const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const {
  getOvertimeRequests,
  createOvertimeRequest,
  notifyOvertimeByEmail,
  deleteOvertimeRequest,
  respondOvertimeRequest,
} = require('../controllers/overtimeController');

const router = express.Router();
router.use(auth);

// Nhân viên được phép xem danh sách Lịch phân công tăng ca của chính mình trên cổng Web
router.get('/', role(['admin', 'hr', 'manager', 'employee']), getOvertimeRequests);

// Nhân viên xác nhận tham gia hoặc báo bận (từ chối có lý do) theo Điều 107 BLLĐ 2019
router.patch('/:id/respond', role(['employee']), respondOvertimeRequest);

// Quản lý bộ phận / HR / Admin ban hành lịch phân công tăng ca & gửi Email thông báo
router.post('/', role(['admin', 'hr', 'manager']), createOvertimeRequest);
router.post('/:id/notify', role(['admin', 'hr', 'manager']), notifyOvertimeByEmail);
router.delete('/:id', role(['admin', 'hr', 'manager']), deleteOvertimeRequest);

module.exports = router;
