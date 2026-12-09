const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const { detectFace, matchFace } = require('./faceRecognitionService');
const { checkLiveness } = require('./livenessService');
const { formatVNTimeDisplay } = require('../utils/vnTime');

// Ngưỡng 1:N tối ưu cho ArcFace buffalo_sc (bao gồm ảnh thẻ / ảnh tải lên đối chiếu webcam ban đêm), bảo vệ bằng margin >= 0.08 + 2 khung hình + Liveness PAD
const ONE_TO_MANY_THRESHOLD = 0.36;
const ONE_TO_MANY_MARGIN = 0.08;
const ONE_TO_ONE_THRESHOLD = 0.35;

// Trích xuất chuỗi ảnh base64 từ dữ liệu khuôn mặt đã lưu của nhân viên
function extractEmployeeFaceImage(faceData) {
  if (!faceData) return null;
  if (typeof faceData === 'object') return faceData.image || null;
  if (typeof faceData === 'string') {
    try {
      return JSON.parse(faceData).image || null;
    } catch {
      return null;
    }
  }
  return null;
}

// Xử lý trọn luồng chấm công khuôn mặt (Kiosk 1:N hoặc xác minh 1:1):
// Bước 1: Kiểm tra thực thể sống (Liveness PAD) + phát hiện khuôn mặt trên tối đa 2 khung hình
// Bước 2: Đối chiếu vector ArcFace và kiểm tra ngưỡng tin cậy
// Bước 3: Ghi nhận vào bảng chấm công theo ca làm việc & lưu ảnh snapshot
async function processFaceCheckIn(imageBase64, actionType = 'auto', shiftMode = 'auto', secondImageBase64 = null, targetEmployeeCodeOrId = null) {
  const hasExplicitCode = Boolean(targetEmployeeCodeOrId && String(targetEmployeeCodeOrId).trim());
  let targetEmp = null;
  let candidates = [];

  if (hasExplicitCode) {
    targetEmp = await Employee.findCandidateByCodeOrId(targetEmployeeCodeOrId);
    if (!targetEmp) {
      throw new Error(`Không tìm thấy nhân viên có mã "${targetEmployeeCodeOrId}" trong hệ thống!`);
    }
    if (!targetEmp.face_data) {
      throw new Error(`Nhân viên ${targetEmp.name} (${targetEmp.code}) chưa đăng ký mẫu khuôn mặt! Vui lòng đến phòng HR để đăng ký khuôn mặt.`);
    }
    candidates = [targetEmp];
  } else {
    candidates = await Employee.findWithRegisteredFace();
    if (!candidates || candidates.length === 0) {
      throw new Error('Chưa có nhân viên nào đăng ký mẫu khuôn mặt trong hệ thống. Vui lòng đăng ký khuôn mặt trước khi chấm công!');
    }
  }

  // Thực thi song song: Liveness (chặn 0 hoặc >=2 người, mờ, ảnh tĩnh, PAD) + Detect khung 1 (+ khung 2 ở chế độ 1:N)
  const [liveness, detection, detection2] = await Promise.all([
    checkLiveness(imageBase64, secondImageBase64),
    detectFace(imageBase64),
    !hasExplicitCode && secondImageBase64 ? detectFace(secondImageBase64) : Promise.resolve(null),
  ]);

  if (!liveness.isLive) {
    throw new Error(liveness.message || 'Cảnh báo: Phát hiện hình ảnh hoặc màn hình thiết bị! Yêu cầu quét trực tiếp khuôn mặt người thật.');
  }

  if (!detection.faceDetected) {
    throw new Error(detection.message || 'Không phát hiện khuôn mặt hợp lệ trong khung hình. Vui lòng hướng thẳng mặt vào camera.');
  }

  if (detection2 && !detection2.faceDetected) {
    throw new Error(detection2.message || 'Không phát hiện khuôn mặt ổn định ở khung hình thứ 2. Vui lòng đứng 1 người và giữ thẳng mặt!');
  }

  let matchedEmp = null;
  let matchConfidence = 0;

  if (hasExplicitCode) {
    const match = await matchFace(detection.croppedFace || imageBase64, candidates, detection.embedding, {
      mode: '1:1',
      threshold: ONE_TO_ONE_THRESHOLD,
      margin: 0,
    });
    if (!match.employeeId || match.confidence < ONE_TO_ONE_THRESHOLD || Number(match.employeeId) !== Number(targetEmp.id)) {
      throw new Error(
        match.message ||
          `Xác minh 1:1 không khớp: Khuôn mặt trước camera không trùng với mẫu đã đăng ký của nhân viên ${targetEmp.name} (${targetEmp.code || targetEmp.ma_so})!`
      );
    }
    matchedEmp = targetEmp;
    matchConfidence = Number(match.confidence || 0);
  } else {
    const match = await matchFace(detection.croppedFace || imageBase64, candidates, detection.embedding, {
      mode: '1:N',
      secondCroppedFace: detection2?.croppedFace || secondImageBase64 || null,
      secondEmbedding: detection2?.embedding || null,
      threshold: ONE_TO_MANY_THRESHOLD,
      margin: ONE_TO_MANY_MARGIN,
    });

    if (!match.employeeId || Number(match.confidence || 0) < ONE_TO_MANY_THRESHOLD) {
      const err = new Error(
        match.message ||
          'Không nhận diện được khuôn mặt khớp đủ độ tin cậy trong hệ thống. Vui lòng đứng một mình, nhìn thẳng chính diện, đủ sáng và thử quét lại!'
      );
      err.ambiguous = Boolean(match.ambiguous);
      throw err;
    }

    matchedEmp = candidates.find((c) => Number(c.id || c.ma_nhan_vien) === Number(match.employeeId)) || null;
    if (!matchedEmp) {
      throw new Error('Không tìm thấy thông tin nhân viên khớp với kết quả nhận diện.');
    }
    matchConfidence = Number(match.confidence || 0);
  }

  // Ghi nhận vào CSDL với logic ca sáng / ca chiều riêng biệt và lưu ảnh chấm công
  const result = await Attendance.recordCheckIn({
    employeeId: matchedEmp.id,
    employeeName: matchedEmp.name,
    method: 'nhan_dien_khuon_mat',
    actionType,
    shiftMode,
    imageBase64,
  });

  const faceImg = extractEmployeeFaceImage(matchedEmp.face_data);

  return {
    attendanceId: result.id,
    action: result.action,
    message: result.message,
    shiftName: result.shiftName,
    checkIn: result.checkIn,
    checkOut: result.checkOut,
    employeeId: matchedEmp.id,
    employeeCode: matchedEmp.code,
    employeeName: matchedEmp.name,
    department: matchedEmp.department || 'Chưa phân phòng ban',
    time: formatVNTimeDisplay(),
    status: result.status,
    statusLabel:
      result.status === 'dung_gio'
        ? 'Đúng giờ'
        : result.status === 'di_muon'
          ? 'Đi muộn'
          : result.action === 'not_checked_in_yet'
            ? 'Chưa vào ca'
            : 'Ngoài giờ / Chưa mở ca',
    avatar: result.snapshotImage || faceImg,
    snapshotImage: result.snapshotImage || faceImg,
    confidence: matchConfidence,
    matchMode: hasExplicitCode ? '1:1' : '1:N',
  };
}

module.exports = {
  processFaceCheckIn,
  ONE_TO_MANY_THRESHOLD,
  ONE_TO_MANY_MARGIN,
  ONE_TO_ONE_THRESHOLD,
};
