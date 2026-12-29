import React, { useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Plus,
  Trash2,
  Sparkles,
  Building2,
  Filter,
  Search,
  Lock,
  Flame,
  CalendarCheck2,
  RefreshCw,
} from 'lucide-react';
import Button from '../../components/Button/Button';
import Modal from '../../components/Modal/Modal';
import { useAuthStore } from '../../store/authStore';
import { getDepartments, getEmployees } from '../../services/employeeApi';
import { getShifts } from '../../services/attendanceApi';
import {
  getSchedules,
  assignSchedule,
  bulkAssignSchedule,
  syncSchedulesFromContracts,
  deleteSchedule,
  ScheduleItem,
} from '../../services/scheduleApi';
import { emitSystemNotification } from '../../utils/notificationService';
import { getLaborPolicy, PublicHoliday } from '../../services/policyApi';
import { calcOtEndTime, parseSundayOtInfo } from '../../utils/formatters';
import { Department, Employee, Shift } from '../../types';

const VIETNAMESE_DAYS = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];

function getMonday(d: Date) {
  const date = new Date(d);
  const day = date.getDay();
  const diff = date.getDate() - day + (day === 0 ? -6 : 1);
  date.setDate(diff);
  date.setHours(0, 0, 0, 0);
  return date;
}

function getNextMonday(d: Date = new Date()) {
  const thisMon = getMonday(d);
  const nextMon = new Date(thisMon);
  nextMon.setDate(thisMon.getDate() + 7);
  return nextMon;
}

function formatDate(d: Date) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDisplayDate(d: Date) {
  const day = String(d.getDate()).padStart(2, '0');
  const month = String(d.getMonth() + 1).padStart(2, '0');
  return `${day}/${month}`;
}

function formatVNFullDate(dateStr: string) {
  const [y, m, d] = String(dateStr || '').slice(0, 10).split('-');
  return d && m && y ? `${d}/${m}/${y}` : dateStr;
}

// Bỏ phần "(08:00 - 17:00)" bị lặp trong tên ca để ô lịch gọn đẹp, không rối mắt
function cleanShiftTitle(rawName?: string) {
  if (!rawName) return 'Ca làm việc';
  return rawName.replace(/\s*\([^)]*\)\s*/g, '').trim() || rawName;
}

// Tính số giờ ca làm việc để hiển thị badge OT Chủ Nhật
function calcShiftHours(startTime?: string, endTime?: string) {
  if (!startTime || !endTime) return 4;
  const [sh, sm] = startTime.split(':').map(Number);
  const [eh, em] = endTime.split(':').map(Number);
  if (Number.isNaN(sh) || Number.isNaN(eh)) return 4;
  const startMin = sh * 60 + (sm || 0);
  const endMin = eh * 60 + (em || 0);
  let hrs = (endMin - startMin) / 60;
  if (hrs <= 0) hrs += 24;
  if (startMin <= 12 * 60 && endMin >= 13 * 60 && hrs > 5) hrs -= 1;
  return Math.max(0.5, Math.round(hrs * 2) / 2);
}

// Bảng màu phân biệt từng loại ca trực quan, dịu mắt
function getShiftPalette(shiftName: string, isSunday: boolean) {
  if (isSunday) {
    return {
      bg: '#fff7ed',
      border: '#fdba74',
      titleColor: '#c2410c',
      timeColor: '#ea580c',
      dotColor: '#f97316',
    };
  }
  const lower = (shiftName || '').toLowerCase();
  if (lower.includes('sáng')) {
    return {
      bg: '#ecfdf5',
      border: '#a7f3d0',
      titleColor: '#047857',
      timeColor: '#059669',
      dotColor: '#10b981',
    };
  }
  if (lower.includes('chiều')) {
    return {
      bg: '#f5f3ff',
      border: '#ddd6fe',
      titleColor: '#5b21b6',
      timeColor: '#6d28d9',
      dotColor: '#8b5cf6',
    };
  }
  if (lower.includes('tối') || lower.includes('đêm')) {
    return {
      bg: '#fefce8',
      border: '#fde047',
      titleColor: '#854d0e',
      timeColor: '#a16207',
      dotColor: '#eab308',
    };
  }
  // Mặc định: Ca Hành chính
  return {
    bg: '#f0f9ff',
    border: '#bae6fd',
    titleColor: '#0369a1',
    timeColor: '#0284c7',
    dotColor: '#0ea5e9',
  };
}

export default function ShiftScheduling() {
  const user = useAuthStore((s) => s.user);
  const isManager = user?.role === 'manager';

  const thisMonday = getMonday(new Date());
  const nextMonday = getNextMonday(new Date());
  const nextMondayStr = formatDate(nextMonday);
  const todayStr = formatDate(new Date());

  const [currentMonday, setCurrentMonday] = useState<Date>(() => getMonday(new Date()));
  const [syncingContracts, setSyncingContracts] = useState(false);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [selectedDeptId, setSelectedDeptId] = useState<string>(() => {
    if (user?.role === 'manager' && user?.departmentId) {
      return String(user.departmentId);
    }
    return '';
  });
  const [searchTerm, setSearchTerm] = useState('');
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [schedules, setSchedules] = useState<ScheduleItem[]>([]);
  const [holidayMap, setHolidayMap] = useState<Record<string, PublicHoliday>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    getLaborPolicy()
      .then((pol) => {
        const map: Record<string, PublicHoliday> = {};
        (pol.holidays || []).forEach((h) => {
          map[h.date] = h;
        });
        setHolidayMap(map);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (user?.role === 'manager' && user?.departmentId && !selectedDeptId) {
      setSelectedDeptId(String(user.departmentId));
    }
  }, [user]);

  // Modal phân ca đơn lẻ
  const [cellModalOpen, setCellModalOpen] = useState(false);
  const [selectedCell, setSelectedCell] = useState<{
    emp: Employee;
    date: string;
    isSunday: boolean;
    existing?: ScheduleItem;
  } | null>(null);
  const [selectedShiftId, setSelectedShiftId] = useState<string>('');
  const [customOtHours, setCustomOtHours] = useState<string>('4');
  const [otStartTime, setOtStartTime] = useState<string>('08:00');
  const [cellNote, setCellNote] = useState('');
  const [savingCell, setSavingCell] = useState(false);

  // Modal phân ca hàng loạt
  const [bulkModalOpen, setBulkModalOpen] = useState(false);
  const [bulkShiftId, setBulkShiftId] = useState<string>('');
  const [bulkEmpIds, setBulkEmpIds] = useState<number[]>([]);
  const [bulkStartDate, setBulkStartDate] = useState('');
  const [bulkEndDate, setBulkEndDate] = useState('');
  const [bulkNote, setBulkNote] = useState('');
  const [savingBulk, setSavingBulk] = useState(false);
  const [jumpDateInput, setJumpDateInput] = useState('');

  const handleJumpToTypedDate = (raw: string) => {
    const s = raw.trim();
    if (!s) return;
    let iso = '';
    const dmy = s.match(/^(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{4})$/);
    const ymd = s.match(/^(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})$/);
    if (dmy) {
      iso = `${dmy[3]}-${dmy[2].padStart(2, '0')}-${dmy[1].padStart(2, '0')}`;
    } else if (ymd) {
      iso = `${ymd[1]}-${ymd[2].padStart(2, '0')}-${ymd[3].padStart(2, '0')}`;
    }
    if (iso) {
      const parsed = new Date(iso + 'T12:00:00');
      if (!Number.isNaN(parsed.getTime())) {
        setCurrentMonday(getMonday(parsed));
      }
    }
  };

  // 7 ngày trong tuần đang xem
  const weekDays = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(currentMonday);
    d.setDate(currentMonday.getDate() + i);
    return d;
  });

  const startDateStr = formatDate(weekDays[0]);
  const endDateStr = formatDate(weekDays[6]);
  const isEditableWeek = endDateStr >= todayStr;

  const loadAll = async () => {
    try {
      setLoading(true);
      const [deptList, empList, shiftList, schedList] = await Promise.all([
        getDepartments(),
        getEmployees(),
        getShifts(),
        getSchedules({
          departmentId: selectedDeptId || undefined,
          startDate: startDateStr,
          endDate: endDateStr,
        }),
      ]);

      setDepartments(deptList);
      setEmployees(empList);
      setShifts(shiftList);
      setSchedules(schedList);

      if (shiftList.length > 0 && !bulkShiftId) {
        setBulkShiftId(String(shiftList[0].id));
      }
    } catch (err) {
      console.error('loadAll scheduling error:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadAll();
  }, [selectedDeptId, startDateStr, endDateStr]);

  // Lọc nhân viên theo phòng ban & ô tìm kiếm nhanh
  const filteredEmployees = employees.filter((emp) => {
    if (selectedDeptId && String(emp.department_id) !== String(selectedDeptId)) {
      return false;
    }
    if (searchTerm.trim()) {
      const kw = searchTerm.toLowerCase().trim();
      const matchName = emp.name?.toLowerCase().includes(kw);
      const matchCode = emp.code?.toLowerCase().includes(kw);
      const matchDept = emp.department?.toLowerCase().includes(kw);
      if (!matchName && !matchCode && !matchDept) return false;
    }
    return true;
  });

  // Gom danh sách ca theo từng ô [employeeId_date] => ScheduleItem[]
  const scheduleListMap = new Map<string, ScheduleItem[]>();
  for (const s of schedules) {
    const key = `${s.employeeId}_${s.date}`;
    const arr = scheduleListMap.get(key) || [];
    arr.push(s);
    scheduleListMap.set(key, arr);
  }

  const handleOpenCell = (emp: Employee, dateObj: Date) => {
    const dateStr = formatDate(dateObj);
    // Chỉ khóa chỉnh sửa ngày trong quá khứ
    if (dateStr < todayStr) {
      return;
    }
    const existingList = scheduleListMap.get(`${emp.id}_${dateStr}`) || [];
    const existing = existingList[0];
    setSelectedCell({
      emp,
      date: dateStr,
      isSunday: dateObj.getDay() === 0,
      existing,
    });
    const initialShiftId = existing ? String(existing.shiftId) : shifts[0] ? String(shifts[0].id) : '';
    setSelectedShiftId(initialShiftId);
    const parsedSun = parseSundayOtInfo(existing?.note);
    setCustomOtHours(String(parsedSun.hours));
    setOtStartTime(parsedSun.range.split('-')[0].trim() || '08:00');
    setCellNote(String(existing?.note || '').replace(/\[Khung giờ OT:[^\]]*\]\s*/g, '').trim());
    setCellModalOpen(true);
  };

  const handleSaveCell = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedCell || !selectedShiftId) return;
    setSavingCell(true);
    try {
      const parsedOt = selectedCell.isSunday ? (Number(customOtHours) === 2 ? 2 : 4) : undefined;
      const otRange = selectedCell.isSunday
        ? `${otStartTime} - ${calcOtEndTime(otStartTime, parsedOt || 4)}`
        : '';
      const finalNote = selectedCell.isSunday
        ? `[Khung giờ OT: ${otRange} (+${parsedOt}h)]${cellNote.trim() ? ' ' + cellNote.trim() : ''}`
        : cellNote;
      await assignSchedule({
        employeeId: selectedCell.emp.id,
        shiftId: Number(selectedShiftId),
        date: selectedCell.date,
        note: finalNote,
        customOtHours: parsedOt,
      });

      const assignedShift = shifts.find((s) => String(s.id) === String(selectedShiftId));
      const cleanName = cleanShiftTitle(assignedShift?.name);
      emitSystemNotification({
        title: selectedCell.isSunday ? 'Phân công Tăng ca Chủ Nhật (OT)' : 'Cập nhật ca làm việc tuần tới',
        message: selectedCell.isSunday
          ? `Bạn được xếp làm thêm ${cleanName} (${assignedShift?.startTime || ''} - ${
              assignedShift?.endTime || ''
            }) ngày Chủ Nhật ${formatVNFullDate(selectedCell.date)} (tính Tăng ca OT 200%).`
          : `Bạn được phân ${cleanName} (${assignedShift?.startTime || ''} - ${
              assignedShift?.endTime || ''
            }) ngày ${formatVNFullDate(selectedCell.date)}.`,
        type: 'attendance',
        link: '/my-schedule',
        targetUserId: selectedCell.emp.accountId || selectedCell.emp.id,
      });

      setCellModalOpen(false);
      loadAll();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Phân ca thất bại.');
    } finally {
      setSavingCell(false);
    }
  };

  const handleDeleteCell = async () => {
    if (!selectedCell?.existing) return;
    const confirmMsg = selectedCell.isSunday
      ? 'Hủy ca Chủ Nhật này? (Lệnh Tăng ca OT tương ứng cũng sẽ tự động hủy)'
      : 'Bạn có chắc muốn hủy ca làm việc này?';
    if (!window.confirm(confirmMsg)) return;
    try {
      await deleteSchedule(selectedCell.existing.id);
      setCellModalOpen(false);
      loadAll();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Hủy ca thất bại.');
    }
  };

  const handleOpenBulkModal = () => {
    const targetMonday = startDateStr >= todayStr ? new Date(currentMonday) : new Date(nextMonday);
    const targetSaturday = new Date(targetMonday);
    targetSaturday.setDate(targetMonday.getDate() + 5);

    setBulkStartDate(formatDate(targetMonday) < todayStr ? todayStr : formatDate(targetMonday));
    setBulkEndDate(formatDate(targetSaturday));
    setBulkEmpIds(filteredEmployees.map((e) => e.id));
    setBulkNote('Điều chỉnh ca làm việc ngoại lệ');
    setBulkModalOpen(true);
  };

  const handleSyncFromContracts = async () => {
    if (!window.confirm('Hệ thống sẽ tự động phân công/đồng bộ lịch làm việc (T2–T7) xuyên suốt từ Ngày hiệu lực đến Ngày hết hạn của tất cả Hợp đồng lao động đang hiệu lực. Tiếp tục?')) {
      return;
    }
    setSyncingContracts(true);
    try {
      const res = await syncSchedulesFromContracts({
        departmentId: selectedDeptId || undefined,
      });
      alert(res.message);
      loadAll();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Đồng bộ lịch từ hợp đồng thất bại.');
    } finally {
      setSyncingContracts(false);
    }
  };

  const handleSaveBulk = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!bulkEmpIds.length || !bulkShiftId || !bulkStartDate || !bulkEndDate) {
      alert('Vui lòng chọn nhân viên, ca làm và khoảng ngày.');
      return;
    }
    if (bulkStartDate < todayStr || bulkEndDate < bulkStartDate) {
      alert(`Chỉ được điều chỉnh ca từ hôm nay (${formatVNFullDate(todayStr)}) trở đi.`);
      return;
    }
    setSavingBulk(true);
    try {
      const res = await bulkAssignSchedule({
        employeeIds: bulkEmpIds,
        shiftId: Number(bulkShiftId),
        startDate: bulkStartDate,
        endDate: bulkEndDate,
        note: bulkNote,
      });

      const assignedShift = shifts.find((s) => String(s.id) === String(bulkShiftId));
      emitSystemNotification({
        title: 'Lịch phân ca tuần mới',
        message: `Lịch làm việc từ ${formatVNFullDate(bulkStartDate)} đến ${formatVNFullDate(
          bulkEndDate
        )} (${cleanShiftTitle(assignedShift?.name)}) đã được ban hành.`,
        type: 'attendance',
        link: '/my-schedule',
        targetRole: ['employee', 'manager', 'user'],
      });

      alert(res.message);
      setBulkModalOpen(false);

      // Chuyển ngay ma trận sang tuần vừa phân ca để thấy kết quả trực tiếp
      const [sy, sm, sd] = bulkStartDate.split('-').map(Number);
      setCurrentMonday(getMonday(new Date(sy, sm - 1, sd, 12, 0, 0)));
      loadAll();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Phân ca hàng loạt thất bại.');
    } finally {
      setSavingBulk(false);
    }
  };

  const toggleSelectAllEmp = () => {
    if (bulkEmpIds.length === filteredEmployees.length) {
      setBulkEmpIds([]);
    } else {
      setBulkEmpIds(filteredEmployees.map((e) => e.id));
    }
  };

  const toggleSelectEmp = (id: number) => {
    setBulkEmpIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const selectedModalShift = shifts.find((s) => String(s.id) === String(selectedShiftId));
  const previewOtHours = selectedModalShift
    ? calcShiftHours(selectedModalShift.startTime, selectedModalShift.endTime)
    : 4;

  return (
    <div style={{ maxWidth: 1320, margin: '0 auto', paddingBottom: 28 }}>
      {/* Top Banner */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 14,
        }}
      >
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, color: '#0f172a', margin: '0 0 4px 0' }}>
            Lịch Làm Việc Theo Hợp Đồng & Điều Chỉnh Ca
          </h1>
          <p style={{ fontSize: 13, color: '#64748b', margin: 0 }}>
            Lịch làm việc (T2–T7, nghỉ CN) được hệ thống{' '}
            <strong style={{ color: '#1e40af' }}>tự động phân công xuyên suốt theo thời hạn Hợp đồng</strong>. Chỉ cần điều chỉnh khi đổi ca đột xuất hoặc xếp thêm tăng ca Chủ Nhật (OT 200%).
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <button
            type="button"
            onClick={handleSyncFromContracts}
            disabled={syncingContracts}
            style={{
              padding: '9px 14px',
              borderRadius: 8,
              border: '1px solid #86efac',
              background: '#f0fdf4',
              color: '#15803d',
              fontSize: 13,
              fontWeight: 700,
              cursor: syncingContracts ? 'wait' : 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <RefreshCw size={15} />
            <span>{syncingContracts ? 'Đang đồng bộ...' : 'Đồng bộ lịch từ Hợp đồng'}</span>
          </button>
          <Button onClick={handleOpenBulkModal} style={{ background: '#184a8c', color: '#ffffff' }}>
            <Sparkles size={15} />
            <span>Điều chỉnh ca theo khoảng ngày</span>
          </Button>
        </div>
      </div>

      {/* Control Bar: Chọn tuần + Trạng thái mở khóa + Tìm kiếm + Phòng ban */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 12,
          padding: '12px 16px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 14,
        }}
      >
        {/* Nhóm điều hướng tuần */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
          <button
            onClick={() => {
              const p = new Date(currentMonday);
              p.setDate(currentMonday.getDate() - 7);
              setCurrentMonday(p);
            }}
            title="Tuần trước"
            style={{
              padding: '6px 9px',
              borderRadius: 7,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <ChevronLeft size={16} />
          </button>

          <span style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a', minWidth: 148, textAlign: 'center' }}>
            📅 {formatDisplayDate(weekDays[0])} - {formatDisplayDate(weekDays[6])}/{weekDays[6].getFullYear()}
          </span>

          <button
            onClick={() => {
              const n = new Date(currentMonday);
              n.setDate(currentMonday.getDate() + 7);
              setCurrentMonday(n);
            }}
            title="Tuần kế tiếp"
            style={{
              padding: '6px 9px',
              borderRadius: 7,
              border: '1px solid #cbd5e1',
              background: '#ffffff',
              cursor: 'pointer',
              display: 'flex',
              alignItems: 'center',
            }}
          >
            <ChevronRight size={16} />
          </button>

          <button
            onClick={() => setCurrentMonday(new Date(thisMonday))}
            style={{
              padding: '6px 11px',
              borderRadius: 7,
              border: formatDate(currentMonday) === formatDate(thisMonday) ? '1px solid #184a8c' : '1px solid #cbd5e1',
              background: formatDate(currentMonday) === formatDate(thisMonday) ? '#184a8c' : '#f8fafc',
              color: formatDate(currentMonday) === formatDate(thisMonday) ? '#ffffff' : '#334155',
              cursor: 'pointer',
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            Tuần này
          </button>

          <button
            onClick={() => setCurrentMonday(new Date(nextMonday))}
            style={{
              padding: '6px 11px',
              borderRadius: 7,
              border: formatDate(currentMonday) === nextMondayStr ? '1px solid #15803d' : '1px solid #86efac',
              background: formatDate(currentMonday) === nextMondayStr ? '#15803d' : '#f0fdf4',
              color: formatDate(currentMonday) === nextMondayStr ? '#ffffff' : '#15803d',
              cursor: 'pointer',
              fontSize: 12.5,
              fontWeight: 700,
            }}
          >
            Tuần sau (Xếp ca)
          </button>

          {/* Gõ tay dd/mm/yyyy hoặc chọn lịch để nhảy nhanh tới tuần tương ứng */}
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 5 }}>
            <span style={{ fontSize: 12, fontWeight: 600, color: '#475569' }}>Đến ngày:</span>
            <input
              type="text"
              placeholder="dd/mm/yyyy"
              value={jumpDateInput}
              onChange={(e) => setJumpDateInput(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  handleJumpToTypedDate(jumpDateInput);
                }
              }}
              style={{
                width: 108,
                padding: '6px 8px',
                borderRadius: 7,
                border: '1px solid #cbd5e1',
                fontSize: 12.5,
                color: '#0f172a',
                background: '#ffffff',
                outline: 'none',
              }}
              title="Gõ trực tiếp ngày (vd: 01/01/2027) rồi nhấn Enter hoặc nút Đi"
            />
            <button
              type="button"
              onClick={() => handleJumpToTypedDate(jumpDateInput)}
              style={{
                padding: '6px 9px',
                borderRadius: 7,
                border: '1px solid #184a8c',
                background: '#eff6ff',
                color: '#184a8c',
                fontSize: 12,
                fontWeight: 700,
                cursor: 'pointer',
              }}
            >
              Đi
            </button>
            <input
              type="date"
              value={startDateStr}
              onChange={(e) => {
                if (e.target.value) {
                  const [y, m, d] = e.target.value.split('-');
                  setJumpDateInput(`${d}/${m}/${y}`);
                  setCurrentMonday(getMonday(new Date(e.target.value + 'T12:00:00')));
                }
              }}
              title="Chọn nhanh từ lịch"
              style={{
                width: 34,
                padding: '5px 4px',
                borderRadius: 7,
                border: '1px solid #cbd5e1',
                fontSize: 12,
                color: '#0f172a',
                background: '#ffffff',
                outline: 'none',
                cursor: 'pointer',
              }}
            />
          </div>

          {/* Nhãn trạng thái khóa / mở của tuần đang xem */}
          {isEditableWeek ? (
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 700,
                color: '#15803d',
                background: '#dcfce7',
                border: '1px solid #86efac',
                padding: '4px 10px',
                borderRadius: 999,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              ✓ Đang mở xếp lịch & thêm ca CN (OT)
            </span>
          ) : (
            <span
              style={{
                fontSize: 11.5,
                fontWeight: 600,
                color: '#64748b',
                background: '#f1f5f9',
                border: '1px solid #cbd5e1',
                padding: '4px 10px',
                borderRadius: 999,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
              title="Tuần trong quá khứ đã chốt dữ liệu lịch sử chấm công."
            >
              <Lock size={12} /> Lịch sử tuần đã qua
            </span>
          )}
        </div>

        {/* Nhóm Tìm kiếm & Lọc phòng ban */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: 220 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}
            />
            <input
              type="text"
              placeholder="Tìm tên, mã NV, phòng..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '7px 10px 7px 30px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                fontSize: 12.5,
                outline: 'none',
              }}
            />
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Filter size={14} color="#64748b" />
            {isManager ? (
              <span
                style={{
                  padding: '6px 12px',
                  borderRadius: 8,
                  background: '#e0f2fe',
                  color: '#0369a1',
                  fontSize: 12.5,
                  fontWeight: 600,
                  border: '1px solid #bae6fd',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 6,
                }}
              >
                <Building2 size={13} />
                {departments.find((d) => String(d.id) === String(selectedDeptId))?.name ||
                  user?.departmentName ||
                  'Phòng ban của tôi'}
              </span>
            ) : (
              <select
                value={selectedDeptId}
                onChange={(e) => setSelectedDeptId(e.target.value)}
                style={{
                  padding: '7px 10px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  fontSize: 12.5,
                  color: '#0f172a',
                  background: '#ffffff',
                  outline: 'none',
                  minWidth: 185,
                }}
              >
                <option value="">-- Tất cả phòng ban --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>
      </div>

      {/* Ma trận phân ca tuần: Cố định cả Header Thứ/Ngày (top: 0) và Cột Nhân viên (left: 0) */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
          overflowX: 'auto',
          overflowY: 'auto',
          maxHeight: 'calc(100vh - 235px)',
          minHeight: 340,
          position: 'relative',
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'separate', borderSpacing: 0, textAlign: 'left', minWidth: 980 }}>
          <thead>
            <tr>
              <th
                style={{
                  padding: '11px 14px',
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#334155',
                  width: 240,
                  minWidth: 240,
                  position: 'sticky',
                  top: 0,
                  left: 0,
                  background: '#f8fafc',
                  borderBottom: '2px solid #cbd5e1',
                  borderRight: '1px solid #cbd5e1',
                  zIndex: 30,
                }}
              >
                Nhân sự & Phòng ban ({filteredEmployees.length})
              </th>
              {weekDays.map((d) => {
                const dateKey = formatDate(d);
                const isToday = dateKey === formatDate(new Date());
                const isSunday = d.getDay() === 0;
                const isSaturday = d.getDay() === 6;
                const holiday = holidayMap[dateKey];
                return (
                  <th
                    key={dateKey}
                    style={{
                      padding: '9px 8px',
                      fontSize: 12,
                      fontWeight: 700,
                      color: holiday ? '#b91c1c' : isToday ? '#1d4ed8' : isSunday ? '#dc2626' : isSaturday ? '#0369a1' : '#334155',
                      position: 'sticky',
                      top: 0,
                      zIndex: 20,
                      background: holiday ? '#fef2f2' : isToday ? '#eff6ff' : isSunday ? '#fff5f5' : '#f8fafc',
                      borderBottom: '2px solid #cbd5e1',
                      borderLeft: '1px solid #e2e8f0',
                      textAlign: 'center',
                      minWidth: 105,
                    }}
                  >
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'center', gap: 4 }}>
                      <span>{VIETNAMESE_DAYS[d.getDay()]}</span>
                      {isToday && (
                        <span
                          style={{
                            fontSize: 9,
                            background: '#2563eb',
                            color: '#fff',
                            padding: '1px 5px',
                            borderRadius: 99,
                          }}
                        >
                          Hôm nay
                        </span>
                      )}
                    </div>
                    <div style={{ fontSize: 12.5, marginTop: 2, fontWeight: 800 }}>{formatDisplayDate(d)}</div>
                    {holiday && (
                      <div
                        style={{
                          fontSize: 9.5,
                          color: '#b91c1c',
                          background: '#fee2e2',
                          border: '1px solid #fecaca',
                          borderRadius: 4,
                          padding: '1px 4px',
                          fontWeight: 700,
                          marginTop: 2,
                        }}
                        title={`${holiday.name} — Nghỉ hưởng nguyên lương (Đi làm x300%)`}
                      >
                        Lễ: {holiday.name}
                      </div>
                    )}
                    {isSunday && !holiday && (
                      <div style={{ fontSize: 9.5, color: '#ea580c', fontWeight: 600, marginTop: 1 }}>
                        Nghỉ / OT CN
                      </div>
                    )}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: 44, color: '#64748b' }}>
                  Đang tải ma trận phân ca...
                </td>
              </tr>
            ) : filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={8} style={{ textAlign: 'center', padding: 44, color: '#94a3b8' }}>
                  Không tìm thấy nhân viên phù hợp với bộ lọc hiện tại.
                </td>
              </tr>
            ) : (
              filteredEmployees.map((emp) => (
                <tr key={emp.id}>
                  {/* Cột nhân viên cố định bên trái + Hiển thị đầy đủ Phòng ban */}
                  <td
                    style={{
                      padding: '9px 14px',
                      borderRight: '1px solid #cbd5e1',
                      borderBottom: '1px solid #f1f5f9',
                      position: 'sticky',
                      left: 0,
                      background: '#ffffff',
                      zIndex: 10,
                    }}
                  >
                    <div style={{ fontWeight: 700, color: '#0f172a', fontSize: 13, lineHeight: 1.3 }}>{emp.name}</div>
                    <div style={{ fontSize: 11, color: '#64748b', marginTop: 2 }}>
                      <span style={{ color: '#2563eb', fontWeight: 700 }}>{emp.code}</span> • {emp.position || 'Nhân viên'}
                    </div>
                    <div
                      style={{
                        marginTop: 4,
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        fontSize: 10.5,
                        fontWeight: 600,
                        color: '#475569',
                        background: '#f1f5f9',
                        border: '1px solid #e2e8f0',
                        padding: '1px 7px',
                        borderRadius: 5,
                        maxWidth: '100%',
                      }}
                      title={emp.department || 'Chưa phân phòng ban'}
                    >
                      <Building2 size={10} color="#64748b" style={{ flexShrink: 0 }} />
                      <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                        {emp.department || 'Chưa gắn phòng ban'}
                      </span>
                    </div>
                  </td>

                  {/* 7 cột ngày */}
                  {weekDays.map((d) => {
                    const dateStr = formatDate(d);
                    const isToday = dateStr === formatDate(new Date());
                    const isSunday = d.getDay() === 0;
                    const holiday = holidayMap[dateStr];
                    const isLockedCell = dateStr < todayStr;
                    const cellShifts = scheduleListMap.get(`${emp.id}_${dateStr}`) || [];

                    return (
                      <td
                        key={dateStr}
                        onClick={() => !isLockedCell && handleOpenCell(emp, d)}
                        title={
                          isLockedCell
                            ? 'Lịch ngày đã qua (Đã chốt dữ liệu lịch sử)'
                            : holiday
                            ? `Nghỉ Lễ / Tết: ${holiday.name} (100% lương)`
                            : isSunday
                            ? 'Bấm để xếp thêm ca làm việc Chủ Nhật (tự động tính Tăng ca OT)'
                            : cellShifts[0]?.note?.includes('[Tự động từ HĐ')
                            ? `${cellShifts[0].note} — Bấm để điều chỉnh ngoại lệ`
                            : 'Bấm để điều chỉnh ca làm việc'
                        }
                        style={{
                          padding: 6,
                          borderLeft: '1px solid #f1f5f9',
                          borderBottom: '1px solid #f1f5f9',
                          background: holiday
                            ? 'rgba(254, 242, 242, 0.7)'
                            : isToday
                            ? 'rgba(239, 246, 255, 0.45)'
                            : isSunday
                            ? 'rgba(255, 250, 245, 0.45)'
                            : '#ffffff',
                          cursor: isLockedCell ? 'default' : 'pointer',
                          verticalAlign: 'middle',
                          transition: 'background 0.15s ease',
                        }}
                        onMouseEnter={(e) => {
                          if (!isLockedCell) {
                            e.currentTarget.style.backgroundColor = isSunday ? '#ffedd5' : '#eff6ff';
                          }
                        }}
                        onMouseLeave={(e) => {
                          e.currentTarget.style.backgroundColor = holiday
                            ? 'rgba(254, 242, 242, 0.7)'
                            : isToday
                            ? 'rgba(239, 246, 255, 0.45)'
                            : isSunday
                            ? 'rgba(255, 250, 245, 0.45)'
                            : '#ffffff';
                        }}
                      >
                        {holiday && !cellShifts.some((s) => Boolean(s.checkInTime)) ? (
                          <div
                            style={{
                              background: '#fef2f2',
                              border: '1px solid #fecaca',
                              borderRadius: 7,
                              padding: '5px 7px',
                              minHeight: 44,
                              display: 'flex',
                              flexDirection: 'column',
                              justifyContent: 'center',
                              gap: 2,
                            }}
                          >
                            <div style={{ fontSize: 10.5, fontWeight: 800, color: '#b91c1c' }}>
                              🎉 Nghỉ Lễ / Tết
                            </div>
                            <div style={{ fontSize: 9.5, fontWeight: 600, color: '#991b1b', lineHeight: 1.2 }}>
                              {holiday.name}
                            </div>
                            <div style={{ fontSize: 9, fontWeight: 700, color: '#15803d' }}>
                              100% lương
                            </div>
                          </div>
                        ) : cellShifts.length > 0 ? (
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 4 }}>
                            {cellShifts.map((shiftItem) => {
                              const hasLeave = Boolean(shiftItem.leaveType);
                              const palette = hasLeave
                                ? {
                                    bg: '#fdf4ff',
                                    border: '#f0abfc',
                                    titleColor: '#a21caf',
                                    timeColor: '#86198f',
                                    dotColor: '#d946ef',
                                  }
                                : getShiftPalette(shiftItem.shiftName, isSunday);
                              const shortTitle = cleanShiftTitle(shiftItem.shiftName);
                              const sundayOt = isSunday ? parseSundayOtInfo(shiftItem.note) : null;
                              const otHrs = sundayOt ? sundayOt.hours : Math.min(4, calcShiftHours(shiftItem.startTime, shiftItem.endTime));
                              const displayTitle = isSunday ? 'Tăng ca theo giờ' : shortTitle;
                              const displayTimeRange = isSunday && sundayOt ? sundayOt.range : `${shiftItem.startTime} - ${shiftItem.endTime}`;

                              return (
                                <div
                                  key={shiftItem.id}
                                  style={{
                                    background: palette.bg,
                                    border: `1px solid ${palette.border}`,
                                    borderRadius: 7,
                                    padding: '5px 7px',
                                    minHeight: 44,
                                    display: 'flex',
                                    flexDirection: 'column',
                                    justifyContent: 'center',
                                    gap: 2,
                                  }}
                                >
                                  {hasLeave ? (
                                    <div
                                      style={{
                                        fontSize: 9.5,
                                        fontWeight: 800,
                                        color: '#a21caf',
                                        background: '#fae8ff',
                                        padding: '1px 5px',
                                        borderRadius: 4,
                                        alignSelf: 'flex-start',
                                      }}
                                    >
                                      🏖️ Nghỉ phép
                                    </div>
                                  ) : (
                                    isSunday && (
                                      <div
                                        style={{
                                          fontSize: 9.5,
                                          fontWeight: 800,
                                          color: '#c2410c',
                                          display: 'inline-flex',
                                          alignItems: 'center',
                                          gap: 2,
                                        }}
                                      >
                                        <Flame size={10} /> Tăng ca (+{otHrs}h OT)
                                      </div>
                                    )
                                  )}
                                  <div
                                    style={{
                                      fontWeight: 700,
                                      fontSize: 11.5,
                                      color: palette.titleColor,
                                      lineHeight: 1.2,
                                      display: 'flex',
                                      alignItems: 'center',
                                      gap: 4,
                                    }}
                                  >
                                    <span
                                      style={{
                                        width: 6,
                                        height: 6,
                                        borderRadius: '50%',
                                        background: palette.dotColor,
                                        flexShrink: 0,
                                      }}
                                    />
                                    <span>{displayTitle}</span>
                                  </div>
                                  <div style={{ fontSize: 10.5, fontWeight: 600, color: palette.timeColor, paddingLeft: 10 }}>
                                    {displayTimeRange}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        ) : isSunday ? (
                          <div
                            style={{
                              border: isLockedCell ? '1px dashed #e2e8f0' : '1px dashed #fdba74',
                              background: isLockedCell ? '#fafafa' : '#fffaf5',
                              borderRadius: 7,
                              minHeight: 44,
                              display: 'flex',
                              flexDirection: 'column',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: isLockedCell ? '#94a3b8' : '#ea580c',
                              fontSize: 10.5,
                              fontWeight: 600,
                              gap: 1,
                            }}
                          >
                            <span>Nghỉ tuần</span>
                            {!isLockedCell && (
                              <span style={{ fontSize: 9.5, fontWeight: 700, color: '#f97316' }}>+ Xếp OT</span>
                            )}
                          </div>
                        ) : (
                          <div
                            style={{
                              border: '1px dashed #cbd5e1',
                              background: isLockedCell ? '#f8fafc' : '#ffffff',
                              borderRadius: 7,
                              minHeight: 44,
                              display: 'flex',
                              alignItems: 'center',
                              justifyContent: 'center',
                              color: '#94a3b8',
                              fontSize: 11,
                            }}
                          >
                            {isLockedCell ? <span style={{ fontSize: 10 }}>Trống</span> : <Plus size={14} />}
                          </div>
                        )}
                      </td>
                    );
                  })}
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {/* Modal Phân ca đơn lẻ */}
      <Modal
        open={cellModalOpen}
        onClose={() => setCellModalOpen(false)}
        title={
          selectedCell?.isSunday
            ? 'Xếp Ca Làm Thêm Chủ Nhật (Tính Tăng Ca OT)'
            : selectedCell?.existing
            ? 'Điều Chỉnh Ca Làm Việc'
            : 'Gán Ca Làm Việc'
        }
      >
        {selectedCell && (
          <form onSubmit={handleSaveCell} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            <div style={{ background: '#f8fafc', padding: 12, borderRadius: 8, fontSize: 13, border: '1px solid #e2e8f0' }}>
              <div>
                <strong>Nhân viên:</strong> {selectedCell.emp.name} ({selectedCell.emp.code})
              </div>
              <div style={{ marginTop: 4, color: '#475569' }}>
                <strong>Phòng ban:</strong> {selectedCell.emp.department || 'Chưa gắn phòng ban'}
              </div>
              <div style={{ marginTop: 4 }}>
                <strong>Ngày áp dụng:</strong> {formatVNFullDate(selectedCell.date)}{' '}
                {selectedCell.isSunday && (
                  <span style={{ color: '#c2410c', fontWeight: 700 }}>(Chủ Nhật - Ngày nghỉ tuần)</span>
                )}
              </div>
            </div>

            {selectedCell.isSunday && (
              <div
                style={{
                  background: '#fff7ed',
                  border: '1px solid #fdba74',
                  borderRadius: 8,
                  padding: '10px 12px',
                  fontSize: 12.5,
                  color: '#9a3412',
                  lineHeight: 1.5,
                }}
              >
                <strong style={{ display: 'flex', alignItems: 'center', gap: 5, color: '#c2410c', marginBottom: 2 }}>
                  <Flame size={14} /> Tự động ghi nhận Tăng ca (OT 200% lương)
                </strong>
                Chủ Nhật là ngày nghỉ hàng tuần theo quy chế công ty. Khi xếp tăng ca Chủ Nhật, hệ thống chỉ áp dụng theo giờ cố định{' '}
                <strong>+2 giờ</strong> hoặc <strong>+4 giờ</strong> (hiện chọn: <strong>+{Number(customOtHours) === 2 ? 2 : 4} giờ OT</strong>) và tính hệ số{' '}
                <strong>200%</strong> trong Bảng lương của nhân viên.
              </div>
            )}

            {!selectedCell.isSunday && (
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                  Chọn Ca Làm Việc:
                </label>
                <select
                  value={selectedShiftId}
                  onChange={(e) => setSelectedShiftId(e.target.value)}
                  required
                  style={{ width: '100%', padding: '9px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
                >
                  {shifts.map((s) => (
                    <option key={s.id} value={s.id}>
                      {cleanShiftTitle(s.name)} ({s.startTime} - {s.endTime})
                    </option>
                  ))}
                </select>
              </div>
            )}

            {selectedCell.isSunday && (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#9a3412', marginBottom: 6 }}>
                    Chọn số giờ Tăng ca Chủ Nhật (chỉ áp dụng 2 giờ hoặc 4 giờ):
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                    {['2', '4'].map((h) => (
                      <button
                        key={h}
                        type="button"
                        onClick={() => setCustomOtHours(h)}
                        style={{
                          padding: '8px 20px',
                          borderRadius: 8,
                          border: customOtHours === h ? '2px solid #ea580c' : '1px solid #fdba74',
                          background: customOtHours === h ? '#ffedd5' : '#ffffff',
                          color: customOtHours === h ? '#9a3412' : '#475569',
                          fontWeight: 800,
                          fontSize: 13.5,
                          cursor: 'pointer',
                        }}
                      >
                        +{h} giờ OT
                      </button>
                    ))}
                  </div>
                </div>

                <div>
                  <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#9a3412', marginBottom: 6 }}>
                    Chọn giờ bắt đầu (hệ thống tự tính giờ kết thúc theo số giờ OT):
                  </label>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                    <input
                      type="time"
                      value={otStartTime}
                      onChange={(e) => setOtStartTime(e.target.value || '08:00')}
                      required
                      style={{
                        padding: '7px 10px',
                        borderRadius: 8,
                        border: '1px solid #fdba74',
                        fontSize: 13.5,
                        fontWeight: 700,
                        color: '#9a3412',
                        background: '#ffffff',
                      }}
                    />
                    {['08:00', '13:00', '18:00'].map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setOtStartTime(t)}
                        style={{
                          padding: '6px 10px',
                          borderRadius: 7,
                          border: otStartTime === t ? '1.5px solid #ea580c' : '1px solid #fdba74',
                          background: otStartTime === t ? '#ffedd5' : '#ffffff',
                          color: '#9a3412',
                          fontSize: 12,
                          fontWeight: 700,
                          cursor: 'pointer',
                        }}
                      >
                        {t}
                      </button>
                    ))}
                    <span
                      style={{
                        marginLeft: 'auto',
                        fontSize: 13,
                        fontWeight: 800,
                        color: '#c2410c',
                        background: '#ffedd5',
                        border: '1px solid #fdba74',
                        padding: '6px 12px',
                        borderRadius: 8,
                      }}
                    >
                      Khung giờ: {otStartTime} - {calcOtEndTime(otStartTime, Number(customOtHours) === 2 ? 2 : 4)}
                    </span>
                  </div>
                </div>
              </div>
            )}

            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                Ghi chú công việc (tùy chọn):
              </label>
              <input
                placeholder={
                  selectedCell.isSunday
                    ? 'VD: Trực dự án / hỗ trợ khách hàng cuối tuần...'
                    : 'VD: Đổi sang ca sáng tuần tới...'
                }
                value={cellNote}
                onChange={(e) => setCellNote(e.target.value)}
                style={{ width: '100%', padding: '8px 12px', borderRadius: 8, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
            </div>

            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
              {selectedCell.existing ? (
                <button
                  type="button"
                  onClick={handleDeleteCell}
                  style={{
                    background: '#fef2f2',
                    color: '#dc2626',
                    border: '1px solid #fecaca',
                    padding: '8px 14px',
                    borderRadius: 8,
                    cursor: 'pointer',
                    fontSize: 13,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Trash2 size={14} /> Hủy ca này
                </button>
              ) : (
                <div />
              )}

              <div style={{ display: 'flex', gap: 10 }}>
                <Button variant="secondary" onClick={() => setCellModalOpen(false)}>
                  Đóng
                </Button>
                <Button type="submit" disabled={savingCell}>
                  {savingCell ? 'Đang lưu...' : selectedCell.isSunday ? 'Lưu ca & Tính OT' : 'Lưu phân ca'}
                </Button>
              </div>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Điều chỉnh ca theo khoảng ngày */}
      <Modal
        open={bulkModalOpen}
        onClose={() => setBulkModalOpen(false)}
        title="Điều Chỉnh Ca Làm Việc Theo Khoảng Ngày (Thứ 2 - Thứ 7)"
      >
        <form onSubmit={handleSaveBulk} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          <div
            style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: 8,
              padding: '9px 12px',
              fontSize: 12.5,
              color: '#1e40af',
            }}
          >
            📌 Ca chuẩn đã được hệ thống <strong>tự động tạo theo Hợp đồng lao động</strong>. Dùng form này khi cần đổi ca hàng loạt trong một khoảng ngày (từ {formatVNFullDate(todayStr)} trở đi, bỏ qua Chủ Nhật).
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 10 }}>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                Từ ngày:
              </label>
              <input
                type="date"
                min={todayStr}
                value={bulkStartDate}
                onChange={(e) => setBulkStartDate(e.target.value)}
                required
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
                Đến ngày:
              </label>
              <input
                type="date"
                min={bulkStartDate || todayStr}
                value={bulkEndDate}
                onChange={(e) => setBulkEndDate(e.target.value)}
                required
                style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
              />
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
              Chọn Ca Làm Việc:
            </label>
            <select
              value={bulkShiftId}
              onChange={(e) => setBulkShiftId(e.target.value)}
              required
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
            >
              {shifts.map((s) => (
                <option key={s.id} value={s.id}>
                  {cleanShiftTitle(s.name)} ({s.startTime} - {s.endTime})
                </option>
              ))}
            </select>
          </div>

          {/* Chọn nhân viên */}
          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
                Chọn nhân viên áp dụng ({bulkEmpIds.length}/{filteredEmployees.length}):
              </label>
              <button
                type="button"
                onClick={toggleSelectAllEmp}
                style={{
                  background: 'none',
                  border: 'none',
                  color: '#2563eb',
                  fontSize: 12,
                  fontWeight: 600,
                  cursor: 'pointer',
                }}
              >
                {bulkEmpIds.length === filteredEmployees.length ? 'Bỏ chọn tất cả' : 'Chọn tất cả'}
              </button>
            </div>

            <div
              style={{
                maxHeight: 180,
                overflowY: 'auto',
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                padding: '8px 10px',
                display: 'flex',
                flexDirection: 'column',
                gap: 6,
                background: '#f8fafc',
              }}
            >
              {filteredEmployees.map((emp) => (
                <label
                  key={emp.id}
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                    fontSize: 13,
                    cursor: 'pointer',
                    padding: '3px 0',
                  }}
                >
                  <input
                    type="checkbox"
                    checked={bulkEmpIds.includes(emp.id)}
                    onChange={() => toggleSelectEmp(emp.id)}
                  />
                  <span>
                    <strong>{emp.name}</strong> ({emp.code}) • {emp.department || 'Chưa phân phòng'}
                  </span>
                </label>
              ))}
            </div>
          </div>

          <div>
            <label style={{ display: 'block', fontSize: 12.5, fontWeight: 600, color: '#334155', marginBottom: 4 }}>
              Ghi chú chung:
            </label>
            <input
              placeholder="VD: Phân ca hành chính tuần mới..."
              value={bulkNote}
              onChange={(e) => setBulkNote(e.target.value)}
              style={{ width: '100%', padding: '8px 10px', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 13 }}
            />
          </div>

          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 10 }}>
            <Button variant="secondary" onClick={() => setBulkModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" disabled={savingBulk}>
              {savingBulk ? 'Đang cập nhật...' : 'Áp dụng khoảng ngày'}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
