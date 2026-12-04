const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const { getPayrolls, calculatePayroll, sendPayslips } = require('../controllers/payrollController');

const router = express.Router();

router.use(auth);
router.get('/', role(['admin', 'hr', 'manager']), getPayrolls);
router.post('/calculate', role(['admin', 'hr', 'manager']), calculatePayroll);
router.post('/send-payslips', role(['admin', 'hr', 'manager']), sendPayslips);

module.exports = router;
