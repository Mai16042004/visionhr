import { useState, useEffect } from 'react';
import { NavLink, Link, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  Users,
  UserCog,
  ScanFace,
  Building2,
  Clock,
  CalendarCheck,
  Camera,
  CalendarOff,
  Timer,
  CircleDollarSign,
  BarChart3,
  ScrollText,
  Settings,
  Search,
  ExternalLink,
  ChevronRight,
  ChevronDown,
  User,
  History,
  CalendarDays,
  FileText,
  BookOpen,
  ShieldCheck,
  Sparkles,
  Image as ImageIcon,
  X,
} from 'lucide-react';
import { useAuthStore } from '../../store/authStore';
import { UserRole } from '../../types';
import { KIOSK_ALLOWED_ROLES } from '../../config/featureFlags';

interface SubMenuItem {
  label: string;
  path: string;
  badge?: string;
}

interface MenuItem {
  label: string;
  employeeLabel?: string;
  managerLabel?: string;
  path: string;
  icon: React.ComponentType<{ size?: number; className?: string; style?: React.CSSProperties }>;
  badge?: string;
  roles: UserRole[];
  section?: string;
  employeeSection?: string;
  children?: SubMenuItem[];
}

const MENU: MenuItem[] = [
  // Tổng quan
  {
    label: 'Bảng điều khiển Quản trị',
    employeeLabel: 'Tổng quan cá nhân',
    managerLabel: 'Tổng quan Bộ phận',
    path: '/dashboard',
    icon: LayoutDashboard,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'TỔNG QUAN HỆ THỐNG',
    employeeSection: 'TỔNG QUAN',
  },

  // Quản lý Nhân sự & Tài khoản (Dành cho Admin / HR / Manager)
  {
    label: 'Quản lý tài khoản',
    path: '/users',
    icon: UserCog,
    badge: 'Admin',
    roles: ['admin'],
    section: 'DANH MỤC QUẢN LÝ NHÂN SỰ',
  },
  {
    label: 'Quản lý phòng ban & bộ phận',
    path: '/departments',
    icon: Building2,
    roles: ['admin', 'hr'],
    section: 'DANH MỤC QUẢN LÝ NHÂN SỰ',
  },
  {
    label: 'Quản lý nhân viên',
    managerLabel: 'Quản lý nhân viên bộ phận',
    path: '/employees',
    icon: Users,
    roles: ['admin', 'hr', 'manager'],
    section: 'DANH MỤC QUẢN LÝ NHÂN SỰ',
  },
  {
    label: 'Quản lý hợp đồng lao động',
    employeeLabel: 'Hợp đồng của tôi',
    managerLabel: 'Quản lý hợp đồng bộ phận',
    path: '/contracts',
    icon: FileText,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'DANH MỤC QUẢN LÝ NHÂN SỰ',
    employeeSection: 'THÔNG TIN CÁ NHÂN',
  },
  {
    label: 'Đăng ký khuôn mặt nhân viên',
    path: '/employees/face-enrollment',
    icon: ScanFace,
    roles: ['admin', 'hr', 'manager'],
    section: 'DANH MỤC QUẢN LÝ NHÂN SỰ',
  },

  // Danh mục Quản lý Chấm công
  {
    label: 'Quản lý chấm công',
    managerLabel: 'Quản lý chấm công bộ phận',
    employeeLabel: 'Bảng chấm công của tôi',
    path: '/attendance',
    icon: CalendarCheck,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
    employeeSection: 'CHẤM CÔNG & NGHỈ PHÉP',
    children: [
      { label: 'Nhật ký chấm công chi tiết', path: '/attendance?tab=detail' },
      { label: 'Tổng hợp ngày công nhân viên', path: '/attendance?tab=summary' },
      { label: 'Thư viện ảnh chấm công', path: '/attendance?tab=gallery' },
    ],
  },
  {
    label: 'Chấm công nhận diện khuôn mặt',
    path: '/attendance/terminal',
    icon: Camera,
    badge: 'Kiosk',
    roles: KIOSK_ALLOWED_ROLES,
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
    employeeSection: 'CHẤM CÔNG & NGHỈ PHÉP',
  },
  {
    label: 'Quản lý ca làm việc',
    managerLabel: 'Quản lý ca làm việc bộ phận',
    path: '/shifts',
    icon: Clock,
    roles: ['admin', 'hr', 'manager'],
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
  },
  {
    label: 'Quản lý phân lịch ca',
    managerLabel: 'Quản lý phân ca bộ phận',
    path: '/shift-scheduling',
    icon: CalendarDays,
    roles: ['admin', 'hr', 'manager'],
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
  },
  {
    label: 'Quản lý nghỉ phép',
    managerLabel: 'Quản lý nghỉ phép bộ phận',
    employeeLabel: 'Đơn xin nghỉ phép của tôi',
    path: '/leave',
    icon: CalendarOff,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
    employeeSection: 'CHẤM CÔNG & NGHỈ PHÉP',
  },
  {
    label: 'Quy chế & Ngày nghỉ Lễ',
    path: '/policies',
    icon: BookOpen,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
    employeeSection: 'CHẤM CÔNG & NGHỈ PHÉP',
  },
  {
    label: 'Quản lý tăng ca (OT)',
    employeeLabel: 'Lịch phân công tăng ca',
    managerLabel: 'Quản lý tăng ca bộ phận',
    path: '/overtime',
    icon: Timer,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'DANH MỤC QUẢN LÝ CHẤM CÔNG',
    employeeSection: 'CHẤM CÔNG & NGHỈ PHÉP',
  },

  // Quản lý Lương (Nằm ngay bên dưới Chấm công, hiển thị cho Admin, HR và Quản lý bộ phận)
  {
    label: 'Quản lý tính lương (Payroll)',
    employeeLabel: 'Phiếu lương của tôi',
    managerLabel: 'Quản lý tính lương',
    path: '/payroll',
    icon: CircleDollarSign,
    roles: ['admin', 'hr', 'manager'],
    section: 'QUẢN LÝ LƯƠNG',
  },
  {
    label: 'Quản lý nhật ký (Audit Log)',
    path: '/audit-log',
    icon: ScrollText,
    roles: ['admin', 'hr', 'manager'],
    section: 'QUẢN TRỊ HỆ THỐNG',
  },
  {
    label: 'Quản lý cấu hình hệ thống',
    path: '/settings',
    icon: Settings,
    roles: ['admin', 'hr'],
    section: 'QUẢN TRỊ HỆ THỐNG',
  },

  // Cá nhân & Công tác
  {
    label: 'Hồ sơ cá nhân',
    path: '/my-profile',
    icon: User,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'THÔNG TIN CÁ NHÂN',
    employeeSection: 'THÔNG TIN CÁ NHÂN',
  },
  {
    label: 'Lịch làm việc của tôi',
    path: '/my-schedule',
    icon: CalendarDays,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'THÔNG TIN CÁ NHÂN',
    employeeSection: 'THÔNG TIN CÁ NHÂN',
  },
  {
    label: 'Lịch sử làm việc',
    path: '/work-history',
    icon: History,
    roles: ['admin', 'hr', 'manager', 'employee'],
    section: 'THÔNG TIN CÁ NHÂN',
    employeeSection: 'THÔNG TIN CÁ NHÂN',
  },
];

interface SidebarProps {
  mobileOpen?: boolean;
  onCloseMobile?: () => void;
}

export default function Sidebar({ mobileOpen = false, onCloseMobile }: SidebarProps) {
  const user = useAuthStore((s) => s.user);
  const role: UserRole = user?.role || 'employee';
  const isEmployee = role === 'employee';
  const isManager = role === 'manager';
  const location = useLocation();

  const [filter, setFilter] = useState('');
  const [attendanceExpanded, setAttendanceExpanded] = useState(() =>
    window.location.pathname === '/attendance'
  );

  useEffect(() => {
    if (location.pathname === '/attendance') {
      setAttendanceExpanded(true);
    }
  }, [location.pathname]);

  const isHRDept = Boolean(user?.departmentName && user.departmentName.toLowerCase().includes('nhân sự'));

  const getDisplayLabel = (item: MenuItem) => {
    if (isEmployee && item.employeeLabel) return item.employeeLabel;
    if (isManager && !isHRDept && item.managerLabel) return item.managerLabel;
    return item.label;
  };

  const getDisplaySection = (item: MenuItem) => {
    if (isEmployee && item.employeeSection) return item.employeeSection;
    return item.section || 'KHÁC';
  };

  const userRoles: UserRole[] = [role];
  if (role === 'manager' && isHRDept) {
    userRoles.push('hr');
  }

  const items = MENU.filter((item) => {
    if (!item.roles.some((r) => userRoles.includes(r))) return false;
    const lbl = getDisplayLabel(item).toLowerCase();
    return filter === '' || lbl.includes(filter.toLowerCase());
  });

  // Nhóm theo Section
  const sections = Array.from(new Set(items.map((i) => getDisplaySection(i))));

  // Thông tin hiển thị phân biệt rõ Tài khoản cho Hội đồng chấm
  const roleMeta: Record<UserRole, { badge: string; desc: string; bg: string; border: string; color: string }> = {
    admin: {
      badge: 'TÀI KHOẢN ADMIN (QUẢN TRỊ)',
      desc: 'Quản lý toàn bộ hệ thống & phân quyền',
      bg: 'rgba(239, 68, 68, 0.22)',
      border: 'rgba(252, 165, 165, 0.45)',
      color: '#fecaca',
    },
    hr: {
      badge: 'TÀI KHOẢN QUẢN LÝ NHÂN SỰ (HR)',
      desc: 'Quản lý nhân sự, chấm công & bảng lương',
      bg: 'rgba(168, 85, 247, 0.22)',
      border: 'rgba(216, 180, 254, 0.45)',
      color: '#e9d5ff',
    },
    manager: {
      badge: isHRDept ? 'TÀI KHOẢN TRƯỞNG PHÒNG NHÂN SỰ (HR)' : 'TÀI KHOẢN QUẢN LÝ BỘ PHẬN',
      desc: user?.departmentName ? `Bộ phận: ${user.departmentName}` : 'Quản lý nhân sự & công bộ phận',
      bg: isHRDept ? 'rgba(168, 85, 247, 0.22)' : 'rgba(59, 130, 246, 0.25)',
      border: isHRDept ? 'rgba(216, 180, 254, 0.45)' : 'rgba(147, 197, 253, 0.5)',
      color: isHRDept ? '#e9d5ff' : '#bfdbfe',
    },
    employee: {
      badge: 'TÀI KHOẢN NHÂN VIÊN',
      desc: user?.departmentName ? `Bộ phận: ${user.departmentName}` : 'Cổng thông tin & chấm công cá nhân',
      bg: 'rgba(16, 185, 129, 0.22)',
      border: 'rgba(110, 231, 183, 0.45)',
      color: '#a7f3d0',
    },
  };

  const currentRoleInfo = roleMeta[role] || roleMeta.employee;

  return (
    <aside
      className={`vhr-sidebar${mobileOpen ? ' is-open' : ''}`}
      style={{
        width: 256,
        background: 'linear-gradient(180deg, #184a8c 0%, #153e77 100%)',
        color: '#e2e8f0',
        display: 'flex',
        flexDirection: 'column',
        minHeight: '100vh',
        borderRight: '1px solid rgba(255, 255, 255, 0.12)',
        boxShadow: '3px 0 15px rgba(15, 45, 85, 0.12)',
        userSelect: 'none',
      }}
    >
      {/* Brand Header matching Base HRM style */}
      <div
        style={{
          padding: '18px 16px 14px 16px',
          borderBottom: '1px solid rgba(255, 255, 255, 0.1)',
        }}
      >
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
        <Link
          to="/"
          onClick={onCloseMobile}
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 10,
            textDecoration: 'none',
            minWidth: 0,
          }}
          title="Về Cổng thông tin VisionHR"
        >
          <div
            style={{
              width: 38,
              height: 38,
              borderRadius: 10,
              background: '#ffffff',
              color: '#184a8c',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 18,
              boxShadow: '0 2px 8px rgba(0, 0, 0, 0.15)',
              flexShrink: 0,
            }}
          >
            V
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', overflow: 'hidden' }}>
            <span
              style={{
                fontSize: 16,
                fontWeight: 700,
                color: '#ffffff',
                letterSpacing: -0.3,
                whiteSpace: 'nowrap',
                textOverflow: 'ellipsis',
                overflow: 'hidden',
              }}
            >
              VisionHR
            </span>
            <span
              style={{
                fontSize: 11.5,
                color: 'rgba(255, 255, 255, 0.72)',
                fontWeight: 400,
              }}
            >
              Quản trị nhân sự AI
            </span>
          </div>
        </Link>
        <button
          type="button"
          className="vhr-sidebar-close-btn"
          onClick={onCloseMobile}
          title="Đóng menu"
          aria-label="Đóng menu"
        >
          <X size={18} />
        </button>
        </div>

        {/* Hộp nhận diện Phân hệ Tài khoản (Giúp Hội đồng chấm phân biệt rõ từng Actor) */}
        <div
          style={{
            marginTop: 12,
            padding: '8px 10px',
            borderRadius: 8,
            background: currentRoleInfo.bg,
            border: `1px solid ${currentRoleInfo.border}`,
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <ShieldCheck size={14} style={{ color: currentRoleInfo.color, flexShrink: 0 }} />
            <span
              style={{
                fontSize: 10.5,
                fontWeight: 800,
                color: currentRoleInfo.color,
                letterSpacing: 0.3,
              }}
            >
              {currentRoleInfo.badge}
            </span>
          </div>
          <div
            style={{
              fontSize: 11.5,
              color: '#ffffff',
              fontWeight: 600,
              marginTop: 3,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={user?.name || ''}
          >
            👤 {user?.name || 'Người dùng'}
          </div>
          <div
            style={{
              fontSize: 11,
              color: 'rgba(255, 255, 255, 0.85)',
              marginTop: 1,
              whiteSpace: 'nowrap',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
            }}
            title={currentRoleInfo.desc}
          >
            {currentRoleInfo.desc}
          </div>
        </div>

        {/* Quick Filter Search inside Sidebar */}
        <div
          style={{
            marginTop: 10,
            position: 'relative',
            display: 'flex',
            alignItems: 'center',
          }}
        >
          <Search
            size={14}
            style={{
              position: 'absolute',
              left: 10,
              color: 'rgba(255, 255, 255, 0.6)',
              pointerEvents: 'none',
            }}
          />
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Tìm danh mục quản lý..."
            style={{
              width: '100%',
              background: 'rgba(255, 255, 255, 0.12)',
              border: '1px solid rgba(255, 255, 255, 0.18)',
              borderRadius: 7,
              padding: '6px 10px 6px 30px',
              color: '#ffffff',
              fontSize: 12.5,
              outline: 'none',
              transition: 'all 0.15s ease',
            }}
            onFocus={(e) => {
              e.target.style.background = 'rgba(255, 255, 255, 0.2)';
              e.target.style.borderColor = 'rgba(255, 255, 255, 0.35)';
            }}
            onBlur={(e) => {
              e.target.style.background = 'rgba(255, 255, 255, 0.12)';
              e.target.style.borderColor = 'rgba(255, 255, 255, 0.18)';
            }}
          />
        </div>
      </div>

      {/* Nav Menu */}
      <nav
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: 14,
          padding: '14px 10px',
          flex: 1,
          overflowY: 'auto',
        }}
      >
        {sections.map((secName) => {
          const sectionItems = items.filter((i) => getDisplaySection(i) === secName);
          if (sectionItems.length === 0) return null;

          return (
            <div key={secName} style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
              <div
                style={{
                  fontSize: 10.5,
                  fontWeight: 700,
                  letterSpacing: '0.8px',
                  color: 'rgba(255, 255, 255, 0.55)',
                  padding: '4px 10px 2px 10px',
                }}
              >
                {secName}
              </div>

              {sectionItems.map((item) => {
                const IconComponent = item.icon;
                const displayLabel = getDisplayLabel(item);
                const hasSubMenu = !isEmployee && item.children && item.children.length > 0;

                return (
                  <div key={item.path} style={{ display: 'flex', flexDirection: 'column', gap: 2 }}>
                    <NavLink
                      to={item.path}
                      end={item.path === '/attendance'}
                      onClick={() => {
                        if (hasSubMenu) {
                          if (location.pathname === item.path) {
                            setAttendanceExpanded((prev) => !prev);
                          } else {
                            setAttendanceExpanded(true);
                          }
                        }
                      }}
                      style={({ isActive }) => ({
                        padding: '8px 12px',
                        fontSize: 13,
                        borderRadius: 8,
                        background: isActive ? '#2563eb' : 'transparent',
                        color: isActive ? '#ffffff' : 'rgba(255, 255, 255, 0.88)',
                        fontWeight: isActive ? 600 : 400,
                        display: 'flex',
                        alignItems: 'center',
                        justifyContent: 'space-between',
                        textDecoration: 'none',
                        transition: 'all 0.15s ease',
                        boxShadow: isActive ? '0 2px 6px rgba(0, 0, 0, 0.2)' : 'none',
                      })}
                      onMouseEnter={(e) => {
                        if (!e.currentTarget.className.includes('active')) {
                          e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
                          e.currentTarget.style.color = '#ffffff';
                        }
                      }}
                      onMouseLeave={(e) => {
                        if (!e.currentTarget.className.includes('active')) {
                          e.currentTarget.style.background = 'transparent';
                          e.currentTarget.style.color = 'rgba(255, 255, 255, 0.88)';
                        }
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                        <IconComponent
                          size={17}
                          style={{
                            opacity: 0.95,
                            flexShrink: 0,
                            strokeWidth: 1.9,
                          }}
                        />
                        <span>{displayLabel}</span>
                      </div>

                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        {item.badge && (
                          <span
                            style={{
                              fontSize: 9.5,
                              fontWeight: 700,
                              padding: '1px 5px',
                              borderRadius: 4,
                              background:
                                item.badge === 'AI' || item.badge === 'Agent'
                                  ? 'rgba(192, 132, 252, 0.25)'
                                  : item.badge === 'Admin'
                                    ? 'rgba(248, 113, 113, 0.25)'
                                    : 'rgba(74, 222, 128, 0.25)',
                              color:
                                item.badge === 'AI' || item.badge === 'Agent'
                                  ? '#e9d5ff'
                                  : item.badge === 'Admin'
                                    ? '#fecaca'
                                    : '#bbf7d0',
                              border: '1px solid rgba(255, 255, 255, 0.2)',
                            }}
                          >
                            {item.badge}
                          </span>
                        )}
                        {hasSubMenu && (
                          attendanceExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />
                        )}
                      </div>
                    </NavLink>

                    {/* Danh mục con của Quản lý chấm công */}
                    {hasSubMenu && attendanceExpanded && (
                      <div
                        style={{
                          marginLeft: 18,
                          paddingLeft: 10,
                          borderLeft: '1.5px dashed rgba(255, 255, 255, 0.25)',
                          display: 'flex',
                          flexDirection: 'column',
                          gap: 2,
                          marginTop: 2,
                          marginBottom: 4,
                        }}
                      >
                        {item.children!.map((sub) => {
                          const currentFull = location.pathname + location.search;
                          const isSubActive =
                            currentFull === sub.path ||
                            (sub.path === '/attendance?tab=detail' &&
                              location.pathname === '/attendance' &&
                              !location.search);

                          return (
                            <Link
                              key={sub.path}
                              to={sub.path}
                              style={{
                                padding: '6px 10px',
                                fontSize: 12,
                                borderRadius: 6,
                                background: isSubActive ? 'rgba(37, 99, 235, 0.45)' : 'transparent',
                                color: isSubActive ? '#ffffff' : 'rgba(255, 255, 255, 0.78)',
                                fontWeight: isSubActive ? 600 : 400,
                                textDecoration: 'none',
                                display: 'flex',
                                alignItems: 'center',
                                justifyContent: 'space-between',
                                transition: 'all 0.15s ease',
                              }}
                            >
                              <span>• {sub.label}</span>
                              {sub.badge && (
                                <span
                                  style={{
                                    fontSize: 9,
                                    fontWeight: 700,
                                    padding: '1px 4px',
                                    borderRadius: 4,
                                    background: 'rgba(255, 255, 255, 0.15)',
                                    color: '#e2e8f0',
                                  }}
                                >
                                  {sub.badge}
                                </span>
                              )}
                            </Link>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          );
        })}
      </nav>

      {/* Footer link to public HomePage portal */}
      <div
        style={{
          padding: '12px',
          borderTop: '1px solid rgba(255, 255, 255, 0.1)',
          background: 'rgba(0, 0, 0, 0.1)',
        }}
      >
        <Link
          to="/"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            padding: '8px 12px',
            borderRadius: 8,
            background: 'rgba(255, 255, 255, 0.08)',
            color: 'rgba(255, 255, 255, 0.85)',
            fontSize: 12.5,
            fontWeight: 500,
            textDecoration: 'none',
            border: '1px solid rgba(255, 255, 255, 0.12)',
            transition: 'all 0.15s ease',
          }}
          onMouseEnter={(e) => {
            e.currentTarget.style.color = '#ffffff';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.16)';
          }}
          onMouseLeave={(e) => {
            e.currentTarget.style.color = 'rgba(255, 255, 255, 0.85)';
            e.currentTarget.style.background = 'rgba(255, 255, 255, 0.08)';
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <ExternalLink size={14} />
            <span>Cổng thông tin</span>
          </div>
          <ChevronRight size={14} style={{ opacity: 0.6 }} />
        </Link>
      </div>
    </aside>
  );
}
