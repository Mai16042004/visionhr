const express = require('express');
const { login, getMe, changePassword, forgotPassword } = require('../controllers/authController');
const auth = require('../middleware/authMiddleware');

const router = express.Router();

router.post('/login', login);
router.get('/me', auth, getMe);
router.post('/change-password', auth, changePassword);
router.post('/forgot-password', forgotPassword);

module.exports = router;
