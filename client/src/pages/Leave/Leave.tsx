import React, { useEffect, useState } from 'react';
import {
  CalendarOff,
  Clock,
  CheckCircle2,
  AlertTriangle,
  Calendar,
  Sparkles,
  Info,
  ShieldAlert,
  Upload,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import {
  getLeaveRequests,
  getMyLeaveQuota,
  LeaveQuotaSummary,
  createLeaveRequest,
  approveLeaveRequest,
  rejectLeaveRequest,
  cancelLeaveRequest,
  revokeLeaveRequest,
} from '../../services/leaveApi';
import Table, { Column } from '../../components/Table/Table';
import Button from '../../components/Button/Button';
import Modal from '../../components/Modal/Modal';
import { useAuthStore } from '../../store/authStore';
import { LeaveRequest, LeaveStatus, Employee } from '../../types';
import { emitSystemNotification } from '../../utils/notificationService';
import { getLaborPolicy, LaborPolicyConfig } from '../../services/policyApi';
import { getEmployees } from '../../services/employeeApi';

const LEAVE_TYPES = [
  'Nghỉ phép năm',
  'Nghỉ việc riêng hưởng lương (Cưới hỏi, Tang chế)',
  'Nghỉ không hưởng lương',
  'Nghỉ chế độ BHXH (Ốm đau, Thai sản)',
];

const emptyForm = {
  employeeId: '',
  type: 'Nghỉ phép năm',
  fromDate: '',
  toDate: '',
  reason: '',
  isRetroactive: false,
  verificationProof: '',
  proofImage: '',
};

function compressImageToDataUrl(file: File, maxDim = 900, quality = 0.72): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width >= height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) return resolve(String(reader.result || ''));
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', quality));
      };
      img.onerror = () => reject(new Error('Không thể đọc file ảnh minh chứng.'));
      img.src = String(reader.result || '');
    };
    reader.onerror = () => reject(new Error('Lỗi đọc file ảnh.'));
    reader.readAsDataURL(file);
  });
}

function classifyLeaveUi(rawType: string): 'annual_paid' | 'special_paid' | 'social_insurance' | 'unpaid' {
  const t = String(rawType || '').toLowerCase();
  if (t.includes('việc riêng') || t.includes('điều 115') || t.includes('cưới') || t.includes('tang')) return 'special_paid';
  if (t.includes('bhxh') || t.includes('ốm') || t.includes('thai sản') || t.includes('chế độ')) return 'social_insurance';
  if (t.includes('không lương') || t.includes('không hưởng lương')) return 'unpaid';
  return 'annual_paid';
}

function countWorkingDaysClient(fromStr: string, toStr: string, holidaySet: Set<string>): number {
  if (!fromStr || !toStr || toStr < fromStr) return 0;
  const [sy, sm, sd] = fromStr.split('-').map(Number);
  const [ey, em, ed] = toStr.split('-').map(Number);
  const start = new Date(sy, (sm || 1) - 1, sd || 1, 12, 0, 0);
  const end = new Date(ey, (em || 1) - 1, ed || 1, 12, 0, 0);
  let count = 0;
  for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
    if (d.getDay() === 0) continue; // Chủ Nhật
    const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    if (holidaySet.has(ds)) continue; // Ngày nghỉ Lễ
    count++;
  }
  return count;
}

function addDaysToDateStr(dateStr: string, daysToAdd: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + daysToAdd, 12, 0, 0);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export default function Leave() {
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [quota, setQuota] = useState<LeaveQuotaSummary | null>(null);
  const [policy, setPolicy] = useState<LaborPolicyConfig | null>(null);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [detailLeave, setDetailLeave] = useState<LeaveRequest | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const isHrOrAdmin = role === 'admin' || role === 'hr';
  const canApprove = role === 'admin' || role === 'hr' || role === 'manager';

  const load = () => {
    getLeaveRequests().then(setRequests).catch(() => setRequests([]));
    getMyLeaveQuota().then(setQuota).catch(() => setQuota(null));
  };

  useEffect(() => {
    load();
    getLaborPolicy().then(setPolicy).catch(() => {});
    if (isHrOrAdmin) {
      getEmployees().then(setEmployees).catch(() => setEmployees([]));
    }
  }, [isHrOrAdmin]);

  const holidaySet = new Set((policy?.holidays || []).map((h) => h.date));
  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const tomorrowStr = addDaysToDateStr(todayStr, 1);

  const annualQuota = quota ? quota.annualQuota : 12;
  const usedAnnualDays = quota ? quota.usedAnnualDays : 0;
  const remainingAnnualDays = quota ? quota.remainingAnnualDays : 12;
  const usedUnpaidDays = quota ? quota.usedUnpaidDays : 0;

  // Tổng số đơn chờ duyệt & các đơn sắp tới ngày nghỉ trong vòng 5 ngày (nhắc duyệt trước 3-5 ngày)
  const pendingRequests = requests.filter((r) => r.status === 'cho_duyet');
  const pendingRequestsCount = pendingRequests.length;
  const urgentPendingRequests = pendingRequests.filter((r) => {
    const fStr = String(r.fromDate || '').slice(0, 10);
    if (!fStr) return false;
    const diff = Math.round((new Date(fStr + 'T12:00:00').getTime() - new Date(todayStr + 'T12:00:00').getTime()) / (1000 * 3600 * 24));
    return diff <= 5;
  });

  // Tính số ngày làm việc thực tế của form đang tạo (loại Chủ Nhật & Ngày lễ)
  const formCalendarDays =
    form.fromDate && form.toDate && new Date(form.toDate) >= new Date(form.fromDate)
      ? Math.round((new Date(form.toDate).getTime() - new Date(form.fromDate).getTime()) / (1000 * 3600 * 24)) + 1
      : 0;
  const formLeaveDays = countWorkingDaysClient(form.fromDate, form.toDate, holidaySet);
  const excludedOffDays = Math.max(0, formCalendarDays - formLeaveDays);

  const formCategory = classifyLeaveUi(form.type);
  const isAnnualPaidType = formCategory === 'annual_paid';
  const requiresProofImage = formCategory === 'special_paid' || formCategory === 'social_insurance';
  const isRetroactiveMode = Boolean(isHrOrAdmin && form.isRetroactive);
  const shortNotice = policy?.internalRules?.noticeShortLeaveDays ?? 1;
  const longNotice = policy?.internalRules?.noticeLongLeaveDays ?? 3;
  const requiredNoticeDays = isAnnualPaidType && !isRetroactiveMode ? (formLeaveDays >= 3 ? longNotice : shortNotice) : 0;
  // Mặc định khóa ngày quá khứ cho TẤT CẢ mọi người; chỉ mở khi HR/Admin chủ động bật chế độ Ghi nhận nghỉ hồi tố có căn cứ xác minh
  const minAllowedFromDate = isRetroactiveMode ? '' : isAnnualPaidType ? tomorrowStr : todayStr;
  const advanceDaysGiven =
    form.fromDate
      ? Math.round(
          (new Date(form.fromDate + 'T12:00:00').getTime() - new Date(todayStr + 'T12:00:00').getTime()) /
            (1000 * 3600 * 24)
        )
      : 0;
  const isNoticeTooShort = !isRetroactiveMode && isAnnualPaidType && Boolean(form.fromDate) && advanceDaysGiven < requiredNoticeDays;
  const isExceedingQuota =
    !isRetroactiveMode && isAnnualPaidType && (remainingAnnualDays <= 0 || (formLeaveDays > 0 && formLeaveDays > remainingAnnualDays));

  const handleApprove = async (id: number) => {
    try {
      const targetReq = requests.find((r) => r.id === id);
      await approveLeaveRequest(id);
      emitSystemNotification({
        title: 'Đã PHÊ DUYỆT đơn nghỉ phép',
        message: `Đơn xin nghỉ của ${targetReq?.employeeName || 'nhân viên'} (${targetReq?.type || 'Nghỉ phép'}) đã được phê duyệt thành công.`,
        type: 'leave',
        link: '/leave',
      });
      load();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Duyệt thất bại.');
    }
  };

  const handleReject = async (id: number) => {
    const reason = window.prompt('Nhập lý do từ chối đơn nghỉ phép (bắt buộc):');
    if (reason === null) return;
    if (!reason.trim()) {
      alert('Vui lòng nhập lý do từ chối cụ thể để nhân viên nắm rõ!');
      return;
    }
    try {
      const targetReq = requests.find((r) => r.id === id);
      await rejectLeaveRequest(id, reason.trim());
      emitSystemNotification({
        title: 'Đã TỪ CHỐI đơn nghỉ phép',
        message: `Đơn xin nghỉ của ${targetReq?.employeeName || 'nhân viên'} đã bị từ chối.${reason ? ' Lý do: ' + reason : ''}`,
        type: 'leave',
        link: '/leave',
      });
      load();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Từ chối thất bại.');
    }
  };

  const handleCancel = async (id: number) => {
    if (!window.confirm('Bạn có chắc muốn hủy đơn xin nghỉ phép đang chờ duyệt này?')) return;
    try {
      await cancelLeaveRequest(id);
      load();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Hủy đơn thất bại.');
    }
  };

  const handleRevoke = async (id: number) => {
    const reason = window.prompt('Lý do thu hồi đơn đã duyệt (ví dụ: nghỉ không đúng lý do / duyệt nhầm):');
    if (reason === null) return;
    try {
      const targetReq = requests.find((r) => r.id === id);
      await revokeLeaveRequest(id, reason);
      emitSystemNotification({
        title: 'Đã THU HỒI đơn nghỉ phép',
        message: `Đơn nghỉ của ${targetReq?.employeeName || 'nhân viên'} đã được thu hồi và hoàn lại quỹ phép.${reason ? ' Lý do: ' + reason : ''}`,
        type: 'leave',
        link: '/leave',
      });
      load();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Thu hồi đơn thất bại.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.fromDate || !form.toDate) {
      alert('Vui lòng chọn đầy đủ Từ ngày và Đến ngày nghỉ thực tế.');
      return;
    }
    if (!isRetroactiveMode && form.fromDate < todayStr) {
      alert('Không thể chọn ngày bắt đầu nghỉ trong quá khứ. Vui lòng chọn từ hôm nay trở đi.');
      return;
    }
    if (isRetroactiveMode && form.fromDate < todayStr && !form.verificationProof.trim()) {
      alert('Vui lòng nhập Căn cứ xác minh (VD: Giấy khám bệnh, xác nhận của Trưởng phòng...) cho đơn nghỉ hồi tố!');
      return;
    }
    if (new Date(form.fromDate) > new Date(form.toDate)) {
      alert('Ngày bắt đầu phải trước ngày kết thúc.');
      return;
    }
    if (formLeaveDays <= 0) {
      alert('Khoảng ngày bạn chọn chỉ rơi vào Chủ Nhật hoặc Ngày nghỉ Lễ (đã được nghỉ hưởng nguyên lương), không cần tạo đơn.');
      return;
    }
    if (isNoticeTooShort) {
      alert(`Theo Quy chế nội bộ công ty, đơn "Nghỉ phép năm" ${formLeaveDays} ngày làm việc phải gửi trước tối thiểu ${requiredNoticeDays} ngày so với ngày bắt đầu nghỉ!`);
      return;
    }
    if (isExceedingQuota) {
      alert(`Quỹ phép năm theo hợp đồng chỉ còn ${remainingAnnualDays}/${annualQuota} ngày. Vui lòng giảm số ngày hoặc chọn "Nghỉ không hưởng lương"!`);
      return;
    }
    if (requiresProofImage && !form.proofImage) {
      alert(
        formCategory === 'social_insurance'
          ? 'Vui lòng tải lên ảnh minh chứng (Giấy ra viện / Giấy chứng nhận nghỉ việc hưởng BHXH)!'
          : 'Vui lòng tải lên ảnh minh chứng cho đơn Nghỉ việc riêng hưởng lương (Thiệp cưới / Giấy xác nhận tang chế...)!'
      );
      return;
    }

    setSaving(true);
    try {
      const payload: any = {
        type: form.type,
        fromDate: form.fromDate,
        toDate: form.toDate,
        reason: form.reason,
      };
      if (form.proofImage) {
        payload.proofImage = form.proofImage;
      }
      if (isHrOrAdmin && form.employeeId) {
        payload.employeeId = Number(form.employeeId);
      }
      if (isRetroactiveMode) {
        payload.isRetroactive = true;
        payload.verificationProof = form.verificationProof.trim();
      }
      await createLeaveRequest(payload);
      emitSystemNotification({
        title: 'Đã tạo đơn xin nghỉ phép mới',
        message: `Đơn xin ${form.type} (${form.fromDate} đến ${form.toDate}, ${formLeaveDays} ngày) đã được gửi và đang chờ duyệt.`,
        type: 'leave',
        link: '/leave',
      });
      load();
      setModalOpen(false);
      setForm(emptyForm);
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Có lỗi xảy ra.');
    } finally {
      setSaving(false);
    }
  };

  const columns: Column<LeaveRequest>[] = [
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
      render: (row) => (
        <span style={{ fontWeight: 600, color: '#0f172a' }}>{row.employeeName || 'Nhân viên'}</span>
      ),
    },
    {
      key: 'type',
      label: 'Loại nghỉ',
      render: (row) => {
        const cat = classifyLeaveUi(row.type || '');
        const styleMap = {
          annual_paid: { bg: '#eff6ff', color: '#1e40af', border: '#bfdbfe' },
          special_paid: { bg: '#ecfdf5', color: '#065f46', border: '#a7f3d0' },
          social_insurance: { bg: '#f5f3ff', color: '#5b21b6', border: '#ddd6fe' },
          unpaid: { bg: '#fef3c7', color: '#92400e', border: '#fde68a' },
        }[cat];
        return (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setDetailLeave(row);
            }}
            title="Bấm để xem chi tiết chế độ nghỉ"
            style={{
              background: styleMap.bg,
              color: styleMap.color,
              border: `1px solid ${styleMap.border}`,
              padding: '3px 9px',
              borderRadius: 6,
              fontSize: 12,
              fontWeight: 600,
              cursor: 'pointer',
              textAlign: 'left',
            }}
          >
            {row.type}
          </button>
        );
      },
    },
    { key: 'fromDate', label: 'Từ ngày' },
    { key: 'toDate', label: 'Đến ngày' },
    {
      key: 'reason',
      label: 'Lý do / Ghi chú',
      render: (row) => (
        <div style={{ maxWidth: 260, fontSize: 12.5, color: '#475569' }} title={row.reason || ''}>
          {row.reason?.includes('[VƯỢT ĐỊNH MỨC') ? (
            <div>
              <span
                style={{
                  color: '#dc2626',
                  fontWeight: 700,
                  background: '#fef2f2',
                  padding: '1px 5px',
                  borderRadius: 4,
                  fontSize: 11,
                  display: 'inline-block',
                  marginBottom: 3,
                }}
              >
                ⚠️ Vượt định mức tháng
              </span>
              <div>{row.reason.replace(/\[VƯỢT ĐỊNH MỨC.*?\]/, '').trim()}</div>
            </div>
          ) : (
            row.reason || '--'
          )}
          {row.status === 'tu_choi' && (row as any).reject_reason && (
            <div style={{ marginTop: 4, fontSize: 11.5, color: '#b91c1c', fontWeight: 600 }}>
              Lý do từ chối/thu hồi: {(row as any).reject_reason}
            </div>
          )}
          {row.proofImage && (
            <div
              style={{
                marginTop: 4,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
                fontSize: 11,
                fontWeight: 700,
                color: '#1d4ed8',
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                padding: '1px 7px',
                borderRadius: 5,
              }}
            >
              <ImageIcon size={11} /> Có ảnh minh chứng (bấm dòng để xem)
            </div>
          )}
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Trạng thái',
      render: (row) => {
        const fromStr = String(row.fromDate || '').slice(0, 10);
        const toStr = String(row.toDate || '').slice(0, 10);
        const isOverduePending = row.status === 'cho_duyet' && toStr < todayStr;
        const isOngoingPending = row.status === 'cho_duyet' && fromStr <= todayStr && toStr >= todayStr;
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
            <StatusBadge status={row.status} />
            {isOverduePending ? (
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: '#b91c1c',
                  background: '#fee2e2',
                  border: '1px solid #fecaca',
                  padding: '1px 6px',
                  borderRadius: 4,
                }}
              >
                Quá hạn duyệt
              </span>
            ) : isOngoingPending ? (
              <span
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  color: '#b45309',
                  background: '#ffedd5',
                  border: '1px solid #fdba74',
                  padding: '1px 6px',
                  borderRadius: 4,
                }}
              >
                Đang diễn ra (chờ duyệt)
              </span>
            ) : null}
          </div>
        );
      },
    },
    {
      key: 'actions',
      label: 'Thao tác',
      render: (row: LeaveRequest) => {
        const isOverduePending = row.status === 'cho_duyet' && String(row.toDate || '').slice(0, 10) < todayStr;
        const canApproveThisRow = canApprove && (!isOverduePending || isHrOrAdmin);
        return (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {canApprove && row.status === 'cho_duyet' && (
            <>
              {canApproveThisRow && (
                <Button
                  variant="secondary"
                  onClick={(e) => {
                    e.stopPropagation();
                    handleApprove(row.id);
                  }}
                >
                  {isOverduePending ? '✓ Duyệt bù (HR)' : '✓ Duyệt'}
                </Button>
              )}
              <Button
                variant="danger"
                onClick={(e) => {
                  e.stopPropagation();
                  handleReject(row.id);
                }}
              >
                ✗ Từ chối
              </Button>
            </>
          )}
          {row.status === 'cho_duyet' && (role === 'employee' || canApprove) && !isOverduePending && (
            <Button
              variant="secondary"
              onClick={(e) => {
                e.stopPropagation();
                handleCancel(row.id);
              }}
              style={{ fontSize: 12 }}
            >
              Hủy đơn
            </Button>
          )}
          {canApprove && row.status === 'da_duyet' && (
            <Button
              variant="danger"
              onClick={(e) => {
                e.stopPropagation();
                handleRevoke(row.id);
              }}
              style={{ fontSize: 12 }}
            >
              ↩ Thu hồi
            </Button>
          )}
        </div>
        );
      },
    },
  ];

  return (
    <div>
      {/* Top Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px 0', color: '#111827' }}>
            {role === 'employee'
              ? 'Đơn xin nghỉ phép cá nhân'
              : role === 'manager' && user?.departmentName
              ? `Quản lý nghỉ phép — Bộ phận: ${user.departmentName}`
              : 'Quản lý nghỉ phép & Phê duyệt đơn'}
          </h1>
          <p style={{ color: '#6b7280', margin: '0 0 4px 0', fontSize: 14 }}>
            {role === 'employee'
              ? 'Theo dõi quỹ 12 ngày phép năm theo Hợp đồng và gửi đơn xin nghỉ trực tuyến'
              : 'Quản lý quỹ phép năm theo Hợp đồng và phê duyệt đơn xin nghỉ của nhân viên'}
          </p>
        </div>
        <Button
          onClick={() => {
            setForm(emptyForm);
            setModalOpen(true);
          }}
        >
          + Tạo đơn nghỉ phép
        </Button>
      </div>

      {/* BANNER THÔNG BÁO DUYỆT PHÉP TRƯỚC 3-5 NGÀY */}
      <div
        style={{
          padding: '12px 16px',
          borderRadius: 10,
          marginBottom: 16,
          background: canApprove && urgentPendingRequests.length > 0 ? '#fffbeb' : '#f0f9ff',
          border: `1px solid ${canApprove && urgentPendingRequests.length > 0 ? '#fcd34d' : '#bae6fd'}`,
          color: canApprove && urgentPendingRequests.length > 0 ? '#92400e' : '#0c4a6e',
          fontSize: 13,
          display: 'flex',
          alignItems: 'center',
          gap: 10,
        }}
      >
        <Clock size={18} style={{ flexShrink: 0 }} />
        <div>
          <strong>Thông báo quy trình duyệt phép (Trước 3–5 ngày):</strong>{' '}
          {canApprove ? (
            urgentPendingRequests.length > 0 ? (
              <span>
                Hiện có <strong>{urgentPendingRequests.length} đơn đang chờ duyệt</strong> sắp tới ngày nghỉ trong vòng 5 ngày tới — Quản lý / HR vui lòng xét duyệt sớm trước 3–5 ngày để nhân viên chủ động sắp xếp công việc!
              </span>
            ) : (
              <span>
                Mọi đơn xin nghỉ cần được Quản lý / HR xem xét phê duyệt <strong>trước ngày bắt đầu nghỉ từ 3–5 ngày</strong> (bắt buộc nêu rõ lý do nếu Từ chối).
              </span>
            )
          ) : (
            <span>
              Đơn xin nghỉ phép sẽ được Quản lý / HR xét duyệt <strong>trước ngày nghỉ 3–5 ngày</strong>. Theo <em>Quy chế nội bộ công ty</em>, nghỉ phép năm 1–2 ngày cần gửi trước ≥ {shortNotice} ngày, từ 3 ngày trở lên gửi trước ≥ {longNotice} ngày (tự động loại trừ Chủ Nhật & Ngày nghỉ Lễ).
            </span>
          )}
        </div>
      </div>

      {/* KPI STATS: QUỸ 12 NGÀY PHÉP NĂM THEO HỢP ĐỒNG & NGHỈ KHÔNG LƯƠNG */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
          marginBottom: 20,
        }}
      >
        {/* Card 1: Quỹ phép năm theo Hợp đồng */}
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
              Quỹ phép năm {quota?.year || now.getFullYear()} (Hợp đồng)
            </span>
            <div style={{ padding: 6, background: '#eff6ff', borderRadius: 8, color: '#2563eb' }}>
              <Calendar size={16} />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#0f172a' }}>
            {annualQuota} <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày / năm</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            {quota?.contractCode ? `Theo HĐ ${quota.contractCode}` : 'Điều 113 BLLĐ 2019 (hưởng 100% lương)'}
          </div>
        </div>

        {/* Card 2: Đã nghỉ phép năm */}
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
              Phép năm đã sử dụng
            </span>
            <div style={{ padding: 6, background: '#fef3c7', borderRadius: 8, color: '#d97706' }}>
              <Clock size={16} />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#d97706' }}>
            {usedAnnualDays} / {annualQuota}{' '}
            <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày (đã duyệt)</span>
          </div>
          <div style={{ fontSize: 11, color: '#64748b', marginTop: 3 }}>
            Đang chờ duyệt: <strong>{quota?.pendingAnnualDays || 0} ngày</strong> (chưa trừ vào phép đã dùng)
          </div>
          <div
            style={{
              height: 6,
              background: '#f1f5f9',
              borderRadius: 999,
              marginTop: 8,
              overflow: 'hidden',
            }}
          >
            <div
              style={{
                height: '100%',
                width: `${annualQuota > 0 ? Math.min(100, (usedAnnualDays / annualQuota) * 100) : 100}%`,
                background: usedAnnualDays >= annualQuota ? '#ef4444' : '#f59e0b',
                borderRadius: 999,
              }}
            />
          </div>
        </div>

        {/* Card 3: Số ngày phép còn lại */}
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
              Phép năm còn lại
            </span>
            <div
              style={{
                padding: 6,
                background: remainingAnnualDays > 0 ? '#f0fdf4' : '#fef2f2',
                borderRadius: 8,
                color: remainingAnnualDays > 0 ? '#16a34a' : '#dc2626',
              }}
            >
              {remainingAnnualDays > 0 ? <CheckCircle2 size={16} /> : <AlertTriangle size={16} />}
            </div>
          </div>
          <div
            style={{
              fontSize: 22,
              fontWeight: 700,
              color: remainingAnnualDays > 0 ? '#16a34a' : '#dc2626',
            }}
          >
            {remainingAnnualDays}{' '}
            <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            {remainingAnnualDays > 0
              ? `Nghỉ không lương trong năm: ${usedUnpaidDays} ngày`
              : 'Đã hết phép năm → Chọn Nghỉ không lương'}
          </div>
        </div>

        {/* Card 4: Đơn chờ duyệt */}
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
              Đơn đang chờ duyệt
            </span>
            <div style={{ padding: 6, background: '#f5f3ff', borderRadius: 8, color: '#7c3aed' }}>
              <Sparkles size={16} />
            </div>
          </div>
          <div style={{ fontSize: 22, fontWeight: 700, color: '#7c3aed' }}>
            {pendingRequestsCount} <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>đơn</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>
            {canApprove ? 'Cần bạn phê duyệt' : 'Đang chờ Quản lý duyệt'}
          </div>
        </div>
      </div>

      {/* Main Table — bấm thẳng vào dòng để xem chi tiết & ảnh minh chứng */}
      <Table columns={columns} data={requests} onRowClick={(row) => setDetailLeave(row)} />

      {/* Modal Tạo đơn xin nghỉ */}
      <Modal
        open={modalOpen}
        title="Tạo đơn xin nghỉ phép / việc riêng"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" form="leave-form" disabled={saving}>
              {saving ? 'Đang gửi...' : 'Gửi đơn xin nghỉ'}
            </Button>
          </>
        }
      >
        <form
          id="leave-form"
          onSubmit={handleSubmit}
          style={{ display: 'flex', flexDirection: 'column', gap: 14 }}
        >
          {/* Thông báo quỹ phép năm theo Hợp đồng & quy định báo trước */}
          <div
            style={{
              padding: '10px 14px',
              borderRadius: 8,
              background: isExceedingQuota || isNoticeTooShort ? '#fef2f2' : '#eff6ff',
              border: `1px solid ${isExceedingQuota || isNoticeTooShort ? '#fecaca' : '#bfdbfe'}`,
              color: isExceedingQuota || isNoticeTooShort ? '#b91c1c' : '#1e40af',
              fontSize: 12.5,
              display: 'flex',
              alignItems: 'flex-start',
              gap: 8,
            }}
          >
            {isExceedingQuota || isNoticeTooShort ? (
              <ShieldAlert size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            ) : (
              <Info size={18} style={{ flexShrink: 0, marginTop: 1 }} />
            )}
            <div>
              {isAnnualPaidType ? (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>
                    Quỹ phép năm {quota?.year || now.getFullYear()}: {remainingAnnualDays}/{annualQuota} ngày còn lại
                    {quota?.seniorityBonus ? ` (gồm +${quota.seniorityBonus} ngày thâm niên)` : ''}
                    {quota?.proratedMonths && quota.proratedMonths < 12 ? ` (tính tỷ lệ ${quota.proratedMonths}/12 tháng)` : ''}
                  </div>
                  <div>
                    <em>Quy chế nội bộ:</em> Nghỉ <strong>1–2 ngày</strong> báo trước ≥ <strong>{shortNotice} ngày</strong>; từ{' '}
                    <strong>3 ngày</strong> báo trước ≥ <strong>{longNotice} ngày</strong>. Quản lý duyệt trước <strong>3–5 ngày</strong>. Tự động loại trừ Chủ Nhật & Ngày nghỉ Lễ.
                  </div>
                  {isNoticeTooShort && (
                    <span style={{ display: 'block', marginTop: 4, color: '#dc2626', fontWeight: 600 }}>
                      ⚠️ Ngày nghỉ bắt đầu quá gần — đơn {formLeaveDays || 1} ngày làm việc cần gửi trước ít nhất {requiredNoticeDays} ngày!
                    </span>
                  )}
                  {isExceedingQuota && (
                    <span style={{ display: 'block', marginTop: 4, color: '#dc2626', fontWeight: 600 }}>
                      ⚠️ Số ngày vượt quỹ phép năm còn lại ({remainingAnnualDays} ngày). Vui lòng chọn "Nghỉ không hưởng lương"!
                    </span>
                  )}
                </>
              ) : formCategory === 'special_paid' ? (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>
                    Nghỉ việc riêng hưởng nguyên lương (Điều 115 BLLĐ 2019)
                  </div>
                  <div>
                    Áp dụng cho kết hôn (3 ngày), con kết hôn (1 ngày), tang chế tứ thân phụ mẫu/vợ/chồng/con (3 ngày) hoặc tai nạn lao động điều trị theo quy định. <strong>Hưởng 100% lương và KHÔNG trừ vào quỹ phép năm.</strong>
                  </div>
                </>
              ) : formCategory === 'social_insurance' ? (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>
                    Nghỉ chế độ BHXH (Ốm đau, Thai sản...)
                  </div>
                  <div>
                    <strong>KHÔNG trừ vào quỹ phép năm.</strong> Trợ cấp do Cơ quan BHXH chi trả trực tiếp (không cộng công vào quỹ lương công ty). Nghỉ ≥ 14 ngày làm việc/tháng được miễn khấu trừ BHXH (8%) & BHTN (1%).
                  </div>
                </>
              ) : (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>
                    Nghỉ không hưởng lương
                  </div>
                  <div>
                    Không trừ quỹ phép năm và không tính lương cho ngày nghỉ. Theo Luật BHXH 2024, nghỉ không lương từ{' '}
                    <strong>14 ngày làm việc/tháng</strong> trở lên sẽ miễn đóng BHXH (8%) & BHTN (1%) tháng đó.
                  </div>
                </>
              )}
            </div>
          </div>

          {isHrOrAdmin && (
            <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '10px 12px', display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={labelStyle}>Tạo đơn cho nhân viên (để trống nếu tạo cho bản thân)</label>
                <select
                  style={inputStyle}
                  value={form.employeeId}
                  onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                >
                  <option value="">-- Tạo cho bản thân ({user?.name}) --</option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.code} — {emp.name} ({emp.department || 'Chưa phân phòng'})
                    </option>
                  ))}
                </select>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12.5, fontWeight: 600, color: '#1e3a8a', cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={form.isRetroactive}
                  onChange={(e) => setForm({ ...form, isRetroactive: e.target.checked })}
                />
                <span>Ghi nhận nghỉ hồi tố (cho phép chọn ngày quá khứ khi có căn cứ xác minh)</span>
              </label>
              {form.isRetroactive && (
                <div>
                  <label style={labelStyle}>Căn cứ xác minh nghỉ hồi tố *</label>
                  <input
                    style={inputStyle}
                    placeholder="VD: Giấy khám bệnh số..., Giấy ra viện, Xác nhận của Trưởng phòng..."
                    value={form.verificationProof}
                    onChange={(e) => setForm({ ...form, verificationProof: e.target.value })}
                    required
                  />
                </div>
              )}
            </div>
          )}

          <div>
            <label style={labelStyle}>Loại nghỉ phép *</label>
            <select
              style={inputStyle}
              value={form.type}
              onChange={(e) => setForm({ ...form, type: e.target.value })}
              required
            >
              {LEAVE_TYPES.map((t) => (
                <option key={t} value={t}>
                  {t}
                </option>
              ))}
            </select>
          </div>

          <div style={{ display: 'flex', gap: 12 }}>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>Từ ngày *</label>
              <input
                type="date"
                min={minAllowedFromDate}
                style={inputStyle}
                value={form.fromDate}
                onChange={(e) => {
                  const nextFrom = e.target.value;
                  setForm((prev) => ({
                    ...prev,
                    fromDate: nextFrom,
                    toDate: prev.toDate && prev.toDate < nextFrom ? nextFrom : prev.toDate,
                  }));
                }}
                required
              />
            </div>
            <div style={{ flex: 1 }}>
              <label style={labelStyle}>Đến ngày *</label>
              <input
                type="date"
                min={form.fromDate || minAllowedFromDate}
                style={inputStyle}
                value={form.toDate}
                onChange={(e) => setForm({ ...form, toDate: e.target.value })}
                required
              />
            </div>
          </div>

          {formCalendarDays > 0 && (
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: formLeaveDays > 0 ? '#2563eb' : '#dc2626',
                background: '#f8fafc',
                padding: '7px 12px',
                borderRadius: 6,
                border: '1px solid #e2e8f0',
              }}
            >
              📅 Số ngày làm việc tính nghỉ: <strong>{formLeaveDays} ngày</strong>
              {excludedOffDays > 0 && (
                <span style={{ color: '#047857', marginLeft: 6 }}>
                  (đã tự động loại trừ {excludedOffDays} ngày Chủ Nhật / Ngày nghỉ Lễ)
                </span>
              )}
            </div>
          )}

          <div>
            <label style={labelStyle}>Lý do xin nghỉ *</label>
            <textarea
              style={{ ...inputStyle, minHeight: 80, resize: 'vertical' }}
              placeholder="Nêu rõ lý do xin nghỉ việc riêng hoặc nghỉ phép..."
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              required
            />
          </div>

          {requiresProofImage && (
            <div
              style={{
                background: '#f8fafc',
                border: '1px dashed #93c5fd',
                borderRadius: 10,
                padding: '12px 14px',
                display: 'flex',
                flexDirection: 'column',
                gap: 8,
              }}
            >
              <label style={{ ...labelStyle, color: '#1e40af', marginBottom: 0 }}>
                <Upload size={14} style={{ display: 'inline', marginRight: 6, verticalAlign: -2 }} />
                {formCategory === 'social_insurance'
                  ? 'Ảnh minh chứng chế độ BHXH (Giấy ra viện / Giấy chứng nhận nghỉ hưởng BHXH) *'
                  : 'Ảnh minh chứng nghỉ việc riêng hưởng lương (Thiệp cưới / Giấy báo hỷ / Giấy xác nhận tang chế...) *'}
              </label>
              <input
                type="file"
                accept="image/*"
                onChange={async (e) => {
                  const file = e.target.files?.[0];
                  if (!file) return;
                  try {
                    const compressed = await compressImageToDataUrl(file);
                    setForm((prev) => ({ ...prev, proofImage: compressed }));
                  } catch (err: any) {
                    alert(err?.message || 'Không thể tải ảnh minh chứng.');
                  }
                }}
                style={{ fontSize: 12.5 }}
              />
              {form.proofImage && (
                <div style={{ position: 'relative', display: 'inline-block', width: 'fit-content' }}>
                  <img
                    src={form.proofImage}
                    alt="Ảnh minh chứng"
                    style={{
                      maxWidth: '100%',
                      maxHeight: 180,
                      borderRadius: 8,
                      border: '1px solid #cbd5e1',
                      objectFit: 'contain',
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, proofImage: '' }))}
                    title="Xóa ảnh minh chứng"
                    style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      width: 24,
                      height: 24,
                      borderRadius: '50%',
                      border: 'none',
                      background: 'rgba(15, 23, 42, 0.75)',
                      color: '#ffffff',
                      cursor: 'pointer',
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <X size={13} />
                  </button>
                </div>
              )}
            </div>
          )}
        </form>
      </Modal>

      {/* Modal Chi tiết đơn nghỉ */}
      <Modal
        open={Boolean(detailLeave)}
        title="Chi tiết đơn xin nghỉ"
        onClose={() => setDetailLeave(null)}
        footer={
          <Button type="button" variant="secondary" onClick={() => setDetailLeave(null)}>
            Đóng
          </Button>
        }
      >
        {detailLeave && (() => {
          const cat = classifyLeaveUi(detailLeave.type || '');
          const policyText = {
            annual_paid: '✓ Hưởng 100% lương • Trừ vào quỹ phép năm (không trừ nếu chưa duyệt)',
            special_paid: '✓ Hưởng 100% lương (Điều 115 BLLĐ 2019) • Không trừ phép năm',
            social_insurance: '• Chế độ BHXH chi trả • Không trừ phép năm',
            unpaid: '• Nghỉ không hưởng lương • Không trừ phép năm',
          }[cat];
          return (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10, fontSize: 13.5, color: '#334155' }}>
              <div><strong>Nhân viên:</strong> {detailLeave.employeeName || 'Nhân viên'}</div>
              <div><strong>Loại nghỉ:</strong> {detailLeave.type}</div>
              <div style={{ background: '#f8fafc', border: '1px solid #e2e8f0', borderRadius: 8, padding: '8px 12px', fontSize: 12.5, fontWeight: 600, color: '#1e40af' }}>
                {policyText}
              </div>
              <div><strong>Thời gian:</strong> {detailLeave.fromDate} → {detailLeave.toDate}</div>
              <div><strong>Trạng thái:</strong> <StatusBadge status={detailLeave.status} /></div>
              <div><strong>Lý do / Ghi chú:</strong> {detailLeave.reason || '--'}</div>
              {detailLeave.status === 'tu_choi' && (detailLeave as any).reject_reason && (
                <div style={{ color: '#b91c1c', fontWeight: 600 }}>
                  <strong>Lý do từ chối / thu hồi:</strong> {(detailLeave as any).reject_reason}
                </div>
              )}
              {detailLeave.proofImage && (
                <div style={{ marginTop: 6 }}>
                  <div style={{ fontWeight: 700, color: '#1e40af', marginBottom: 6 }}>
                    📎 Ảnh minh chứng đính kèm:
                  </div>
                  <img
                    src={detailLeave.proofImage}
                    alt="Ảnh minh chứng nghỉ phép"
                    style={{
                      width: '100%',
                      maxHeight: 360,
                      objectFit: 'contain',
                      borderRadius: 10,
                      border: '1px solid #cbd5e1',
                      background: '#f8fafc',
                    }}
                  />
                </div>
              )}
            </div>
          );
        })()}
      </Modal>
    </div>
  );
}

function StatusBadge({ status }: { status: LeaveStatus }) {
  const map: Record<LeaveStatus, { color: string; bg: string; border: string; label: string }> = {
    cho_duyet: { color: '#f59e0b', bg: '#fffbeb', border: '#fde68a', label: 'Chờ duyệt' },
    da_duyet: { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', label: 'Đã duyệt' },
    tu_choi: { color: '#dc2626', bg: '#fef2f2', border: '#fecaca', label: 'Từ chối' },
  };
  const item = map[status] || { color: '#6b7280', bg: '#f9fafb', border: '#e5e7eb', label: status };
  return (
    <span
      style={{
        color: item.color,
        background: item.bg,
        border: `1px solid ${item.border}`,
        padding: '2px 8px',
        borderRadius: 6,
        fontWeight: 600,
        fontSize: 12,
      }}
    >
      {item.label}
    </span>
  );
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  color: '#374151',
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  padding: '9px 12px',
  border: '1px solid #e5e7eb',
  borderRadius: 8,
  fontSize: 14,
  width: '100%',
  outline: 'none',
  boxSizing: 'border-box',
};
