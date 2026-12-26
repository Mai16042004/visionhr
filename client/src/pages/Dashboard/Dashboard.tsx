import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  AreaChart,
  Area,
  XAxis,
  YAxis,
  Tooltip,
  ResponsiveContainer,
  PieChart as RechartsPieChart,
  Pie,
  Cell,
  CartesianGrid,
} from 'recharts';
import {
  Users,
  Building2,
  UserX,
  Clock,
  Zap,
  RefreshCw,
  Camera,
  Bot,
  TrendingUp,
  PieChart as PieIcon,
  ArrowRight,
  Info,
  CalendarCheck,
  CalendarDays,
  CheckCircle2,
  AlertCircle,
  FileText,
  UserCheck,
  Calendar,
  Sparkles,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { getDashboardOverview, DashboardOverview } from '../../services/dashboardApi';
import { canAccessKiosk } from '../../config/featureFlags';
import './Dashboard.css';

const DEPT_COLORS = ['#2563eb', '#10b981', '#f59e0b', '#8b5cf6', '#64748b', '#06b6d4'];

export default function Dashboard() {
  const currentUser = useAuthStore((s) => s.user);
  const [data, setData] = useState<DashboardOverview | null>(null);
  const [loading, setLoading] = useState(false);

  const fetchOverview = () => {
    setLoading(true);
    getDashboardOverview()
      .then(setData)
      .catch(() => setData(MOCK_DATA))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    fetchOverview();
  }, []);

  const d = data || MOCK_DATA;

  // =========================================================================
  // GIAO DIỆN 1: DASHBOARD DÀNH CHO NHÂN VIÊN THƯỜNG (Cá nhân hóa 100%)
  // =========================================================================
  if (d.isPersonal || currentUser?.role === 'employee') {
    const emp = d.employee || {
      name: currentUser?.name || 'Nhân viên',
      code: (currentUser as any)?.employeeCode || 'NV',
      position: 'Nhân viên chính thức',
      department: currentUser?.departmentName || 'Công ty',
    };
    const today = d.myTodayCheckIn;
    const workDays = d.myWorkDays || 0;
    const otHours = d.myOtHours || 0;
    const remainingLeaves = d.myRemainingLeaves !== undefined ? d.myRemainingLeaves : 12;
    const weeklySchedule = d.weeklySchedule || [];
    const recentLogs = d.recentLogs || [];

    const getDayName = (dayOfWeekNum: number) => {
      const map: Record<number, string> = {
        1: 'Chủ Nhật',
        2: 'Thứ Hai',
        3: 'Thứ Ba',
        4: 'Thứ Tư',
        5: 'Thứ Năm',
        6: 'Thứ Sáu',
        7: 'Thứ Bảy',
      };
      return map[dayOfWeekNum] || 'Ngày làm việc';
    };

    return (
      <div className="vhr-dashboard-page">
        {/* Header section */}
        <div className="vhr-dash-header">
          <div className="vhr-dash-title-wrap">
            <div className="vhr-dash-pill">
              <Zap size={13} />
              <span>Cổng Thông Tin Nhân Viên • Cá Nhân Hóa</span>
            </div>
            <h1 className="vhr-dash-title">Xin chào, {emp.name}! 👋</h1>
            <p className="vhr-dash-subtitle">
              Mã NV: <strong>{emp.code}</strong> • Chức vụ: <strong>{emp.position}</strong> • Bộ phận:{' '}
              <strong>{emp.department}</strong>
            </p>
          </div>

          <div className="vhr-dash-actions">
            <button
              type="button"
              onClick={fetchOverview}
              disabled={loading}
              className="vhr-dash-btn vhr-dash-btn-outline"
              title="Tải lại chỉ số mới nhất"
            >
              <RefreshCw size={14} className={loading ? 'spin' : ''} />
              <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
            </button>
            <Link to="/ai-agent" className="vhr-dash-btn vhr-dash-btn-primary">
              <Bot size={14} />
              <span>Hỏi AI HR</span>
            </Link>
          </div>
        </div>

        {/* 4 Personal Stat Cards */}
        <div className="vhr-dash-stats-grid">
          <StatCard
            label="Ngày công tháng này"
            value={workDays}
            icon={<CalendarCheck size={20} />}
            iconBg="#eff6ff"
            iconColor="#2563eb"
            tag={`Đạt ${Math.min(100, Math.round((workDays / 26) * 100))}%`}
            tagBg="#eff6ff"
            tagColor="#2563eb"
            footerText="Chỉ tiêu tiêu chuẩn: 26 ngày công / tháng"
          />
          <StatCard
            label="Giờ làm thêm (OT) đã duyệt"
            value={otHours}
            icon={<Clock size={20} />}
            iconBg="#ecfdf5"
            iconColor="#10b981"
            tag="Đã phê duyệt"
            tagBg="#ecfdf5"
            tagColor="#059669"
            footerText="Tính lương ngoài giờ theo Điều 98 Luật LĐ"
          />
          <StatCard
            label="Quỹ phép năm còn lại"
            value={remainingLeaves}
            icon={<UserCheck size={20} />}
            iconBg="#f5f3ff"
            iconColor="#7c3aed"
            tag={`Quỹ ${d.myAnnualLeaveQuota ?? 12} ngày`}
            tagBg="#f5f3ff"
            tagColor="#7c3aed"
            footerText="Nghỉ phép năm hưởng nguyên lương"
          />
          <StatCard
            label="Điểm danh hôm nay"
            value={today ? (today.gio_vao ? 1 : 0) : 0}
            icon={<Sparkles size={20} />}
            iconBg={today ? (today.trang_thai === 'dung_gio' ? '#ecfdf5' : '#fffbeb') : '#f8fafc'}
            iconColor={today ? (today.trang_thai === 'dung_gio' ? '#16a34a' : '#d97706') : '#94a3b8'}
            tag={
              today
                ? today.trang_thai === 'dung_gio'
                  ? '🟢 Đúng giờ'
                  : '🟡 Đi muộn'
                : '⚪ Chưa điểm danh'
            }
            tagBg={today ? (today.trang_thai === 'dung_gio' ? '#f0fdf4' : '#fefce8') : '#f1f5f9'}
            tagColor={today ? (today.trang_thai === 'dung_gio' ? '#166534' : '#854d0e') : '#475569'}
            footerText={
              today
                ? `Vào: ${(today.gio_vao || '').slice(0, 5)}${
                    today.gio_ra ? ` • Ra: ${(today.gio_ra || '').slice(0, 5)}` : ' (Đang làm việc)'
                  }`
                : 'Ca sáng bắt đầu 08:00 (Ân hạn 15p: đến 08:15)'
            }
          />
        </div>

        {/* 2 Table Cards: Lịch tuần này & Lịch sử chấm công gần đây */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(450px, 1fr))', gap: 20, marginBottom: 24 }}>
          {/* Card 1: Lịch phân ca tuần này */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: 14,
              border: '1px solid #e2e8f0',
              padding: '20px 22px',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ padding: 8, borderRadius: 8, background: '#eff6ff', color: '#2563eb' }}>
                  <CalendarDays size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                    Lịch Phân Ca Làm Việc Tuần Này
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: 12, color: '#64748b' }}>
                    Áp dụng từ Thứ 2 đến Thứ 7 theo quy chế bộ phận
                  </p>
                </div>
              </div>
              <Link
                to="/my-schedule"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#2563eb',
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span>Xem chi tiết</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            {weeklySchedule.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
                <Clock size={24} style={{ margin: '0 auto 6px auto', display: 'block', opacity: 0.5 }} />
                <span>Bạn đang áp dụng Ca Hành chính tiêu chuẩn (08:00 - 17:00, Thứ 2 - Thứ 7)</span>
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {weeklySchedule.map((s: any) => (
                  <div
                    key={s.id || s.date}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: '#f8fafc',
                      border: '1px solid #f1f5f9',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
                        {getDayName(s.dayOfWeek)} ({s.date ? s.date.slice(5) : ''})
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                        {s.ghi_chu || 'Ca làm việc tiêu chuẩn'}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 12,
                        fontWeight: 700,
                        padding: '4px 10px',
                        borderRadius: 6,
                        background: '#e0f2fe',
                        color: '#0369a1',
                      }}
                    >
                      {s.shiftName || 'Ca Hành chính (08:00 - 17:00)'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Card 2: Lịch sử chấm công gần đây */}
          <div
            style={{
              background: '#ffffff',
              borderRadius: 14,
              border: '1px solid #e2e8f0',
              padding: '20px 22px',
              boxShadow: '0 2px 6px rgba(0, 0, 0, 0.03)',
            }}
          >
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 16 }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                <div style={{ padding: 8, borderRadius: 8, background: '#f0fdf4', color: '#16a34a' }}>
                  <Clock size={18} />
                </div>
                <div>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: '#0f172a' }}>
                    Lịch Sử Chấm Công Gần Đây
                  </h3>
                  <p style={{ margin: '2px 0 0 0', fontSize: 12, color: '#64748b' }}>
                    5 ngày làm việc gần nhất ghi nhận trên hệ thống
                  </p>
                </div>
              </div>
              <Link
                to="/attendance"
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#2563eb',
                  textDecoration: 'none',
                  display: 'inline-flex',
                  alignItems: 'center',
                  gap: 4,
                }}
              >
                <span>Xem tất cả</span>
                <ArrowRight size={13} />
              </Link>
            </div>

            {recentLogs.length === 0 ? (
              <div style={{ padding: '24px 0', textAlign: 'center', color: '#94a3b8', fontSize: 13 }}>
                Chưa có dữ liệu chấm công gần đây.
              </div>
            ) : (
              <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
                {recentLogs.map((log: any) => (
                  <div
                    key={log.id}
                    style={{
                      display: 'flex',
                      alignItems: 'center',
                      justifyContent: 'space-between',
                      padding: '10px 14px',
                      borderRadius: 8,
                      background: '#f8fafc',
                      border: '1px solid #f1f5f9',
                    }}
                  >
                    <div>
                      <div style={{ fontSize: 13, fontWeight: 700, color: '#1e293b' }}>
                        📅 Ngày: {log.date}
                      </div>
                      <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
                        Vào: <strong>{(log.checkIn || '--').slice(0, 5)}</strong> • Ra:{' '}
                        <strong>{(log.checkOut || '--').slice(0, 5)}</strong> • PT:{' '}
                        {log.method === 'nhan_dien_khuon_mat' ? 'Camera AI' : 'Thủ công bù'}
                      </div>
                    </div>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '3px 8px',
                        borderRadius: 6,
                        background: log.status === 'dung_gio' ? '#dcfce7' : '#fef3c7',
                        color: log.status === 'dung_gio' ? '#15803d' : '#b45309',
                      }}
                    >
                      {log.status === 'dung_gio' ? 'Đúng giờ' : 'Đi muộn'}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Quick Portal Cards */}
        <div className="vhr-dash-portals-grid">
          <div className="vhr-dash-portal-item">
            <div className="vhr-dash-portal-top">
              <div className="vhr-portal-icon-box" style={{ background: '#dbeafe', color: '#2563eb' }}>
                <Calendar size={20} />
              </div>
              <div>
                <div className="vhr-portal-tag">Chế độ đãi ngộ</div>
                <h4 className="vhr-portal-title">Đơn Xin Nghỉ Phép</h4>
              </div>
            </div>
            <p className="vhr-portal-desc">
              Tạo đơn xin nghỉ phép năm, nghỉ ốm, việc riêng và theo dõi tiến trình phê duyệt của Quản lý.
            </p>
            <Link to="/leave" className="vhr-portal-link">
              <span>Tạo Đơn Nghỉ Phép</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="vhr-dash-portal-item">
            <div className="vhr-dash-portal-top">
              <div className="vhr-portal-icon-box" style={{ background: '#f3e8ff', color: '#9333ea' }}>
                <Clock size={20} />
              </div>
              <div>
                <div className="vhr-portal-tag">Làm thêm giờ</div>
                <h4 className="vhr-portal-title">Lịch Phân Công Tăng Ca (OT)</h4>
              </div>
            </div>
            <p className="vhr-portal-desc">
              Theo dõi lệnh phân công làm thêm giờ từ Quản lý, xác nhận tham gia hoặc báo bận đúng quy định.
            </p>
            <Link to="/overtime" className="vhr-portal-link">
              <span>Xem Lệnh Tăng Ca</span>
              <ArrowRight size={14} />
            </Link>
          </div>
        </div>
      </div>
    );
  }

  // =========================================================================
  // GIAO DIỆN 2: DASHBOARD DÀNH CHO MANAGER (Quản lý bộ phận) & ADMIN/HR (Toàn công ty)
  // =========================================================================
  const isManager = currentUser?.role === 'manager' || d.isManager;
  const attendanceRate = d.totalEmployees > 0 ? Math.round((d.workingToday / d.totalEmployees) * 100) : 0;
  const departmentName = d.departmentName || currentUser?.departmentName || 'Bộ phận quản lý';

  return (
    <div className="vhr-dashboard-page">
      {/* Header section */}
      <div className="vhr-dash-header">
        <div className="vhr-dash-title-wrap">
          <div className="vhr-dash-pill">
            <Zap size={13} />
            <span>
              {isManager
                ? `Giám sát Hiện diện • ${departmentName}`
                : 'Giám sát Hiện diện • Toàn Doanh Nghiệp'}
            </span>
          </div>
          <h1 className="vhr-dash-title">
            {isManager
              ? `Tổng quan Bộ phận: ${departmentName}`
              : 'Tổng quan Quản trị Nhân sự'}
          </h1>
          <p className="vhr-dash-subtitle">
            {isManager
              ? `Theo dõi tình hình quân số, chấm công và hiệu suất làm việc của nhân sự thuộc ${departmentName}`
              : 'Giám sát hiện diện, chấm công thời gian thực và chỉ số nhân sự toàn doanh nghiệp'}
          </p>
        </div>

        <div className="vhr-dash-actions">
          <button
            type="button"
            onClick={fetchOverview}
            disabled={loading}
            className="vhr-dash-btn vhr-dash-btn-outline"
            title="Tải lại chỉ số mới nhất"
          >
            <RefreshCw size={14} className={loading ? 'spin' : ''} />
            <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
          </button>
          {canAccessKiosk(currentUser?.role) && (
            <Link to="/attendance/terminal" className="vhr-dash-btn vhr-dash-btn-kiosk">
              <Camera size={14} />
              <span>Mở Kiosk Chấm công</span>
            </Link>
          )}
          <Link to="/ai-agent" className="vhr-dash-btn vhr-dash-btn-primary">
            <Bot size={14} />
            <span>Hỏi AI HR</span>
          </Link>
        </div>
      </div>

      {/* 4 Stat Cards */}
      <div className="vhr-dash-stats-grid">
        <StatCard
          label={isManager ? 'Quân số phòng ban' : 'Tổng số nhân viên'}
          value={d.totalEmployees}
          icon={<Users size={20} />}
          iconBg="#eff6ff"
          iconColor="#2563eb"
          tag={isManager ? departmentName : 'Toàn công ty'}
          tagBg="#eff6ff"
          tagColor="#2563eb"
          footerText="Dữ liệu nhân sự đang làm việc"
        />
        <StatCard
          label="Đang làm việc tại cty"
          value={d.workingToday}
          icon={<Building2 size={20} />}
          iconBg="#ecfdf5"
          iconColor="#10b981"
          tag={`Tỷ lệ: ${attendanceRate}%`}
          tagBg="#ecfdf5"
          tagColor="#059669"
          footerText="Đã check-in hợp lệ qua Kiosk"
        />
        <StatCard
          label="Vắng mặt hôm nay"
          value={d.absentToday}
          icon={<UserX size={20} />}
          iconBg="#fff1f2"
          iconColor="#f43f5e"
          tag={d.absentToday > 0 ? 'Cần đối soát' : 'Đầy đủ'}
          tagBg="#fff1f2"
          tagColor="#e11d48"
          footerText="Bao gồm nghỉ phép & chưa đến"
        />
        <StatCard
          label="Đi muộn hôm nay"
          value={d.lateToday}
          icon={<Clock size={20} />}
          iconBg="#fffbeb"
          iconColor="#f59e0b"
          tag="Sau 08:15"
          tagBg="#fffbeb"
          tagColor="#d97706"
          footerText="Check-in sau ân hạn 15 phút (08:15)"
        />
      </div>

      {/* Charts Grid */}
      <div className="vhr-dash-charts-grid">
        {/* Trend Area Chart */}
        <div className="vhr-chart-card">
          <div className="vhr-chart-header">
            <div className="vhr-chart-title-wrap">
              <div className="vhr-chart-icon">
                <TrendingUp size={18} />
              </div>
              <div>
                <h3 className="vhr-chart-title">Xu hướng Chấm công & Đi muộn</h3>
                <p className="vhr-chart-desc">Phân bố lưu lượng điểm danh theo các mốc giờ sáng</p>
              </div>
            </div>
            <div className="vhr-chart-legend">
              <span className="vhr-legend-item">
                <span className="vhr-legend-dot" style={{ background: '#2563eb' }} />
                <span>Đúng giờ</span>
              </span>
              <span className="vhr-legend-item">
                <span className="vhr-legend-dot" style={{ background: '#f59e0b' }} />
                <span>Đi muộn</span>
              </span>
            </div>
          </div>

          <ResponsiveContainer width="100%" height={270}>
            <AreaChart data={d.attendanceTrend.length > 0 ? d.attendanceTrend : MOCK_DATA.attendanceTrend}>
              <defs>
                <linearGradient id="gradientOnTime" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#2563eb" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#2563eb" stopOpacity={0.0} />
                </linearGradient>
                <linearGradient id="gradientLate" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="5%" stopColor="#f59e0b" stopOpacity={0.3} />
                  <stop offset="95%" stopColor="#f59e0b" stopOpacity={0.0} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
              <XAxis dataKey="time" fontSize={12} stroke="#94a3b8" tickLine={false} axisLine={{ stroke: '#e2e8f0' }} />
              <YAxis fontSize={12} stroke="#94a3b8" tickLine={false} axisLine={false} />
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderRadius: '10px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                  fontSize: '12.5px',
                  fontWeight: 500,
                }}
              />
              <Area
                type="monotone"
                dataKey="onTime"
                name="Đúng giờ"
                stroke="#2563eb"
                strokeWidth={2.5}
                fillOpacity={1}
                fill="url(#gradientOnTime)"
              />
              <Area
                type="monotone"
                dataKey="late"
                name="Đi muộn"
                stroke="#f59e0b"
                strokeWidth={2}
                fillOpacity={1}
                fill="url(#gradientLate)"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        {/* Department Breakdown Donut */}
        <div className="vhr-chart-card">
          <div className="vhr-chart-header">
            <div className="vhr-chart-title-wrap">
              <div className="vhr-chart-icon" style={{ background: '#f5f3ff', color: '#7c3aed' }}>
                <PieIcon size={18} />
              </div>
              <div>
                <h3 className="vhr-chart-title">
                  {isManager ? 'Quy mô Nhân sự Bộ phận' : 'Cơ cấu Phòng ban'}
                </h3>
                <p className="vhr-chart-desc">
                  {isManager ? `Tổng hợp nhân viên trực thuộc ${departmentName}` : 'Tỷ trọng nhân sự phân bổ theo các khối bộ phận'}
                </p>
              </div>
            </div>
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                padding: '3px 10px',
                borderRadius: 999,
                background: '#f1f5f9',
                color: '#475569',
              }}
            >
              {(d.departmentBreakdown.length > 0 ? d.departmentBreakdown : MOCK_DATA.departmentBreakdown).length} Khối
            </span>
          </div>

          <ResponsiveContainer width="100%" height={200}>
            <RechartsPieChart>
              <Pie
                data={d.departmentBreakdown.length > 0 ? d.departmentBreakdown : MOCK_DATA.departmentBreakdown}
                dataKey="value"
                nameKey="name"
                innerRadius={55}
                outerRadius={85}
                paddingAngle={4}
              >
                {(d.departmentBreakdown.length > 0 ? d.departmentBreakdown : MOCK_DATA.departmentBreakdown).map(
                  (entry: any, i: number) => (
                    <Cell key={entry.name || i} fill={DEPT_COLORS[i % DEPT_COLORS.length]} />
                  )
                )}
              </Pie>
              <Tooltip
                contentStyle={{
                  backgroundColor: '#ffffff',
                  borderRadius: '10px',
                  border: '1px solid #e2e8f0',
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.08)',
                  fontSize: '12px',
                }}
              />
            </RechartsPieChart>
          </ResponsiveContainer>

          {/* Department Items Legend */}
          <div className="vhr-dept-legend-list">
            {(d.departmentBreakdown.length > 0 ? d.departmentBreakdown : MOCK_DATA.departmentBreakdown).map(
              (item: any, i: number) => (
                <div key={item.name || i} className="vhr-dept-legend-item">
                  <div className="vhr-dept-item-left">
                    <span
                      style={{
                        width: 8,
                        height: 8,
                        borderRadius: 3,
                        background: DEPT_COLORS[i % DEPT_COLORS.length],
                        flexShrink: 0,
                      }}
                    />
                    <span style={{ whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis', maxWidth: 130 }}>
                      {item.name}
                    </span>
                  </div>
                  <span className="vhr-dept-item-val">{item.value} NV</span>
                </div>
              )
            )}
          </div>
        </div>
      </div>

      {/* Quick Access Portals */}
      <div className="vhr-dash-portals-grid">
        <div className="vhr-dash-portal-item">
          <div className="vhr-dash-portal-top">
            <div className="vhr-portal-icon-box" style={{ background: '#dcfce7', color: '#16a34a' }}>
              <Camera size={20} />
            </div>
            <div>
              <div className="vhr-portal-tag">Thị giác máy tính</div>
              <h4 className="vhr-portal-title">Kiosk Chấm công AI</h4>
            </div>
          </div>
          <p className="vhr-portal-desc">
            Điểm danh nhận diện khuôn mặt tự động với công nghệ chống giả mạo Face Liveness và cảnh báo trực tiếp.
          </p>
          {canAccessKiosk(currentUser?.role) ? (
            <Link to="/attendance/terminal" className="vhr-portal-link">
              <span>Mở Kiosk Điểm Danh</span>
              <ArrowRight size={14} />
            </Link>
          ) : (
            <span className="vhr-portal-link" style={{ opacity: 0.7, cursor: 'default' }}>
              <span>Thiết bị đặt tại cổng công ty</span>
            </span>
          )}
        </div>

        <div className="vhr-dash-portal-item">
          <div className="vhr-dash-portal-top">
            <div className="vhr-portal-icon-box" style={{ background: '#dbeafe', color: '#2563eb' }}>
              <Users size={20} />
            </div>
            <div>
              <div className="vhr-portal-tag">Sinh trắc học</div>
              <h4 className="vhr-portal-title">
                {isManager ? 'Nhân sự Bộ phận' : 'Quản lý Nhân sự & Khuôn mặt'}
              </h4>
            </div>
          </div>
          <p className="vhr-portal-desc">
            Quản lý hồ sơ nhân viên, phân quyền ca kíp và đăng ký vector 128 chiều khuôn mặt cho camera AI.
          </p>
          <Link to="/employees" className="vhr-portal-link">
            <span>Danh sách Nhân viên</span>
            <ArrowRight size={14} />
          </Link>
        </div>

        <div className="vhr-dash-portal-item">
          <div className="vhr-dash-portal-top">
            <div className="vhr-portal-icon-box" style={{ background: '#f3e8ff', color: '#9333ea' }}>
              <Bot size={20} />
            </div>
            <div>
              <div className="vhr-portal-tag">Gemini AI Assistant</div>
              <h4 className="vhr-portal-title">Trợ lý Nhân sự 24/7</h4>
            </div>
          </div>
          <p className="vhr-portal-desc">
            Hỏi đáp chính sách công ty, tra cứu ngày phép còn lại và hỗ trợ quy chế làm việc tức thì bằng mô hình AI.
          </p>
          <Link to="/ai-agent" className="vhr-portal-link">
            <span>Trò chuyện với AI</span>
            <ArrowRight size={14} />
          </Link>
        </div>
      </div>
    </div>
  );
}

interface StatCardProps {
  label: string;
  value: number;
  icon: React.ReactNode;
  iconBg: string;
  iconColor: string;
  tag: string;
  tagBg: string;
  tagColor: string;
  footerText: string;
}

function StatCard({
  label,
  value,
  icon,
  iconBg,
  iconColor,
  tag,
  tagBg,
  tagColor,
  footerText,
}: StatCardProps) {
  return (
    <div className="vhr-stat-card">
      <div className="vhr-stat-top">
        <div className="vhr-stat-icon-wrap" style={{ background: iconBg, color: iconColor }}>
          {icon}
        </div>
        <span className="vhr-stat-tag" style={{ background: tagBg, color: tagColor }}>
          {tag}
        </span>
      </div>

      <div className="vhr-stat-body">
        <span className="vhr-stat-label">{label}</span>
        <span className="vhr-stat-val">{value}</span>
      </div>

      <div className="vhr-stat-footer">
        <Info size={13} style={{ opacity: 0.7 }} />
        <span>{footerText}</span>
      </div>
    </div>
  );
}

const MOCK_DATA: DashboardOverview = {
  totalEmployees: 22,
  workingToday: 21,
  absentToday: 1,
  lateToday: 2,
  attendanceTrend: [
    { time: '07:45', onTime: 5, late: 0 },
    { time: '08:00', onTime: 12, late: 0 },
    { time: '08:15', onTime: 4, late: 0 },
    { time: '08:30', onTime: 0, late: 2 },
  ],
  departmentBreakdown: [
    { name: 'Kỹ thuật Công nghệ', value: 6 },
    { name: 'Kinh doanh (Sales)', value: 5 },
    { name: 'Marketing', value: 4 },
    { name: 'Hành chính Nhân sự', value: 4 },
    { name: 'Tài chính Kế toán', value: 3 },
  ],
};
