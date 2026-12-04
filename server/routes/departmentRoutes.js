const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const departmentController = require('../controllers/departmentController');

const router = express.Router();
router.use(auth);

// GET all departments with statistics
router.get('/', departmentController.getDepartments);

// GET single department by ID
router.get('/:id', departmentController.getDepartmentById);

// GET employees of a department
router.get('/:id/employees', departmentController.getDepartmentEmployees);

// Middleware kiểm tra quyền HR hoặc Admin (bao gồm cả Quản lý phòng Nhân sự)
const requireHROrAdmin = (req, res, next) => {
  if (!req.user) return res.status(401).json({ message: 'Chưa đăng nhập.' });
  const isHR =
    req.user.role === 'admin' ||
    req.user.role === 'hr' ||
    (req.user.role === 'manager' &&
      req.user.departmentName &&
      req.user.departmentName.toLowerCase().includes('nhân sự'));
  if (isHR) return next();
  return res.status(403).json({ message: 'Chỉ phòng Hành chính - Nhân sự (HR) và Admin mới có quyền thao tác phòng ban.' });
};

// CREATE department (Admin & HR)
router.post('/', requireHROrAdmin, departmentController.createDepartment);

// UPDATE department (Admin & HR)
router.put('/:id', requireHROrAdmin, departmentController.updateDepartment);

// DELETE department (Admin only)
router.delete('/:id', role(['admin']), departmentController.deleteDepartment);

module.exports = router;
