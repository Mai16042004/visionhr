const http = require('http');
const https = require('https');
const axios = require('axios');
require('dotenv').config();

let dynamicAiServiceUrl = null;

function normalizeUrl(raw) {
  return String(raw || '').trim().replace(/\/+$/, '');
}

function getAiServiceUrl() {
  return normalizeUrl(dynamicAiServiceUrl || process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001');
}

function setAiServiceUrl(newUrl) {
  const cleaned = normalizeUrl(newUrl);
  let parsed;
  try {
    parsed = new URL(cleaned);
  } catch {
    throw new Error('URL AI Service không hợp lệ.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error('URL AI Service phải bắt đầu bằng http:// hoặc https://.');
  }
  dynamicAiServiceUrl = cleaned;
  aiClient.defaults.baseURL = cleaned;
  return cleaned;
}

const aiClient = axios.create({
  baseURL: getAiServiceUrl(),
  timeout: 15000,
  httpAgent: new http.Agent({ keepAlive: true }),
  httpsAgent: new https.Agent({ keepAlive: true }),
});

// Luôn lấy URL AI Service mới nhất (ưu tiên link Tunnel tự đồng bộ) trước mỗi request
aiClient.interceptors.request.use((config) => {
  config.baseURL = getAiServiceUrl();
  return config;
});

module.exports = {
  aiClient,
  getAiServiceUrl,
  setAiServiceUrl,
};

