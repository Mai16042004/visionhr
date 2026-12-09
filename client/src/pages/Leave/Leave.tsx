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
import { LeaveRequest, LeaveStatus } from '../../types';
import { emitSystemNotification } from '../../utils/notificationService';

const LEAVE_TYPES = ['Nghỉ phép năm', 'Nghỉ không lương / Chế độ khác'];

const emptyForm = { type: 'Nghỉ phép năm', fromDate: '', toDate: '', reason: '' };

function addDaysToDateStr(dateStr: string, daysToAdd: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, (d || 1) + daysToAdd, 12, 0, 0);
  return `${dt.getFullYear()}-${String(dt.getMonth() + 1).padStart(2, '0')}-${String(dt.getDate()).padStart(2, '0')}`;
}

export default function Leave() {
  const [requests, setRequests] = useState<LeaveRequest[]>([]);
  const [quota, setQuota] = useState<LeaveQuotaSummary | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const canApprove = role === 'admin' || role === 'hr' || role === 'manager';

  const load = () => {
    getLeaveRequests().then(setRequests).catch(() => setRequests([]));
    getMyLeaveQuota().then(setQuota).catch(() => setQuota(null));
  };

  useEffect(() => {
    load();
  }, []);

  const now = new Date();
  const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  const tomorrowStr = addDaysToDateStr(todayStr, 1);

  const annualQuota = quota ? quota.annualQuota : 12;
  const usedAnnualDays = quota ? quota.usedAnnualDays : 0;
  const remainingAnnualDays = quota ? quota.remainingAnnualDays : 12;
  const usedUnpaidDays = quota ? quota.usedUnpaidDays : 0;

  // Tổng số đơn chờ duyệt
  const pendingRequestsCount = requests.filter((r) => r.status === 'cho_duyet').length;

  // Tính số ngày của form đang tạo
  const formLeaveDays =
    form.fromDate && form.toDate && new Date(form.toDate) >= new Date(form.fromDate)
      ? Math.round(
          (new Date(form.toDate).getTime() - new Date(form.fromDate).getTime()) /
            (1000 * 3600 * 24)
        ) + 1
      : 0;

  const isAnnualPaidType = form.type === 'Nghỉ phép năm';
  const requiredNoticeDays = isAnnualPaidType ? (formLeaveDays >= 3 ? 3 : 1) : 0;
  const minAllowedFromDate = isAnnualPaidType ? tomorrowStr : todayStr;
  const advanceDaysGiven =
    form.fromDate
      ? Math.round(
          (new Date(form.fromDate + 'T12:00:00').getTime() - new Date(todayStr + 'T12:00:00').getTime()) /
            (1000 * 3600 * 24)
        )
      : 0;
  const isNoticeTooShort = isAnnualPaidType && Boolean(form.fromDate) && advanceDaysGiven < requiredNoticeDays;
  const isExceedingQuota = isAnnualPaidType && (remainingAnnualDays <= 0 || (formLeaveDays > 0 && formLeaveDays > remainingAnnualDays));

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
    const reason = window.prompt('Lý do từ chối (tùy chọn):');
    if (reason === null) return;
    try {
      const targetReq = requests.find((r) => r.id === id);
      await rejectLeaveRequest(id, reason);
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
    if (form.fromDate < todayStr) {
      alert('Không thể chọn ngày bắt đầu nghỉ trong quá khứ. Vui lòng chọn từ hôm nay trở đi.');
      return;
    }
    if (new Date(form.fromDate) > new Date(form.toDate)) {
      alert('Ngày bắt đầu phải trước ngày kết thúc.');
      return;
    }
    if (isNoticeTooShort) {
      alert(`Đơn "Nghỉ phép năm" ${formLeaveDays || 1} ngày phải gửi trước tối thiểu ${requiredNoticeDays} ngày so với ngày bắt đầu nghỉ!`);
      return;
    }
    if (isExceedingQuota) {
      alert(`Quỹ phép năm theo hợp đồng chỉ còn ${remainingAnnualDays}/${annualQuota} ngày. Vui lòng giảm số ngày hoặc chọn "Nghỉ không lương / Chế độ khác"!`);
      return;
    }

    setSaving(true);
    try {
      await createLeaveRequest({ ...form });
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
        const lower = (row.type || '').toLowerCase();
        const isPaid =
          lower.includes('phép năm') ||
          (!lower.includes('không lương') && !lower.includes('thai sản') && !lower.includes('chế độ') && !lower.includes('việc riêng') && !lower.includes('bệnh'));
        return (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, alignItems: 'flex-start' }}>
            <span
              style={{
                background: isPaid ? '#eff6ff' : '#fef3c7',
                color: isPaid ? '#1e40af' : '#92400e',
                border: `1px solid ${isPaid ? '#bfdbfe' : '#fde68a'}`,
                padding: '2px 8px',
                borderRadius: 6,
                fontSize: 12,
                fontWeight: 600,
              }}
            >
              {row.type}
            </span>
            <span
              style={{
                fontSize: 11,
                fontWeight: 700,
                color: isPaid ? '#15803d' : '#b45309',
              }}
            >
              {isPaid ? '✓ Nghỉ có lương' : '• Nghỉ không lương'}
            </span>
          </div>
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
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Trạng thái',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'actions',
      label: 'Thao tác',
      render: (row: LeaveRequest) => (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          {canApprove && row.status === 'cho_duyet' && (
            <>
              <Button
                variant="secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  handleApprove(row.id);
                }}
              >
                ✓ Duyệt
              </Button>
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
          {row.status === 'cho_duyet' && (role === 'employee' || canApprove) && (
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
      ),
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
            <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>ngày</span>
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

      {/* Main Table */}
      <Table columns={columns} data={requests} />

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
                    Quỹ phép năm theo Hợp đồng: {remainingAnnualDays}/{annualQuota} ngày còn lại
                  </div>
                  <div>
                    Nghỉ <strong>1–2 ngày</strong> cần báo trước tối thiểu <strong>1 ngày</strong>; nghỉ từ{' '}
                    <strong>3 ngày trở lên</strong> cần báo trước tối thiểu <strong>3 ngày</strong>.
                  </div>
                  {isNoticeTooShort && (
                    <span style={{ display: 'block', marginTop: 4, color: '#dc2626', fontWeight: 600 }}>
                      ⚠️ Ngày nghỉ bắt đầu quá gần — đơn {formLeaveDays || 1} ngày cần gửi trước ít nhất {requiredNoticeDays} ngày!
                    </span>
                  )}
                  {isExceedingQuota && (
                    <span style={{ display: 'block', marginTop: 4, color: '#dc2626', fontWeight: 600 }}>
                      ⚠️ Số ngày vượt quỹ phép năm còn lại ({remainingAnnualDays} ngày). Vui lòng chuyển sang "Nghỉ không lương / Chế độ khác"!
                    </span>
                  )}
                </>
              ) : (
                <>
                  <div style={{ fontWeight: 700, marginBottom: 2 }}>
                    Nghỉ không lương / Chế độ khác (Việc riêng, Ốm, Thai sản...)
                  </div>
                  <div>
                    Không trừ vào quỹ {annualQuota} ngày phép năm và không tính lương từ công ty. Lưu ý: nghỉ không lương từ{' '}
                    <strong>14 ngày làm việc/tháng</strong> trở lên sẽ không trích đóng BHXH tháng đó.
                  </div>
                </>
              )}
            </div>
          </div>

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

          {formLeaveDays > 0 && (
            <div
              style={{
                fontSize: 12.5,
                fontWeight: 600,
                color: '#2563eb',
                background: '#f8fafc',
                padding: '6px 12px',
                borderRadius: 6,
                border: '1px solid #e2e8f0',
              }}
            >
              📅 Thời gian xin nghỉ: <strong>{formLeaveDays} ngày</strong>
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
        </form>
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
