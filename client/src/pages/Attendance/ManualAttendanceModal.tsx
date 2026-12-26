import React, { useState, useEffect } from 'react';
import { X, User, Users, AlertCircle, CheckCircle } from 'lucide-react';
import { createManualAttendance } from '../../services/attendanceApi';
import axiosClient from '../../utils/axiosClient';

export interface ManualAttendancePrefill {
  employeeCode?: string;
  employeeName?: string;
  date: string;
  checkIn?: string;
  checkOut?: string;
  reason?: string;
  lockEmployeeAndDate?: boolean;
}

interface ManualAttendanceModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: () => void;
  prefill?: ManualAttendancePrefill | null;
}

interface EmployeeOption {
  id: number;
  code: string;
  name: string;
  department: string;
}

export default function ManualAttendanceModal({ isOpen, onClose, onSuccess, prefill = null }: ManualAttendanceModalProps) {
  const [employees, setEmployees] = useState<EmployeeOption[]>([]);
  const [mode, setMode] = useState<'single' | 'department'>('single');
  const [selectedEmpId, setSelectedEmpId] = useState<number | ''>('');
  const [selectedDept, setSelectedDept] = useState<string>('ALL');
  const [selectedEmpIds, setSelectedEmpIds] = useState<number[]>([]);
  const [date, setDate] = useState<string>(new Date().toISOString().slice(0, 10));
  const [checkIn, setCheckIn] = useState<string>('08:00');
  const [checkOut, setCheckOut] = useState<string>('17:00');
  const [status, setStatus] = useState<'dung_gio' | 'di_muon' | 'vang_mat'>('dung_gio');
  const [reason, setReason] = useState<string>('Sự cố mất điện toàn công ty - chấm công bù thủ công');
  const [customReason, setCustomReason] = useState<string>('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const isLocked = Boolean(prefill?.lockEmployeeAndDate);

  useEffect(() => {
    if (!isOpen) return;
    setError(null);
    if (prefill) {
      setMode('single');
      if (prefill.date) setDate(prefill.date);
      setCheckIn(prefill.checkIn || '08:00');
      setCheckOut(prefill.checkOut || '17:00');
      setStatus('dung_gio');
      if (prefill.reason) {
        setReason('other');
        setCustomReason(prefill.reason);
      }
    } else {
      setDate(new Date().toISOString().slice(0, 10));
      setCheckIn('08:00');
      setCheckOut('17:00');
      setReason('Sự cố mất điện toàn công ty - chấm công bù thủ công');
      setCustomReason('');
    }
    axiosClient
      .get('/employees')
      .then((res) => {
        const list = Array.isArray(res.data) ? res.data : res.data.employees || [];
        const mapped: EmployeeOption[] = list.map((e: any) => ({
          id: e.id || e.ma_nhan_vien,
          code: e.code || e.ma_so,
          name: e.name || e.ho_ten,
          department: e.department || e.ten_phong_ban || 'Công ty',
        }));
        setEmployees(mapped);
        if (prefill) {
          const matched = mapped.find(
            (m) =>
              (prefill.employeeCode && m.code?.toLowerCase() === prefill.employeeCode.toLowerCase()) ||
              (prefill.employeeName && m.name?.toLowerCase() === prefill.employeeName.toLowerCase())
          );
          if (matched) {
            setSelectedEmpId(matched.id);
          } else if (mapped.length > 0) {
            setSelectedEmpId(mapped[0].id);
          }
        } else if (mapped.length > 0 && !selectedEmpId) {
          setSelectedEmpId(mapped[0].id);
        }
        const initialFiltered = selectedDept === 'ALL'
          ? mapped
          : mapped.filter((m) => m.department === selectedDept);
        setSelectedEmpIds(initialFiltered.map((m) => m.id));
      })
      .catch(() => {});
  }, [isOpen, prefill]);

  if (!isOpen) return null;

  const departments = Array.from(new Set(employees.map((e) => e.department))).sort();
  const deptEmployees = selectedDept === 'ALL' ? employees : employees.filter((e) => e.department === selectedDept);
  const deptEmployeeIdSet = new Set(deptEmployees.map((e) => e.id));
  const activeSelectedIds = selectedEmpIds.filter((id) => deptEmployeeIdSet.has(id));

  const handleSelectDepartment = (dept: string) => {
    setSelectedDept(dept);
    const filtered = dept === 'ALL' ? employees : employees.filter((e) => e.department === dept);
    setSelectedEmpIds(filtered.map((e) => e.id));
  };

  const toggleEmployeeId = (id: number) => {
    setSelectedEmpIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (mode === 'single' && !selectedEmpId) {
      setError('Vui lòng chọn nhân viên cần chấm công bù.');
      return;
    }
    if (mode === 'department' && activeSelectedIds.length === 0) {
      setError('Vui lòng chọn ít nhất 1 nhân viên trong bộ phận cần chấm công bù.');
      return;
    }
    if (!date) {
      setError('Vui lòng chọn ngày chấm công.');
      return;
    }
    if (checkIn && checkOut && checkOut <= checkIn) {
      setError('Giờ ra (Check-out) phải sau Giờ vào (Check-in).');
      return;
    }

    setLoading(true);
    setError(null);

    const finalReason = reason === 'other' ? customReason || 'Lý do khác' : reason;

    try {
      await createManualAttendance({
        ...(mode === 'single' ? { employeeId: Number(selectedEmpId) } : { employeeIds: activeSelectedIds }),
        date,
        checkIn: checkIn ? `${checkIn}:00` : undefined,
        checkOut: checkOut ? `${checkOut}:00` : undefined,
        status,
        reason: finalReason,
      });
      onSuccess();
      onClose();
    } catch (err: any) {
      setError(err?.response?.data?.message || err?.message || 'Lỗi khi lưu chấm công bù.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        position: 'fixed',
        inset: 0,
        zIndex: 9999,
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'rgba(15, 23, 42, 0.65)',
        backdropFilter: 'blur(4px)',
        padding: 16,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 540,
          background: '#ffffff',
          borderRadius: 16,
          boxShadow: '0 20px 25px -5px rgba(0, 0, 0, 0.2), 0 10px 10px -5px rgba(0, 0, 0, 0.04)',
          overflow: 'hidden',
          display: 'flex',
          flexDirection: 'column',
          animation: 'fadeInScale 0.2s ease-out',
        }}
      >
        {/* Header */}
        <div
          style={{
            padding: '18px 24px',
            borderBottom: '1px solid #e2e8f0',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            background: 'linear-gradient(135deg, #1e40af 0%, #2563eb 100%)',
            color: '#ffffff',
          }}
        >
          <div>
            <h3 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: '#ffffff' }}>
              ➕ Chấm Công Bù / Điều Chỉnh Thủ Công
            </h3>
            <p style={{ margin: '4px 0 0 0', fontSize: 13, color: '#bfdbfe' }}>
              Dành cho Ban Quản trị / HR xử lý sự cố mất điện, mất mạng hoặc việc đột xuất
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            style={{
              background: 'rgba(255, 255, 255, 0.15)',
              border: 'none',
              borderRadius: 8,
              padding: 6,
              cursor: 'pointer',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
            }}
          >
            <X size={18} />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} style={{ padding: '20px 24px', display: 'flex', flexDirection: 'column', gap: 14, maxHeight: '80vh', overflowY: 'auto' }}>
          {error && (
            <div
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: 8,
                padding: '10px 14px',
                borderRadius: 8,
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#b91c1c',
                fontSize: 13,
              }}
            >
              <AlertCircle size={16} />
              <span>{error}</span>
            </div>
          )}

          {/* Chế độ chọn: Từng nhân viên / Hàng loạt theo bộ phận (ẩn khi duyệt từ đơn yêu cầu bù công) */}
          {!isLocked && (
          <div style={{ display: 'flex', gap: 8, background: '#f1f5f9', padding: 4, borderRadius: 10 }}>
            <button
              type="button"
              onClick={() => setMode('single')}
              style={{
                flex: 1,
                padding: '8px 10px',
                borderRadius: 8,
                border: 'none',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                background: mode === 'single' ? '#ffffff' : 'transparent',
                color: mode === 'single' ? '#1e40af' : '#64748b',
                boxShadow: mode === 'single' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              <User size={15} />
              Từng nhân viên
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('department');
                handleSelectDepartment(selectedDept);
              }}
              style={{
                flex: 1,
                padding: '8px 10px',
                borderRadius: 8,
                border: 'none',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                justifyContent: 'center',
                gap: 6,
                background: mode === 'department' ? '#ffffff' : 'transparent',
                color: mode === 'department' ? '#1e40af' : '#64748b',
                boxShadow: mode === 'department' ? '0 1px 3px rgba(0,0,0,0.08)' : 'none',
              }}
            >
              <Users size={15} />
              Hàng loạt theo Bộ phận
            </button>
          </div>
          )}

          {isLocked && (
            <div
              style={{
                padding: '9px 12px',
                borderRadius: 8,
                background: '#eff6ff',
                border: '1px solid #bfdbfe',
                color: '#1e40af',
                fontSize: 12.5,
                fontWeight: 600,
              }}
            >
              Đang xử lý đúng theo yêu cầu bù công của nhân viên — đã khóa Nhân viên & Ngày làm việc để tránh chấm nhầm ngày khác.
            </div>
          )}

          {mode === 'single' ? (
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                Chọn nhân viên <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <select
                value={selectedEmpId}
                disabled={isLocked}
                onChange={(e) => setSelectedEmpId(Number(e.target.value))}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  fontSize: 14,
                  outline: 'none',
                  background: isLocked ? '#f1f5f9' : '#ffffff',
                  color: '#0f172a',
                  cursor: isLocked ? 'not-allowed' : 'pointer',
                }}
                required
              >
                {employees.map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.name} ({emp.code}) - {emp.department}
                  </option>
                ))}
              </select>
            </div>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                  🏢 Chọn bộ phận / phòng ban <span style={{ color: '#ef4444' }}>*</span>
                </label>
                <select
                  value={selectedDept}
                  onChange={(e) => handleSelectDepartment(e.target.value)}
                  style={{
                    width: '100%',
                    padding: '9px 12px',
                    borderRadius: 8,
                    border: '1px solid #cbd5e1',
                    fontSize: 14,
                    outline: 'none',
                    background: '#ffffff',
                  }}
                >
                  <option value="ALL">Toàn công ty ({employees.length} nhân viên)</option>
                  {departments.map((dept) => {
                    const cnt = employees.filter((e) => e.department === dept).length;
                    return (
                      <option key={dept} value={dept}>
                        {dept} ({cnt} nhân viên)
                      </option>
                    );
                  })}
                </select>
              </div>

              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, padding: 10, background: '#f8fafc' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 8 }}>
                  <span style={{ fontSize: 12.5, fontWeight: 600, color: '#334155' }}>
                    Đã chọn: <strong style={{ color: '#2563eb' }}>{activeSelectedIds.length}</strong> / {deptEmployees.length} nhân viên
                  </span>
                  <div style={{ display: 'flex', gap: 8 }}>
                    <button
                      type="button"
                      onClick={() => setSelectedEmpIds(deptEmployees.map((e) => e.id))}
                      style={{ fontSize: 12, color: '#2563eb', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Chọn tất cả
                    </button>
                    <button
                      type="button"
                      onClick={() => setSelectedEmpIds([])}
                      style={{ fontSize: 12, color: '#64748b', background: 'none', border: 'none', cursor: 'pointer', fontWeight: 600 }}
                    >
                      Bỏ chọn
                    </button>
                  </div>
                </div>
                <div style={{ maxHeight: 140, overflowY: 'auto', display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(210px, 1fr))', gap: 6 }}>
                  {deptEmployees.map((emp) => {
                    const checked = selectedEmpIds.includes(emp.id);
                    return (
                      <label
                        key={emp.id}
                        style={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 6,
                          padding: '5px 8px',
                          borderRadius: 6,
                          background: checked ? '#eff6ff' : '#ffffff',
                          border: `1px solid ${checked ? '#93c5fd' : '#e2e8f0'}`,
                          fontSize: 12.5,
                          cursor: 'pointer',
                        }}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleEmployeeId(emp.id)}
                        />
                        <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                          {emp.name} ({emp.code})
                        </span>
                      </label>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* Ngày chấm công */}
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
              Ngày làm việc <span style={{ color: '#ef4444' }}>*</span>
              {isLocked && (
                <span style={{ marginLeft: 8, fontSize: 11.5, color: '#1d4ed8', fontWeight: 700 }}>
                  (Cố định đúng ngày yêu cầu bù công)
                </span>
              )}
            </label>
            <input
              type="date"
              value={date}
              disabled={isLocked}
              readOnly={isLocked}
              onChange={(e) => {
                if (!isLocked) setDate(e.target.value);
              }}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                fontSize: 14,
                outline: 'none',
                boxSizing: 'border-box',
                background: isLocked ? '#f1f5f9' : '#ffffff',
                color: '#0f172a',
                cursor: isLocked ? 'not-allowed' : 'pointer',
              }}
              required
            />
          </div>

          {/* Giờ vào & Giờ ra */}
          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                ⏰ Giờ vào (Check-in) <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <input
                type="time"
                value={checkIn}
                onChange={(e) => setCheckIn(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  fontSize: 14,
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
                required
              />
            </div>
            <div>
              <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
                ⏰ Giờ ra (Check-out) <span style={{ color: '#ef4444' }}>*</span>
              </label>
              <input
                type="time"
                value={checkOut}
                onChange={(e) => setCheckOut(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  fontSize: 14,
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
                required
              />
            </div>
          </div>

          {/* Trạng thái */}
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
              🎯 Trạng thái tính công
            </label>
            <div style={{ display: 'flex', gap: 10 }}>
              <label
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: status === 'dung_gio' ? '2px solid #16a34a' : '1px solid #cbd5e1',
                  background: status === 'dung_gio' ? '#f0fdf4' : '#ffffff',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                  color: status === 'dung_gio' ? '#166534' : '#475569',
                }}
              >
                <input
                  type="radio"
                  name="status"
                  value="dung_gio"
                  checked={status === 'dung_gio'}
                  onChange={() => setStatus('dung_gio')}
                  style={{ display: 'none' }}
                />
                🟢 Đúng giờ
              </label>
              <label
                style={{
                  flex: 1,
                  display: 'flex',
                  alignItems: 'center',
                  gap: 6,
                  padding: '8px 12px',
                  borderRadius: 8,
                  border: status === 'di_muon' ? '2px solid #eab308' : '1px solid #cbd5e1',
                  background: status === 'di_muon' ? '#fefce8' : '#ffffff',
                  cursor: 'pointer',
                  fontSize: 13,
                  fontWeight: 600,
                  color: status === 'di_muon' ? '#854d0e' : '#475569',
                }}
              >
                <input
                  type="radio"
                  name="status"
                  value="di_muon"
                  checked={status === 'di_muon'}
                  onChange={() => setStatus('di_muon')}
                  style={{ display: 'none' }}
                />
                🟡 Đi muộn
              </label>
            </div>
          </div>

          {/* Lý do điều chỉnh */}
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, color: '#334155', marginBottom: 6 }}>
              📝 Lý do chấm công bù (Ghi nhận Audit Trail)
            </label>
            <select
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              style={{
                width: '100%',
                padding: '9px 12px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                fontSize: 14,
                outline: 'none',
                background: '#ffffff',
                marginBottom: reason === 'other' ? 8 : 0,
              }}
            >
              <option value="Sự cố mất điện toàn công ty - chấm công bù thủ công">
                ⚡ Sự cố mất điện toàn công ty (Mất wifi/thiết bị tắt)
              </option>
              <option value="Sự cố đường truyền Internet / Wifi nội bộ">
                🌐 Sự cố đứt cáp / mất mạng Wifi nội bộ
              </option>
              <option value="Thiết bị Kiosk nhận diện khuôn mặt đang bảo trì">
                📷 Thiết bị Kiosk / Camera đang bảo trì, nâng cấp
              </option>
              <option value="Nhân viên đi công tác ngoài công ty được phê duyệt">
                💼 Nhân viên đi gặp khách hàng / công tác được duyệt
              </option>
              <option value="other">✏️ Lý do đặc thù khác...</option>
            </select>
            {reason === 'other' && (
              <input
                type="text"
                placeholder="Nhập lý do cụ thể..."
                value={customReason}
                onChange={(e) => setCustomReason(e.target.value)}
                style={{
                  width: '100%',
                  padding: '9px 12px',
                  borderRadius: 8,
                  border: '1px solid #cbd5e1',
                  fontSize: 14,
                  outline: 'none',
                  boxSizing: 'border-box',
                }}
                required
              />
            )}
          </div>

          {/* Footer buttons */}
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 8 }}>
            <button
              type="button"
              onClick={onClose}
              disabled={loading}
              style={{
                padding: '9px 16px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                background: '#ffffff',
                color: '#475569',
                fontSize: 13,
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Hủy bỏ
            </button>
            <button
              type="submit"
              disabled={loading}
              style={{
                padding: '9px 20px',
                borderRadius: 8,
                border: 'none',
                background: '#2563eb',
                color: '#ffffff',
                fontSize: 13,
                fontWeight: 600,
                cursor: loading ? 'not-allowed' : 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                boxShadow: '0 2px 4px rgba(37, 99, 235, 0.25)',
              }}
            >
              <CheckCircle size={15} />
              {loading ? 'Đang lưu...' : 'Xác nhận Chấm công bù'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
