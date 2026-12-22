import { useEffect, useState, useMemo } from 'react';
import { getPayrolls, calculatePayroll, sendPayslips } from '../../services/payrollApi';
import { PayrollRecord } from '../../types';
import { formatVND } from '../../utils/formatters';
import { useAuthStore } from '../../store/authStore';
import {
  CircleDollarSign,
  Sparkles,
  Calendar,
  Building2,
  Search,
  Users,
  Clock,
  ShieldCheck,
  FileText,
  TrendingUp,
  X,
  Lock,
  Mail,
} from 'lucide-react';
import Button from '../../components/Button/Button';

export default function Payroll() {
  const user = useAuthStore((s) => s.user);
  const isManager = user?.role === 'manager';
  const isHrOrAdmin = user?.role === 'admin' || user?.role === 'hr';

  const currentMonthStr = new Date().toISOString().slice(0, 7); // YYYY-MM
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthStr);
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [payrolls, setPayrolls] = useState<PayrollRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [calculating, setCalculating] = useState(false);
  const [selectedSlip, setSelectedSlip] = useState<PayrollRecord | null>(null);
  const [sendingAll, setSendingAll] = useState(false);
  const [sendingId, setSendingId] = useState<number | null>(null);
  const [sendFeedback, setSendFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const loadData = async (month: string) => {
    try {
      setLoading(true);
      const data = await getPayrolls(month);
      setPayrolls(data);
    } catch {
      setPayrolls([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData(selectedMonth);
  }, [selectedMonth]);

  // Nút bấm kích hoạt tính lương tự động từ Kiosk AI & Hợp đồng
  const handleAutoCalculate = async () => {
    try {
      setCalculating(true);
      const res = await calculatePayroll(selectedMonth);
      setPayrolls(res.data);
      alert(`✓ ${res.message}`);
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Lỗi khi tính bảng lương tự động.');
    } finally {
      setCalculating(false);
    }
  };

  // Gửi phiếu lương về email cá nhân (ids rỗng = cả kỳ theo bộ lọc hiện tại)
  const dispatchPayslips = async (ids: number[]) => {
    try {
      setSendFeedback(null);
      const res = await sendPayslips({ month: selectedMonth, ids });
      setSendFeedback({ ok: res.success, text: res.message });
      return res;
    } catch (err: any) {
      const data = err?.response?.data;
      setSendFeedback({ ok: false, text: data?.message || 'Không thể gửi phiếu lương qua email. Vui lòng kiểm tra cấu hình SMTP.' });
      return null;
    }
  };

  const handleSendAll = async () => {
    if (filteredPayrolls.length === 0) return;
    if (
      !window.confirm(
        `Gửi phiếu lương tháng ${selectedMonth} về email cá nhân của ${filteredPayrolls.length} nhân viên đang hiển thị?`
      )
    ) {
      return;
    }
    setSendingAll(true);
    await dispatchPayslips(filteredPayrolls.map((p) => p.id));
    setSendingAll(false);
  };

  const handleSendOne = async (p: PayrollRecord) => {
    setSendingId(p.id);
    await dispatchPayslips([p.id]);
    setSendingId(null);
  };

  // Danh sách các phòng ban duy nhất để lọc
  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    payrolls.forEach((p) => {
      if (p.departmentName) set.add(p.departmentName);
    });
    return Array.from(set);
  }, [payrolls]);

  // Lọc bảng lương theo phòng ban & tìm kiếm
  const filteredPayrolls = useMemo(() => {
    return payrolls.filter((p) => {
      if (selectedDept !== 'all' && p.departmentName !== selectedDept) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchName = p.employeeName?.toLowerCase().includes(q);
        const matchCode = p.employeeCode?.toLowerCase().includes(q);
        const matchDept = p.departmentName?.toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchDept) return false;
      }
      return true;
    });
  }, [payrolls, selectedDept, searchTerm]);

  // Thống kê tổng hợp đầu trang
  const stats = useMemo(() => {
    const totalPayroll = filteredPayrolls.reduce((sum, p) => sum + Number(p.netSalary || 0), 0);
    const totalWorkDays = filteredPayrolls.reduce((sum, p) => sum + Number(p.workDays || 0), 0);
    const totalOtHours = filteredPayrolls.reduce((sum, p) => sum + Number(p.otHours || 0), 0);
    const totalInsurance = filteredPayrolls.reduce((sum, p) => sum + Number(p.insuranceDeduction || 0), 0);
    return { totalPayroll, totalWorkDays, totalOtHours, totalInsurance };
  }, [filteredPayrolls]);

  return (
    <div style={{ paddingBottom: 40 }}>
      {/* Header trang */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 16,
          marginBottom: 20,
        }}
      >
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 6px 0', color: '#0f172a' }}>
            {isManager ? `Tính lương bộ phận - ${user?.departmentName || 'Kinh doanh'}` : 'Tính lương (Payroll)'}
          </h1>
          <p style={{ color: '#64748b', margin: 0, fontSize: 13.5 }}>
            {isManager
              ? `Bảng lương nhân viên trực thuộc ${user?.departmentName || 'bộ phận phụ trách'}, đồng bộ từ Kiosk AI chấm công, Hợp đồng và Tăng ca (OT)`
              : 'Bảng lương toàn công ty tự động đồng bộ từ dữ liệu Kiosk AI chấm công, Hợp đồng lao động và Tăng ca (OT)'}
          </p>
        </div>

        <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
          <Button
            onClick={handleSendAll}
            disabled={sendingAll || calculating || filteredPayrolls.length === 0}
            style={{
              background: '#ffffff',
              color: '#184a8c',
              border: '1px solid #184a8c',
              padding: '10px 18px',
              fontWeight: 600,
              fontSize: 13.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Mail size={16} />
            <span>{sendingAll ? 'Đang gửi email...' : `Gửi phiếu lương qua Email (${filteredPayrolls.length})`}</span>
          </Button>
          <Button
            onClick={handleAutoCalculate}
            disabled={calculating}
            style={{
              background: 'linear-gradient(135deg, #184a8c 0%, #2563eb 100%)',
              color: '#ffffff',
              padding: '10px 18px',
              fontWeight: 600,
              fontSize: 13.5,
              boxShadow: '0 4px 12px rgba(37, 99, 235, 0.25)',
              display: 'flex',
              alignItems: 'center',
              gap: 8,
            }}
          >
            <Sparkles size={16} className={calculating ? 'spin' : ''} color="#fde047" />
            <span>
              {calculating
                ? 'Đang tính toán tự động...'
                : isManager
                ? '⚡ Tính lương bộ phận từ Kiosk AI'
                : '⚡ Tính lương tự động từ Kiosk AI'}
            </span>
          </Button>
        </div>
      </div>

      {sendFeedback && (
        <div
          style={{
            marginBottom: 16,
            padding: '12px 16px',
            borderRadius: 10,
            fontSize: 13.5,
            lineHeight: 1.55,
            background: sendFeedback.ok ? '#f0fdf4' : '#fef2f2',
            border: `1px solid ${sendFeedback.ok ? '#86efac' : '#fecaca'}`,
            color: sendFeedback.ok ? '#166534' : '#991b1b',
            display: 'flex',
            justifyContent: 'space-between',
            gap: 12,
          }}
        >
          <span>{sendFeedback.ok ? '✓ ' : '✗ '}{sendFeedback.text}</span>
          <button
            onClick={() => setSendFeedback(null)}
            style={{ background: 'none', border: 'none', cursor: 'pointer', color: 'inherit', fontWeight: 700 }}
          >
            ×
          </button>
        </div>
      )}

      {/* 4 Thẻ thống kê tài chính & chấm công */}
      <div
        style={{
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
          gap: 14,
          marginBottom: 20,
        }}
      >
        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>TỔNG QUỸ LƯƠNG THỰC LĨNH</span>
            <div style={{ ...iconWrapStyle, background: '#dcfce7', color: '#16a34a' }}>
              <CircleDollarSign size={18} />
            </div>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#16a34a', marginTop: 8 }}>
            {formatVND(stats.totalPayroll)}
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>Kỳ lương: {selectedMonth}</div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>TỔNG NGÀY CÔNG (KIOSK AI)</span>
            <div style={{ ...iconWrapStyle, background: '#eff6ff', color: '#2563eb' }}>
              <Users size={18} />
            </div>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#0f172a', marginTop: 8 }}>
            {stats.totalWorkDays} <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>công (chuẩn 26 ngày)</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>Số nhân sự: {filteredPayrolls.length} người</div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>TỔNG GIỜ TĂNG CA (OT)</span>
            <div style={{ ...iconWrapStyle, background: '#fef3c7', color: '#d97706' }}>
              <Clock size={18} />
            </div>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#d97706', marginTop: 8 }}>
            {stats.totalOtHours} <span style={{ fontSize: 13, fontWeight: 500, color: '#64748b' }}>giờ</span>
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>Hệ số ngày thường 150%, CN 200%</div>
        </div>

        <div style={cardStyle}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <span style={{ fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>KHẤU TRỪ BHXH (10.5%)</span>
            <div style={{ ...iconWrapStyle, background: '#fee2e2', color: '#dc2626' }}>
              <ShieldCheck size={18} />
            </div>
          </div>
          <div style={{ fontSize: 20, fontWeight: 800, color: '#dc2626', marginTop: 8 }}>
            {formatVND(stats.totalInsurance)}
          </div>
          <div style={{ fontSize: 11.5, color: '#64748b', marginTop: 4 }}>BHXH 8%, BHYT 1.5%, BHTN 1%</div>
        </div>
      </div>

      {/* Thanh bộ lọc & điều khiển */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 12,
          padding: '14px 18px',
          border: '1px solid #e2e8f0',
          boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 16,
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          {/* Chọn tháng */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Calendar size={15} color="#475569" />
            <span style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>Kỳ lương:</span>
            <select
              value={selectedMonth}
              onChange={(e) => setSelectedMonth(e.target.value)}
              style={selectStyle}
            >
              <option value="2026-12">Tháng 12/2026 (Hiện tại)</option>
              <option value="2026-11">Tháng 11/2026</option>
              <option value="2026-10">Tháng 10/2026</option>
              <option value="2026-09">Tháng 09/2026</option>
            </select>
          </div>

          {/* Lọc phòng ban */}
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <Building2 size={15} color="#475569" />
            <span style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>
              {isManager ? 'Bộ phận phụ trách:' : 'Phòng ban:'}
            </span>
            {isManager ? (
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#1d4ed8',
                  background: '#eff6ff',
                  padding: '5px 12px',
                  borderRadius: 8,
                  border: '1px solid #bfdbfe',
                  display: 'flex',
                  alignItems: 'center',
                  gap: 5,
                }}
              >
                <Lock size={12} />
                {user?.departmentName || uniqueDepartments[0] || 'Phòng ban quản lý'}
              </span>
            ) : (
              <select
                value={selectedDept}
                onChange={(e) => setSelectedDept(e.target.value)}
                style={selectStyle}
              >
                <option value="all">-- Tất cả phòng ban --</option>
                {uniqueDepartments.map((d) => (
                  <option key={d} value={d}>
                    {d}
                  </option>
                ))}
              </select>
            )}
          </div>
        </div>

        {/* Ô tìm kiếm */}
        <div style={{ position: 'relative', width: 240 }}>
          <Search size={14} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
          <input
            type="text"
            placeholder="Tìm tên, mã NV..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              width: '100%',
              padding: '6px 10px 6px 32px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              fontSize: 13,
              outline: 'none',
            }}
          />
        </div>
      </div>

      {/* Bảng chi tiết lương (Có thanh cuộn dọc & ngang bên trong khung, cố định tiêu đề cột khi cuộn) */}
      <div
        style={{
          background: '#ffffff',
          borderRadius: 14,
          border: '1px solid #e2e8f0',
          boxShadow: '0 4px 12px rgba(0,0,0,0.04)',
          overflowX: 'auto',
          overflowY: 'auto',
          maxHeight: 'calc(100vh - 310px)',
          minHeight: 340,
          position: 'relative',
        }}
      >
        <table style={{ width: '100%', borderCollapse: 'collapse', textAlign: 'left', minWidth: 980 }}>
          <thead style={{ position: 'sticky', top: 0, zIndex: 10, background: '#f8fafc' }}>
            <tr style={{ background: '#f8fafc', borderBottom: '2px solid #e2e8f0', boxShadow: '0 1px 2px rgba(0,0,0,0.05)' }}>
              <th style={thStyle}>STT</th>
              <th style={thStyle}>Mã NV & Họ tên</th>
              <th style={thStyle}>Phòng ban</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Lương cơ bản</th>
              <th style={{ ...thStyle, textAlign: 'center' }}>Công thực tế (Kiosk)</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Tăng ca (OT)</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>Trừ BHXH (10.5%)</th>
              <th style={{ ...thStyle, textAlign: 'right' }}>THỰC LĨNH</th>
              <th style={{ ...thStyle, textAlign: 'center' }}>Chi tiết</th>
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>
                  Đang tải dữ liệu bảng lương...
                </td>
              </tr>
            ) : filteredPayrolls.length === 0 ? (
              <tr>
                <td colSpan={9} style={{ textAlign: 'center', padding: 40, color: '#94a3b8' }}>
                  Không tìm thấy dữ liệu bảng lương cho điều kiện đã chọn.
                </td>
              </tr>
            ) : (
              filteredPayrolls.map((p, idx) => {
                const workDays = Number(p.workDays || 26);
                const isFull = workDays >= 26;

                return (
                  <tr
                    key={p.id || idx}
                    style={{
                      borderBottom: '1px solid #f1f5f9',
                      transition: 'background 0.15s ease',
                      cursor: 'pointer',
                    }}
                    onMouseEnter={(e) => (e.currentTarget.style.backgroundColor = '#f8fafc')}
                    onMouseLeave={(e) => (e.currentTarget.style.backgroundColor = 'transparent')}
                    onClick={() => setSelectedSlip(p)}
                  >
                    <td style={{ ...tdStyle, color: '#64748b', fontSize: 12 }}>{idx + 1}</td>

                    {/* Tên & Mã */}
                    <td style={tdStyle}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
                        <div
                          style={{
                            width: 32,
                            height: 32,
                            borderRadius: '50%',
                            background: '#e0e7ff',
                            color: '#3730a3',
                            fontWeight: 700,
                            fontSize: 12.5,
                            display: 'flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                          }}
                        >
                          {p.employeeName ? p.employeeName.charAt(0).toUpperCase() : 'U'}
                        </div>
                        <div>
                          <div style={{ fontWeight: 700, color: '#0f172a', fontSize: 13.5 }}>
                            {p.employeeName}
                          </div>
                          <div style={{ fontSize: 11, color: '#64748b' }}>
                            <span style={{ color: '#2563eb', fontWeight: 600 }}>{p.employeeCode || 'NV'}</span> •{' '}
                            {p.position || 'Nhân viên'}
                          </div>
                        </div>
                      </div>
                    </td>

                    {/* Phòng ban */}
                    <td style={tdStyle}>
                      <span
                        style={{
                          background: '#f1f5f9',
                          color: '#475569',
                          padding: '3px 8px',
                          borderRadius: 6,
                          fontSize: 11.5,
                          fontWeight: 500,
                        }}
                      >
                        {p.departmentName || 'Chung'}
                      </span>
                    </td>

                    {/* Lương cơ bản */}
                    <td style={{ ...tdStyle, textAlign: 'right', fontWeight: 600, color: '#334155' }}>
                      {formatVND(p.baseSalary)}
                    </td>

                    {/* Ngày công thực tế */}
                    <td style={{ ...tdStyle, textAlign: 'center' }}>
                      <span
                        style={{
                          display: 'inline-block',
                          padding: '2px 8px',
                          borderRadius: 6,
                          fontSize: 12,
                          fontWeight: 700,
                          background: isFull ? '#dcfce7' : '#fef3c7',
                          color: isFull ? '#15803d' : '#b45309',
                        }}
                      >
                        {workDays} / 26 công
                      </span>
                    </td>

                    {/* OT */}
                    <td style={{ ...tdStyle, textAlign: 'right' }}>
                      {Number(p.otHours || 0) > 0 ? (
                        <div>
                          <div style={{ fontWeight: 600, color: '#d97706', fontSize: 12.5 }}>
                            +{formatVND(p.otPay)}
                          </div>
                          <div style={{ fontSize: 10.5, color: '#64748b' }}>{p.otHours} giờ</div>
                        </div>
                      ) : (
                        <span style={{ color: '#94a3b8', fontSize: 12 }}>0 đ</span>
                      )}
                    </td>

                    {/* Bảo hiểm */}
                    <td style={{ ...tdStyle, textAlign: 'right', color: '#dc2626', fontSize: 12.5 }}>
                      -{formatVND(p.insuranceDeduction || 0)}
                    </td>

                    {/* Thực lĩnh */}
                    <td
                      style={{
                        ...tdStyle,
                        textAlign: 'right',
                        fontWeight: 800,
                        fontSize: 14,
                        color: '#16a34a',
                      }}
                    >
                      {formatVND(p.netSalary)}
                    </td>

                    {/* Chi tiết */}
                    <td style={{ ...tdStyle, textAlign: 'center', whiteSpace: 'nowrap' }}>
                      <button
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedSlip(p);
                        }}
                        style={{
                          padding: '5px 10px',
                          borderRadius: 6,
                          background: '#f8fafc',
                          border: '1px solid #cbd5e1',
                          color: '#2563eb',
                          cursor: 'pointer',
                          fontSize: 11.5,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          marginRight: 6,
                        }}
                      >
                        <FileText size={13} />
                        <span>Phiếu lương</span>
                      </button>
                      <button
                        title="Gửi phiếu lương về email cá nhân của nhân viên"
                        disabled={sendingId === p.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          handleSendOne(p);
                        }}
                        style={{
                          padding: '5px 9px',
                          borderRadius: 6,
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          color: '#1d4ed8',
                          cursor: sendingId === p.id ? 'wait' : 'pointer',
                          fontSize: 11.5,
                          fontWeight: 600,
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                        }}
                      >
                        <Mail size={13} />
                        <span>{sendingId === p.id ? 'Đang gửi...' : 'Gửi mail'}</span>
                      </button>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* MODAL CHI TIẾT PHIẾU LƯƠNG (PAYSLIP) */}
      {selectedSlip && (
        <div
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            background: 'rgba(15, 23, 42, 0.6)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 9999,
            padding: 16,
          }}
          onClick={() => setSelectedSlip(null)}
        >
          <div
            style={{
              background: '#ffffff',
              borderRadius: 16,
              width: '100%',
              maxWidth: 560,
              boxShadow: '0 20px 40px rgba(0,0,0,0.2)',
              overflow: 'hidden',
              fontFamily: 'inherit',
            }}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header Phiếu Lương */}
            <div
              style={{
                background: 'linear-gradient(135deg, #184a8c 0%, #1e3a8a 100%)',
                color: '#ffffff',
                padding: '18px 22px',
                display: 'flex',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <div>
                <div style={{ fontSize: 11, textTransform: 'uppercase', letterSpacing: '1px', opacity: 0.85 }}>
                  VisionHR • Hệ thống Quản lý Nhân sự & Chấm công AI
                </div>
                <div style={{ fontSize: 18, fontWeight: 800, marginTop: 4 }}>
                  PHIẾU LƯƠNG THÁNG {selectedSlip.month}
                </div>
              </div>
              <button
                onClick={() => setSelectedSlip(null)}
                style={{
                  background: 'rgba(255,255,255,0.2)',
                  border: 'none',
                  borderRadius: '50%',
                  width: 32,
                  height: 32,
                  color: '#ffffff',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <X size={18} />
              </button>
            </div>

            {/* Nội dung chi tiết */}
            <div style={{ padding: '20px 24px' }}>
              {/* Thông tin nhân viên */}
              <div
                style={{
                  background: '#f8fafc',
                  borderRadius: 10,
                  padding: '12px 16px',
                  marginBottom: 16,
                  display: 'grid',
                  gridTemplateColumns: '1fr 1fr',
                  gap: 8,
                  fontSize: 13,
                }}
              >
                <div>
                  <span style={{ color: '#64748b' }}>Họ và tên: </span>
                  <strong style={{ color: '#0f172a' }}>{selectedSlip.employeeName}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Mã nhân viên: </span>
                  <strong style={{ color: '#2563eb' }}>{selectedSlip.employeeCode || 'NV'}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Phòng ban: </span>
                  <strong style={{ color: '#0f172a' }}>{selectedSlip.departmentName || 'Chung'}</strong>
                </div>
                <div>
                  <span style={{ color: '#64748b' }}>Chức vụ: </span>
                  <strong style={{ color: '#0f172a' }}>{selectedSlip.position || 'Nhân viên'}</strong>
                </div>
              </div>

              {/* Bảng chi tiết các khoản thu nhập & khấu trừ */}
              <div style={{ border: '1px solid #e2e8f0', borderRadius: 10, overflow: 'hidden', marginBottom: 18 }}>
                <div style={slipRowStyle}>
                  <span style={{ color: '#475569' }}>Lương cơ bản (Theo Hợp đồng)</span>
                  <strong style={{ color: '#0f172a' }}>{formatVND(selectedSlip.baseSalary)}</strong>
                </div>

                <div style={slipRowStyle}>
                  <div>
                    <span style={{ color: '#475569' }}>Ngày công tính lương (Thực tế + Phép + Lễ)</span>
                    <div style={{ fontSize: 11, color: '#64748b' }}>
                      Ca Hành chính 8h = 1.0 công • Ca gãy 4h = 0.5 công • ({selectedSlip.workDays ?? 0}/26 công)
                    </div>
                  </div>
                  <strong style={{ color: '#0f172a' }}>
                    {formatVND(
                      Math.round((Number(selectedSlip.baseSalary) / 26) * Number(selectedSlip.workDays || 0))
                    )}
                  </strong>
                </div>

                <div style={slipRowStyle}>
                  <div>
                    <span style={{ color: '#475569' }}>Lương làm thêm giờ (Tăng ca OT)</span>
                    <div style={{ fontSize: 11, color: '#d97706' }}>
                      {selectedSlip.otHours || 0} giờ (Thường ×150%, Chủ Nhật ×200%, Lễ/Tết ×300%)
                    </div>
                  </div>
                  <strong style={{ color: '#d97706' }}>+{formatVND(selectedSlip.otPay)}</strong>
                </div>

                <div style={slipRowStyle}>
                  <span style={{ color: '#475569' }}>Phụ cấp ăn trưa & trách nhiệm</span>
                  <strong style={{ color: '#0f172a' }}>+{formatVND(selectedSlip.allowance || 800000)}</strong>
                </div>

                {(() => {
                  const totalIns = Number(selectedSlip.insuranceDeduction || 0);
                  const bhxhPart = Math.round((totalIns * 8) / 10.5);
                  const bhytPart = Math.round((totalIns * 1.5) / 10.5);
                  const bhtnPart = Math.max(0, totalIns - bhxhPart - bhytPart);
                  return (
                    <div style={{ ...slipRowStyle, flexDirection: 'column', alignItems: 'stretch', gap: 6 }}>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                        <span style={{ color: '#dc2626', fontWeight: 600 }}>Khấu trừ Bảo hiểm bắt buộc (Luật BHXH 2024)</span>
                        <strong style={{ color: '#dc2626' }}>-{formatVND(totalIns)}</strong>
                      </div>
                      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3, 1fr)', gap: 6, fontSize: 11, color: '#64748b', background: '#fef2f2', padding: '6px 10px', borderRadius: 6 }}>
                        <div>BHXH (8%): <strong style={{ color: '#991b1b' }}>{formatVND(bhxhPart)}</strong></div>
                        <div>BHYT (1.5%): <strong style={{ color: '#991b1b' }}>{formatVND(bhytPart)}</strong></div>
                        <div>BHTN (1%): <strong style={{ color: '#991b1b' }}>{formatVND(bhtnPart)}</strong></div>
                      </div>
                    </div>
                  );
                })()}

                {/* Dòng Thực lĩnh */}
                <div
                  style={{
                    ...slipRowStyle,
                    background: '#f0fdf4',
                    borderTop: '2px solid #86efac',
                    padding: '14px 16px',
                  }}
                >
                  <div>
                    <strong style={{ fontSize: 15, color: '#166534' }}>THỰC LĨNH CHUYỂN KHOẢN</strong>
                    <div style={{ fontSize: 11.5, color: '#15803d' }}>
                      Đã bao gồm ngày công Kiosk AI + OT − BHXH
                    </div>
                  </div>
                  <strong style={{ fontSize: 18, color: '#16a34a' }}>{formatVND(selectedSlip.netSalary)}</strong>
                </div>
              </div>

              {/* Gửi phiếu lương qua email */}
              <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 14 }}>
                <button
                  disabled={sendingId === selectedSlip.id}
                  onClick={async () => {
                    await handleSendOne(selectedSlip);
                    setSelectedSlip(null);
                  }}
                  style={{
                    padding: '9px 16px',
                    borderRadius: 8,
                    background: '#184a8c',
                    color: '#ffffff',
                    border: 'none',
                    cursor: sendingId === selectedSlip.id ? 'wait' : 'pointer',
                    fontSize: 13,
                    fontWeight: 600,
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <Mail size={14} />
                  {sendingId === selectedSlip.id ? 'Đang gửi...' : 'Gửi phiếu lương về email nhân viên'}
                </button>
              </div>

              {/* Chữ ký & Đóng dấu */}
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  textAlign: 'center',
                  fontSize: 12,
                  color: '#64748b',
                  marginTop: 10,
                }}
              >
                <div>
                  <div>Người lập phiếu</div>
                  <div style={{ fontWeight: 600, color: '#0f172a', marginTop: 24 }}>Phòng Nhân sự (HR)</div>
                </div>
                <div>
                  <div>Trưởng phòng HR duyệt</div>
                  <div style={{ fontWeight: 600, color: '#0f172a', marginTop: 24 }}>Trần Thị Bình</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

const cardStyle: React.CSSProperties = {
  background: '#ffffff',
  borderRadius: 12,
  padding: '16px 18px',
  border: '1px solid #e2e8f0',
  boxShadow: '0 2px 6px rgba(0,0,0,0.03)',
};

const iconWrapStyle: React.CSSProperties = {
  width: 34,
  height: 34,
  borderRadius: 8,
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
};

const selectStyle: React.CSSProperties = {
  padding: '6px 12px',
  borderRadius: 8,
  border: '1px solid #cbd5e1',
  fontSize: 13,
  color: '#0f172a',
  background: '#ffffff',
  outline: 'none',
};

const thStyle: React.CSSProperties = {
  padding: '12px 14px',
  fontSize: 12.5,
  fontWeight: 700,
  color: '#475569',
  position: 'sticky',
  top: 0,
  background: '#f8fafc',
  zIndex: 10,
  borderBottom: '2px solid #e2e8f0',
  whiteSpace: 'nowrap',
};

const tdStyle: React.CSSProperties = {
  padding: '12px 14px',
  fontSize: 13,
  color: '#1e293b',
  borderBottom: '1px solid #f1f5f9',
};

const slipRowStyle: React.CSSProperties = {
  display: 'flex',
  justifyContent: 'space-between',
  alignItems: 'center',
  padding: '10px 16px',
  borderBottom: '1px solid #f1f5f9',
  fontSize: 13,
};
