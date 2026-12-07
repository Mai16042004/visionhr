import React, { useEffect, useRef, useState, useCallback } from 'react';
import Webcam from 'react-webcam';
import { useNavigate } from 'react-router-dom';
import {
  Camera,
  Pause,
  Play,
  UserPlus,
  CalendarCheck2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  Sunrise,
  Sunset,
  CameraOff,
  RefreshCw,
  ShieldAlert,
  UserCheck,
  Search,
  UserX,
} from 'lucide-react';
import {
  authorizeKioskDevice,
  checkInWithFace,
  clearStoredKioskKey,
  getKioskEmployees,
  getStoredKioskKey,
  setStoredKioskKey,
} from '../../services/attendanceApi';
import { Employee } from '../../types';
import Button from '../../components/Button/Button';
import { useAuthStore } from '../../store/authStore';
import { getCameraErrorMessage } from '../../utils/cameraUtils';

interface ScanResult {
  attendanceId: number;
  action: 'check_in' | 'check_out';
  employeeId: number;
  employeeCode: string;
  employeeName: string;
  department: string;
  time: string;
  status: 'dung_gio' | 'di_muon' | 'vang_mat';
  statusLabel: string;
  shiftName?: string;
  avatar?: string | null;
  confidence?: number;
  matchMode?: '1:1' | '1:N';
}

export default function AttendanceTerminal() {
  const webcamRef = useRef<Webcam | null>(null);
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const canEnroll = role === 'admin' || role === 'hr';

  const defaultPromptMsg = 'Đứng một mình, nhìn thẳng chính diện vào camera để AI tự động nhận diện (1:N)...';

  const [currentTime, setCurrentTime] = useState(new Date().toLocaleTimeString('vi-VN'));
  const [currentDate] = useState(
    new Date().toLocaleDateString('vi-VN', { weekday: 'long', year: 'numeric', month: 'long', day: 'numeric' })
  );

  const [shiftMode, setShiftMode] = useState<'auto' | 'morning_in' | 'morning_out' | 'afternoon_in' | 'afternoon_out'>('auto');
  const [actionType] = useState<'auto' | 'check_in' | 'check_out'>('auto');
  const [message, setMessage] = useState(defaultPromptMsg);
  const [statusType, setStatusType] = useState<'normal' | 'scanning' | 'success' | 'error'>('normal');
  const [cameraOffline, setCameraOffline] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [autoScanEnabled, setAutoScanEnabled] = useState(true);
  const [lastResult, setLastResult] = useState<ScanResult | null>(null);
  const [frozenImage, setFrozenImage] = useState<string | null>(null);
  const [cooldown, setCooldown] = useState(false);
  const [cameraKey, setCameraKey] = useState(0);

  // Danh sách nhân viên & Chế độ dự phòng 1:1 tùy chọn (mặc định quét 1:N không cần nhập mã)
  const [employeesList, setEmployeesList] = useState<Employee[]>([]);
  const [selectedEmpCode, setSelectedEmpCode] = useState<string>('');
  const [searchEmpText, setSearchEmpText] = useState<string>('');
  const [showManualFallback, setShowManualFallback] = useState<boolean>(false);
  const [kioskStatus, setKioskStatus] = useState<'checking' | 'allowed' | 'locked'>('checking');
  const [kioskKeyInput, setKioskKeyInput] = useState<string>('');
  const [kioskAuthError, setKioskAuthError] = useState<string>('');
  const [activatingKiosk, setActivatingKiosk] = useState<boolean>(false);

  const selectedEmpCodeRef = useRef(selectedEmpCode);
  selectedEmpCodeRef.current = selectedEmpCode;

  // Kiểm tra quyền thiết bị Kiosk (Admin tự cấp quyền hoặc thiết bị đã lưu Kiosk Key)
  const verifyAndLoadKiosk = useCallback(async (overrideKey?: string) => {
    try {
      const data = await getKioskEmployees(overrideKey);
      if (overrideKey) setStoredKioskKey(overrideKey);
      setEmployeesList((data || []) as unknown as Employee[]);
      setKioskStatus('allowed');
      setKioskAuthError('');
      return true;
    } catch (err: any) {
      if (err?.response?.status === 403) {
        clearStoredKioskKey();
      }
      return false;
    }
  }, []);

  useEffect(() => {
    let active = true;
    (async () => {
      const params = new URLSearchParams(window.location.search);
      const urlKey = params.get('kioskKey')?.trim();
      if (urlKey) {
        const ok = await verifyAndLoadKiosk(urlKey);
        if (ok && active) {
          params.delete('kioskKey');
          const cleanUrl = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
          window.history.replaceState({}, '', cleanUrl);
          return;
        }
      }

      const stored = getStoredKioskKey();
      if (stored) {
        const ok = await verifyAndLoadKiosk(stored);
        if (ok && active) return;
      }

      if (role === 'admin') {
        try {
          const authRes = await authorizeKioskDevice();
          if (authRes?.kioskKey) {
            const ok = await verifyAndLoadKiosk(authRes.kioskKey);
            if (ok && active) return;
          }
        } catch {
          // ignore and fall through to locked
        }
      }

      if (active) setKioskStatus('locked');
    })();
    return () => {
      active = false;
    };
  }, [role, verifyAndLoadKiosk]);

  const handleActivateKiosk = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = kioskKeyInput.trim();
    if (!clean) {
      setKioskAuthError('Vui lòng nhập Mã kích hoạt thiết bị chấm công.');
      return;
    }
    setActivatingKiosk(true);
    setKioskAuthError('');
    const ok = await verifyAndLoadKiosk(clean);
    setActivatingKiosk(false);
    if (!ok) {
      setKioskAuthError('Mã kích hoạt thiết bị chấm công không hợp lệ. Vui lòng liên hệ Quản trị viên.');
    }
  };

  const applySelectedEmployeeCode = useCallback(
    (rawVal: string) => {
      const clean = rawVal.trim();
      if (!clean) {
        setSelectedEmpCode('');
        setStatusType('normal');
        setMessage(defaultPromptMsg);
        return;
      }
      const matched = employeesList.find(
        (e) =>
          String(e.code || '').toLowerCase() === clean.toLowerCase() ||
          String(e.id).toLowerCase() === clean.toLowerCase()
      );
      const finalCode = matched ? String(matched.code || matched.id) : clean;
      setSelectedEmpCode(finalCode);
      setStatusType('normal');
      setMessage(
        matched
          ? `Đã chọn ${matched.name} (${matched.code}). Vui lòng nhìn thẳng vào camera để xác minh khuôn mặt 1:1...`
          : `Đã chọn mã "${finalCode}". Vui lòng nhìn thẳng vào camera để xác minh khuôn mặt 1:1...`
      );
    },
    [employeesList, defaultPromptMsg]
  );

  // Hàm khởi động / kết nối lại webcam
  const retryCamera = useCallback(() => {
    setCameraOffline(false);
    setStatusType('normal');
    setMessage('Đang khởi động lại camera...');
    setCameraKey((k) => k + 1);
  }, []);

  // Tự động thử kết nối lại khi người dùng quay lại tab trình duyệt nếu webcam bị ngắt
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible' && cameraOffline) {
        retryCamera();
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange);
  }, [cameraOffline, retryCamera]);

  // Cập nhật đồng hồ thời gian thực
  useEffect(() => {
    const timer = setInterval(() => {
      setCurrentTime(new Date().toLocaleTimeString('vi-VN'));
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // Bắt lỗi phần cứng camera từ react-webcam
  const onUserMediaError = useCallback((error: string | DOMException) => {
    console.error('react-webcam terminal error:', error);
    setCameraOffline(true);
    setMessage(getCameraErrorMessage(error));
    setStatusType('error');
  }, []);

  const resetKioskToIdle = useCallback(() => {
    setCooldown(false);
    setFrozenImage(null);
    setLastResult(null);
    setStatusType('normal');
    setSelectedEmpCode('');
    setSearchEmpText('');
    setShowManualFallback(false);
    setMessage(defaultPromptMsg);
  }, [defaultPromptMsg]);

  // Hàm xử lý gửi ảnh lên backend: mặc định 1:N (không cần nhập mã NV), hoặc 1:1 nếu đã chọn mã
  const processImageForCheckIn = async (imageBase64: string, secondImageBase64?: string | null) => {
    if (scanning || cooldown) return;
    const activeCode = selectedEmpCodeRef.current.trim();

    setScanning(true);
    setStatusType('scanning');
    setMessage(
      activeCode
        ? `Đang kiểm tra Liveness & đối chiếu 1:1 với mã ${activeCode}...`
        : 'Đang kiểm tra 1 người / Liveness & nhận diện tự động 1:N...'
    );

    try {
      const result: ScanResult = await checkInWithFace({
        imageBase64,
        secondImageBase64: secondImageBase64 || undefined,
        actionType,
        shiftMode,
        ...(activeCode ? { employeeCode: activeCode } : {}),
      });
      setLastResult(result);

      if ((result as any).action === 'already_checked_in') {
        setFrozenImage(imageBase64);
        setStatusType('success');
        setMessage(
          (result as any).message ||
          `Nhân viên ${result.employeeName} (${result.employeeCode}) đã điểm danh vào ca rồi!`
        );
        setCooldown(true);
        setTimeout(resetKioskToIdle, 4000);
      } else if ((result as any).action === 'already_completed') {
        setFrozenImage(imageBase64);
        setStatusType('success');
        setMessage((result as any).message || 'Hôm nay bạn đã hoàn thành điểm danh ca làm việc.');
        setCooldown(true);
        setTimeout(resetKioskToIdle, 4000);
      } else if ((result as any).action === 'not_checked_in_yet' || (result as any).action === 'rejected') {
        setStatusType('error');
        setMessage((result as any).message || 'Không thể thực hiện chấm công tại thời điểm này.');
        setCooldown(true);
        setTimeout(() => {
          setCooldown(false);
          setFrozenImage(null);
          setLastResult(null);
          setStatusType('normal');
          setMessage(
            activeCode
              ? `Đã chọn mã ${activeCode}. Vui lòng nhìn thẳng vào camera để quét lại.`
              : defaultPromptMsg
          );
        }, 3500);
      } else {
        setFrozenImage(imageBase64);
        setStatusType('success');
        const modeLabel = activeCode ? 'Xác minh 1:1' : 'Nhận diện 1:N';
        setMessage(
          (result as any).message ||
          `${modeLabel} thành công! ${result.employeeName} (${result.employeeCode}) - ${result.action === 'check_out' ? 'Ghi nhận Giờ Ra' : 'Ghi nhận Giờ Vào'
          } ${result.shiftName ? `[${result.shiftName}]` : ''} lúc ${result.time}`
        );

        setCooldown(true);
        setTimeout(resetKioskToIdle, 3500);
      }
    } catch (err: any) {
      setStatusType('error');
      const errMsg = err?.response?.data?.message || 'Không nhận diện được khuôn mặt khớp đủ độ tin cậy.';
      setMessage(errMsg);
      if (err?.response?.data?.ambiguous) {
        setShowManualFallback(true);
      }
      setCooldown(true);
      setTimeout(() => {
        setCooldown(false);
        setStatusType('normal');
        setMessage(
          activeCode
            ? `Đang chọn mã ${activeCode}. Vui lòng giữ thẳng mặt chính diện camera để thử lại.`
            : defaultPromptMsg
        );
      }, 2800);
    } finally {
      setScanning(false);
    }
  };

  // Chụp 2 khung hình liên tiếp từ react-webcam để xác thực chuyển động sống & đồng thuận 2 khung hình
  const captureFromVideo = async () => {
    if (!webcamRef.current || scanning || cooldown || cameraOffline) return;
    const screenshot1 = webcamRef.current.getScreenshot();
    if (!screenshot1) return;

    await new Promise((r) => setTimeout(r, 180));
    const screenshot2 = webcamRef.current?.getScreenshot() || null;

    processImageForCheckIn(screenshot1, screenshot2);
  };

  // Tự động quét ở chế độ 1:N (hoặc 1:1 nếu đã chọn mã) khi thiết bị đã được cấp quyền Kiosk
  useEffect(() => {
    if (kioskStatus !== 'allowed' || !autoScanEnabled || cooldown || scanning || cameraOffline) return;
    const firstShot = setTimeout(() => {
      if (webcamRef.current) captureFromVideo();
    }, 1500);
    const interval = setInterval(() => {
      if (webcamRef.current) captureFromVideo();
    }, 4000);
    return () => {
      clearTimeout(firstShot);
      clearInterval(interval);
    };
  }, [kioskStatus, autoScanEnabled, cooldown, scanning, cameraOffline, selectedEmpCode]);

  if (kioskStatus === 'checking') {
    return (
      <div style={{ minHeight: '100vh', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, color: '#334155', fontWeight: 600 }}>
          <Loader2 size={20} className="animate-spin" />
          Đang kiểm tra quyền thiết bị chấm công...
        </div>
      </div>
    );
  }

  if (kioskStatus === 'locked') {
    return (
      <div style={{ minHeight: '100vh', background: '#f1f5f9', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: 20 }}>
        <div style={{ maxWidth: 460, width: '100%', background: '#ffffff', borderRadius: 16, padding: 28, boxShadow: '0 10px 30px rgba(15, 23, 42, 0.08)', border: '1px solid #e2e8f0' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 14 }}>
            <div style={{ width: 44, height: 44, borderRadius: 12, background: '#fef2f2', color: '#dc2626', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
              <ShieldAlert size={24} />
            </div>
            <div>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a' }}>Thiết bị chưa được cấp quyền chấm công</h2>
              <p style={{ margin: '2px 0 0 0', fontSize: 13, color: '#64748b' }}>Chặn truy cập từ điện thoại hoặc thiết bị cá nhân</p>
            </div>
          </div>

          <p style={{ fontSize: 14, color: '#475569', lineHeight: 1.6, marginBottom: 18 }}>
            Trang chấm công nhận diện khuôn mặt chỉ hoạt động trên thiết bị đặt tại cổng công ty. Nếu bạn là Quản trị viên đang cài đặt thiết bị tại cổng, vui lòng đăng nhập Admin hoặc nhập Mã kích hoạt bên dưới.
          </p>

          <form onSubmit={handleActivateKiosk} style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <input
              type="password"
              value={kioskKeyInput}
              onChange={(e) => setKioskKeyInput(e.target.value)}
              placeholder="Nhập Mã kích hoạt thiết bị chấm công (chỉ Admin)"
              style={{ width: '100%', padding: '10px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 14, boxSizing: 'border-box' }}
            />
            {kioskAuthError && (
              <div style={{ fontSize: 13, color: '#dc2626', background: '#fef2f2', padding: '8px 10px', borderRadius: 8 }}>
                {kioskAuthError}
              </div>
            )}
            <div style={{ display: 'flex', gap: 10, marginTop: 4 }}>
              <Button type="submit" disabled={activatingKiosk} style={{ flex: 1 }}>
                {activatingKiosk ? 'Đang xác thực...' : 'Kích hoạt thiết bị'}
              </Button>
              <Button type="button" variant="secondary" onClick={() => navigate('/')}>
                Về trang chủ
              </Button>
            </div>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div style={{ minHeight: '100vh', background: '#f1f5f9', padding: '24px 16px' }}>
    <div style={{ maxWidth: 720, margin: '0 auto', display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 16 }}>
      {/* Header Kiosk */}
      <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center', flexWrap: 'wrap', gap: 10 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 800, margin: 0, color: '#0f172a' }}>
            Điểm danh nhận diện khuôn mặt
          </h1>
          <p style={{ margin: '2px 0 0 0', fontSize: 13, color: '#64748b' }}>
            Kiosk chấm công độc lập 1:1 & chống giả mạo hình ảnh/màn hình
          </p>
        </div>
        <div
          style={{
            padding: '6px 12px',
            borderRadius: 999,
            background: '#e0f2fe',
            color: '#0369a1',
            fontSize: 12.5,
            fontWeight: 700,
            border: '1px solid #bae6fd',
          }}
        >
          Trạm chấm công độc lập • 1:1
        </div>
      </div>

      {/* Đồng hồ điện tử Kiosk */}
      <div
        style={{
          width: '100%',
          background: 'linear-gradient(135deg, #184a8c 0%, #0d284f 100%)',
          color: '#ffffff',
          borderRadius: 12,
          padding: '14px 22px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          boxShadow: '0 4px 14px rgba(24, 74, 140, 0.25)',
        }}
      >
        <div>
          <div style={{ fontSize: 12, color: '#93c5fd', textTransform: 'uppercase', letterSpacing: 1, fontWeight: 600 }}>
            Thời gian hệ thống
          </div>
          <div style={{ fontSize: 14, fontWeight: 500, color: '#e2e8f0', marginTop: 2 }}>{currentDate}</div>
        </div>
        <div style={{ fontSize: 32, fontWeight: 800, letterSpacing: 2, fontFamily: 'monospace', color: '#67e8f9' }}>
          {currentTime}
        </div>
      </div>

      {/* Bộ chọn chế độ ca làm việc quét riêng sáng / chiều */}
      <div
        style={{
          width: '100%',
          background: '#ffffff',
          borderRadius: 14,
          padding: '12px 16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 2px 8px rgba(0,0,0,0.04)',
          display: 'flex',
          flexDirection: 'column',
          gap: 10,
        }}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <span style={{ fontSize: 13, fontWeight: 700, color: '#334155' }}>
            🎯 Chế độ quét ca ({shiftMode === 'auto' ? '⚡ Tự động theo giờ thực tế' : shiftMode === 'morning_in' ? '🌅 Ca Sáng - Vào ca' : shiftMode === 'morning_out' ? '☀️ Ca Sáng - Kết thúc ca' : shiftMode === 'afternoon_in' ? '🌇 Ca Chiều - Vào ca' : '🌙 Ca Chiều - Ra về'})
          </span>
          <button
            type="button"
            onClick={() => setShiftMode('auto')}
            style={{
              border: 'none',
              background: shiftMode === 'auto' ? '#184a8c' : '#f1f5f9',
              color: shiftMode === 'auto' ? '#ffffff' : '#475569',
              padding: '4px 12px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'all 0.2s ease',
            }}
          >
            ⚡ Chế độ Tự động
          </button>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
          {/* Ca Sáng */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, color: '#0369a1', fontWeight: 700, fontSize: 13 }}>
              <Sunrise size={16} />
              <span>Ca Sáng (08:00 - 12:00)</span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => setShiftMode('morning_in')}
                style={{
                  flex: 1,
                  padding: '7px 8px',
                  borderRadius: 6,
                  border: shiftMode === 'morning_in' ? '2px solid #0284c7' : '1px solid #cbd5e1',
                  background: shiftMode === 'morning_in' ? '#0284c7' : '#ffffff',
                  color: shiftMode === 'morning_in' ? '#ffffff' : '#1e293b',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                🟢 Vào ca (Sáng / Hành chính)
              </button>
              <button
                type="button"
                onClick={() => setShiftMode('morning_out')}
                style={{
                  flex: 1,
                  padding: '7px 8px',
                  borderRadius: 6,
                  border: shiftMode === 'morning_out' ? '2px solid #ea580c' : '1px solid #cbd5e1',
                  background: shiftMode === 'morning_out' ? '#ea580c' : '#ffffff',
                  color: shiftMode === 'morning_out' ? '#ffffff' : '#1e293b',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                🟠 Ra ca sáng (12:00)
              </button>
            </div>
          </div>

          {/* Ca Chiều */}
          <div
            style={{
              padding: '10px 12px',
              borderRadius: 10,
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, marginBottom: 8, color: '#b45309', fontWeight: 700, fontSize: 13 }}>
              <Sunset size={16} />
              <span>Ca Chiều (13:00 - 17:00)</span>
            </div>
            <div style={{ display: 'flex', gap: 6 }}>
              <button
                type="button"
                onClick={() => setShiftMode('afternoon_in')}
                style={{
                  flex: 1,
                  padding: '7px 8px',
                  borderRadius: 6,
                  border: shiftMode === 'afternoon_in' ? '2px solid #16a34a' : '1px solid #cbd5e1',
                  background: shiftMode === 'afternoon_in' ? '#16a34a' : '#ffffff',
                  color: shiftMode === 'afternoon_in' ? '#ffffff' : '#1e293b',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                🟢 Vào ca chiều (13:00)
              </button>
              <button
                type="button"
                onClick={() => setShiftMode('afternoon_out')}
                style={{
                  flex: 1,
                  padding: '7px 8px',
                  borderRadius: 6,
                  border: shiftMode === 'afternoon_out' ? '2px solid #dc2626' : '1px solid #cbd5e1',
                  background: shiftMode === 'afternoon_out' ? '#dc2626' : '#ffffff',
                  color: shiftMode === 'afternoon_out' ? '#ffffff' : '#1e293b',
                  fontSize: 12,
                  fontWeight: 700,
                  cursor: 'pointer',
                  transition: 'all 0.15s ease',
                }}
              >
                🔴 Tan sở ra về (Chiều / Hành chính)
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* CHẾ ĐỘ NHẬN DIỆN 1:N (MẶC ĐỊNH) & TÙY CHỌN DỰ PHÒNG 1:1 */}
        <div
          style={{
            width: '100%',
            background: '#ffffff',
            borderRadius: 14,
            padding: '14px 18px',
            border: selectedEmpCode ? '2px solid #2563eb' : '1.5px solid #bbf7d0',
            boxShadow: '0 4px 12px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
              <div
                style={{
                  background: selectedEmpCode ? '#eff6ff' : '#f0fdf4',
                  color: selectedEmpCode ? '#2563eb' : '#15803d',
                  padding: '6px 10px',
                  borderRadius: 8,
                  fontSize: 13,
                  fontWeight: 700,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <UserCheck size={16} />
                {selectedEmpCode ? `Chế độ dự phòng 1:1 (Mã ${selectedEmpCode})` : 'Nhận diện tự động 1:N (Không cần nhập mã)'}
              </div>
              <span style={{ fontSize: 12.5, color: '#475569' }}>
                {selectedEmpCode
                  ? 'Chỉ đối chiếu với nhân viên đã chọn'
                  : 'Chỉ đứng 1 người trong khung · Ngưỡng tin cậy >= 55% · Chống trùng Top-2'}
              </span>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              {selectedEmpCode && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchEmpText('');
                    applySelectedEmployeeCode('');
                    setShowManualFallback(false);
                  }}
                  style={{
                    background: '#fee2e2',
                    color: '#dc2626',
                    border: 'none',
                    borderRadius: 6,
                    padding: '5px 10px',
                    fontSize: 12,
                    fontWeight: 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 4,
                  }}
                >
                  <UserX size={14} /> Quay lại tự động 1:N
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowManualFallback((prev) => !prev)}
                style={{
                  background: '#f1f5f9',
                  color: '#334155',
                  border: '1px solid #cbd5e1',
                  borderRadius: 6,
                  padding: '5px 10px',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <Search size={13} />
                {showManualFallback ? 'Ẩn chọn mã (1:1)' : 'Chọn mã dự phòng (1:1)'}
              </button>
            </div>
          </div>

          {(showManualFallback || Boolean(selectedEmpCode)) && (
            <div style={{ display: 'flex', gap: 12, flexWrap: 'wrap', alignItems: 'center', marginTop: 12, paddingTop: 12, borderTop: '1px dashed #e2e8f0' }}>
              <div style={{ flex: '1 1 240px', minWidth: 220, position: 'relative' }}>
                <select
                  value={selectedEmpCode}
                  onChange={(e) => applySelectedEmployeeCode(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '10px 14px',
                    borderRadius: 8,
                    border: selectedEmpCode ? '2px solid #2563eb' : '1px solid #cbd5e1',
                    fontSize: 14,
                    fontWeight: selectedEmpCode ? 600 : 400,
                    color: selectedEmpCode ? '#1e40af' : '#334155',
                    background: selectedEmpCode ? '#f8faff' : '#ffffff',
                    outline: 'none',
                    cursor: 'pointer',
                  }}
                >
                  <option value="">-- Tự động nhận diện 1:N (Không chọn mã) --</option>
                  {employeesList
                    .filter((emp) => emp.hasFace !== false)
                    .map((emp) => (
                      <option key={emp.id} value={emp.code || emp.id}>
                        {emp.code ? `[${emp.code}] ` : ''}{emp.name} {emp.department ? `- ${emp.department}` : ''}
                      </option>
                    ))}
                </select>
              </div>

              <div style={{ flex: '0 0 auto', display: 'flex', gap: 8, alignItems: 'center' }}>
                <span style={{ fontSize: 13, color: '#64748b' }}>hoặc nhập mã:</span>
                <input
                  type="text"
                  placeholder="VD: NV001"
                  value={searchEmpText}
                  onChange={(e) => setSearchEmpText(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && searchEmpText.trim()) {
                      applySelectedEmployeeCode(searchEmpText.trim());
                    }
                  }}
                  style={{
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    fontSize: 13,
                    width: 140,
                    outline: 'none',
                  }}
                />
                <Button
                  variant="secondary"
                  onClick={() => {
                    if (searchEmpText.trim()) {
                      applySelectedEmployeeCode(searchEmpText.trim());
                    }
                  }}
                >
                  Xác nhận mã
                </Button>
              </div>
            </div>
          )}
        </div>

      {/* Màn hình Camera & Scanning Frame */}
      <div
        style={{
          position: 'relative',
          width: '100%',
          height: 420,
          background: '#020617',
          borderRadius: 16,
          overflow: 'hidden',
          boxShadow: '0 8px 24px rgba(0,0,0,0.25)',
          border: `2px solid ${statusType === 'success'
            ? '#22c55e'
            : statusType === 'error'
              ? '#ef4444'
              : statusType === 'scanning'
                ? '#38bdf8'
                : '#184a8c'
            }`,
          transition: 'border-color 0.3s ease',
        }}
      >
        {/* Nếu đã điểm danh thành công, đóng băng hiển thị nguyên ảnh chụp snapshot đó */}
        {frozenImage ? (
          <img
            src={frozenImage}
            alt="Snapshot điểm danh"
            style={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
            }}
          />
        ) : (
          <Webcam
            key={cameraKey}
            ref={webcamRef}
            audio={false}
            screenshotFormat="image/jpeg"
            videoConstraints={{
              width: { ideal: 640 },
              height: { ideal: 480 },
              facingMode: 'user',
            }}
            onUserMedia={() => setCameraOffline(false)}
            onUserMediaError={onUserMediaError}
            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
            mirrored={true}
          />
        )}

        {/* Nút Khôi phục CHỈ hiển thị khi phần cứng Webcam thực sự mất kết nối */}
        {cameraOffline && (
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              textAlign: 'center',
              zIndex: 30,
              background: 'rgba(15, 23, 42, 0.92)',
              backdropFilter: 'blur(10px)',
              padding: '24px 28px',
              borderRadius: 16,
              border: '1.5px solid rgba(239, 68, 68, 0.5)',
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'center',
              gap: 12,
              boxShadow: '0 12px 30px rgba(0, 0, 0, 0.5)',
            }}
          >
            <CameraOff size={36} color="#ef4444" />
            <div style={{ color: '#f8fafc', fontSize: 14, fontWeight: 700 }}>
              Mất kết nối hoặc tạm dừng Webcam
            </div>
            <div style={{ color: '#94a3b8', fontSize: 12, maxWidth: 280, lineHeight: 1.5 }}>
              Trình duyệt đã tạm ngắt camera để tiết kiệm bộ nhớ khi tab chạy ngầm.
            </div>
            <button
              type="button"
              onClick={retryCamera}
              style={{
                marginTop: 4,
                background: '#2563eb',
                color: '#ffffff',
                border: 'none',
                borderRadius: 8,
                padding: '8px 18px',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 2px 8px rgba(37, 99, 235, 0.4)',
              }}
            >
              <RefreshCw size={14} />
              <span>Kết nối lại Camera</span>
            </button>
          </div>
        )}

        {/* Huy hiệu "ĐÃ HOÀN THÀNH ĐIỂM DANH" khi ảnh đang đóng băng */}
        {frozenImage && (
          <div
            style={{
              position: 'absolute',
              top: 16,
              left: 16,
              background: 'rgba(21, 128, 61, 0.92)',
              backdropFilter: 'blur(8px)',
              color: '#ffffff',
              padding: '6px 14px',
              borderRadius: 20,
              fontSize: 13,
              fontWeight: 800,
              display: 'flex',
              alignItems: 'center',
              gap: 6,
              boxShadow: '0 4px 14px rgba(0,0,0,0.3)',
              border: '1.5px solid #86efac',
              zIndex: 10,
              animation: 'fadeIn 0.2s ease',
            }}
          >
            <CheckCircle2 size={16} color="#86efac" />
            <span>✓ ĐÃ HOÀN THÀNH ĐIỂM DANH</span>
          </div>
        )}

        {/* Khung ngắm HUD công nghệ cao (ẩn khi đã đóng băng thành công) */}
        {!frozenImage && (
          <div
            style={{
              position: 'absolute',
              top: '50%',
              left: '50%',
              transform: 'translate(-50%, -50%)',
              width: 260,
              height: 310,
              border: `2px solid ${statusType === 'success' ? '#22c55e' : '#38bdf8'}`,
              borderRadius: 24,
              pointerEvents: 'none',
              boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.4)',
              transition: 'all 0.3s ease',
            }}
          >
            {/* Góc định vị */}
            <div style={{ position: 'absolute', top: -2, left: -2, width: 24, height: 24, borderTop: '4px solid #38bdf8', borderLeft: '4px solid #38bdf8', borderTopLeftRadius: 18 }} />
            <div style={{ position: 'absolute', top: -2, right: -2, width: 24, height: 24, borderTop: '4px solid #38bdf8', borderRight: '4px solid #38bdf8', borderTopRightRadius: 18 }} />
            <div style={{ position: 'absolute', bottom: -2, left: -2, width: 24, height: 24, borderBottom: '4px solid #38bdf8', borderLeft: '4px solid #38bdf8', borderBottomLeftRadius: 18 }} />
            <div style={{ position: 'absolute', bottom: -2, right: -2, width: 24, height: 24, borderBottom: '4px solid #38bdf8', borderRight: '4px solid #38bdf8', borderBottomRightRadius: 18 }} />

            {/* Tia quét laser khi đang xác thực */}
            {statusType === 'scanning' && (
              <div
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  right: 0,
                  height: 3,
                  background: 'linear-gradient(90deg, transparent, #38bdf8, transparent)',
                  boxShadow: '0 0 10px #38bdf8',
                  animation: 'scan 1.5s infinite linear',
                }}
              />
            )}
          </div>
        )}

        {/* Popup Thẻ nhân viên khi nhận diện thành công */}
        {lastResult && (
          <div
            style={{
              position: 'absolute',
              bottom: 16,
              left: 16,
              right: 16,
              background: 'rgba(255, 255, 255, 0.96)',
              backdropFilter: 'blur(8px)',
              borderRadius: 14,
              padding: 16,
              display: 'flex',
              alignItems: 'center',
              gap: 16,
              boxShadow: '0 8px 30px rgba(0,0,0,0.3)',
              border: '2px solid #22c55e',
              animation: 'fadeIn 0.3s ease',
            }}
          >
            {lastResult.avatar ? (
              <img
                src={lastResult.avatar}
                alt={lastResult.employeeName}
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '3px solid #22c55e',
                }}
              />
            ) : (
              <div
                style={{
                  width: 68,
                  height: 68,
                  borderRadius: '50%',
                  background: '#dcfce7',
                  color: '#16a34a',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontSize: 28,
                }}
              >
                <CheckCircle2 size={36} color="#16a34a" />
              </div>
            )}
            <div style={{ flex: 1 }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <span style={{ fontSize: 17, fontWeight: 800, color: '#0f172a' }}>
                  {lastResult.employeeName}
                </span>
                <span
                  style={{
                    padding: '3px 10px',
                    borderRadius: 6,
                    fontSize: 12,
                    fontWeight: 700,
                    background: lastResult.status === 'dung_gio' ? '#dcfce7' : '#fef3c7',
                    color: lastResult.status === 'dung_gio' ? '#15803d' : '#b45309',
                  }}
                >
                  {lastResult.statusLabel}
                </span>
              </div>
              <div style={{ fontSize: 13, color: '#475569', marginTop: 2 }}>
                Mã NV: <strong>{lastResult.employeeCode}</strong> · {lastResult.department}
                {typeof lastResult.confidence === 'number' && lastResult.confidence > 0 && (
                  <> · Độ khớp {lastResult.matchMode || '1:N'}: <strong>{(lastResult.confidence * 100).toFixed(1)}%</strong></>
                )}
              </div>
              <div style={{ fontSize: 12, color: '#16a34a', fontWeight: 600, marginTop: 4 }}>
                ✓ {lastResult.action === 'check_out' ? 'Ghi nhận GIỜ RA' : 'Ghi nhận GIỜ VÀO'} {lastResult.shiftName ? `(${lastResult.shiftName})` : ''}:{' '}
                {lastResult.time}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Thông báo trạng thái dưới camera */}
      <div
        style={{
          width: '100%',
          textAlign: 'center',
          background:
            statusType === 'success'
              ? '#f0fdf4'
              : statusType === 'error'
                ? '#fef2f2'
                : statusType === 'scanning'
                  ? '#f0f9ff'
                  : '#ffffff',
          border: `1px solid ${statusType === 'success'
            ? '#bbf7d0'
            : statusType === 'error'
              ? '#fecaca'
              : statusType === 'scanning'
                ? '#bae6fd'
                : '#e2e8f0'
            }`,
          borderRadius: 10,
          padding: 14,
          boxShadow: '0 1px 3px rgba(0, 0, 0, 0.04)',
          fontWeight: 600,
          fontSize: 14,
          color:
            statusType === 'success'
              ? '#15803d'
              : statusType === 'error'
                ? '#dc2626'
                : statusType === 'scanning'
                  ? '#0284c7'
                  : '#1e293b',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: 8,
        }}
      >
        {statusType === 'scanning' && <Loader2 size={18} className="spin-animation" />}
        {statusType === 'success' && <CheckCircle2 size={18} />}
        {statusType === 'error' && <AlertCircle size={18} />}
        <span>{message}</span>
        {statusType === 'error' && (
          <button
            type="button"
            onClick={retryCamera}
            style={{
              marginLeft: 8,
              background: '#ef4444',
              color: '#ffffff',
              border: 'none',
              borderRadius: 6,
              padding: '4px 10px',
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 4,
            }}
          >
            <RefreshCw size={12} />
            <span>Thử lại</span>
          </button>
        )}
      </div>

      {/* Các nút bấm điều khiển */}
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', justifyContent: 'center' }}>
        <Button onClick={captureFromVideo} disabled={scanning || cooldown}>
          <Camera size={16} style={{ marginRight: 6 }} />
          {scanning ? 'Đang quét...' : 'Quét chấm công ngay'}
        </Button>

        <Button
          variant="secondary"
          onClick={() => setAutoScanEnabled(!autoScanEnabled)}
        >
          {autoScanEnabled ? (
            <>
              <Pause size={15} style={{ marginRight: 6 }} /> Tạm dừng tự động
            </>
          ) : (
            <>
              <Play size={15} style={{ marginRight: 6 }} /> Bật tự động quét (4s)
            </>
          )}
        </Button>
      </div>

      <style>{`
        @keyframes scan {
          0% { top: 0%; }
          50% { top: 100%; }
          100% { top: 0%; }
        }
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .spin-animation {
          animation: spin 1s linear infinite;
        }
        @keyframes spin {
          from { transform: rotate(0deg); }
          to { transform: rotate(360deg); }
        }
      `}</style>
    </div>
    </div>
  );
}
