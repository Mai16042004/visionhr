const { aiClient } = require('./aiEndpointStore');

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
