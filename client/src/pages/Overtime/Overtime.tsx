import React, { useEffect, useState } from 'react';
import {
  getOvertimeRequests,
  createOvertimeRequest,
  respondOvertimeRequest,
  notifyOvertimeEmail,
  deleteOvertimeRequest,
} from '../../services/overtimeApi';
import { getEmployees } from '../../services/employeeApi';
import Table, { Column } from '../../components/Table/Table';
import Button from '../../components/Button/Button';
import Modal from '../../components/Modal/Modal';
import { useAuthStore } from '../../store/authStore';
import { OvertimeRequest, OvertimeStatus, Employee } from '../../types';
import { emitSystemNotification } from '../../utils/notificationService';
import { blockNonNumericKeys, onlyDecimal } from '../../utils/inputGuards';
import {
  Timer,
  Plus,
  Search,
  Mail,
  Send,
  Sparkles,
  CheckCircle2,
  Trash2,
  BellRing,
  Building2,
  Calendar,
  Clock,
  XCircle,
} from 'lucide-react';

const todayStr = () => new Date().toISOString().slice(0, 10);

function calcOtEndTime(startHHMM: string, hours: number): string {
  const [h, m] = String(startHHMM || '17:30').split(':').map(Number);
  if (Number.isNaN(h) || Number.isNaN(m)) return '';
  const totalMin = (h * 60 + m + Math.round(hours * 60)) % (24 * 60);
  const eh = Math.floor(totalMin / 60);
  const em = totalMin % 60;
  return `${String(eh).padStart(2, '0')}:${String(em).padStart(2, '0')}`;
}

function isSundayStr(dateStr: string): boolean {
  const clean = String(dateStr || '').slice(0, 10);
  const [y, m, d] = clean.split('-').map(Number);
  return Boolean(y && m && d && new Date(y, m - 1, d, 12, 0, 0).getDay() === 0);
}

const emptyForm = {
  employeeId: '',
  date: todayStr(),
  hours: '2',
  startTime: '17:30',
  reason: '',
};

const OT_TASK_PRESETS = [
  {
    label: 'Triển khai & kiểm thử hệ thống kỹ thuật',
    hours: '4',
    reason: 'Phân công trực triển khai bản cập nhật phần mềm và kiểm thử hệ thống ngoài giờ hành chính',
  },
  {
    label: 'Hoàn thiện báo cáo & chốt chỉ tiêu bộ phận',
    hours: '2',
    reason: 'Hoàn thiện hồ sơ dự án và tổng hợp báo cáo tiến độ công việc theo yêu cầu của Trưởng bộ phận',
  },
  {
    label: 'Đối soát hồ sơ nhân sự & bảng chấm công',
    hours: '2',
    reason: 'Tổng hợp, rà soát dữ liệu chấm công khuôn mặt AI và hồ sơ nhân sự cuối kỳ',
  },
  {
    label: 'Hỗ trợ khách hàng & xử lý nghiệp vụ phát sinh',
    hours: '4',
    reason: 'Trực hỗ trợ xử lý yêu cầu phát sinh khẩn cấp của dự án theo lệnh điều động của Quản lý',
  },
];

export default function Overtime() {
  const [requests, setRequests] = useState<OvertimeRequest[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [modalOpen, setModalOpen] = useState(false);
  const [emailPreviewItem, setEmailPreviewItem] = useState<any | null>(null);
  const [sendingEmail, setSendingEmail] = useState(false);
  const [emailFeedback, setEmailFeedback] = useState<string>('');
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);
  const [searchTerm, setSearchTerm] = useState('');

  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const isManager = role === 'manager';
  const isEmployee = role === 'employee';
  const canManageOt = role === 'admin' || role === 'hr' || role === 'manager';

  const loadData = () => {
    getOvertimeRequests().then(setRequests).catch(() => setRequests([]));
    if (canManageOt) {
      getEmployees().then(setEmployees).catch(() => setEmployees([]));
    }
  };

  useEffect(() => {
    loadData();
  }, [canManageOt]);

  const selectedEmp = employees.find((emp) => String(emp.id) === String(form.employeeId));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const hoursNum = Number(form.hours);
    if (!form.employeeId) {
      alert('Vui lòng chọn nhân viên nhận lệnh phân công tăng ca.');
      return;
    }
    if (hoursNum !== 2 && hoursNum !== 4) {
      alert('Thời lượng tăng ca chỉ áp dụng 2 giờ hoặc 4 giờ.');
      return;
    }

    const endTime = calcOtEndTime(form.startTime, hoursNum);
    const otTimeRange = `${form.startTime} - ${endTime}`;

    setSaving(true);
    try {
      const res = await createOvertimeRequest({
        employeeId: Number(form.employeeId),
        date: form.date,
        hours: hoursNum,
        otTimeRange,
        reason: form.reason,
      });

      emitSystemNotification({
        title: 'Lệnh Phân công Tăng ca (OT) mới',
        message: `Quản lý đã phân công +${hoursNum}h tăng ca ngày ${form.date} cho ${selectedEmp?.name || 'nhân viên'} và gửi Email thông báo.`,
        type: 'attendance',
        link: '/overtime',
      });

      loadData();
      setModalOpen(false);
      setForm(emptyForm);

      // Mở ngay hộp thoại xác nhận đã gửi Email thông báo cho nhân viên để người dùng/hội đồng thấy rõ
      if (selectedEmp) {
        setEmailFeedback(
          res?.emailDelivery?.message ||
            `Đã tự động gửi Email thông báo lệnh tăng ca tới hộp thư ${selectedEmp.email || 'của nhân viên'}!`
        );
        setEmailPreviewItem({
          id: res?.id,
          employeeId: selectedEmp.id,
          employeeName: selectedEmp.name,
          employeeCode: selectedEmp.code,
          employeeEmail: selectedEmp.email,
          department: selectedEmp.department || user?.departmentName || 'Phòng ban',
          date: form.date,
          hours: hoursNum,
          reason: `[Khung giờ OT: ${otTimeRange}] ${form.reason}`,
          previewUrl: res?.emailDelivery?.previewUrl || null,
        });
      }
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Có lỗi xảy ra khi phân công tăng ca.');
    } finally {
      setSaving(false);
    }
  };

  const handleResendEmail = async (item: any) => {
    if (!item?.id) return;
    try {
      setSendingEmail(true);
      setEmailFeedback('');
      const res = await notifyOvertimeEmail(item.id, item.employeeEmail);
      setEmailFeedback(
        res?.message || `Đã gửi lại Email lệnh phân công tăng ca tới ${item.employeeEmail || item.employeeName}!`
      );
      if (res?.previewUrl) {
        setEmailPreviewItem((prev: any) => (prev ? { ...prev, previewUrl: res.previewUrl } : prev));
      }
    } catch (err: any) {
      setEmailFeedback(err?.response?.data?.message || 'Không thể gửi email thông báo.');
    } finally {
      setSendingEmail(false);
    }
  };

  const handleDelete = async (row: OvertimeRequest) => {
    if (!window.confirm(`Hủy lệnh phân công tăng ca của nhân viên "${row.employeeName}" ngày ${row.date}?`)) return;
    try {
      await deleteOvertimeRequest(row.id);
      loadData();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Không thể hủy lệnh tăng ca.');
    }
  };

  const handleEmployeeRespond = async (row: OvertimeRequest, action: 'confirm' | 'decline') => {
    try {
      if (action === 'confirm') {
        if (!window.confirm(`Xác nhận tham gia tăng ca +${row.hours} giờ ngày ${formatVNDate(row.date)}?`)) return;
        const res = await respondOvertimeRequest(row.id, { action: 'confirm' });
        alert(res.message);
        loadData();
        return;
      }
      const reason = window.prompt(
        `Nhập lý do bận / không thể tham gia tăng ca ngày ${formatVNDate(row.date)} (bắt buộc để Quản lý bố trí người thay thế):`
      );
      if (reason === null) return;
      if (reason.trim().length < 5) {
        alert('Vui lòng nhập rõ lý do (tối thiểu 5 ký tự).');
        return;
      }
      const res = await respondOvertimeRequest(row.id, { action: 'decline', reason: reason.trim() });
      alert(res.message);
      loadData();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Không thể gửi phản hồi lệnh tăng ca.');
    }
  };

  const filteredRequests = requests.filter((r) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return (
      r.employeeName?.toLowerCase().includes(term) ||
      (r as any).employeeCode?.toLowerCase().includes(term) ||
      (r as any).department?.toLowerCase().includes(term) ||
      r.date.includes(term) ||
      r.reason.toLowerCase().includes(term)
    );
  });

  const formatVNDate = (raw: string) => {
    const clean = raw.includes('T') ? raw.split('T')[0] : raw;
    const [y, m, d] = clean.split('-');
    return d && m && y ? `${d}/${m}/${y}` : clean;
  };

  const columns: Column<OvertimeRequest>[] = [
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
      label: 'Nhân viên nhận lệnh OT',
      render: (r: any) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div
            style={{
              width: 34,
              height: 34,
              borderRadius: '50%',
              background: '#184a8c',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 700,
              fontSize: 13,
              flexShrink: 0,
            }}
          >
            {r.employeeName ? r.employeeName.charAt(0).toUpperCase() : 'U'}
          </div>
          <div>
            <div style={{ fontWeight: 700, color: '#0f172a', fontSize: 13.5 }}>{r.employeeName || 'Nhân viên'}</div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11.5, color: '#64748b' }}>
              {r.employeeCode && <span style={{ color: '#2563eb', fontWeight: 700 }}>{r.employeeCode}</span>}
              {r.department && <span>• {r.department}</span>}
            </div>
          </div>
        </div>
      ),
    },
    {
      key: 'date',
      label: 'Ngày tăng ca',
      render: (r) => <span style={{ fontWeight: 700, color: '#1e293b' }}>{formatVNDate(r.date)}</span>,
    },
    {
      key: 'hours',
      label: 'Thời lượng OT',
      render: (r) => (
        <span
          style={{
            fontWeight: 700,
            color: '#b45309',
            background: '#fef3c7',
            border: '1px solid #fde68a',
            padding: '4px 10px',
            borderRadius: 6,
            fontSize: 12.5,
          }}
        >
          +{r.hours} giờ
        </span>
      ),
    },
    {
      key: 'reason',
      label: 'Công việc Quản lý giao',
      render: (r) => (
        <div style={{ fontSize: 13, color: '#334155', maxWidth: 340, lineHeight: 1.45 }}>{r.reason || '--'}</div>
      ),
    },
    {
      key: 'notificationChannel',
      label: 'Kênh gửi thông báo NV',
      render: (r: any) => (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
          <span
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 5,
              fontSize: 11.5,
              fontWeight: 600,
              color: '#1d4ed8',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              padding: '3px 8px',
              borderRadius: 6,
              width: 'fit-content',
            }}
          >
            <Mail size={12} /> Email + Cổng Web NV
          </span>
          {r.employeeEmail && <span style={{ fontSize: 11, color: '#64748b' }}>{r.employeeEmail}</span>}
        </div>
      ),
    },
    {
      key: 'status',
      label: 'Trạng thái Lệnh OT',
      render: (row) => <StatusBadge status={row.status} reason={row.reason} />,
    },
    ...(isEmployee
      ? [
          {
            key: 'employeeActions',
            label: 'Phản hồi (BLLĐ 2019)',
            render: (row: OvertimeRequest) => {
              const cleanDate = String(row.date || '').slice(0, 10);
              const isPast = cleanDate && cleanDate < todayStr();
              const isDeclined = row.status === 'tu_choi';
              const isConfirmed = String(row.reason || '').includes('[NV đã xác nhận]');
              if (isDeclined || isPast) {
                return <span style={{ fontSize: 12, color: '#94a3b8' }}>—</span>;
              }
              return (
                <div
                  style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}
                  onClick={(e) => e.stopPropagation()}
                >
                  {!isConfirmed && (
                    <button
                      type="button"
                      onClick={() => handleEmployeeRespond(row, 'confirm')}
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        gap: 4,
                        padding: '5px 9px',
                        borderRadius: 7,
                        border: '1px solid #86efac',
                        background: '#f0fdf4',
                        color: '#15803d',
                        fontSize: 11.5,
                        fontWeight: 700,
                        cursor: 'pointer',
                      }}
                    >
                      <CheckCircle2 size={13} /> Xác nhận
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => handleEmployeeRespond(row, 'decline')}
                    style={{
                      display: 'inline-flex',
                      alignItems: 'center',
                      gap: 4,
                      padding: '5px 9px',
                      borderRadius: 7,
                      border: '1px solid #fecaca',
                      background: '#fef2f2',
                      color: '#dc2626',
                      fontSize: 11.5,
                      fontWeight: 700,
                      cursor: 'pointer',
                    }}
                  >
                    <XCircle size={13} /> Báo bận
                  </button>
                </div>
              );
            },
          },
        ]
      : []),
    ...(canManageOt
      ? [
          {
            key: 'actions',
            label: '',
            render: (row: any) => (
              <button
                type="button"
                title="Hủy lệnh phân công tăng ca"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(row);
                }}
                style={{
                  width: 30,
                  height: 30,
                  borderRadius: 8,
                  border: '1px solid #fecaca',
                  background: '#fef2f2',
                  color: '#dc2626',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <Trash2 size={14} />
              </button>
            ),
          },
        ]
      : []),
  ];

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1
            style={{
              fontSize: 22,
              fontWeight: 700,
              margin: '0 0 4px 0',
              color: '#111827',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Timer size={22} color="#184a8c" />
            {isEmployee
              ? 'Lịch phân công Tăng ca (OT) của tôi'
              : isManager && user?.departmentName
              ? `Quản lý & Phân công Tăng ca — Bộ phận: ${user.departmentName}`
              : 'Quản lý & Phân công Tăng ca (OT)'}
          </h1>
          <p style={{ color: '#6b7280', margin: 0, fontSize: 14 }}>
            {isEmployee
              ? 'Danh sách các lệnh điều động làm thêm giờ do Trưởng bộ phận / Quản lý giao và gửi về Email của bạn'
              : 'Chỉ Quản lý / HR mới được phép giao việc tăng ca. Hệ thống tự động gửi Email lệnh điều động & thông báo Web cho nhân viên.'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ position: 'relative', width: 250 }}>
            <Search
              size={14}
              style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#94a3b8' }}
            />
            <input
              type="text"
              placeholder="Tìm nhân viên, mã NV, công việc..."
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              style={{
                width: '100%',
                padding: '8px 12px 8px 32px',
                border: '1px solid #cbd5e1',
                borderRadius: 8,
                fontSize: 13,
                outline: 'none',
              }}
            />
          </div>

          {canManageOt && (
            <Button
              onClick={() => {
                setForm({ ...emptyForm, date: todayStr() });
                setModalOpen(true);
              }}
            >
              <Plus size={16} style={{ marginRight: 6 }} /> Phân công Tăng ca & Gửi thông báo
            </Button>
          )}
        </div>
      </div>

      {/* Banner giải thích rõ cơ chế Thông báo cho Nhân viên trên nền tảng Web + Email */}
      <div
        style={{
          background: 'linear-gradient(135deg, #eff6ff 0%, #f8fafc 100%)',
          border: '1px solid #bfdbfe',
          borderRadius: 12,
          padding: '12px 16px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: '#dbeafe',
              color: '#1d4ed8',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              flexShrink: 0,
            }}
          >
            <BellRing size={20} />
          </div>
          <div>
            <div style={{ fontWeight: 700, fontSize: 13.5, color: '#1e3a8a' }}>
              Cơ chế nhận lệnh Tăng ca trên Hệ thống Web (Không cần cài đặt App di động)
            </div>
            <div style={{ fontSize: 12.5, color: '#475569', marginTop: 2 }}>
              Khi Quản lý bộ phận ban hành lệnh tăng ca, hệ thống <strong>tự động gửi Email thông báo trực tiếp về điện thoại/Gmail của nhân viên</strong>, đồng thời hiển thị tại mục <strong>"Lịch phân công tăng ca"</strong> trên tài khoản Web cá nhân.
            </div>
          </div>
        </div>
      </div>

      {/* Main Table — bấm vào bất kỳ dòng nào để xem chi tiết lệnh tăng ca */}
      <div style={{ fontSize: 12, color: '#2563eb', display: 'flex', alignItems: 'center', gap: 6, marginBottom: -8 }}>
        <span>💡</span>
        <span>Nhấp chuột vào bất kỳ dòng nào để xem chi tiết lệnh tăng ca và nội dung Email đã gửi cho nhân viên</span>
      </div>
      <Table
        columns={columns}
        data={filteredRequests}
        rowHoverBg="#eff6ff"
        onRowClick={(row) => {
          setEmailFeedback('');
          setEmailPreviewItem(row);
        }}
      />

      {/* Modal Phân công Tăng ca rộng rãi, bắt mắt (680px) */}
      <Modal
        open={modalOpen}
        width={680}
        title="Ban hành Lệnh Phân công Tăng ca (OT) & Gửi thông báo cho Nhân viên"
        onClose={() => setModalOpen(false)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setModalOpen(false)}>
              Hủy bỏ
            </Button>
            <Button type="submit" form="ot-form" disabled={saving}>
              <Send size={14} style={{ marginRight: 6 }} />
              {saving ? 'Đang giao việc & gửi Email...' : 'Phân công OT & Gửi Email cho Nhân viên'}
            </Button>
          </>
        }
      >
        <form id="ot-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Chọn nhanh mẫu công việc tăng ca */}
          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: '14px 16px',
            }}
          >
            <label
              style={{
                ...labelStyle,
                display: 'flex',
                alignItems: 'center',
                gap: 6,
                color: '#1e40af',
                marginBottom: 10,
                fontSize: 13.5,
              }}
            >
              <Sparkles size={15} /> Chọn nhanh mẫu công việc cần phân công tăng ca:
            </label>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
              {OT_TASK_PRESETS.map((preset) => {
                const active = form.reason === preset.reason;
                return (
                  <button
                    key={preset.label}
                    type="button"
                    onClick={() =>
                      setForm((prev) => ({
                        ...prev,
                        hours: preset.hours,
                        reason: preset.reason,
                      }))
                    }
                    style={{
                      padding: '10px 12px',
                      borderRadius: 10,
                      border: active ? '2px solid #2563eb' : '1px solid #cbd5e1',
                      background: active ? '#eff6ff' : '#ffffff',
                      cursor: 'pointer',
                      textAlign: 'left',
                      display: 'flex',
                      flexDirection: 'column',
                      gap: 4,
                    }}
                  >
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 6 }}>
                      <span style={{ fontWeight: 700, fontSize: 12.5, color: '#0f172a' }}>{preset.label}</span>
                      <span
                        style={{
                          fontSize: 11,
                          fontWeight: 700,
                          color: '#b45309',
                          background: '#fef3c7',
                          padding: '2px 7px',
                          borderRadius: 999,
                          whiteSpace: 'nowrap',
                        }}
                      >
                        +{preset.hours} giờ
                      </span>
                    </div>
                    <span style={{ fontSize: 11.5, color: '#64748b', lineHeight: 1.35 }}>{preset.reason}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Hàng 1: Chọn nhân viên & Ngày tăng ca */}
          <div style={{ display: 'grid', gridTemplateColumns: '1.35fr 1fr', gap: 16 }}>
            <div>
              <label style={labelStyle}>Nhân viên nhận lệnh phân công tăng ca *</label>
              <select
                style={inputStyle}
                value={form.employeeId}
                onChange={(e) => setForm({ ...form, employeeId: e.target.value })}
                required
              >
                <option value="">-- Chọn nhân viên thực hiện OT --</option>
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.code}) — {emp.department || 'Phòng ban'}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label style={labelStyle}>Ngày thực hiện tăng ca *</label>
              <input
                type="date"
                style={inputStyle}
                value={form.date}
                onChange={(e) => {
                  const nextDate = e.target.value;
                  const nextIsSun = isSundayStr(nextDate);
                  setForm((prev) => ({
                    ...prev,
                    date: nextDate,
                    startTime: nextIsSun ? '08:00' : '17:30',
                  }));
                }}
                required
              />
            </div>
          </div>

          {/* Hàng 2: Chọn số giờ tăng ca cố định 2 giờ hoặc 4 giờ & Giờ bắt đầu -> tự tính khung giờ */}
          <div
            style={{
              background: '#f8fafc',
              border: '1px solid #e2e8f0',
              borderRadius: 12,
              padding: '14px 16px',
              display: 'flex',
              flexDirection: 'column',
              gap: 12,
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12 }}>
              <div>
                <label style={{ ...labelStyle, marginBottom: 2 }}>Thời lượng tăng ca (tính theo giờ) *</label>
                <div style={{ fontSize: 12, color: '#64748b' }}>
                  Áp dụng cố định mức <strong>2 giờ</strong> hoặc <strong>4 giờ</strong> làm thêm (không xếp theo ca)
                </div>
              </div>
              <div style={{ display: 'flex', gap: 10 }}>
                {['2', '4'].map((h) => (
                  <button
                    key={h}
                    type="button"
                    onClick={() => setForm((prev) => ({ ...prev, hours: h }))}
                    style={{
                      padding: '9px 20px',
                      borderRadius: 9,
                      border: form.hours === h ? '2px solid #d97706' : '1px solid #cbd5e1',
                      background: form.hours === h ? '#fef3c7' : '#ffffff',
                      color: form.hours === h ? '#92400e' : '#334155',
                      fontWeight: 800,
                      fontSize: 14,
                      cursor: 'pointer',
                    }}
                  >
                    +{h} giờ
                  </button>
                ))}
              </div>
            </div>

            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 10, paddingTop: 10, borderTop: '1px dashed #cbd5e1' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                <label style={{ fontSize: 12.5, fontWeight: 700, color: '#334155' }}>Giờ bắt đầu:</label>
                <input
                  type="time"
                  value={form.startTime}
                  onChange={(e) => setForm((prev) => ({ ...prev, startTime: e.target.value || '17:30' }))}
                  required
                  style={{
                    padding: '6px 10px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    fontSize: 13.5,
                    fontWeight: 700,
                    color: '#1e3a8a',
                    background: '#ffffff',
                  }}
                />
                <div style={{ display: 'flex', gap: 6 }}>
                  {(isSundayStr(form.date) ? ['08:00', '13:00', '18:00'] : ['17:30', '18:00']).map((t) => (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setForm((prev) => ({ ...prev, startTime: t }))}
                      style={{
                        padding: '5px 9px',
                        borderRadius: 6,
                        border: form.startTime === t ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                        background: form.startTime === t ? '#eff6ff' : '#ffffff',
                        color: form.startTime === t ? '#1d4ed8' : '#475569',
                        fontSize: 12,
                        fontWeight: 600,
                        cursor: 'pointer',
                      }}
                    >
                      {t}
                    </button>
                  ))}
                </div>
              </div>
              <div
                style={{
                  fontSize: 13,
                  fontWeight: 800,
                  color: '#1d4ed8',
                  background: '#eff6ff',
                  border: '1px solid #bfdbfe',
                  padding: '6px 12px',
                  borderRadius: 8,
                }}
              >
                Khung giờ: {form.startTime} - {calcOtEndTime(form.startTime, Number(form.hours) || 2)}
              </div>
            </div>
          </div>

          {/* Nội dung công việc giao */}
          <div>
            <label style={labelStyle}>Nội dung công việc giao cho nhân viên trong giờ làm thêm *</label>
            <textarea
              style={{ ...inputStyle, minHeight: 86, resize: 'vertical' }}
              placeholder="Ghi rõ nhiệm vụ cần hoàn thành để gửi qua Email và Cổng thông tin cho nhân viên..."
              value={form.reason}
              onChange={(e) => setForm({ ...form, reason: e.target.value })}
              required
            />
          </div>

          {/* Box xác nhận gửi Email tự động */}
          <div
            style={{
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              borderRadius: 10,
              padding: '12px 14px',
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              fontSize: 13,
              color: '#1e3a8a',
            }}
          >
            <Mail size={18} color="#2563eb" style={{ flexShrink: 0 }} />
            <div>
              <strong>Tự động gửi thông báo về cho nhân viên:</strong> Ngay khi bấm lưu, hệ thống sẽ gửi Email lệnh phân công tăng ca tới{' '}
              <strong>{selectedEmp?.email || 'địa chỉ Email của nhân viên được chọn'}</strong> và hiển thị trên tài khoản Web của nhân viên đó.
            </div>
          </div>
        </form>
      </Modal>

      {/* Modal Xem trước & Gửi lại Email Lệnh Phân công Tăng ca */}
      <Modal
        open={Boolean(emailPreviewItem)}
        width={680}
        title="Thông báo Lệnh Phân công Tăng ca gửi cho Nhân viên"
        onClose={() => setEmailPreviewItem(null)}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={() => setEmailPreviewItem(null)}>
              Đóng
            </Button>
            {emailPreviewItem && canManageOt && (
              <Button type="button" onClick={() => handleResendEmail(emailPreviewItem)} disabled={sendingEmail}>
                <Send size={14} style={{ marginRight: 6 }} />
                {sendingEmail ? 'Đang gửi Email...' : 'Gửi lại Email tới Nhân viên'}
              </Button>
            )}
          </>
        }
      >
        {emailPreviewItem && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
            {emailFeedback && (
              <div
                style={{
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  color: '#166534',
                  padding: '10px 14px',
                  borderRadius: 10,
                  fontSize: 13,
                  fontWeight: 600,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 8,
                }}
              >
                <CheckCircle2 size={16} color="#16a34a" />
                <span>{emailFeedback}</span>
              </div>
            )}

            <div
              style={{
                border: '1px solid #cbd5e1',
                borderRadius: 12,
                overflow: 'hidden',
                boxShadow: '0 4px 12px rgba(15, 23, 42, 0.06)',
              }}
            >
              <div
                style={{
                  background: 'linear-gradient(135deg, #1e3a8a, #2563eb)',
                  color: '#ffffff',
                  padding: '18px 20px',
                  textAlign: 'center',
                }}
              >
                <div style={{ fontSize: 16, fontWeight: 700 }}>THÔNG BÁO LỆNH PHÂN CÔNG TĂNG CA (OT)</div>
                <div style={{ fontSize: 12, opacity: 0.9, marginTop: 4 }}>
                  Hệ thống Quản trị Nhân sự & Chấm công Khuôn mặt AI — VisionHR
                </div>
              </div>

              <div style={{ padding: '20px 22px', background: '#ffffff', fontSize: 13.5, color: '#334155', lineHeight: 1.6 }}>
                <div style={{ marginBottom: 10 }}>
                  <strong>Người nhận (To):</strong>{' '}
                  <span style={{ color: '#2563eb', fontWeight: 700 }}>
                    {emailPreviewItem.employeeEmail || `${emailPreviewItem.employeeCode?.toLowerCase() || 'nv'}@visionhr.vn`}
                  </span>
                </div>
                <p style={{ margin: '0 0 12px 0' }}>
                  Kính gửi nhân viên <strong>{emailPreviewItem.employeeName}</strong> (Mã NV:{' '}
                  <strong>{emailPreviewItem.employeeCode || 'NV'}</strong>),
                </p>
                <p style={{ margin: '0 0 14px 0' }}>
                  Quản lý bộ phận <strong>{emailPreviewItem.department || 'Phòng ban'}</strong> vừa ban hành lệnh phân công làm thêm giờ (Overtime - OT) trên hệ thống VisionHR cho bạn với nội dung sau:
                </p>

                <div
                  style={{
                    background: '#f8fafc',
                    border: '1px solid #e2e8f0',
                    borderLeft: '4px solid #2563eb',
                    borderRadius: 8,
                    padding: '14px 16px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 8,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Building2 size={15} color="#2563eb" />
                    <span>
                      <strong>Bộ phận quản lý:</strong> {emailPreviewItem.department || 'Phòng ban'}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Calendar size={15} color="#2563eb" />
                    <span>
                      <strong>Ngày thực hiện tăng ca:</strong> {formatVNDate(emailPreviewItem.date)}
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Clock size={15} color="#2563eb" />
                    <span>
                      <strong>Khung giờ tăng ca:</strong>{' '}
                      <strong style={{ color: '#1d4ed8' }}>
                        {(() => {
                          const mRange = String(emailPreviewItem.reason || '').match(/(\d{2}:\d{2}\s*-\s*\d{2}:\d{2})/);
                          if (mRange) return mRange[1].replace(/\s+/g, ' ');
                          const isSun = isSundayStr(emailPreviewItem.date);
                          return isSun
                            ? Number(emailPreviewItem.hours) === 2 ? '08:00 - 10:00' : '08:00 - 12:00'
                            : Number(emailPreviewItem.hours) === 2 ? '17:30 - 19:30' : '17:30 - 21:30';
                        })()}
                      </strong>
                    </span>
                  </div>
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                    <Clock size={15} color="#d97706" />
                    <span>
                      <strong>Thời lượng được phép tăng ca:</strong>{' '}
                      <strong style={{ color: '#b45309' }}>
                        +{emailPreviewItem.hours} giờ (Hệ số lương{' '}
                        {isSundayStr(emailPreviewItem.date) ? '200% Chủ Nhật' : '150% Ngày thường'})
                      </strong>
                    </span>
                  </div>
                  <div
                    style={{
                      background: '#fffbeb',
                      border: '1px solid #fde68a',
                      borderRadius: 6,
                      padding: '10px 12px',
                      marginTop: 4,
                      color: '#92400e',
                    }}
                  >
                    <strong>Nội dung công việc được giao:</strong> {emailPreviewItem.reason}
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
}

function StatusBadge({ status, reason }: { status: OvertimeStatus; reason?: string }) {
  const isConfirmed = String(reason || '').includes('[NV đã xác nhận]');
  const isDeclinedByEmp = String(reason || '').includes('[NV báo bận:');
  const map: Record<OvertimeStatus, { color: string; bg: string; border: string; label: string }> = {
    cho_duyet: { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', label: '✓ Quản lý đã phân công' },
    da_duyet: isConfirmed
      ? { color: '#15803d', bg: '#dcfce7', border: '#86efac', label: '✓ NV đã xác nhận OT' }
      : { color: '#1d4ed8', bg: '#eff6ff', border: '#bfdbfe', label: '✓ Quản lý đã phân công' },
    tu_choi: {
      color: '#dc2626',
      bg: '#fef2f2',
      border: '#fecaca',
      label: isDeclinedByEmp ? '✗ NV báo bận / Đã hủy' : 'Đã hủy lệnh',
    },
  };
  const item = map[status] || { color: '#16a34a', bg: '#f0fdf4', border: '#bbf7d0', label: '✓ Quản lý đã phân công' };
  return (
    <span
      style={{
        color: item.color,
        background: item.bg,
        border: `1px solid ${item.border}`,
        padding: '4px 10px',
        borderRadius: 20,
        fontWeight: 600,
        fontSize: 12,
        whiteSpace: 'nowrap',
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
  marginBottom: 6,
};
const inputStyle: React.CSSProperties = {
  padding: '10px 12px',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  fontSize: 13.5,
  width: '100%',
  outline: 'none',
  boxSizing: 'border-box',
};
