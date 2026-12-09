const http = require('http');
const https = require('https');
const axios = require('axios');
const crypto = require('crypto');
require('dotenv').config();

const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:8001').trim().replace(/\/+$/, '');
const aiClient = axios.create({
  baseURL: AI_SERVICE_URL,
  timeout: 15000,
  httpAgent: new http.Agent({ keepAlive: true }),
  httpsAgent: new https.Agent({ keepAlive: true }),
});

// Tính mã băm SHA256 của chuỗi ảnh base64 để kiểm tra trùng lặp nhanh
function getImageHash(base64Str) {
  if (!base64Str) return '';
  const cleanStr = base64Str.includes(',') ? base64Str.split(',')[1] : base64Str;
  return crypto.createHash('sha256').update(cleanStr.trim()).digest('hex');
}

// Trích xuất chuỗi base64 ảnh từ face_data của nhân viên
function extractImageStr(rawFace) {
  if (!rawFace) return null;
  if (typeof rawFace === 'object') return rawFace.image || null;
  if (typeof rawFace === 'string') {
    try {
      const parsed = JSON.parse(rawFace);
      return parsed.image || rawFace;
    } catch {
      return rawFace;
    }
  }
  return null;
}

// Phát hiện khuôn mặt từ ảnh base64 qua AI service (có fallback kiểm tra độ dài ảnh khi AI offline)
async function detectFace(imageBase64) {
  try {
    const { data } = await aiClient.post('/detect-face', { imageBase64 });
    return data;
  } catch (err) {
    // Dự phòng khi AI service chưa sẵn sàng: kiểm tra chuỗi ảnh cơ bản
    const isValid = typeof imageBase64 === 'string' && imageBase64.length > 500;
    return {
      faceDetected: isValid,
      croppedFace: imageBase64,
      confidence: isValid ? 0.85 : 0.0,
      fallback: true,
    };
  }
}

// Kiểm tra trùng lặp khuôn mặt: Đảm bảo 1 khuôn mặt chỉ gán cho DUY NHẤT 1 nhân viên
async function checkDuplicateFace(imageBase64, candidates = [], targetEmployeeId = null) {
  if (!candidates || candidates.length === 0) {
    return { isDuplicate: false };
  }

  const probeHash = getImageHash(imageBase64);

  // 1. Kiểm tra nhanh bằng mã hash ảnh (chính xác tuyệt đối 100% đối với ảnh giống hệt)
  for (const cand of candidates) {
    const candId = cand.id || cand.ma_nhan_vien;
    if (targetEmployeeId && String(candId) === String(targetEmployeeId)) {
      continue; // Bỏ qua nếu chính là nhân viên đang cập nhật lại ảnh
    }

    const candImg = extractImageStr(cand.face_data || cand.du_lieu_khuon_mat);
    if (!candImg) continue;

    const candHash = getImageHash(candImg);
    if (candHash && candHash === probeHash) {
      return {
        isDuplicate: true,
        duplicateWith: {
          id: candId,
          code: cand.code || cand.ma_so,
          name: cand.name || cand.ho_ten,
          similarity: 1.0,
          reason: 'Trùng khớp tệp ảnh 100%',
        },
      };
    }

    // Kiểm tra thêm originalHash / cropHash đã lưu trong face_data
    let savedData = cand.face_data || cand.du_lieu_khuon_mat;
    if (typeof savedData === 'string') {
      try { savedData = JSON.parse(savedData); } catch { savedData = null; }
    }
    if (savedData && typeof savedData === 'object') {
      if (
        (savedData.originalHash && (savedData.originalHash === probeHash)) ||
        (savedData.cropHash && (savedData.cropHash === probeHash))
      ) {
        return {
          isDuplicate: true,
          duplicateWith: {
            id: candId,
            code: cand.code || cand.ma_so,
            name: cand.name || cand.ho_ten,
            similarity: 1.0,
            reason: 'Trùng hash ảnh đã đăng ký',
          },
        };
      }
    }
  }

  // 2. Gửi sang AI Service phân tích vector đặc trưng & độ tương đồng khuôn mặt
  try {
    const { data } = await aiClient.post('/check-duplicate-face', {
      imageBase64,
      candidates,
      targetEmployeeId: targetEmployeeId ? Number(targetEmployeeId) : null,
    });

    if (data && data.isDuplicate) {
      return {
        isDuplicate: true,
        duplicateWith: {
          id: data.matchedEmployeeId,
          code: data.matchedEmployeeCode,
          name: data.matchedEmployeeName,
          similarity: data.similarity,
          reason: 'Độ tương đồng khuôn mặt cao',
        },
      };
    }
  } catch (err) {
    // Nếu AI service lỗi hoặc timeout, chỉ phụ thuộc vào hash check ở bước 1
    console.warn('[FaceService] AI duplicate check fallback:', err.message);
  }

  return { isDuplicate: false };
}

// Chuẩn hóa danh sách ứng viên gọn nhẹ cho đối chiếu 1:N (loại bỏ ảnh base64 nặng nếu đã có embedding)
function buildLightweightCandidates(candidates = []) {
  return candidates.map((c) => {
    const raw = c.face_data || c.du_lieu_khuon_mat;
    let parsed = null;
    if (typeof raw === 'object' && raw !== null) {
      parsed = raw;
    } else if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch {
        parsed = null;
      }
    }

    if (parsed && (Array.isArray(parsed.embedding) || Array.isArray(parsed.embeddings))) {
      return {
        id: c.id || c.ma_nhan_vien,
        code: c.code || c.ma_so,
        name: c.name || c.ho_ten,
        face_data: {
          embedding: parsed.embedding || null,
          ...(Array.isArray(parsed.embeddings) ? { embeddings: parsed.embeddings } : {}),
        },
      };
    }

    return { ...c, face_data: raw };
  });
}

// So khớp khuôn mặt khi chấm công (Kiosk 1:N hoặc Xác minh 1:1)
async function matchFace(croppedFace, candidates = [], embedding = null, options = {}) {
  if (!candidates || candidates.length === 0) {
    return { employeeId: null, employeeName: null, confidence: 0.0 };
  }

  const {
    mode = candidates.length > 1 ? '1:N' : '1:1',
    secondCroppedFace = null,
    secondEmbedding = null,
    threshold = null,
    margin = null,
  } = options || {};

  // Với 1:N, chỉ truyền vector embedding để giảm payload hàng trăm lần qua Tunnel
  const normalizedCandidates =
    mode === '1:N'
      ? buildLightweightCandidates(candidates)
      : candidates.map((c) => ({ ...c, face_data: c.face_data || c.du_lieu_khuon_mat }));

  try {
    const { data } = await aiClient.post('/match-face', {
      croppedFace,
      candidates: normalizedCandidates,
      embedding,
      secondCroppedFace,
      secondEmbedding,
      mode,
      threshold,
      margin,
    });
    if (data) {
      return data;
    }
  } catch (err) {
    console.warn('[FaceService] AI match-face fallback:', err.message);
  }

  // Dự phòng: chỉ so khớp nếu trùng hash ảnh trực tiếp
  const probeHash = getImageHash(croppedFace);
  for (const cand of candidates) {
    const candImg = extractImageStr(cand.face_data || cand.du_lieu_khuon_mat);
    if (candImg && getImageHash(candImg) === probeHash) {
      return {
        employeeId: cand.id || cand.ma_nhan_vien,
        employeeName: cand.name || cand.ho_ten,
        confidence: 1.0,
      };
    }
  }

  // KHÔNG bao giờ tự động gán candidate[0]
  return { employeeId: null, employeeName: null, confidence: 0.0 };
}

module.exports = {
  detectFace,
  checkDuplicateFace,
  matchFace,
  buildLightweightCandidates,
};
