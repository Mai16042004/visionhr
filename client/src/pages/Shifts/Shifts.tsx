import React, { useEffect, useState } from 'react';
import { Clock, Plus, Building2, Sparkles } from 'lucide-react';
import { getShifts, createShift, updateShift, deleteShift } from '../../services/attendanceApi';
import { getDepartments } from '../../services/employeeApi';
import Table, { Column } from '../../components/Table/Table';
import Button from '../../components/Button/Button';
import Modal from '../../components/Modal/Modal';
import { useAuthStore } from '../../store/authStore';
import { Department, Shift } from '../../types';

interface ShiftForm {
  name: string;
  startTime: string;
  endTime: string;
  departmentId: string | number;
}

const emptyForm: ShiftForm = { name: '', startTime: '08:00', endTime: '17:00', departmentId: '' };

const SHIFT_PRESETS = [
  { label: 'Ca Sáng tiêu chuẩn', timeBadge: '08:00 - 12:00', name: 'Ca Sáng', startTime: '08:00', endTime: '12:00', desc: 'Khung giờ làm việc buổi sáng (4 tiếng)' },
  { label: 'Ca Chiều tiêu chuẩn', timeBadge: '13:00 - 17:00', name: 'Ca Chiều', startTime: '13:00', endTime: '17:00', desc: 'Khung giờ làm việc buổi chiều (4 tiếng)' },
  { label: 'Ca Hành chính (Mặc định)', timeBadge: '08:00 - 17:00', name: 'Ca Hành chính', startTime: '08:00', endTime: '17:00', desc: 'Chuẩn 8 tiếng Luật LĐ 2019 (08:00 - 17:00, nghỉ trưa 12:00 - 13:00)' },
  { label: 'Ca Tối / Trực đêm', timeBadge: '18:00 - 22:00', name: 'Ca Tối / Trực đêm', startTime: '18:00', endTime: '22:00', desc: 'Ca trực IT hỗ trợ hệ thống, Sales, CSKH' },
];

export default function Shifts() {
  const [shifts, setShifts] = useState<Shift[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<Shift | null>(null);
  const [form, setForm] = useState<ShiftForm>(emptyForm);
  const [formError, setFormError] = useState<string>('');
  const [saving, setSaving] = useState(false);

  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const isManager = role === 'manager';
  const managerDeptId = user?.departmentId || (user as any)?.department || '';
  const managerDeptName = user?.departmentName || '';
  const canEdit = role === 'admin' || role === 'hr' || role === 'manager';

  const load = () => {
    getShifts().then(setShifts).catch(() => setShifts([]));
  };

  useEffect(() => {
    load();
    getDepartments().then(setDepartments).catch(() => {});
  }, []);

  const openCreate = () => {
    setEditTarget(null);
    setFormError('');
    setForm({
      ...emptyForm,
      departmentId: isManager && managerDeptId ? String(managerDeptId) : '',
    });
    setModalOpen(true);
  };

  const openEdit = (shift: any) => {
    setEditTarget(shift);
    setFormError('');
    const rawStart = shift.startTime || shift.start_time || '08:00';
    const rawEnd = shift.endTime || shift.end_time || '17:00';
    setForm({
      name: shift.name || '',
      startTime: String(rawStart).slice(0, 5),
      endTime: String(rawEnd).slice(0, 5),
      departmentId: shift.departmentId || shift.department_id || (isManager && managerDeptId ? String(managerDeptId) : ''),
    });
    setModalOpen(true);
  };

  const handleClose = () => {
    setModalOpen(false);
    setEditTarget(null);
    setForm(emptyForm);
    setFormError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError('');

    if (!form.name.trim()) {
      setFormError('Vui lòng nhập tên ca làm việc.');
      return;
    }
    if (!form.startTime || !form.endTime) {
      setFormError('Vui lòng chọn đầy đủ giờ bắt đầu và giờ kết thúc.');
      return;
    }

    setSaving(true);
    const deptIdNum = form.departmentId ? Number(form.departmentId) : null;
    const payload: any = {
      name: form.name.trim(),
      startTime: form.startTime,
      endTime: form.endTime,
      departmentId: deptIdNum,
      // Tương thích ngược với cả định dạng snake_case
      start_time: form.startTime,
      end_time: form.endTime,
      department_id: deptIdNum,
    };
    try {
      if (editTarget) {
        await updateShift(editTarget.id, payload);
      } else {
        await createShift(payload);
      }
      load();
      handleClose();
    } catch (err: any) {
      setFormError(err?.response?.data?.message || 'Có lỗi xảy ra khi lưu ca làm việc.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (shift: Shift) => {
    if (!window.confirm(`Xóa ca "${shift.name}"?`)) return;
    try {
      await deleteShift(shift.id);
      load();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Xóa thất bại.');
    }
  };

  const filteredShifts = shifts.filter((s: any) => {
    if (deptFilter === 'all') return true;
    if (deptFilter === 'company') return !s.departmentId && !s.department_id;
    return String(s.departmentId || s.department_id) === deptFilter;
  });

  const columns: Column<Shift>[] = [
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
      key: 'name',
      label: 'Tên ca làm việc',
      render: (r: any) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <Clock size={15} color="#2563eb" />
          <span style={{ fontWeight: 700, color: '#0f172a' }}>{r.name}</span>
        </div>
      ),
    },
    {
      key: 'startTime',
      label: 'Giờ bắt đầu',
      render: (r: any) => (
        <span style={{ fontWeight: 600, color: '#16a34a', background: '#f0fdf4', padding: '3px 8px', borderRadius: 6, border: '1px solid #bbf7d0', fontSize: 12.5 }}>
          {String(r.startTime || r.start_time || '').slice(0, 5)}
        </span>
      ),
    },
    {
      key: 'endTime',
      label: 'Giờ kết thúc',
      render: (r: any) => (
        <span style={{ fontWeight: 600, color: '#2563eb', background: '#eff6ff', padding: '3px 8px', borderRadius: 6, border: '1px solid #bfdbfe', fontSize: 12.5 }}>
          {String(r.endTime || r.end_time || '').slice(0, 5)}
        </span>
      ),
    },
    {
      key: 'department',
      label: 'Bộ phận / Phòng ban áp dụng',
      render: (r: any) => {
        const deptName = r.department || r.departmentName;
        return deptName ? (
          <span style={{ fontWeight: 600, color: '#1e40af', background: '#eff6ff', padding: '3px 10px', borderRadius: 6, fontSize: 12 }}>
            🏢 {deptName}
          </span>
        ) : (
          <span style={{ color: '#475569', background: '#f1f5f9', padding: '3px 10px', borderRadius: 6, fontSize: 12, fontWeight: 600 }}>
            🌐 Toàn công ty
          </span>
        );
      },
    },
    ...(canEdit
      ? [
          {
            key: 'actions',
            label: 'Thao tác',
            render: (row: Shift) => (
              <div style={{ display: 'flex', gap: 6 }}>
                <Button variant="secondary" onClick={() => openEdit(row)}>
                  Sửa
                </Button>
                <Button variant="danger" onClick={() => handleDelete(row)}>
                  Xóa
                </Button>
              </div>
            ),
          },
        ]
      : []),
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px 0', color: '#111827', display: 'flex', alignItems: 'center', gap: 8 }}>
            <Clock size={22} color="#184a8c" />
            {isManager && managerDeptName
              ? `Quản lý ca làm việc — Bộ phận: ${managerDeptName}`
              : 'Quản lý ca làm việc'}
          </h1>
          <p style={{ color: '#6b7280', margin: 0, fontSize: 14 }}>
            Thiết lập khung giờ ca sáng, ca chiều, ca hành chính và phân bổ theo từng bộ phận quản lý
          </p>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          {!isManager && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <Building2 size={15} color="#64748b" />
              <select
                style={{ ...inputStyle, width: 'auto', padding: '7px 12px', fontSize: 13 }}
                value={deptFilter}
                onChange={(e) => setDeptFilter(e.target.value)}
              >
                <option value="all">Tất cả bộ phận ({shifts.length} ca)</option>
                <option value="company">Áp dụng Toàn công ty</option>
                {departments.map((d) => (
                  <option key={d.id} value={String(d.id)}>
                    Bộ phận: {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {canEdit && (
            <Button onClick={openCreate}>
              <Plus size={15} style={{ marginRight: 5 }} /> Thêm ca làm việc
            </Button>
          )}
        </div>
      </div>

      <Table columns={columns} data={filteredShifts} />

      <Modal
        open={modalOpen}
        width={680}
        title={editTarget ? 'Chỉnh sửa khung giờ ca làm việc' : 'Thiết lập ca làm việc mới'}
        onClose={handleClose}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={handleClose}>
              Hủy bỏ
            </Button>
            <Button type="submit" form="shift-form" disabled={saving}>
              {saving ? 'Đang lưu...' : editTarget ? 'Cập nhật ca làm việc' : 'Tạo ca làm việc'}
            </Button>
          </>
        }
      >
        <form id="shift-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {formError && (
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                borderRadius: 10,
                padding: '12px 14px',
                fontSize: 13.5,
                fontWeight: 500,
              }}
            >
              {formError}
            </div>
          )}

          {/* Gợi ý chọn nhanh ca mẫu dạng lưới 2x2 rộng rãi, bắt mắt */}
          {!editTarget && (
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
                <Sparkles size={15} /> Chọn nhanh mẫu khung giờ ca tiêu chuẩn:
              </label>
              <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, 1fr)', gap: 10 }}>
                {SHIFT_PRESETS.map((preset) => {
                  const isSelected = form.name === preset.name && form.startTime === preset.startTime;
                  return (
                    <button
                      key={preset.name}
                      type="button"
                      onClick={() =>
                        setForm((prev) => ({
                          ...prev,
                          name: preset.name,
                          startTime: preset.startTime,
                          endTime: preset.endTime,
                        }))
                      }
                      style={{
                        padding: '10px 14px',
                        borderRadius: 10,
                        border: isSelected ? '2px solid #2563eb' : '1px solid #cbd5e1',
                        background: isSelected ? '#eff6ff' : '#ffffff',
                        cursor: 'pointer',
                        textAlign: 'left',
                        display: 'flex',
                        flexDirection: 'column',
                        gap: 4,
                        boxShadow: isSelected ? '0 2px 8px rgba(37, 99, 235, 0.12)' : 'none',
                        transition: 'all 0.15s ease',
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
                        <span style={{ fontWeight: 700, fontSize: 13.5, color: '#0f172a' }}>{preset.label}</span>
                        <span
                          style={{
                            fontSize: 11.5,
                            fontWeight: 700,
                            color: '#1d4ed8',
                            background: '#dbeafe',
                            padding: '2px 8px',
                            borderRadius: 999,
                            whiteSpace: 'nowrap',
                          }}
                        >
                          {preset.timeBadge}
                        </span>
                      </div>
                      <span style={{ fontSize: 11.5, color: '#64748b' }}>{preset.desc}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div style={{ display: 'grid', gridTemplateColumns: '1.2fr 1fr', gap: 16 }}>
            <div>
              <label style={labelStyle}>Tên ca làm việc *</label>
              <input
                style={inputStyle}
                placeholder="VD: Ca Hành chính, Ca Sáng, Ca Chiều..."
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                required
              />
            </div>
            <div>
              <label style={labelStyle}>Bộ phận / Phòng ban áp dụng</label>
              <select
                style={{
                  ...inputStyle,
                  background: isManager && Boolean(managerDeptId) ? '#f1f5f9' : '#ffffff',
                }}
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                disabled={isManager && Boolean(managerDeptId)}
              >
                {!isManager && <option value="">🌐 Áp dụng Toàn công ty (Mặc định)</option>}
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    🏢 Bộ phận: {d.name}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div
            style={{
              display: 'grid',
              gridTemplateColumns: '1fr 1fr',
              gap: 16,
              background: '#f8fafc',
              padding: '14px 16px',
              borderRadius: 12,
              border: '1px solid #e2e8f0',
            }}
          >
            <div>
              <label style={labelStyle}>⏰ Giờ bắt đầu vào ca *</label>
              <input
                type="time"
                style={{ ...inputStyle, background: '#ffffff', fontWeight: 600 }}
                value={form.startTime}
                onChange={(e) => setForm({ ...form, startTime: e.target.value })}
                required
              />
              <span style={{ fontSize: 11.5, color: '#64748b', marginTop: 4, display: 'block' }}>
                Mốc giờ chuẩn để AI đối soát Đúng giờ / Đi muộn
              </span>
            </div>
            <div>
              <label style={labelStyle}>🏁 Giờ kết thúc tan ca *</label>
              <input
                type="time"
                style={{ ...inputStyle, background: '#ffffff', fontWeight: 600 }}
                value={form.endTime}
                onChange={(e) => setForm({ ...form, endTime: e.target.value })}
                required
              />
              <span style={{ fontSize: 11.5, color: '#64748b', marginTop: 4, display: 'block' }}>
                Mốc giờ chuẩn để AI ghi nhận Giờ ra hoàn thành ca
              </span>
            </div>
          </div>

          {isManager && managerDeptName && (
            <div
              style={{
                fontSize: 12.5,
                color: '#1e40af',
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                padding: '8px 12px',
                borderRadius: 8,
              }}
            >
              ℹ️ Tài khoản Quản lý bộ phận đang thiết lập khung giờ ca cho <strong>{managerDeptName}</strong>.
            </div>
          )}
        </form>
      </Modal>
    </div>
  );
}

const labelStyle: React.CSSProperties = { display: 'block', fontSize: 13, fontWeight: 600, color: '#374151', marginBottom: 4 };
const inputStyle: React.CSSProperties = {
  padding: '9px 12px',
  border: '1px solid #e5e7eb',
  borderRadius: 8,
  fontSize: 14,
  width: '100%',
  outline: 'none',
  boxSizing: 'border-box',
};
