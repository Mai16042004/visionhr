import { useEffect, useState, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import { getEmployees, deleteEmployee } from '../../services/employeeApi';
import { seedDemoData } from '../../services/attendanceApi';
import Table, { Column } from '../../components/Table/Table';
import Button from '../../components/Button/Button';
import { useAuthStore } from '../../store/authStore';
import { Employee, EmployeeStatus } from '../../types';

export default function EmployeeList() {
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [seeding, setSeeding] = useState<boolean>(false);
  const [selectedDept, setSelectedDept] = useState<string>('all');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const navigate = useNavigate();
  const user = useAuthStore((s) => s.user);
  const role = user?.role;
  const canEdit = role === 'admin' || role === 'hr' || role === 'manager';

  const load = () => {
    setLoading(true);
    getEmployees()
      .then(setEmployees)
      .catch(() => setEmployees([]))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
  }, []);

  const handleSeedDemo = async () => {
    try {
      setSeeding(true);
      const res = await seedDemoData(30);
      load();
      alert(res?.message || 'Đã đổ thêm dữ liệu nhân viên, tài khoản quản lý từng phòng ban và chấm công đến hôm nay thành công!');
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Không thể đổ dữ liệu mẫu.');
    } finally {
      setSeeding(false);
    }
  };

  const uniqueDepartments = useMemo(() => {
    const set = new Set<string>();
    employees.forEach((e) => {
      if (e.department) set.add(e.department);
    });
    return Array.from(set);
  }, [employees]);

  const filteredEmployees = useMemo(() => {
    return employees.filter((e) => {
      if (selectedDept !== 'all' && e.department !== selectedDept) return false;
      if (searchTerm.trim()) {
        const q = searchTerm.toLowerCase();
        const matchName = e.name?.toLowerCase().includes(q);
        const matchCode = e.code?.toLowerCase().includes(q);
        const matchEmail = e.email?.toLowerCase().includes(q);
        const matchPos = e.position?.toLowerCase().includes(q);
        if (!matchName && !matchCode && !matchEmail && !matchPos) return false;
      }
      return true;
    });
  }, [employees, selectedDept, searchTerm]);

  const handleDelete = async (id: number, name: string) => {
    if (!window.confirm(`Bạn có chắc muốn xóa nhân viên "${name}" không?`)) return;
    try {
      await deleteEmployee(id);
      load();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Xóa thất bại.');
    }
  };

  const columns: Column<Employee>[] = [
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
      key: 'code',
      label: 'Mã NV',
      render: (row) => (
        <span
          style={{
            fontWeight: 700,
            color: '#184a8c',
            background: '#f0f4fa',
            padding: '2px 8px',
            borderRadius: 4,
            fontFamily: 'monospace',
            fontSize: 12.5,
            border: '1px solid #dbeafe',
          }}
        >
          {row.code}
        </span>
      ),
    },
    {
      key: 'name',
      label: 'Họ và tên',
      render: (row) => {
        let avatarImg: string | null = null;
        const rawFace = row.faceData || row.face_data;
        if (rawFace) {
          if (typeof rawFace === 'object') avatarImg = rawFace.image || null;
          else if (typeof rawFace === 'string') {
            try { avatarImg = JSON.parse(rawFace).image || null; } catch {}
          }
        }

        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            {avatarImg ? (
              <img
                src={avatarImg}
                alt={row.name}
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '2px solid #10b981',
                  boxShadow: '0 2px 5px rgba(16, 185, 129, 0.25)',
                  flexShrink: 0,
                }}
              />
            ) : (
              <div
                style={{
                  width: 36,
                  height: 36,
                  borderRadius: '50%',
                  background: '#e0e7ff',
                  color: '#3730a3',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  fontWeight: 700,
                  fontSize: 13,
                  flexShrink: 0,
                }}
              >
                {row.name ? row.name.charAt(0).toUpperCase() : 'U'}
              </div>
            )}
            <div>
              <div style={{ fontWeight: 600, color: '#1e293b', fontSize: 13.5 }}>
                {row.name}
              </div>
              {row.email && (
                <div style={{ fontSize: 11.5, color: '#64748b' }}>{row.email}</div>
              )}
            </div>
          </div>
        );
      },
    },
    { key: 'department', label: 'Phòng ban' },
    { key: 'position', label: 'Chức vụ' },
    {
      key: 'status',
      label: 'Trạng thái',
      render: (row) => <StatusBadge status={row.status} />,
    },
    {
      key: 'account',
      label: 'Tài khoản',
      render: (row) =>
        row.accountId ? (
          <span
            style={{
              color: '#2563eb',
              background: '#eff6ff',
              border: '1px solid #bfdbfe',
              padding: '2px 8px',
              borderRadius: 6,
              fontWeight: 600,
              fontSize: 12,
            }}
            title={row.accountEmail || ''}
          >
            {row.accountRole ? row.accountRole.toUpperCase() : 'ĐÃ CẤP'}
          </span>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ color: '#94a3b8', fontSize: 12, fontStyle: 'italic' }}>Chưa cấp</span>
            {canEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/employees/${row.id}/edit`);
                }}
                style={{
                  padding: '2px 8px',
                  fontSize: 11,
                  background: '#eff6ff',
                  color: '#2563eb',
                  border: '1px solid #bfdbfe',
                  borderRadius: 4,
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
                title="Cấp hoặc liên kết tài khoản đăng nhập"
              >
                + Cấp TK
              </button>
            )}
          </div>
        ),
    },
    {
      key: 'hasFace',
      label: 'Khuôn mặt',
      render: (row) => {
        let avatarImg: string | null = null;
        const rawFace = row.faceData || row.face_data;
        if (rawFace) {
          if (typeof rawFace === 'object') avatarImg = rawFace.image || null;
          else if (typeof rawFace === 'string') {
            try { avatarImg = JSON.parse(rawFace).image || null; } catch {}
          }
        }

        return row.hasFace ? (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            {avatarImg && (
              <img
                src={avatarImg}
                alt="Face"
                style={{
                  width: 28,
                  height: 28,
                  borderRadius: '50%',
                  objectFit: 'cover',
                  border: '1.5px solid #10b981',
                }}
              />
            )}
            <span
              style={{
                color: '#16a34a',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                padding: '2px 8px',
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              ✓ Đã đăng ký
            </span>
          </div>
        ) : (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                color: '#d97706',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                padding: '2px 8px',
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              Chưa có
            </span>
            {canEdit && (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/employees/${row.id}/face-enrollment`);
                }}
                style={{
                  padding: '2px 8px',
                  fontSize: 11,
                  background: '#eff6ff',
                  color: '#2563eb',
                  border: '1px solid #bfdbfe',
                  borderRadius: 4,
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                + Đăng ký
              </button>
            )}
          </div>
        );
      },
    },
    {
      key: 'actions',
      label: '',
      render: (row) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button
            variant="secondary"
            onClick={(e) => {
              e.stopPropagation();
              navigate(`/employees/${row.id}`);
            }}
          >
            Xem
          </Button>
          {canEdit && (
            <>
              <Button
                variant="secondary"
                onClick={(e) => {
                  e.stopPropagation();
                  navigate(`/employees/${row.id}/edit`);
                }}
              >
                Sửa
              </Button>
              <Button
                variant="danger"
                onClick={(e) => {
                  e.stopPropagation();
                  handleDelete(row.id, row.name);
                }}
              >
                Xóa
              </Button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 16 }}>
        <div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px 0', color: '#111827' }}>
            {role === 'manager' && user?.departmentName
              ? `Quản lý nhân viên — Bộ phận: ${user.departmentName}`
              : 'Quản lý hồ sơ nhân viên'}
          </h1>
          <p style={{ color: '#6b7280', margin: '0 0 8px 0', fontSize: 14 }}>
            {role === 'manager' && user?.departmentName
              ? `Danh sách nhân sự trực thuộc bộ phận ${user.departmentName} do bạn quản lý`
              : 'Quản lý hồ sơ, tài khoản và dữ liệu khuôn mặt AI của nhân sự toàn công ty'}
          </p>
          <div style={{ fontSize: 12, color: '#2563eb', background: '#eff6ff', border: '1px solid #bfdbfe', padding: '4px 10px', borderRadius: 6, display: 'inline-flex', alignItems: 'center', gap: 6 }}>
            <span>💡</span>
            <span>Mẹo: Nhấp chuột vào bất kỳ hàng nhân viên nào để mở xem ngay thông tin chi tiết</span>
          </div>
        </div>
        {canEdit && (
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={handleSeedDemo} disabled={seeding}>
              {seeding ? 'Đang cập nhật dữ liệu...' : '⚡ Đổ thêm NV & Chấm công mẫu'}
            </Button>
            <Button onClick={() => navigate('/employees/new')}>+ Thêm nhân viên</Button>
          </div>
        )}
      </div>

      {/* Bộ lọc Phòng ban & Tìm kiếm */}
      <div
        style={{
          display: 'flex',
          gap: 12,
          alignItems: 'center',
          flexWrap: 'wrap',
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '10px 14px',
          marginBottom: 14,
        }}
      >
        <input
          type="text"
          placeholder="Tìm theo mã NV, họ tên, email, chức vụ..."
          value={searchTerm}
          onChange={(e) => setSearchTerm(e.target.value)}
          style={{
            padding: '7px 12px',
            borderRadius: 8,
            border: '1px solid #cbd5e1',
            fontSize: 13,
            minWidth: 260,
            outline: 'none',
          }}
        />
        {role !== 'manager' && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <span style={{ fontSize: 13, fontWeight: 600, color: '#475569' }}>Phòng ban:</span>
            <select
              value={selectedDept}
              onChange={(e) => setSelectedDept(e.target.value)}
              style={{
                padding: '7px 12px',
                borderRadius: 8,
                border: '1px solid #cbd5e1',
                fontSize: 13,
                fontWeight: 600,
                color: '#1e293b',
                background: '#f8fafc',
              }}
            >
              <option value="all">Tất cả phòng ban ({employees.length} NV)</option>
              {uniqueDepartments.map((d) => (
                <option key={d} value={d}>
                  {d} ({employees.filter((e) => e.department === d).length} NV)
                </option>
              ))}
            </select>
          </div>
        )}
        <span style={{ marginLeft: 'auto', fontSize: 12.5, color: '#64748b', fontWeight: 600 }}>
          Hiển thị: <strong style={{ color: '#0f172a' }}>{filteredEmployees.length}</strong> nhân sự
        </span>
      </div>

      {loading ? (
        <p>Đang tải...</p>
      ) : (
        <Table
          columns={columns}
          data={filteredEmployees}
          onRowClick={(emp) => navigate(`/employees/${emp.id}`)}
        />
      )}
    </div>
  );
}

function StatusBadge({ status }: { status: EmployeeStatus }) {
  const isWorking = status === 'dang_lam_viec';
  const color = isWorking ? '#16a34a' : '#dc2626';
  const label = isWorking ? 'Đang làm việc' : 'Đã nghỉ việc';
  return (
    <span
      style={{
        color,
        background: isWorking ? '#f0fdf4' : '#fef2f2',
        border: `1px solid ${isWorking ? '#bbf7d0' : '#fecaca'}`,
        padding: '2px 8px',
        borderRadius: 6,
        fontWeight: 600,
        fontSize: 12,
      }}
    >
      {label}
    </span>
  );
}
