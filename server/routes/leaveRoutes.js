const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const {
  getLeaveRequests,
  getMyLeaveQuota,
  createLeaveRequest,
  approveLeaveRequest,
  rejectLeaveRequest,
  cancelLeaveRequest,
  revokeLeaveRequest,
} = require('../controllers/leaveController');

const router = express.Router();
router.use(auth);

router.get('/', getLeaveRequests);
router.get('/quota', getMyLeaveQuota);
router.post('/', createLeaveRequest);
router.patch('/:id/approve', role(['admin', 'hr', 'manager']), approveLeaveRequest);
router.patch('/:id/reject', role(['admin', 'hr', 'manager']), rejectLeaveRequest);
router.patch('/:id/revoke', role(['admin', 'hr', 'manager']), revokeLeaveRequest);
router.delete('/:id', cancelLeaveRequest);

module.exports = router;
