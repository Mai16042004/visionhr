const Employee = require('../models/Employee');
const Attendance = require('../models/Attendance');
const { detectFace, matchFace } = require('./faceRecognitionService');
const { checkLiveness } = require('./livenessService');
const pool = require('../config/db');

// Luồng chấm công xác minh 1:1 an toàn & siêu tốc: Truy vấn đúng 1 ứng viên -> Song song Liveness + DetectFace -> So khớp 1:1 ArcFace -> Ghi nhận
async function processFaceCheckIn(imageBase64, actionType = 'auto', shiftMode = 'auto', secondImageBase64 = null, targetEmployeeCodeOrId = null) {
  // 1. Bắt buộc phải có Mã nhân viên / ID để xác minh 1:1
  if (!targetEmployeeCodeOrId || !String(targetEmployeeCodeOrId).trim()) {
    throw new Error('Vui lòng chọn hoặc nhập Mã nhân viên trước khi quét khuôn mặt (Chế độ xác minh 1:1)!');
  }

  // Truy vấn trực tiếp đúng 1 nhân viên theo Mã NV hoặc ID (không tải dư toàn bộ kho ảnh khuôn mặt)
  const targetEmp = await Employee.findCandidateByCodeOrId(targetEmployeeCodeOrId);
  if (!targetEmp) {
    throw new Error(`Không tìm thấy nhân viên có mã "${targetEmployeeCodeOrId}" trong hệ thống!`);
  }
  if (!targetEmp.face_data) {
    throw new Error(`Nhân viên ${targetEmp.name} (${targetEmp.code}) chưa đăng ký mẫu khuôn mặt! Vui lòng đến phòng HR để đăng ký khuôn mặt.`);
  }

  // Thu hẹp danh sách ứng viên về ĐÚNG 1 nhân viên duy nhất (Xác minh 1:1 tuyệt đối)
  const candidates = [targetEmp];

  // 2 & 3. Thực thi song song Kiểm tra Liveness và Phát hiện khuôn mặt để giảm gần 50% độ trễ
  const [liveness, detection] = await Promise.all([
    checkLiveness(imageBase64, secondImageBase64),
    detectFace(imageBase64),
  ]);

  if (!liveness.isLive) {
    throw new Error(liveness.message || 'Cảnh báo: Phát hiện hình ảnh hoặc màn hình thiết bị! Yêu cầu quét trực tiếp khuôn mặt người thật.');
  }

  if (!detection.faceDetected) {
    throw new Error('Không phát hiện khuôn mặt trong khung hình. Vui lòng hướng thẳng mặt vào camera.');
  }

  // 4. So khớp 1:1 khuôn mặt vừa chụp với duy nhất mẫu của nhân viên đã chọn
  const match = await matchFace(detection.croppedFace || imageBase64, candidates, detection.embedding);
  if (!match.employeeId || match.confidence < 0.40 || Number(match.employeeId) !== Number(targetEmp.id)) {
    throw new Error(`Xác minh 1:1 không khớp: Khuôn mặt trước camera không trùng với mẫu đã đăng ký của nhân viên ${targetEmp.name} (${targetEmp.code || targetEmp.ma_so})!`);
  }

  const matchedEmp = targetEmp;

  // 5. Ghi nhận vào CSDL với logic ca sáng / ca chiều riêng biệt và lưu ảnh chấm công
  const result = await Attendance.recordCheckIn({
    employeeId: matchedEmp.id,
    employeeName: matchedEmp.name,
    method: 'nhan_dien_khuon_mat',
    actionType,
    shiftMode,
    imageBase64,
  });

  let faceImg = null;
  if (matchedEmp.face_data) {
    if (typeof matchedEmp.face_data === 'object') {
      faceImg = matchedEmp.face_data.image;
    } else if (typeof matchedEmp.face_data === 'string') {
      try {
        faceImg = JSON.parse(matchedEmp.face_data).image;
      } catch {}
    }
  }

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
    time: new Date().toLocaleTimeString('vi-VN'),
    status: result.status,
    statusLabel: result.status === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn',
    avatar: result.snapshotImage || faceImg,
    snapshotImage: result.snapshotImage || faceImg,
  };
}

module.exports = { processFaceCheckIn };

