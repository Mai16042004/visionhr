const { askAgent } = require('../services/aiService');

async function askAI(req, res) {
  try {
    const question = req.body?.question ?? req.body?.prompt ?? '';
    if (!String(question).trim()) {
      return res.status(400).json({ message: 'Vui lòng nhập nội dung câu hỏi cho Trợ lý AI.' });
    }
    const result = await askAgent({ question: String(question).trim(), user: req.user });
    res.json(result);
  } catch (err) {
    res.status(500).json({ message: 'AI HR Agent hiện chưa thể trả lời.', error: err.message });
  }
}

module.exports = { askAI };
