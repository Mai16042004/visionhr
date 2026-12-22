import React, { useEffect, useState } from 'react';
import {
  CalendarHeart,
  ShieldCheck,
  Clock,
  BookOpen,
  Plus,
  Trash2,
  Save,
  CheckCircle2,
  Sparkles,
} from 'lucide-react';
import {
  getLaborPolicy,
  updateLaborPolicy,
  upsertPublicHoliday,
  deletePublicHoliday,
  LaborPolicyConfig,
} from '../../services/policyApi';
import { useAuthStore } from '../../store/authStore';
import Button from '../../components/Button/Button';
import { formatDisplayDate } from '../../utils/formatters';

export default function Policies() {
  const user = useAuthStore((s) => s.user);
  const canEdit = user?.role === 'admin' || user?.role === 'hr';

  const [policy, setPolicy] = useState<LaborPolicyConfig | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState('');

  const [newHolidayDate, setNewHolidayDate] = useState('');
  const [newHolidayName, setNewHolidayName] = useState('');
  const [addingHoliday, setAddingHoliday] = useState(false);

  const loadPolicy = async () => {
    try {
      setLoading(true);
      const data = await getLaborPolicy();
      setPolicy(data);
    } catch {
      setPolicy(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadPolicy();
  }, []);

  const handleAddHoliday = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newHolidayDate || !newHolidayName.trim()) {
      alert('Vui lòng nhập đầy đủ Ngày và Tên ngày nghỉ Lễ.');
      return;
    }
    setAddingHoliday(true);
    try {
      const res = await upsertPublicHoliday({
        date: newHolidayDate,
        name: newHolidayName.trim(),
        paid: true,
      });
      setPolicy(res.policy);
      setNewHolidayDate('');
      setNewHolidayName('');
      setNotice('Đã thêm / cập nhật ngày nghỉ Lễ thành công!');
      setTimeout(() => setNotice(''), 4000);
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Không thể lưu ngày nghỉ Lễ.');
    } finally {
      setAddingHoliday(false);
    }
  };

  const handleDeleteHoliday = async (date: string, name: string) => {
    if (!window.confirm(`Xóa ngày nghỉ Lễ "${name}" (${formatDisplayDate(date)})?`)) return;
    try {
      const res = await deletePublicHoliday(date);
      setPolicy(res.policy);
      setNotice('Đã xóa ngày nghỉ Lễ.');
      setTimeout(() => setNotice(''), 3000);
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Không thể xóa ngày nghỉ Lễ.');
    }
  };

  const handleSaveRules = async () => {
    if (!policy) return;
    setSaving(true);
    try {
      const res = await updateLaborPolicy(policy);
      setPolicy(res.policy);
      setNotice('Đã lưu cập nhật Quy chế lao động thành công!');
      setTimeout(() => setNotice(''), 4000);
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Không thể lưu quy chế lao động.');
    } finally {
      setSaving(false);
    }
  };

  if (loading || !policy) {
    return <div style={{ padding: 32, color: '#64748b' }}>Đang tải Quy chế lao động & Lịch ngày nghỉ Lễ...</div>;
  }

  return (
    <div style={{ maxWidth: 1120, margin: '0 auto', display: 'flex', flexDirection: 'column', gap: 20 }}>
      {/* HEADER */}
      <div
        style={{
          background: 'linear-gradient(135deg, #184a8c 0%, #2563eb 100%)',
          color: '#ffffff',
          borderRadius: 16,
          padding: '22px 26px',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 14,
          boxShadow: '0 8px 24px rgba(24, 74, 140, 0.16)',
        }}
      >
        <div>
          <div style={{ display: 'inline-flex', alignItems: 'center', gap: 6, fontSize: 12, opacity: 0.9, marginBottom: 4 }}>
            <BookOpen size={14} /> Bộ luật Lao động 2019 • Luật BHXH 2024 • Nội quy VisionHR
          </div>
          <h1 style={{ margin: 0, fontSize: 23, fontWeight: 800 }}>Quy Chế Lao Động & Lịch Ngày Nghỉ Lễ</h1>
          <p style={{ margin: '4px 0 0', fontSize: 13.5, opacity: 0.92 }}>
            Minh bạch lịch nghỉ Lễ/Tết, hệ số công (1.0 / 0.5), tăng ca (×1.5 / ×2 / ×3), 4 loại nghỉ phép và tỷ lệ bảo hiểm
          </p>
        </div>
        {canEdit && (
          <Button onClick={handleSaveRules} disabled={saving}>
            <Save size={15} style={{ marginRight: 6 }} />
            {saving ? 'Đang lưu...' : 'Lưu tham số quy chế'}
          </Button>
        )}
      </div>

      {notice && (
        <div
          style={{
            background: '#ecfdf5',
            border: '1px solid #a7f3d0',
            color: '#065f46',
            padding: '10px 16px',
            borderRadius: 10,
            fontSize: 13.5,
            fontWeight: 600,
            display: 'flex',
            alignItems: 'center',
            gap: 8,
          }}
        >
          <CheckCircle2 size={16} />
          <span>{notice}</span>
        </div>
      )}

      {/* BỐ CỤC 2 CỘT */}
      <div style={{ display: 'grid', gridTemplateColumns: '1.1fr 0.9fr', gap: 20, alignItems: 'start' }}>
        {/* CỘT TRÁI: LỊCH NGÀY NGHỈ LỄ TRONG NĂM */}
        <div style={cardStyle}>
          <div style={cardTitleStyle}>
            <CalendarHeart size={18} color="#dc2626" />
            <span>DANH SÁCH NGÀY NGHỈ LỄ / TẾT ({policy.holidays.length} ngày)</span>
          </div>
          <p style={{ margin: '0 0 12px', fontSize: 12.5, color: '#64748b' }}>
            Nghỉ Lễ/Tết được hưởng <strong>100% nguyên lương</strong> (không trừ quỹ phép năm). Nếu được phân công đi làm ngày Lễ sẽ hưởng tổng <strong>×{policy.overtimeRates.holidayMultiplier * 100}%</strong> lương.
          </p>

          {canEdit && (
            <form
              onSubmit={handleAddHoliday}
              style={{
                display: 'grid',
                gridTemplateColumns: '145px 1fr auto',
                gap: 8,
                marginBottom: 14,
                background: '#f8fafc',
                padding: 10,
                borderRadius: 10,
                border: '1px solid #e2e8f0',
              }}
            >
              <input
                type="date"
                style={inputStyle}
                value={newHolidayDate}
                onChange={(e) => setNewHolidayDate(e.target.value)}
                required
              />
              <input
                type="text"
                style={inputStyle}
                placeholder="Tên ngày nghỉ Lễ (VD: Quốc khánh 2/9)..."
                value={newHolidayName}
                onChange={(e) => setNewHolidayName(e.target.value)}
                required
              />
              <Button type="submit" disabled={addingHoliday}>
                <Plus size={14} style={{ marginRight: 4 }} />
                Thêm
              </Button>
            </form>
          )}

          <div style={{ display: 'flex', flexDirection: 'column', gap: 8, maxHeight: 480, overflowY: 'auto' }}>
            {policy.holidays.map((h) => (
              <div
                key={h.date}
                style={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: '10px 12px',
                  borderRadius: 10,
                  background: '#fffafa',
                  border: '1px solid #fecaca',
                  gap: 10,
                }}
              >
                <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span
                    style={{
                      fontFamily: 'monospace',
                      fontWeight: 700,
                      fontSize: 12.5,
                      color: '#b91c1c',
                      background: '#fee2e2',
                      padding: '3px 8px',
                      borderRadius: 6,
                    }}
                  >
                    {formatDisplayDate(h.date)}
                  </span>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 13.5, color: '#0f172a' }}>{h.name}</div>
                    <div style={{ fontSize: 11, color: '#15803d', fontWeight: 600 }}>
                      ✓ Hưởng 100% lương • Đi làm ×{policy.overtimeRates.holidayMultiplier * 100}%
                    </div>
                  </div>
                </div>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => handleDeleteHoliday(h.date, h.name)}
                    title="Xóa ngày nghỉ Lễ"
                    style={{
                      border: '1px solid #fecaca',
                      background: '#ffffff',
                      color: '#dc2626',
                      borderRadius: 6,
                      padding: '5px 7px',
                      cursor: 'pointer',
                    }}
                  >
                    <Trash2 size={14} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </div>

        {/* CỘT PHẢI: THAM SỐ QUY CHẾ PHÉP, LƯƠNG, CA & BẢO HIỂM */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 18 }}>
          {/* Quy chế Công, Ca & Tăng ca */}
          <div style={cardStyle}>
            <div style={cardTitleStyle}>
              <Clock size={18} color="#2563eb" />
              <span>QUY CHẾ NGÀY CÔNG, CA GÃY & TĂNG CA (OT)</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
              <div>
                <label style={labelStyle}>Công chuẩn / tháng</label>
                <input
                  type="number"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.internalRules.standardWorkDaysPerMonth}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      internalRules: { ...policy.internalRules, standardWorkDaysPerMonth: Number(e.target.value) || 26 },
                    })
                  }
                />
              </div>
              <div>
                <label style={labelStyle}>OT Ngày thường (hệ số)</label>
                <input
                  type="number"
                  step="0.1"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.overtimeRates.weekdayMultiplier}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      overtimeRates: { ...policy.overtimeRates, weekdayMultiplier: Number(e.target.value) || 1.5 },
                    })
                  }
                />
              </div>
              <div>
                <label style={labelStyle}>OT Chủ Nhật (hệ số)</label>
                <input
                  type="number"
                  step="0.1"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.overtimeRates.weekendMultiplier}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      overtimeRates: { ...policy.overtimeRates, weekendMultiplier: Number(e.target.value) || 2.0 },
                    })
                  }
                />
              </div>
              <div>
                <label style={labelStyle}>OT Ngày Lễ/Tết (hệ số)</label>
                <input
                  type="number"
                  step="0.1"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.overtimeRates.holidayMultiplier}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      overtimeRates: { ...policy.overtimeRates, holidayMultiplier: Number(e.target.value) || 3.0 },
                    })
                  }
                />
              </div>
            </div>
            <div style={infoBoxStyle}>
              • <strong>Ca Hành chính (8 giờ):</strong> tính <strong>1.0 công</strong>. <strong>Ca gãy 4 giờ</strong> (Sáng / Chiều / Tối): tính <strong>0.5 công</strong>.<br />
              • Khi đổi ca (kể cả đổi đột xuất cho ngày mai), hệ thống <strong>tự động gửi Email + thông báo chuông</strong> về cho nhân viên.
            </div>
          </div>

          {/* Quy chế Bảo hiểm 8% + 1.5% + 1% */}
          <div style={cardStyle}>
            <div style={cardTitleStyle}>
              <ShieldCheck size={18} color="#047857" />
              <span>BẢO HIỂM BẮT BUỘC (LUẬT BHXH 2024)</span>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 10 }}>
              <div>
                <label style={labelStyle}>BHXH (%)</label>
                <input
                  type="number"
                  step="0.1"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.insurance.bhxhRate}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      insurance: { ...policy.insurance, bhxhRate: Number(e.target.value) || 0 },
                    })
                  }
                />
              </div>
              <div>
                <label style={labelStyle}>BHYT (%)</label>
                <input
                  type="number"
                  step="0.1"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.insurance.bhytRate}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      insurance: { ...policy.insurance, bhytRate: Number(e.target.value) || 0 },
                    })
                  }
                />
              </div>
              <div>
                <label style={labelStyle}>BHTN (%)</label>
                <input
                  type="number"
                  step="0.1"
                  style={inputStyle}
                  disabled={!canEdit}
                  value={policy.insurance.bhtnRate}
                  onChange={(e) =>
                    setPolicy({
                      ...policy,
                      insurance: { ...policy.insurance, bhtnRate: Number(e.target.value) || 0 },
                    })
                  }
                />
              </div>
            </div>
            <div style={infoBoxStyle}>
              • Tổng mức trích đóng NLĐ: <strong>{(policy.insurance.bhxhRate + policy.insurance.bhytRate + policy.insurance.bhtnRate).toFixed(1)}%</strong> ({policy.insurance.bhxhRate}% BHXH + {policy.insurance.bhytRate}% BHYT + {policy.insurance.bhtnRate}% BHTN).<br />
              • Nghỉ không lương / chế độ BHXH từ <strong>≥ {policy.insurance.unpaidThresholdWorkingDays} ngày làm việc/tháng</strong>: miễn đóng <strong>BHXH & BHTN</strong> (trợ cấp ốm đau/thai sản do Cơ quan BHXH chi trả trực tiếp).
            </div>
          </div>

          {/* Quy chế 4 loại nghỉ phép */}
          <div style={cardStyle}>
            <div style={cardTitleStyle}>
              <Sparkles size={18} color="#7c3aed" />
              <span>QUY CHẾ 4 LOẠI NGHỈ PHÉP & DUYỆT ĐƠN</span>
            </div>
            <div style={{ fontSize: 12.5, color: '#334155', lineHeight: 1.7 }}>
              <div>1. <strong>Nghỉ phép năm:</strong> {policy.annualLeave.normalDays} ngày/năm (HĐ chính thức) + <strong>+1 ngày mỗi {policy.annualLeave.seniorityYearsPerExtraDay} năm</strong> thâm niên; tính tỷ lệ tháng nếu mới vào làm; tự động loại Chủ Nhật & Lễ.</div>
              <div>2. <strong>Nghỉ việc riêng hưởng lương (Đ115 BLLĐ):</strong> Cưới hỏi ({policy.specialPaidLeave.selfMarriageDays} ngày), con cưới ({policy.specialPaidLeave.childMarriageDays} ngày), tang chế ({policy.specialPaidLeave.bereavementDays} ngày) — <strong>hưởng 100% lương, không trừ phép năm</strong>.</div>
              <div>3. <strong>Nghỉ không hưởng lương:</strong> Không trừ phép năm, không tính lương công.</div>
              <div>4. <strong>Nghỉ chế độ BHXH (Ốm đau, Thai sản):</strong> Không trừ phép năm; trợ cấp do Cơ quan BHXH chi trả trực tiếp.</div>
              <div style={{ marginTop: 6, color: '#1d4ed8', fontWeight: 600 }}>
                • Quy chế nội bộ: Báo trước ≥ {policy.internalRules.noticeShortLeaveDays} ngày (nghỉ 1–2 ngày) hoặc ≥ {policy.internalRules.noticeLongLeaveDays} ngày (nghỉ ≥ 3 ngày). Quản lý xét duyệt trước 3–5 ngày và bắt buộc nêu lý do khi Từ chối.
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 14,
  padding: 20,
  boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
};

const cardTitleStyle: React.CSSProperties = {
  display: 'flex',
  alignItems: 'center',
  gap: 8,
  fontSize: 14,
  fontWeight: 800,
  color: '#0f172a',
  borderBottom: '1px solid #e2e8f0',
  paddingBottom: 10,
  marginBottom: 12,
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12,
  fontWeight: 700,
  color: '#475569',
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 10px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  fontSize: 13.5,
  boxSizing: 'border-box',
  outline: 'none',
};

const infoBoxStyle: React.CSSProperties = {
  marginTop: 12,
  background: '#f8fafc',
  border: '1px solid #e2e8f0',
  borderRadius: 8,
  padding: '10px 12px',
  fontSize: 12.5,
  color: '#334155',
  lineHeight: 1.65,
};
