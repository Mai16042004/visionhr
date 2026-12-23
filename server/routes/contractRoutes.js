const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const {
  getContracts,
  getContractStats,
  getContractById,
  getNextContractCode,
  createContract,
  updateContract,
  renewContract,
  terminateContract,
  syncContractSchedule,
  requestContractRenewal,
} = require('../controllers/contractController');

const router = express.Router();
router.use(auth);

// Middleware kiểm tra quyền HR hoặc Admin (bao gồm cả Quản lý thuộc phòng Nhân sự)
const requireHROrAdmin = (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Chưa đăng nhập.' });
  const isHR =
    req.user.role === 'admin' ||
    req.user.role === 'hr' ||
    (req.user.role === 'manager' &&
      req.user.departmentName &&
      req.user.departmentName.toLowerCase().includes('nhân sự'));
  if (isHR) return next();
  return res.status(403).json({ message: 'Chỉ phòng Hành chính - Nhân sự (HR) và Admin mới có quyền thao tác hợp đồng.' });
};

// Lấy danh sách và thống kê (mọi role đăng nhập đều có thể truy cập, controller tự lọc phân quyền)
router.get('/', getContracts);
router.get('/stats', getContractStats);
router.get('/next-code', requireHROrAdmin, getNextContractCode);
router.get('/:id', getContractById);

// Nhân viên gửi đề xuất gia hạn hợp đồng sắp hết hạn tới HR / Quản lý
router.post('/:id/request-renewal', requestContractRenewal);

// Các hành động thay đổi chỉ dành cho HR và Admin
router.post('/', requireHROrAdmin, createContract);
router.put('/:id', requireHROrAdmin, updateContract);
router.post('/:id/renew', requireHROrAdmin, renewContract);
router.patch('/:id/terminate', requireHROrAdmin, terminateContract);
router.post('/:id/sync-schedule', requireHROrAdmin, syncContractSchedule);

module.exports = router;
