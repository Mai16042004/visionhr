const http = require('http');
const https = require('https');
const axios = require('axios');
require('dotenv').config();

const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001').trim().replace(/\/+$/, '');
const aiClient = axios.create({
  baseURL: AI_SERVICE_URL,
  timeout: 15000,
  httpAgent: new http.Agent({ keepAlive: true }),
  httpsAgent: new https.Agent({ keepAlive: true }),
});

// Kiểm tra thực thể sống (Liveness & Anti-Spoofing MiniFASNetV2 + chuyển động 2 khung hình)
// nhằm chặn ảnh in hoặc màn hình điện thoại trước khi chấp nhận chấm công
async function checkLiveness(imageBase64, secondImageBase64 = null) {
  try {
    const { data } = await aiClient.post('/liveness-check', { imageBase64, secondImageBase64 });
    return data;
  } catch (err) {
    console.warn('[LivenessService] AI Service error/timeout:', err?.response?.data || err.message);
    if (err?.response?.data?.message) {
      return { isLive: false, score: 0.0, message: err.response.data.message };
    }
    return {
      isLive: false,
      score: 0.0,
      message: 'Không thể kết nối dịch vụ AI xác thực người thật. Vui lòng thử lại sau vài giây!',
    };
  }
}

module.exports = { checkLiveness };
