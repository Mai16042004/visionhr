import { useEffect, useState, useMemo } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Clock,
  UserCheck,
  Calendar,
  Users,
  Search,
  CheckCircle2,
  Camera,
  Sparkles,
  Sunrise,
  Sunset,
  Image as ImageIcon,
  Eye,
  Building2,
  CalendarDays,
  Filter,
  PlusCircle,
  Bell,
} from 'lucide-react';
import { getAttendanceRecords, submitAttendanceCorrectionRequest } from '../../services/attendanceApi';
import { getAuditLogs } from '../../services/authApi';
import Table, { Column } from '../../components/Table/Table';
import Button from '../../components/Button/Button';
import Modal from '../../components/Modal/Modal';
import { useAuthStore } from '../../store/authStore';
import { resolveAssetUrl } from '../../utils/axiosClient';
import { AttendanceRecord, AttendanceStatus, AttendanceMethod } from '../../types';
import { formatDisplayDate, getDayOfWeek, calculateWorkDuration } from '../../utils/formatters';
import { AttendanceBadge, MethodBadge, EmployeeAvatar } from './AttendanceBadges';
import AttendancePhotoModal, { PhotoModalData } from './AttendancePhotoModal';
import AttendanceDetailModal from './AttendanceDetailModal';
import ManualAttendanceModal, { ManualAttendancePrefill } from './ManualAttendanceModal';
import { canAccessKiosk } from '../../config/featureFlags';

export default function AttendanceList() {
  const [records, setRecords] = useState<AttendanceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [manualModalOpen, setManualModalOpen] = useState(false);
  const [manualPrefill, setManualPrefill] = useState<ManualAttendancePrefill | null>(null);
  const [correctionModalOpen, setCorrectionModalOpen] = useState(false);
  const [correctionSaving, setCorrectionSaving] = useState(false);
  const [correctionAlerts, setCorrectionAlerts] = useState<{ id?: number; action: string; timestamp?: string }[]>([]);
  const [correctionForm, setCorrectionForm] = useState<{
    date: string;
    missingType: 'check_in' | 'check_out' | 'both';
    actualCheckIn: string;
    actualCheckOut: string;
    reason: string;
  }>({
    date: '',
    missingType: 'check_out',
    actualCheckIn: '',
    actualCheckOut: '',
    reason: '',
  });
  const [selectedMonth, setSelectedMonth] = useState<string>('all');
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [selectedStatus, setSelectedStatus] = useState<string>('all');
  const [selectedEmployee, setSelectedEmployee] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState('');

  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get('tab');
  const [viewMode, setViewMode] = useState<'detail' | 'summary' | 'gallery' | 'corrections'>(() => {
    if (tabParam === 'summary') return 'summary';
    if (tabParam === 'gallery' || tabParam === 'photos') return 'gallery';
    if (tabParam === 'corrections') return 'corrections';
    return 'detail';
  });

  useEffect(() => {
    if (tabParam === 'detail') setViewMode('detail');
    else if (tabParam === 'summary') setViewMode('summary');
    else if (tabParam === 'gallery' || tabParam === 'photos') setViewMode('gallery');
    else if (tabParam === 'corrections') setViewMode('corrections');
  }, [tabParam]);

  const handleSwitchTab = (mode: 'detail' | 'summary' | 'gallery' | 'corrections') => {
    setViewMode(mode);
    setSearchParams({ tab: mode });
  };

  // Modal hiển thị chi tiết ngay trên cùng trang
  const [detailModalOpen, setDetailModalOpen] = useState(false);
  const [selectedRecord, setSelectedRecord] = useState<AttendanceRecord | null>(null);

  // Modal hiển thị khung ảnh chấm công khi click vào ca
  const [photoModalOpen, setPhotoModalOpen] = useState(false);
  const [activePhotoType, setActivePhotoType] = useState<'in' | 'out'>('in');
  const [photoModalData, setPhotoModalData] = useState<{
    name: string;
    code?: string;
    department?: string;
    date: string;
    time?: string;
    shiftName: string;
    imageUrl: string;
    inImage?: string | null;
    outImage?: string | null;
    avatar?: string | null;
    hasRealSnapshot?: boolean;
    status: AttendanceStatus;
    checkIn?: string | null;
    checkOut?: string | null;
  } | null>(null);

  const user = useAuthStore((s) => s.user);
  const isEmployeeRole = user?.role === 'employee';
  const isManagerRole = user?.role === 'manager';
  const navigate = useNavigate();

  const loadAttendance = () => {
    setLoading(true);
    getAttendanceRecords()
      .then((data) => {
        // Nếu là role employee, bảo đảm chỉ lọc đúng dữ liệu của mình
        if (isEmployeeRole && user?.employeeId) {
          const myRecords = data.filter((r) => Number(r.employeeId) === Number(user.employeeId));
          setRecords(myRecords);
        } else {
          setRecords(data);
        }
      })
      .catch(() => setRecords([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    loadAttendance();
    if (!isEmployeeRole && !isManagerRole) {
      getAuditLogs()
        .then((logs: any[]) => {
          const items = (Array.isArray(logs) ? logs : []).filter((l) => l?.module === 'Chấm công bù');
          setCorrectionAlerts(items.slice(0, 15));
        })
        .catch(() => setCorrectionAlerts([]));
    }
  }, [isEmployeeRole, isManagerRole, user?.employeeId]);

  // Danh sách các tháng có dữ liệu
  const availableMonths = useMemo(() => {
    const months = new Set<string>();
    records.forEach((r) => {
      if (r.date) {
        const clean = r.date.includes('T') ? r.date.split('T')[0] : r.date;
        const m = clean.slice(0, 7);
        months.add(m);
      }
    });
    return Array.from(months).sort().reverse();
  }, [records]);

  // Danh sách bộ phận / phòng ban duy nhất
  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    records.forEach((r) => {
      if (r.department) set.add(r.department);
    });
    return Array.from(set);
  }, [records]);

  // Danh sách nhân viên duy nhất (cho Admin / HR / Manager)
  const uniqueEmployees = useMemo(() => {
    const map = new Map<number | string, string>();
    records.forEach((r) => {
      if (selectedDept !== 'all' && r.department !== selectedDept) return;
      if (r.employeeId && r.employeeName) {
        map.set(r.employeeId, r.employeeName);
      }
    });
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [records, selectedDept]);

  // Bộ lọc dữ liệu
  const filteredRecords = useMemo(() => {
    return records.filter((r) => {
      const cleanDate = r.date ? (r.date.includes('T') ? r.date.split('T')[0] : r.date) : '';
      if (selectedMonth !== 'all' && !cleanDate.startsWith(selectedMonth)) {
        return false;
      }
      if (!isEmployeeRole && selectedDept !== 'all' && r.department !== selectedDept) {
        return false;
      }
      if (selectedStatus !== 'all' && r.status !== selectedStatus) {
        return false;
      }
      if (!isEmployeeRole && selectedEmployee !== 'all' && String(r.employeeId) !== selectedEmployee) {
        return false;
      }
      if (searchTerm.trim()) {
        const term = searchTerm.toLowerCase();
        const nameMatch = r.employeeName?.toLowerCase().includes(term);
        const codeMatch = (r as any).employeeCode?.toLowerCase().includes(term);
        const deptMatch = r.department?.toLowerCase().includes(term);
        const dateMatch = cleanDate.includes(term) || formatDisplayDate(cleanDate).includes(term);
        if (!nameMatch && !codeMatch && !deptMatch && !dateMatch) return false;
      }
      return true;
    });
  }, [records, selectedMonth, selectedDept, selectedStatus, selectedEmployee, searchTerm, isEmployeeRole]);

  // Thống kê ngày đi làm (Tính theo số ngày chấm công thực tế, không tính lặp trong ngày)
  const stats = useMemo(() => {
    const empDayMap = new Map<string, AttendanceStatus>();

    filteredRecords.forEach((r) => {
      const empId = r.employeeId || r.employeeName || 'all';
      const key = `${empId}_${r.date}`;
      // Nếu chưa có hoặc bản ghi có trạng thái đi muộn, lưu giữ chính xác
      if (!empDayMap.has(key) || r.status === 'di_muon') {
        empDayMap.set(key, r.status);
      }
    });

    let workingDaysCount = 0;
    let onTimeCount = 0;
    let lateCount = 0;
    let absentCount = 0;

    empDayMap.forEach((status) => {
      if (status === 'dung_gio') {
        workingDaysCount++;
        onTimeCount++;
      } else if (status === 'di_muon') {
        workingDaysCount++;
        lateCount++;
      } else if (status === 'vang_mat') {
        absentCount++;
      }
    });

    const punctualityRate =
      workingDaysCount > 0 ? Math.round((onTimeCount / workingDaysCount) * 100) : 100;

    return {
      workingDaysCount,
      onTimeCount,
      lateCount,
      absentCount,
      punctualityRate,
    };
  }, [filteredRecords]);

  // Bảng tổng hợp công theo nhân viên (Tính theo từng ngày công, 1 ngày = 1 công)
  const employeeSummaryList = useMemo(() => {
    const empMap = new Map<
      number | string,
      {
        id: number | string;
        name: string;
        code?: string;
        department?: string;
        avatar?: string | null;
        dates: Set<string>;
        workingDays: number;
        onTime: number;
        late: number;
        absent: number;
      }
    >();

    filteredRecords.forEach((r) => {
      const empId = r.employeeId || r.employeeName || 'unknown';
      if (!empMap.has(empId)) {
        empMap.set(empId, {
          id: empId,
          name: r.employeeName || 'Nhân viên',
          code: (r as any).employeeCode,
          department: (r as any).department,
          avatar: r.avatar,
          dates: new Set<string>(),
          workingDays: 0,
          onTime: 0,
          late: 0,
          absent: 0,
        });
      }
      const data = empMap.get(empId)!;
      if (!data.avatar && r.avatar) {
        data.avatar = r.avatar;
      }

      // Mỗi ngày chỉ tính 1 ngày công
      if (!data.dates.has(r.date)) {
        data.dates.add(r.date);
        if (r.status === 'dung_gio') {
          data.workingDays++;
          data.onTime++;
        } else if (r.status === 'di_muon') {
          data.workingDays++;
          data.late++;
        } else if (r.status === 'vang_mat') {
          data.absent++;
        }
      }
    });

    return Array.from(empMap.values());
  }, [filteredRecords]);

  // Mở popup chi tiết trên cùng trang
  const handleOpenDetail = (record: AttendanceRecord) => {
    setSelectedRecord(record);
    setDetailModalOpen(true);
  };

  // Mở khung ảnh chấm công khi bấm vào ca
  const handleOpenPhoto = (record: AttendanceRecord, fallbackShift?: string) => {
    const isFullDay =
      (record.checkIn && parseInt(record.checkIn.slice(0, 2)) < 12) &&
      (!record.checkOut || parseInt(record.checkOut.slice(0, 2)) >= 14);

    const cleanShift =
      record.shiftName ||
      fallbackShift ||
      (isFullDay
        ? 'Ca Hành chính (08:00 - 17:00)'
        : record.checkIn && parseInt(record.checkIn.slice(0, 2)) < 12
        ? 'Ca Sáng (08:00 - 12:00)'
        : record.checkIn && parseInt(record.checkIn.slice(0, 2)) >= 18
        ? 'Ca Tối / Trực đêm (18:00 - 22:00)'
        : 'Ca Chiều (13:00 - 17:00)');

    const validOutImage = record.checkOut ? record.outImage : null;
    const initialType = record.inImage ? 'in' : validOutImage ? 'out' : 'in';
    setActivePhotoType(initialType);

    const photoUrl =
      (initialType === 'in' ? record.inImage : validOutImage) ||
      record.snapshotImage ||
      record.inImage ||
      validOutImage ||
      record.avatar ||
      '';

    setPhotoModalData({
      name: record.employeeName || 'Nhân viên',
      code: (record as any).employeeCode,
      department: (record as any).department,
      date: record.date,
      time: (initialType === 'in' ? record.checkIn : record.checkOut) || record.checkIn || record.checkOut || '--:--',
      shiftName: cleanShift,
      imageUrl: photoUrl,
      inImage: record.inImage,
      outImage: validOutImage,
      avatar: record.avatar,
      hasRealSnapshot: record.hasRealSnapshot,
      status: record.status,
      checkIn: record.checkIn,
      checkOut: record.checkOut,
    });
    setPhotoModalOpen(true);
  };

  // CỘT BẢNG CHI TIẾT (KÈM CỘT STT ĐÁNH THỨ TỰ TĂNG DẦN)
  const detailColumns: Column<AttendanceRecord>[] = [
    {
      key: 'stt',
      label: 'STT',
      render: (_, index) => (
        <span style={{ fontWeight: 600, color: '#64748b', fontSize: 12 }}>
          {index !== undefined ? index + 1 : '--'}
        </span>
      ),
    },
    {
      key: 'employeeName',
      label: 'Nhân viên',
      render: (r) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <EmployeeAvatar name={r.employeeName || 'Nhân viên'} avatarUrl={r.avatar} size={34} />
          <div>
            <div style={{ fontWeight: 600, color: '#0f172a' }}>{r.employeeName || 'Nhân viên'}</div>
            <div style={{ fontSize: 11, color: '#64748b' }}>
              {(r as any).employeeCode && (
                <span style={{ color: '#2563eb', fontWeight: 600, marginRight: 5 }}>
                  [{(r as any).employeeCode}]
                </span>
              )}
              {r.department || 'Chưa phân phòng'}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      label: 'Ngày làm việc',
      render: (r) => {
        const formatted = formatDisplayDate(r.date);
        const dayOfWeek = getDayOfWeek(r.date);
        return (
          <div>
            <span style={{ fontWeight: 600, color: '#1e293b' }}>{formatted}</span>
            {dayOfWeek && <div style={{ fontSize: 11, color: '#64748b' }}>{dayOfWeek}</div>}
          </div>
        );
      },
    },
    {
      key: 'shift',
      label: 'Ca làm việc (Bấm xem ảnh)',
      render: (r) => {
        const isFullDay =
          (r.checkIn && parseInt(String(r.checkIn).slice(0, 2)) < 12) &&
          (!r.checkOut || parseInt(String(r.checkOut).slice(0, 2)) >= 14);
        const shiftTitle =
          r.shiftName ||
          (isFullDay
            ? 'Ca Hành chính (08:00 - 17:00)'
            : r.checkIn && parseInt(String(r.checkIn).slice(0, 2)) < 12
            ? 'Ca Sáng (08:00 - 12:00)'
            : 'Ca Chiều (13:00 - 17:00)');

        const isAdministrative = shiftTitle.toLowerCase().includes('hành chính');
        const isMorning = !isAdministrative && shiftTitle.toLowerCase().includes('sáng');

        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenPhoto(r, shiftTitle);
            }}
            title="Bấm vào ca để hiển thị khung ảnh chấm công lần này"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              padding: '4px 10px',
              borderRadius: 20,
              border: isAdministrative ? '1px solid #bfdbfe' : isMorning ? '1px solid #bae6fd' : '1px solid #fed7aa',
              background: isAdministrative ? '#eff6ff' : isMorning ? '#f0f9ff' : '#fff7ed',
              color: isAdministrative ? '#1d4ed8' : isMorning ? '#0369a1' : '#c2410c',
              fontSize: 12,
              fontWeight: 700,
              cursor: 'pointer',
              transition: 'all 0.15s ease',
            }}
          >
            {isAdministrative ? <Clock size={13} color="#2563eb" /> : isMorning ? <Sunrise size={13} color="#0284c7" /> : <Sunset size={13} color="#ea580c" />}
            <span>{shiftTitle}</span>
            <Camera size={12} style={{ opacity: 0.8 }} />
          </button>
        );
      },
    },
    {
      key: 'checkIn',
      label: 'Giờ vào',
      render: (r) => (
        <span style={{ color: r.checkIn ? '#16a34a' : '#94a3b8', fontWeight: 600, fontSize: 13 }}>
          {r.checkIn ? r.checkIn.slice(0, 5) : '--:--'}
        </span>
      ),
    },
    {
      key: 'checkOut',
      label: 'Giờ ra',
      render: (r) => (
        <span style={{ color: r.checkOut ? '#2563eb' : '#94a3b8', fontWeight: 600, fontSize: 13 }}>
          {r.checkOut ? r.checkOut.slice(0, 5) : '--:--'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Trạng thái',
      render: (r) => <AttendanceBadge status={r.status} />,
    },
    {
      key: 'method',
      label: 'Phương thức',
      render: (r) => <MethodBadge method={r.method} />,
    },
    {
      key: 'actions',
      label: 'Thao tác',
      render: (r) => {
        const missingIn = !r.checkIn;
        const missingOut = !r.checkOut;
        const isMissingTime = missingIn || missingOut;
        const recordDateStr = r.date ? (r.date.includes('T') ? r.date.split('T')[0] : r.date.slice(0, 10)) : '';
        const nowVN = new Date(new Date().toLocaleString('en-US', { timeZone: 'Asia/Ho_Chi_Minh' }));
        const todayVNStr = `${nowVN.getFullYear()}-${String(nowVN.getMonth() + 1).padStart(2, '0')}-${String(nowVN.getDate()).padStart(2, '0')}`;
        const currentMinVN = nowVN.getHours() * 60 + nowVN.getMinutes();
        const shiftNameLower = String((r as any).shiftName || '').toLowerCase();
        const shiftEndMin = shiftNameLower.includes('sáng') ? 12 * 60 : 17 * 60;
        const checkoutDeadlineMin = shiftEndMin + 180; // quá hạn quét ra (20:00 với ca hành chính/chiều)
        const isPastCorrectionDeadline =
          recordDateStr < todayVNStr || (recordDateStr === todayVNStr && currentMinVN > checkoutDeadlineMin);
        return (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button
            variant="secondary"
            onClick={(e) => {
              e.stopPropagation();
              handleOpenPhoto(r);
            }}
            title="Xem ảnh chấm công"
          >
            <Camera size={13} style={{ marginRight: 4 }} />
            Ảnh
          </Button>
          {isEmployeeRole && isMissingTime && isPastCorrectionDeadline && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setCorrectionForm({
                  date: recordDateStr,
                  missingType: missingIn && missingOut ? 'both' : missingIn ? 'check_in' : 'check_out',
                  actualCheckIn: r.checkIn ? r.checkIn.slice(0, 5) : '08:00',
                  actualCheckOut: r.checkOut ? r.checkOut.slice(0, 5) : '17:00',
                  reason: '',
                });
                setCorrectionModalOpen(true);
              }}
              style={{
                padding: '5px 9px',
                borderRadius: 6,
                border: '1px solid #fdba74',
                background: '#fff7ed',
                color: '#c2410c',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
              title="Gửi yêu cầu giải trình chấm công bù tới Quản lý & HR"
            >
              Yêu cầu bù công
            </button>
          )}
        </div>
        );
      },
    },
  ];

  // CỘT BẢNG TỔNG HỢP (KÈM CỘT STT)
  const summaryColumns: Column<any>[] = [
    {
      key: 'stt',
      label: 'STT',
      render: (_, index) => (
        <span style={{ fontWeight: 600, color: '#64748b', fontSize: 12 }}>
          {index !== undefined ? index + 1 : '--'}
        </span>
      ),
    },
    {
      key: 'name',
      label: 'Nhân viên',
      render: (row) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <EmployeeAvatar name={row.name || 'Nhân viên'} avatarUrl={row.avatar} size={34} />
          <div>
            <div style={{ fontWeight: 600, color: '#0f172a' }}>{row.name}</div>
            <div style={{ fontSize: 11, color: '#64748b' }}>
              {row.code && <span style={{ color: '#2563eb', fontWeight: 600, marginRight: 5 }}>[{row.code}]</span>}
              {row.department || 'Chưa phân phòng'}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'workingDays',
      label: 'Số ngày đi làm',
      render: (row) => (
        <span
          style={{
            fontWeight: 700,
            color: '#166534',
            background: '#f0fdf4',
            border: '1px solid #bbf7d0',
            padding: '3px 10px',
            borderRadius: 6,
            fontSize: 13,
          }}
        >
          {row.workingDays} ngày công
        </span>
      ),
    },
    {
      key: 'onTime',
      label: 'Đúng giờ',
      render: (row) => <span style={{ color: '#16a34a', fontWeight: 600 }}>{row.onTime} ngày</span>,
    },
    {
      key: 'late',
      label: 'Đi muộn',
      render: (row) => (
        <span style={{ color: row.late > 0 ? '#d97706' : '#94a3b8', fontWeight: 600 }}>
          {row.late} ngày
        </span>
      ),
    },
    {
      key: 'absent',
      label: 'Vắng mặt',
      render: (row) => (
        <span style={{ color: row.absent > 0 ? '#dc2626' : '#94a3b8', fontWeight: 600 }}>
          {row.absent} ngày
        </span>
      ),
    },
    {
      key: 'rate',
      label: 'Tỷ lệ đúng giờ',
      render: (row) => {
        const rate =
          row.workingDays > 0 ? Math.round((row.onTime / row.workingDays) * 100) : 100;
        return (
          <span
            style={{
              fontWeight: 700,
              color: rate >= 80 ? '#16a34a' : '#d97706',
            }}
          >
            {rate}%
          </span>
        );
      },
    },
  ];

  const pageTitle = isEmployeeRole
    ? 'Bảng chấm công cá nhân'
    : isManagerRole
    ? `Quản lý chấm công Bộ phận${user?.departmentName ? `: ${user.departmentName}` : ''}`
    : 'Quản lý chấm công hệ thống';

  const pageSubtitle = isEmployeeRole
    ? `Theo dõi ngày công, giờ vào/ra và tỷ lệ chuyên cần của bạn (${user?.name})`
    : isManagerRole
    ? `Quản lý nhật ký chấm công, tổng hợp ngày công và hình ảnh nhận diện khuôn mặt AI của nhân sự thuộc ${user?.departmentName || 'bộ phận bạn phụ trách'}`
    : 'Quản lý toàn diện nhật ký chấm công AI, bảng tổng hợp ngày công, ảnh nhận diện khuôn mặt và ca làm việc theo từng bộ phận';

  return (
    <div>
      {/* Page Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          marginBottom: 16,
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div>
          <h1 style={{ fontSize: 23, fontWeight: 700, margin: '0 0 4px 0', color: '#0f172a' }}>
            {pageTitle}
          </h1>
          <p style={{ color: '#64748b', margin: 0, fontSize: 14 }}>{pageSubtitle}</p>
        </div>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          {!isEmployeeRole && (
            <>
              <Button
                variant="secondary"
                onClick={() => setManualModalOpen(true)}
                style={{
                  background: '#f0fdf4',
                  borderColor: '#86efac',
                  color: '#166534',
                  fontWeight: 600,
                }}
              >
                <PlusCircle size={14} style={{ marginRight: 5 }} />
                + Chấm công bù / Điều chỉnh
              </Button>
              <Button variant="secondary" onClick={() => navigate('/shifts')}>
                <Clock size={14} style={{ marginRight: 5 }} />
                Quản lý ca làm việc
              </Button>
              <Button variant="secondary" onClick={() => navigate('/shift-scheduling')}>
                <CalendarDays size={14} style={{ marginRight: 5 }} />
                Quản lý phân lịch ca
              </Button>
            </>
          )}
          {canAccessKiosk(user?.role) && (
            <Button onClick={() => navigate('/attendance/terminal')}>
              <Camera size={15} style={{ marginRight: 6 }} />
              Mở Kiosk Chấm công AI
            </Button>
          )}
        </div>
      </div>

      {/* KPI STATS CARDS: THỐNG KÊ SỐ LƯỢNG NGÀY ĐI LÀM */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(200px, 1fr))',
          gap: 14,
          marginBottom: 18,
        }}
      >
        {/* Card 1: Tổng ngày đi làm */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '14px 16px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748b' }}>
              Tổng ngày đi làm
            </span>
            <div style={{ padding: 6, background: '#f0fdf4', borderRadius: 8, color: '#16a34a' }}>
              <UserCheck size={16} />
            </div>
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#166534' }}>
            {stats.workingDaysCount}{' '}
            <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày công</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#16a34a', marginTop: 4, fontWeight: 600 }}>
            ✓ Có mặt tại công ty
          </div>
        </div>

        {/* Card 2: Đúng giờ */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '14px 16px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748b' }}>
              Đi làm đúng giờ
            </span>
            <div style={{ padding: 6, background: '#eff6ff', borderRadius: 8, color: '#2563eb' }}>
              <CheckCircle2 size={16} />
            </div>
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#1e40af' }}>
            {stats.onTimeCount}{' '}
            <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            Chuẩn khung giờ làm việc
          </div>
        </div>

        {/* Card 3: Đi muộn */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '14px 16px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748b' }}>
              Số ngày đi muộn
            </span>
            <div style={{ padding: 6, background: '#fef3c7', borderRadius: 8, color: '#d97706' }}>
              <Clock size={16} />
            </div>
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#d97706' }}>
            {stats.lateCount}{' '}
            <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            Quá 15 phút so với ca
          </div>
        </div>

        {/* Card 4: Tỷ lệ đúng giờ */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
            padding: '14px 16px',
            boxShadow: '0 1px 2px rgba(0,0,0,0.03)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 6 }}>
            <span style={{ fontSize: 12.5, fontWeight: 600, color: '#64748b' }}>
              Tỷ lệ chuyên cần
            </span>
            <div style={{ padding: 6, background: '#f5f3ff', borderRadius: 8, color: '#7c3aed' }}>
              <Sparkles size={16} />
            </div>
          </div>
          <div style={{ fontSize: 24, fontWeight: 700, color: '#7c3aed' }}>
            {stats.punctualityRate}%
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            Đúng giờ / Tổng ngày đi làm
          </div>
        </div>
      </div>

      {/* FILTER BAR & VIEW TOGGLE */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '12px 16px',
          marginBottom: 16,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', flex: 1 }}>
          {/* Lọc theo tháng */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={15} color="#64748b" />
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              style={selectStyle}
            >
              <option value="all">Tất cả các tháng</option>
              {availableMonths.map((m) => (
                <option key={m} value={m}>
                  Tháng {m.slice(5, 7)}/{m.slice(0, 4)}
                </option>
              ))}
            </select>
          </div>

          {/* Lọc theo bộ phận (cho Admin / HR) */}
          {!isEmployeeRole && !isManagerRole && uniqueDepartments.length > 0 && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Building2 size={15} color="#64748b" />
              <select
                value={selectedDept}
                onChange={(e) => {
                  setSelectedDept(e.target.value);
                  setSelectedEmployee('all');
                }}
                style={selectStyle}
              >
                <option value="all">Tất cả bộ phận</option>
                {uniqueDepartments.map((deptName) => (
                  <option key={deptName} value={deptName}>
                    Bộ phận: {deptName}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Lọc theo nhân viên (chỉ hiển thị nếu role là Admin/HR/Manager) */}
          {!isEmployeeRole && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Users size={15} color="#64748b" />
              <select
                value={selectedEmployee}
                onChange={(e) => setSelectedEmployee(e.target.value)}
                style={selectStyle}
              >
                <option value="all">Tất cả nhân viên</option>
                {uniqueEmployees.map((emp) => (
                  <option key={emp.id} value={String(emp.id)}>
                    {emp.name}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Lọc theo trạng thái */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Filter size={15} color="#64748b" />
            <select
              value={selectedStatus}
              onChange={(e) => setSelectedStatus(e.target.value)}
              style={selectStyle}
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="dung_gio">✓ Đúng giờ</option>
              <option value="di_muon">⚠ Đi muộn</option>
              <option value="vang_mat">✗ Vắng mặt</option>
            </select>
          </div>

          {/* Tìm kiếm */}
          <div style={{ position: 'relative', width: 220 }}>
            <Search
              size={14}
              style={{
                position: 'absolute',
                left: 10,
                top: '50%',
                transform: 'translateY(-50%)',
                color: '#94a3b8',
              }}
            />
            <input
              type="text"
              placeholder="Tìm theo tên, mã NV, ngày..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                ...selectStyle,
                paddingLeft: 30,
                width: '100%',
              }}
            />
          </div>
        </div>

        {/* View Mode Toggle + Nút Yêu cầu bù công cho Nhân viên */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
        {isEmployeeRole && (
          <Button
            onClick={() => {
              setCorrectionForm({
                date: '',
                missingType: 'both',
                actualCheckIn: '08:00',
                actualCheckOut: '17:00',
                reason: '',
              });
              setCorrectionModalOpen(true);
            }}
          >
            <PlusCircle size={14} style={{ marginRight: 5 }} />
            Yêu cầu bù công
          </Button>
        )}
        <div style={{ display: 'flex', gap: 4, background: '#f1f5f9', padding: 3, borderRadius: 8 }}>
          <button
            type="button"
            onClick={() => handleSwitchTab('detail')}
            style={{
              padding: '5px 12px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              background: viewMode === 'detail' ? '#ffffff' : 'transparent',
              color: viewMode === 'detail' ? '#184a8c' : '#64748b',
              boxShadow: viewMode === 'detail' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            Nhật ký chi tiết ({filteredRecords.length})
          </button>
          {!isEmployeeRole && (
            <button
              type="button"
              onClick={() => handleSwitchTab('summary')}
              style={{
                padding: '5px 12px',
                borderRadius: 6,
                border: 'none',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                background: viewMode === 'summary' ? '#ffffff' : 'transparent',
                color: viewMode === 'summary' ? '#184a8c' : '#64748b',
                boxShadow: viewMode === 'summary' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              Tổng hợp công ({employeeSummaryList.length} người)
            </button>
          )}
          <button
            type="button"
            onClick={() => handleSwitchTab('gallery')}
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 5,
              padding: '5px 12px',
              borderRadius: 6,
              border: 'none',
              fontSize: 12.5,
              fontWeight: 600,
              cursor: 'pointer',
              background: viewMode === 'gallery' ? '#ffffff' : 'transparent',
              color: viewMode === 'gallery' ? '#184a8c' : '#64748b',
              boxShadow: viewMode === 'gallery' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
              transition: 'all 0.15s ease',
            }}
          >
            <ImageIcon size={14} />
            Ảnh chấm công ({filteredRecords.filter(r => r.snapshotImage || r.inImage || (r as any).avatar).length})
          </button>
          {!isEmployeeRole && !isManagerRole && (
            <button
              type="button"
              onClick={() => handleSwitchTab('corrections')}
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 5,
                padding: '5px 12px',
                borderRadius: 6,
                border: 'none',
                fontSize: 12.5,
                fontWeight: 600,
                cursor: 'pointer',
                background: viewMode === 'corrections' ? '#ffffff' : 'transparent',
                color: viewMode === 'corrections' ? '#b45309' : correctionAlerts.length > 0 ? '#d97706' : '#64748b',
                boxShadow: viewMode === 'corrections' ? '0 1px 2px rgba(0,0,0,0.06)' : 'none',
                transition: 'all 0.15s ease',
              }}
            >
              <Bell size={14} />
              Yêu cầu bù công ({correctionAlerts.length})
            </button>
          )}
        </div>
        </div>
      </div>

      {/* Main Content Area */}
      {loading ? (
        <p>Đang tải dữ liệu chấm công...</p>
      ) : viewMode === 'detail' ? (
        <Table
          columns={detailColumns}
          data={filteredRecords}
          onRowClick={(r) => handleOpenDetail(r)}
        />
      ) : viewMode === 'summary' ? (
        <Table
          columns={summaryColumns}
          data={employeeSummaryList}
          onRowClick={(row) => {
            setSelectedEmployee(String(row.id));
            handleSwitchTab('detail');
          }}
        />
      ) : viewMode === 'corrections' ? (
        <Table
          columns={[
            {
              key: 'stt',
              label: 'STT',
              render: (_, idx) => (
                <span style={{ fontWeight: 600, color: '#64748b', fontSize: 12 }}>
                  {idx !== undefined ? idx + 1 : '--'}
                </span>
              ),
            },
            {
              key: 'employee',
              label: 'Nhân viên',
              render: (row: any) => (
                <span style={{ fontWeight: 700, color: '#0f172a', fontSize: 13 }}>{row.employee}</span>
              ),
            },
            {
              key: 'date',
              label: 'Ngày quên',
              render: (row: any) => (
                <span style={{ fontWeight: 600, color: '#1e40af', fontSize: 13 }}>{row.date}</span>
              ),
            },
            {
              key: 'detail',
              label: 'Loại / Giờ thực tế',
              render: (row: any) => (
                <span style={{ fontSize: 12.5, color: '#334155' }}>{row.detail}</span>
              ),
            },
            {
              key: 'reason',
              label: 'Lý do / Xác minh',
              render: (row: any) => (
                <span style={{ fontSize: 12.5, color: '#475569' }}>{row.reason}</span>
              ),
            },
            {
              key: 'sentAt',
              label: 'Thời gian gửi',
              render: (row: any) => (
                <span style={{ fontSize: 12, color: '#64748b', whiteSpace: 'nowrap' }}>{row.sentAt}</span>
              ),
            },
            {
              key: 'actions',
              label: 'Thao tác',
              render: (row: any) => (
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    const existingRec = records.find(
                      (r) =>
                        String(r.date || '').slice(0, 10) === row.rawDate &&
                        ((row.employeeCode && (r as any).employeeCode?.toLowerCase() === row.employeeCode.toLowerCase()) ||
                          (row.employeeName && r.employeeName?.toLowerCase() === row.employeeName.toLowerCase()))
                    );
                    setManualPrefill({
                      employeeCode: row.employeeCode,
                      employeeName: row.employeeName,
                      date: row.rawDate,
                      checkIn: row.reqCheckIn || (existingRec?.checkIn ? existingRec.checkIn.slice(0, 5) : '08:00'),
                      checkOut: row.reqCheckOut || (existingRec?.checkOut ? existingRec.checkOut.slice(0, 5) : '17:00'),
                      reason: `Duyệt yêu cầu bù công ngày ${row.date}: ${row.reason}`,
                      lockEmployeeAndDate: true,
                    });
                    setManualModalOpen(true);
                  }}
                  style={{
                    padding: '5px 10px',
                    borderRadius: 6,
                    border: '1px solid #16a34a',
                    background: '#f0fdf4',
                    color: '#15803d',
                    fontSize: 12,
                    fontWeight: 700,
                    cursor: 'pointer',
                    whiteSpace: 'nowrap',
                  }}
                >
                  + Chấm công bù
                </button>
              ),
            },
          ]}
          data={correctionAlerts.map((item, idx) => {
            const raw = String(item.action || '');
            const m = raw.match(/^(.*?)\s+gửi yêu cầu chấm công bù ngày\s+(\d{4}-\d{2}-\d{2})\s*\(([^)]*)\)\.\s*Lý do\/Xác minh:\s*(.*)$/i);
            const empStr = m ? m[1].trim() : 'Nhân viên';
            const empCodeMatch = empStr.match(/\(([^)]+)\)\s*$/);
            const employeeCode = empCodeMatch ? empCodeMatch[1].trim() : '';
            const employeeName = empCodeMatch ? empStr.replace(/\s*\([^)]+\)\s*$/, '').trim() : empStr;
            const rawDate = m ? m[2] : new Date().toISOString().slice(0, 10);
            const detailStr = m ? m[3] : raw;
            const inMatch = detailStr.match(/Vào thực tế:\s*(\d{2}:\d{2})/i);
            const outMatch = detailStr.match(/Ra thực tế:\s*(\d{2}:\d{2})/i);
            return {
              id: item.id ?? idx,
              employee: empStr,
              employeeCode,
              employeeName,
              rawDate,
              date: m ? formatDisplayDate(m[2]) : '--',
              detail: detailStr,
              reqCheckIn: inMatch ? inMatch[1] : '',
              reqCheckOut: outMatch ? outMatch[1] : '',
              reason: m ? m[4] : '--',
              sentAt: item.timestamp ? new Date(item.timestamp).toLocaleString('vi-VN') : '--',
            };
          })}
        />
      ) : (
        /* THƯ VIỆN ẢNH CHẤM CÔNG AI (GALLERY VIEW - CHỈ HIỂN THỊ CÁC LƯỢT CÓ ẢNH CAMERA) */
        (() => {
          const photoRecords = filteredRecords.filter((r) =>
            Boolean(r.snapshotImage || r.inImage || r.outImage || (r as any).avatar)
          );

          if (photoRecords.length === 0) {
            return (
              <div
                style={{
                  background: '#ffffff',
                  borderRadius: 12,
                  border: '1px solid #e2e8f0',
                  padding: '48px 24px',
                  textAlign: 'center',
                  color: '#64748b',
                }}
              >
                <ImageIcon size={36} color="#94a3b8" style={{ margin: '0 auto 12px' }} />
                <div style={{ fontWeight: 700, fontSize: 15, color: '#0f172a' }}>
                  Chưa có ảnh chụp nhận diện AI nào theo bộ lọc hiện tại
                </div>
                <div style={{ fontSize: 13, marginTop: 4 }}>
                  Các lượt chấm công qua Kiosk Camera AI sẽ tự động lưu ảnh Snapshot tại đây.
                </div>
              </div>
            );
          }

          return (
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(240px, 1fr))', gap: 16 }}>
              {photoRecords.map((r, idx) => {
                const photoUrl = resolveAssetUrl((r.snapshotImage || r.inImage || r.outImage || (r as any).avatar) as string);
                const isFullDay =
                  (r.checkIn && parseInt(r.checkIn.slice(0, 2)) < 12) &&
                  (!r.checkOut || parseInt(r.checkOut.slice(0, 2)) >= 14);
                const shiftLabel =
                  r.shiftName ||
                  (isFullDay
                    ? 'Ca Hành chính (08:00 - 17:00)'
                    : r.checkIn && parseInt(r.checkIn.slice(0, 2)) < 12
                    ? 'Ca Sáng (08:00 - 12:00)'
                    : 'Ca Chiều (13:00 - 17:00)');

                return (
                  <div
                    key={r.id || idx}
                    onClick={() => handleOpenPhoto(r, shiftLabel)}
                    style={{
                      background: '#ffffff',
                      borderRadius: 12,
                      border: '1px solid #e2e8f0',
                      overflow: 'hidden',
                      cursor: 'pointer',
                      boxShadow: '0 2px 6px rgba(0,0,0,0.04)',
                      transition: 'all 0.2s ease',
                      display: 'flex',
                      flexDirection: 'column',
                    }}
                    onMouseEnter={(e) => {
                      e.currentTarget.style.transform = 'translateY(-2px)';
                      e.currentTarget.style.boxShadow = '0 6px 16px rgba(0,0,0,0.08)';
                    }}
                    onMouseLeave={(e) => {
                      e.currentTarget.style.transform = 'translateY(0)';
                      e.currentTarget.style.boxShadow = '0 2px 6px rgba(0,0,0,0.04)';
                    }}
                  >
                    {/* Photo Frame */}
                    <div
                      style={{
                        position: 'relative',
                        height: 180,
                        background: 'linear-gradient(135deg, #1e3a8a 0%, #2563eb 100%)',
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                      }}
                    >
                      <span style={{ color: 'rgba(255,255,255,0.85)', fontSize: 36, fontWeight: 800 }}>
                        {(r.employeeName || 'NV').trim().split(' ').pop()?.charAt(0).toUpperCase() || 'N'}
                      </span>
                      <img
                        src={photoUrl}
                        alt={r.employeeName}
                        style={{ position: 'absolute', inset: 0, width: '100%', height: '100%', objectFit: 'cover' }}
                        onError={(e) => {
                          const img = e.currentTarget as HTMLImageElement;
                          const fallbackAvatar = (r as any).avatar ? resolveAssetUrl((r as any).avatar) : '';
                          if (fallbackAvatar && img.src !== fallbackAvatar) {
                            img.src = fallbackAvatar;
                          } else {
                            img.style.display = 'none';
                          }
                        }}
                      />
                      <div
                        style={{
                          position: 'absolute',
                          bottom: 8,
                          left: 8,
                          background: 'rgba(15, 23, 42, 0.75)',
                          backdropFilter: 'blur(4px)',
                          color: '#ffffff',
                          padding: '3px 8px',
                          borderRadius: 6,
                          fontSize: 11,
                          fontWeight: 700,
                        }}
                      >
                        {r.checkIn ? `Vào: ${r.checkIn.slice(0, 5)}` : `Ra: ${r.checkOut?.slice(0, 5) || '--:--'}`}
                      </div>
                      <div style={{ position: 'absolute', top: 8, right: 8 }}>
                        <AttendanceBadge status={r.status} />
                      </div>
                    </div>

                    {/* Card Info */}
                    <div style={{ padding: '12px 14px', flex: 1, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: '#0f172a' }}>
                        {r.employeeName || 'Nhân viên'}
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b' }}>
                        {(r as any).employeeCode ? `${(r as any).employeeCode} · ` : ''}{formatDisplayDate(r.date)}
                      </div>
                      <div style={{ marginTop: 'auto', paddingTop: 6, borderTop: '1px solid #f1f5f9', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span
                          style={{
                            fontSize: 11,
                            fontWeight: 700,
                            color: !shiftLabel.toLowerCase().includes('chiều') ? '#0284c7' : '#ea580c',
                            background: !shiftLabel.toLowerCase().includes('chiều') ? '#f0f9ff' : '#fff7ed',
                            padding: '2px 8px',
                            borderRadius: 12,
                          }}
                        >
                          {shiftLabel}
                        </span>
                        <span style={{ fontSize: 11, color: '#2563eb', fontWeight: 600, display: 'flex', alignItems: 'center', gap: 3 }}>
                          <Eye size={12} /> Bấm xem
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          );
        })()
      )}

      {/* MODAL 1: CHI TIẾT BẢN GHI CHẤM CÔNG */}
      <AttendanceDetailModal
        open={detailModalOpen}
        onClose={() => setDetailModalOpen(false)}
        record={selectedRecord}
        onOpenPhoto={(rec) => {
          setDetailModalOpen(false);
          handleOpenPhoto(rec);
        }}
      />

      {/* MODAL 2: KHUNG ẢNH CHẤM CÔNG CỦA NHÂN VIÊN LẦN ĐÓ (nằm trên cùng, ẩn khung chi tiết trước đó) */}
      <AttendancePhotoModal
        open={photoModalOpen}
        onClose={() => setPhotoModalOpen(false)}
        data={photoModalData}
        activeType={activePhotoType}
        setActiveType={setActivePhotoType}
      />

      {/* MODAL 3: CHẤM CÔNG BÙ / ĐIỀU CHỈNH THỦ CÔNG */}
      <ManualAttendanceModal
        isOpen={manualModalOpen}
        prefill={manualPrefill}
        onClose={() => {
          setManualModalOpen(false);
          setManualPrefill(null);
        }}
        onSuccess={() => {
          setManualPrefill(null);
          loadAttendance();
        }}
      />

      {/* MODAL 4: NHÂN VIÊN GỬI YÊU CẦU CHẤM CÔNG BÙ / GIẢI TRÌNH */}
      <Modal
        open={correctionModalOpen}
        title="Gửi yêu cầu chấm công bù / giải trình"
        onClose={() => setCorrectionModalOpen(false)}
        footer={
          <>
            <Button variant="secondary" onClick={() => setCorrectionModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" form="att-correction-form" disabled={correctionSaving}>
              {correctionSaving ? 'Đang gửi...' : 'Gửi Quản lý & HR'}
            </Button>
          </>
        }
      >
        <form
          id="att-correction-form"
          onSubmit={async (e) => {
            e.preventDefault();
            if (!correctionForm.date || !correctionForm.reason.trim()) {
              alert('Vui lòng chọn ngày và nhập lý do / căn cứ xác minh.');
              return;
            }
            setCorrectionSaving(true);
            try {
              const res = await submitAttendanceCorrectionRequest({
                date: correctionForm.date,
                missingType: correctionForm.missingType,
                actualCheckIn: correctionForm.missingType !== 'check_out' ? correctionForm.actualCheckIn : undefined,
                actualCheckOut: correctionForm.missingType !== 'check_in' ? correctionForm.actualCheckOut : undefined,
                reason: correctionForm.reason.trim(),
              });
              alert(res.message);
              setCorrectionModalOpen(false);
            } catch (err: any) {
              alert(err?.response?.data?.message || 'Không thể gửi yêu cầu chấm công bù.');
            } finally {
              setCorrectionSaving(false);
            }
          }}
          style={{ display: 'flex', flexDirection: 'column', gap: 12 }}
        >
          <div style={{ fontSize: 12.5, color: '#475569', background: '#f0f9ff', border: '1px solid #bae6fd', borderRadius: 8, padding: '8px 12px' }}>
            Yêu cầu sẽ gửi trực tiếp tới <strong>Quản lý bộ phận & Phòng Nhân sự (HR)</strong> để đối chiếu camera / xác nhận ca làm và cập nhật giờ công bù cho bạn.
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Ngày quên chấm *</label>
              <input
                type="date"
                style={{ ...selectStyle, width: '100%' }}
                value={correctionForm.date}
                onChange={(e) => setCorrectionForm({ ...correctionForm, date: e.target.value })}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Loại thiếu *</label>
              <select
                style={{ ...selectStyle, width: '100%' }}
                value={correctionForm.missingType}
                onChange={(e) => setCorrectionForm({ ...correctionForm, missingType: e.target.value as any })}
              >
                <option value="check_in">Quên chấm vào (Check-in)</option>
                <option value="check_out">Quên chấm ra (Check-out)</option>
                <option value="both">Quên cả Vào & Ra</option>
              </select>
            </div>
          </div>
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            {correctionForm.missingType !== 'check_out' && (
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Giờ vào thực tế</label>
                <input
                  type="time"
                  style={{ ...selectStyle, width: '100%' }}
                  value={correctionForm.actualCheckIn}
                  onChange={(e) => setCorrectionForm({ ...correctionForm, actualCheckIn: e.target.value })}
                />
              </div>
            )}
            {correctionForm.missingType !== 'check_in' && (
              <div>
                <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Giờ ra thực tế</label>
                <input
                  type="time"
                  style={{ ...selectStyle, width: '100%' }}
                  value={correctionForm.actualCheckOut}
                  onChange={(e) => setCorrectionForm({ ...correctionForm, actualCheckOut: e.target.value })}
                />
              </div>
            )}
          </div>
          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, marginBottom: 4 }}>Lý do & Căn cứ xác minh *</label>
            <textarea
              style={{ ...selectStyle, width: '100%', minHeight: 74, resize: 'vertical' }}
              placeholder="Ví dụ: Quên quét khi tan ca lúc 17:05, có Trưởng phòng và camera văn phòng xác nhận..."
              value={correctionForm.reason}
              onChange={(e) => setCorrectionForm({ ...correctionForm, reason: e.target.value })}
              required
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}

const selectStyle: React.CSSProperties = {
  padding: '6px 10px',
  border: '1px solid #e2e8f0',
  borderRadius: 6,
  fontSize: 13,
  color: '#1e293b',
  background: '#ffffff',
  outline: 'none',
};
