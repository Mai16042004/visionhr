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
  ChevronDown,
  ChevronUp,
  FileText,
  Wallet,
  Lock,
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
  const [openSectionId, setOpenSectionId] = useState<string | null>(null);

  const toggleSection = (id: string) => {
    setOpenSectionId((prev) => (prev === id ? null : id));
  };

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

      {/* CẨM NANG QUY CHẾ NỘI BỘ DẠNG ACCORDION (BẤM ĐỂ MỞ CHI TIẾT) */}
      <div style={cardStyle}>
        <div style={cardTitleStyle}>
          <BookOpen size={18} color="#184a8c" />
          <span>CẨM NANG QUY CHẾ CHI TIẾT (BẤM TỪNG MỤC ĐỂ XEM)</span>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {[
            {
              id: 'attendance',
              icon: <Clock size={16} color="#0284c7" />,
              title: '1. Quy chế Chấm công, Ca làm việc & Làm thêm giờ (OT)',
              badge: 'BLLĐ 2019',
              content: (
                <ul style={accordionListStyle}>
                  <li><strong>Khung ca làm việc:</strong> Ca Hành chính (08:00 – 17:00, nghỉ trưa 12:00 – 13:00), Ca Sáng (08:00 – 12:00) và Ca Chiều (13:00 – 17:00). Nhân viên làm Ca Hành chính vui lòng để chế độ <strong>Tự động</strong> trên Kiosk AI.</li>
                  <li><strong>Đi muộn / Đúng giờ:</strong> Cho phép trễ tối đa <strong>{policy.internalRules.lateGraceMinutes} phút</strong> so với giờ bắt đầu ca mà chưa bị ghi nhận đi muộn.</li>
                  <li><strong>Ngày công chuẩn:</strong> Tính lương trên cơ sở <strong>{policy.internalRules.standardWorkDaysPerMonth} ngày công chuẩn/tháng</strong> (Thứ Hai – Thứ Bảy, nghỉ Chủ Nhật).</li>
                  <li><strong>Quên chấm công / Bù công:</strong> Nhân viên chỉ gửi yêu cầu giải trình bù công khi ngày đó đã qua hoặc đã quá hạn quét giờ ra (sau <strong>giờ tan ca + 3 tiếng</strong>), kèm lý do rõ ràng để Quản lý / HR phê duyệt.</li>
                  <li><strong>Làm thêm giờ (OT):</strong> Ngày thường hưởng <strong>×{policy.overtimeRates.weekdayMultiplier}</strong>, Chủ Nhật (ngày nghỉ tuần) hưởng <strong>×{policy.overtimeRates.weekendMultiplier}</strong>, ngày Lễ/Tết hưởng <strong>×{policy.overtimeRates.holidayMultiplier}</strong>. Lệnh tăng ca Chủ Nhật cho phép tùy chỉnh linh hoạt số giờ (0.5 – 12 giờ) và nhân viên có quyền Xác nhận hoặc Báo bận.</li>
                </ul>
              ),
            },
            {
              id: 'leave',
              icon: <Sparkles size={16} color="#7c3aed" />,
              title: '2. Quy chế Nghỉ phép & Nghỉ chế độ',
              badge: 'Điều 112–115',
              content: (
                <ul style={accordionListStyle}>
                  <li><strong>Nghỉ phép năm (hưởng 100% lương, trừ phép năm):</strong> <strong>{policy.annualLeave.normalDays} ngày/năm</strong> đối với HĐ chính thức, cộng thêm <strong>+1 ngày cho mỗi {policy.annualLeave.seniorityYearsPerExtraDay} năm thâm niên</strong>. Nhân viên mới vào làm trong năm được tính theo tỷ lệ tháng làm việc thực tế; hệ thống tự động loại trừ Chủ Nhật và ngày Lễ/Tết. <em>Đơn ở trạng thái Chờ duyệt chưa bị trừ phép.</em></li>
                  <li><strong>Nghỉ việc riêng hưởng lương (Điều 115 BLLĐ 2019):</strong> Kết hôn ({policy.specialPaidLeave.selfMarriageDays} ngày), con kết hôn ({policy.specialPaidLeave.childMarriageDays} ngày), tang chế tứ thân phụ mẫu / vợ / chồng / con ({policy.specialPaidLeave.bereavementDays} ngày) — <strong>hưởng 100% lương và KHÔNG trừ phép năm</strong>.</li>
                  <li><strong>Nghỉ không hưởng lương:</strong> Không trừ phép năm và không tính lương cho số ngày nghỉ.</li>
                  <li><strong>Nghỉ Lễ, Tết (Điều 112):</strong> Nghỉ hưởng nguyên 100% lương theo lịch Lễ/Tết 2026–2027 được cấu hình phía trên.</li>
                  <li><strong>Quy trình đăng ký & phê duyệt:</strong> Báo trước ≥ <strong>{policy.internalRules.noticeShortLeaveDays} ngày</strong> (nghỉ 1–2 ngày) hoặc ≥ <strong>{policy.internalRules.noticeLongLeaveDays} ngày</strong> (nghỉ ≥ 3 ngày). Quản lý xét duyệt trước 3–5 ngày; khi Từ chối/Thu hồi bắt buộc ghi rõ lý do. Trường hợp đặc biệt trong quá khứ chỉ HR/Admin được phép tạo <em>đơn nghỉ hồi tố</em> kèm căn cứ xác minh.</li>
                </ul>
              ),
            },
            {
              id: 'insurance',
              icon: <ShieldCheck size={16} color="#047857" />,
              title: '3. Quy chế BHXH, BHYT, BHTN & Phân biệt Tai nạn lao động',
              badge: 'Luật BHXH 2024',
              content: (
                <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                  <ul style={accordionListStyle}>
                    <li><strong>Đối tượng áp dụng:</strong> Nhân viên có <strong>Hợp đồng lao động chính thức</strong> và đang tham gia đóng bảo hiểm bắt buộc. Tổng mức trích đóng của NLĐ là <strong>{(policy.insurance.bhxhRate + policy.insurance.bhytRate + policy.insurance.bhtnRate).toFixed(1)}%</strong> ({policy.insurance.bhxhRate}% BHXH + {policy.insurance.bhytRate}% BHYT + {policy.insurance.bhtnRate}% BHTN).</li>
                    <li><strong>Điều kiện được tính "Nghỉ chế độ BHXH" (phải có giấy tờ hợp lệ):</strong>
                      <div style={{ marginTop: 4, paddingLeft: 12 }}>
                        • <em>Ốm đau / chăm con ốm:</em> Có giấy chứng nhận nghỉ việc hưởng BHXH hoặc giấy ra viện của cơ sở y tế hợp pháp.<br />
                        • <em>Thai sản / khám thai:</em> Có giấy khám thai, giấy chứng sinh / ra viện (riêng sinh con cần đóng BHXH đủ thời gian tối thiểu theo luật, thường 6 tháng trong 12 tháng trước khi sinh).<br />
                        • <em>Tai nạn lao động / bệnh nghề nghiệp:</em> Có biên bản điều tra/xác nhận tai nạn lao động theo quy định.
                      </div>
                    </li>
                    <li><strong>Khi nào được tính là Tai nạn lao động (TNLĐ)?</strong> Xảy ra (1) tại nơi làm việc và trong giờ làm việc (kể cả nghỉ giải lao, ăn giữa ca), (2) ngoài nơi làm việc/ngoài giờ khi đang thực hiện công việc theo yêu cầu của công ty (công tác, gặp khách hàng...), hoặc (3) trên tuyến đường đi và về giữa nơi ở và nơi làm việc trong thời gian và lộ trình hợp lý. Nếu suy giảm khả năng lao động từ <strong>5% trở lên</strong> sẽ hưởng trợ cấp TNLĐ từ quỹ BHXH.</li>
                    <li><strong>Tai nạn KHÔNG liên quan đến công việc (tai nạn sinh hoạt, đi chơi...):</strong> <strong>BHYT</strong> chi trả chi phí khám, chữa bệnh tại bệnh viện theo đúng tuyến. <strong>BHXH vẫn chi trả</strong> nhưng theo <strong>chế độ Ốm đau thông thường</strong> (không phải TNLĐ) nếu có giấy nghỉ việc hưởng BHXH / giấy ra viện hợp lệ — trừ các trường hợp vi phạm như tự hủy hoại sức khỏe, sử dụng ma túy, say rượu bia.</li>
                    <li><strong>Cách xử lý trên VisionHR:</strong> Nghỉ chế độ BHXH <strong>không trừ phép năm</strong> và <strong>không tính vào quỹ lương công ty</strong> (do Cơ quan BHXH chi trả trực tiếp). Nếu tổng số ngày nghỉ không lương / chế độ BHXH từ <strong>≥ {policy.insurance.unpaidThresholdWorkingDays} ngày làm việc/tháng</strong>, nhân viên được <strong>miễn khấu trừ BHXH ({policy.insurance.bhxhRate}%) & BHTN ({policy.insurance.bhtnRate}%)</strong> tháng đó.</li>
                  </ul>
                  <div style={{ overflowX: 'auto' }}>
                    <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                      <thead>
                        <tr style={{ background: '#f1f5f9', color: '#0f172a' }}>
                          <th style={tableThStyle}>Trường hợp</th>
                          <th style={tableThStyle}>BHYT chi trả?</th>
                          <th style={tableThStyle}>BHXH chi trả?</th>
                          <th style={tableThStyle}>Loại nghỉ trên VisionHR</th>
                        </tr>
                      </thead>
                      <tbody>
                        <tr>
                          <td style={tableTdStyle}><strong>Tai nạn lao động</strong></td>
                          <td style={tableTdStyle}>Có (viện phí theo tuyến)</td>
                          <td style={tableTdStyle}>Có (<strong>chế độ TNLĐ</strong>)</td>
                          <td style={tableTdStyle}>Nghỉ chế độ BHXH</td>
                        </tr>
                        <tr>
                          <td style={tableTdStyle}><strong>Tai nạn ngoài công việc</strong></td>
                          <td style={tableTdStyle}>Có (viện phí theo tuyến)</td>
                          <td style={tableTdStyle}>Có (<strong>chế độ Ốm đau</strong>)</td>
                          <td style={tableTdStyle}>Nghỉ chế độ BHXH</td>
                        </tr>
                        <tr>
                          <td style={tableTdStyle}><strong>Nghỉ tự do (không có giấy y tế)</strong></td>
                          <td style={tableTdStyle}>Không</td>
                          <td style={tableTdStyle}>Không</td>
                          <td style={tableTdStyle}>Phép năm / Nghỉ không lương</td>
                        </tr>
                      </tbody>
                    </table>
                  </div>
                </div>
              ),
            },
            {
              id: 'payroll',
              icon: <Wallet size={16} color="#d97706" />,
              title: '4. Quy chế Tiền lương, Phụ cấp & Kỳ hạn trả lương',
              badge: 'Payroll',
              content: (
                <ul style={accordionListStyle}>
                  <li><strong>Cơ sở tính lương:</strong> Tính tự động từ dữ liệu chấm công, đơn nghỉ phép đã duyệt và đơn tăng ca theo <strong>{policy.internalRules.standardWorkDaysPerMonth} ngày công chuẩn/tháng</strong>.</li>
                  <li><strong>Lương thử việc:</strong> Áp dụng tối thiểu <strong>85%</strong> mức lương chính thức của vị trí đảm nhiệm trong thời gian thử việc theo hợp đồng.</li>
                  <li><strong>Phụ cấp & Tăng ca:</strong> Phụ cấp trách nhiệm / chức vụ (ví dụ Trưởng phòng) và tiền làm thêm giờ được cộng trực tiếp theo hệ số ngày thường (×{policy.overtimeRates.weekdayMultiplier}), Chủ Nhật (×{policy.overtimeRates.weekendMultiplier}), Lễ/Tết (×{policy.overtimeRates.holidayMultiplier}).</li>
                  <li><strong>Khấu trừ hợp pháp:</strong> Chỉ khấu trừ các khoản bắt buộc theo quy định pháp luật gồm BHXH ({policy.insurance.bhxhRate}%), BHYT ({policy.insurance.bhytRate}%), BHTN ({policy.insurance.bhtnRate}%) trên mức lương đóng bảo hiểm (trừ trường hợp được miễn đóng theo Luật BHXH 2024).</li>
                  <li><strong>Kỳ hạn chốt công & trả lương:</strong> Dữ liệu chấm công, nghỉ phép và OT được tổng hợp vào cuối tháng; HR kiểm tra, chốt bảng lương và gửi phiếu lương cho nhân viên vào kỳ trả lương cố định hàng tháng (tham khảo ngày 01–05 tháng kế tiếp).</li>
                </ul>
              ),
            },
            {
              id: 'contract',
              icon: <FileText size={16} color="#2563eb" />,
              title: '5. Quy chế Hợp đồng lao động, Tiếp nhận & Nghỉ việc',
              badge: 'Onboarding / Offboarding',
              content: (
                <ul style={accordionListStyle}>
                  <li><strong>Loại & Thời hạn hợp đồng:</strong> Gồm Hợp đồng thử việc, Hợp đồng xác định thời hạn và Hợp đồng không xác định thời hạn. Hệ thống tự động kiểm tra hiệu lực hợp đồng trước khi phân lịch làm việc.</li>
                  <li><strong>Quy trình tiếp nhận nhân sự (Onboarding):</strong> Tạo hồ sơ nhân viên (định danh, CCCD, trình độ, phòng ban, chức vụ) → Ký & kích hoạt hợp đồng lao động → Đăng ký dữ liệu khuôn mặt AI → Cấp tài khoản hệ thống & tự động đồng bộ lịch ca làm việc theo hợp đồng.</li>
                  <li><strong>Gia hạn / Điều chuyển:</strong> Khi gia hạn hợp đồng hoặc đổi phòng ban/chức vụ, HR cập nhật trực tiếp trên hệ thống; lịch làm việc tương lai sẽ được đồng bộ lại theo hợp đồng mới.</li>
                  <li><strong>Chấm dứt hợp đồng & Nghỉ việc:</strong> Khi hợp đồng bị chấm dứt/thanh lý hoặc nhân viên nghỉ việc, hệ thống tự động dừng phân ca tương lai, lưu lịch sử công tác, chốt thanh toán kỳ lương còn lại và khóa quyền truy cập tài khoản.</li>
                </ul>
              ),
            },
            {
              id: 'security',
              icon: <Lock size={16} color="#dc2626" />,
              title: '6. Quy chế Bảo mật tài khoản & Dữ liệu khuôn mặt AI',
              badge: 'An toàn thông tin',
              content: (
                <ul style={accordionListStyle}>
                  <li><strong>Bảo mật tài khoản cá nhân:</strong> Mỗi nhân viên chịu trách nhiệm bảo vệ mật khẩu và tài khoản VisionHR của mình; nghiêm cấm chia sẻ tài khoản hoặc chấm công hộ dưới mọi hình thức.</li>
                  <li><strong>Phân quyền truy cập dữ liệu (RBAC):</strong> Dữ liệu được phân quyền chặt chẽ theo 4 vai trò (<em>Admin</em>, <em>HR</em>, <em>Quản lý bộ phận</em>, <em>Nhân viên</em>). Nhân viên chỉ xem được hồ sơ, lịch làm, đơn nghỉ, tăng ca và phiếu lương của chính mình.</li>
                  <li><strong>Bảo vệ dữ liệu sinh trắc học khuôn mặt AI:</strong> Ảnh khuôn mặt và vector đặc trưng (face embedding) chỉ phục vụ mục đích xác thực chấm công nội bộ, lưu trữ kiểm soát trên hệ thống và chỉ Admin/HR mới có quyền cập nhật hoặc xóa khi nhân viên nghỉ việc.</li>
                  <li><strong>Nhật ký hệ thống (Audit Log):</strong> Mọi thao tác quan trọng (phê duyệt đơn, chỉnh sửa hồ sơ, phân ca, chốt lương) đều được ghi nhận lịch sử để phục vụ kiểm tra và đối soát.</li>
                </ul>
              ),
            },
          ].map((sec) => {
            const isOpen = openSectionId === sec.id;
            return (
              <div
                key={sec.id}
                style={{
                  border: `1px solid ${isOpen ? '#93c5fd' : '#e2e8f0'}`,
                  borderRadius: 10,
                  overflow: 'hidden',
                  background: '#ffffff',
                }}
              >
                <button
                  type="button"
                  onClick={() => toggleSection(sec.id)}
                  style={{
                    width: '100%',
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 10,
                    padding: '12px 16px',
                    background: isOpen ? '#eff6ff' : '#f8fafc',
                    border: 'none',
                    cursor: 'pointer',
                    textAlign: 'left',
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap' }}>
                    {sec.icon}
                    <span style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>{sec.title}</span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 600,
                        color: '#1e40af',
                        background: '#dbeafe',
                        padding: '2px 8px',
                        borderRadius: 999,
                      }}
                    >
                      {sec.badge}
                    </span>
                  </div>
                  {isOpen ? <ChevronUp size={18} color="#1e40af" /> : <ChevronDown size={18} color="#64748b" />}
                </button>
                {isOpen && (
                  <div
                    style={{
                      padding: '14px 18px',
                      borderTop: '1px solid #e2e8f0',
                      fontSize: 13,
                      color: '#334155',
                      lineHeight: 1.7,
                    }}
                  >
                    {sec.content}
                  </div>
                )}
              </div>
            );
          })}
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

const accordionListStyle: React.CSSProperties = {
  margin: 0,
  paddingLeft: 18,
  display: 'flex',
  flexDirection: 'column',
  gap: 6,
};

const tableThStyle: React.CSSProperties = {
  border: '1px solid #cbd5e1',
  padding: '7px 10px',
  textAlign: 'left',
  fontWeight: 700,
};

const tableTdStyle: React.CSSProperties = {
  border: '1px solid #e2e8f0',
  padding: '7px 10px',
};

