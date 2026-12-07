const express = require('express');
const auth = require('../middleware/authMiddleware');
const role = require('../middleware/roleMiddleware');
const { logAudit } = require('../utils/auditLogger');
const { getLaborPolicy, saveLaborPolicy } = require('../services/laborPolicyService');

const router = express.Router();
router.use(auth);

// Mọi vai trò (admin, hr, manager, employee) đều được xem Quy chế & Ngày nghỉ Lễ (minh bạch)
router.get('/', async (req, res) => {
  try {
    const policy = await getLaborPolicy();
    res.json(policy);
  } catch (err) {
    res.status(500).json({ message: 'Không thể tải quy chế lao động', error: err.message });
  }
});

// Chỉ Admin & HR được cập nhật tham số chính sách
router.put('/', role(['admin', 'hr']), async (req, res) => {
  try {
    const current = await getLaborPolicy();
    const body = req.body || {};
    const next = {
      ...current,
      ...body,
      holidays: Array.isArray(body.holidays) ? body.holidays : current.holidays,
    };
    const saved = await saveLaborPolicy(next);
    await logAudit(req.user?.id || null, 'Cập nhật Quy chế lao động & tham số chính sách (BLLĐ 2019 / Luật BHXH 2024)', 'Quy chế & Ngày nghỉ Lễ');
    res.json({ message: 'Đã lưu quy chế lao động', policy: saved });
  } catch (err) {
    res.status(500).json({ message: 'Không thể lưu quy chế lao động', error: err.message });
  }
});

// Thêm / cập nhật một ngày nghỉ Lễ (Điều 112 BLLĐ 2019)
router.post('/holidays', role(['admin', 'hr']), async (req, res) => {
  try {
    const date = String(req.body?.date || '').slice(0, 10);
    const name = String(req.body?.name || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !name) {
      return res.status(400).json({ message: 'Vui lòng nhập ngày (YYYY-MM-DD) và tên ngày lễ hợp lệ' });
    }
    const current = await getLaborPolicy();
    const holidays = (current.holidays || []).filter((h) => h.date !== date);
    holidays.push({ date, name, paid: req.body?.paid !== false });
    const saved = await saveLaborPolicy({ ...current, holidays });
    await logAudit(req.user?.id || null, `Thêm/cập nhật ngày nghỉ Lễ ${date} - ${name}`, 'Quy chế & Ngày nghỉ Lễ');
    res.status(201).json({ message: 'Đã lưu ngày nghỉ Lễ', policy: saved });
  } catch (err) {
    res.status(500).json({ message: 'Không thể lưu ngày nghỉ Lễ', error: err.message });
  }
});

router.delete('/holidays/:date', role(['admin', 'hr']), async (req, res) => {
  try {
    const date = String(req.params.date || '').slice(0, 10);
    const current = await getLaborPolicy();
    const holidays = (current.holidays || []).filter((h) => h.date !== date);
    if (holidays.length === (current.holidays || []).length) {
      return res.status(404).json({ message: 'Không tìm thấy ngày nghỉ Lễ cần xóa' });
    }
    const saved = await saveLaborPolicy({ ...current, holidays });
    await logAudit(req.user?.id || null, `Xóa ngày nghỉ Lễ ${date}`, 'Quy chế & Ngày nghỉ Lễ');
    res.json({ message: 'Đã xóa ngày nghỉ Lễ', policy: saved });
  } catch (err) {
    res.status(500).json({ message: 'Không thể xóa ngày nghỉ Lễ', error: err.message });
  }
});

module.exports = router;

