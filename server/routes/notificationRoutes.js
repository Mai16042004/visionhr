const express = require('express');
const auth = require('../middleware/authMiddleware');
const {
  getUserNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  deleteNotification,
} = require('../services/notificationService');

const router = express.Router();
router.use(auth);

router.get('/', async (req, res) => {
  try {
    const notifications = await getUserNotifications(req.user.id, 40);
    const unreadCount = notifications.filter((n) => !n.read).length;
    res.json({ notifications, unreadCount });
  } catch (err) {
    console.error('[NotificationRoutes] GET / error:', err);
    res.status(500).json({ message: 'Không thể tải thông báo.' });
  }
});

router.patch('/read-all', async (req, res) => {
  try {
    await markAllNotificationsRead(req.user.id);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: 'Không thể cập nhật trạng thái thông báo.' });
  }
});

router.patch('/:id/read', async (req, res) => {
  try {
    const dbId = String(req.params.id).replace(/^db-/, '');
    await markNotificationRead(req.user.id, dbId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: 'Không thể đánh dấu đã đọc.' });
  }
});

router.delete('/:id', async (req, res) => {
  try {
    const dbId = String(req.params.id).replace(/^db-/, '');
    await deleteNotification(req.user.id, dbId);
    res.json({ success: true });
  } catch (err) {
    res.status(500).json({ message: 'Không thể xóa thông báo.' });
  }
});

module.exports = router;

