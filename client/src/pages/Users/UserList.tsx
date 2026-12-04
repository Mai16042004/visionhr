import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Building2, ShieldCheck, UserCheck } from 'lucide-react';
import { getUsers, getAvailableEmployees, createUser, updateUser, deleteUser } from '../../services/userApi';
import { getDepartments } from '../../services/employeeApi';
import Table, { Column } from '../../components/Table/Table';
import Button from '../../components/Button/Button';
import Modal from '../../components/Modal/Modal';
import { useAuthStore } from '../../store/authStore';
import { User, Employee, UserRole, Department } from '../../types';

interface UserFormState {
  name: string;
  email: string;
  password: string;
  role: UserRole;
  employeeId: string | number;
  departmentId: string | number;
}

const emptyForm: UserFormState = {
  name: '',
  email: '',
  password: '',
  role: 'employee',
  employeeId: '',
  departmentId: '',
};

export default function UserList() {
  const [users, setUsers] = useState<User[]>([]);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [availableEmployees, setAvailableEmployees] = useState<Employee[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [roleFilter, setRoleFilter] = useState<string>('all');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [faceFilter, setFaceFilter] = useState<string>('all');

  // Modal state
  const [modalOpen, setModalOpen] = useState(false);
  const [editTarget, setEditTarget] = useState<User | null>(null);
  const [form, setForm] = useState<UserFormState>(emptyForm);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  const currentUser = useAuthStore((s) => s.user);
  const navigate = useNavigate();

  const loadData = async () => {
    try {
      setLoading(true);
      const [userData, deptData] = await Promise.all([
        getUsers(),
        getDepartments().catch(() => []),
      ]);
      setUsers(userData);
      setDepartments(deptData);
    } catch (err: any) {
      console.error('Failed to load users:', err);
      setErrorMsg(err?.response?.data?.message || 'Không tải được danh sách tài khoản. Vui lòng kiểm tra server.');
      setUsers([]);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, []);

  const openCreateModal = async (presetRole?: UserRole, presetDeptId?: number) => {
    setEditTarget(null);
    setForm({
      ...emptyForm,
      role: presetRole || 'employee',
      departmentId: presetDeptId || '',
    });
    setErrorMsg('');
    try {
      const emps = await getAvailableEmployees();
      setAvailableEmployees(emps);
    } catch {
      setAvailableEmployees([]);
    }
    setModalOpen(true);
  };

  const openEditModal = async (targetUser: User) => {
    setEditTarget(targetUser);
    setForm({
      name: targetUser.name,
      email: targetUser.email,
      password: '', // để trống nếu không đổi
      role: targetUser.role,
      employeeId: targetUser.employeeId || '',
      departmentId: targetUser.departmentId || '',
    });
    setErrorMsg('');
    try {
      const emps = await getAvailableEmployees(targetUser.id);
      // Nếu user này đã có employeeId, đảm bảo employee đó hiển thị trong danh sách chọn
      if (targetUser.employeeId && !emps.some((e) => e.id === targetUser.employeeId)) {
        emps.unshift({
          id: targetUser.employeeId,
          code: targetUser.employeeCode || '',
          name: targetUser.employeeName || targetUser.name,
          email: targetUser.email,
          position: targetUser.employeePosition || '',
          status: 'dang_lam_viec',
          hasFace: targetUser.hasFace,
          department_id: targetUser.departmentId || null,
          department: targetUser.departmentName || '',
        });
      }
      setAvailableEmployees(emps);
    } catch {
      setAvailableEmployees([]);
    }
    setModalOpen(true);
  };

  const handleCloseModal = () => {
    setModalOpen(false);
    setEditTarget(null);
    setForm(emptyForm);
    setErrorMsg('');
  };

  const handleEmployeeSelect = (empIdStr: string) => {
    if (!empIdStr) {
      setForm((prev) => ({ ...prev, employeeId: '' }));
      return;
    }
    const empId = Number(empIdStr);
    const selectedEmp = availableEmployees.find((e) => e.id === empId);
    if (selectedEmp) {
      const matchedDept = departments.find((d) => d.name === selectedEmp.department);
      setForm((prev) => ({
        ...prev,
        employeeId: empId,
        departmentId: selectedEmp.department_id || matchedDept?.id || prev.departmentId || '',
        // Tự động điền họ tên và email nếu form đang trống hoặc đang tạo mới
        name: !editTarget ? selectedEmp.name : prev.name,
        email: !editTarget ? selectedEmp.email : prev.email,
      }));
    } else {
      setForm((prev) => ({ ...prev, employeeId: empId }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');

    if (!form.name.trim() || !form.email.trim()) {
      setErrorMsg('Vui lòng điền họ tên và email tài khoản.');
      return;
    }

    if (form.role === 'manager' && !form.departmentId) {
      setErrorMsg('Vui lòng chọn Bộ phận / Phòng ban quản lý cho tài khoản Quản lý!');
      return;
    }

    if (!editTarget && !form.password) {
      setErrorMsg('Vui lòng nhập mật khẩu khởi tạo cho tài khoản mới.');
      return;
    }

    setSaving(true);
    try {
      if (editTarget) {
        await updateUser(editTarget.id, {
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          role: form.role,
          employeeId: form.employeeId ? Number(form.employeeId) : null,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
          password: form.password.trim() ? form.password.trim() : undefined,
        });
      } else {
        await createUser({
          name: form.name.trim(),
          email: form.email.trim().toLowerCase(),
          password: form.password.trim(),
          role: form.role,
          employeeId: form.employeeId ? Number(form.employeeId) : null,
          departmentId: form.departmentId ? Number(form.departmentId) : null,
        });
      }
      handleCloseModal();
      await loadData();
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Có lỗi xảy ra khi lưu tài khoản.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (u: User) => {
    if (u.id === currentUser?.id) {
      alert('Bạn không thể tự xóa tài khoản của chính mình.');
      return;
    }
    if (!window.confirm(`Bạn có chắc chắn muốn xóa tài khoản "${u.email}" (${u.name})?`)) return;

    try {
      await deleteUser(u.id);
      await loadData();
    } catch (err: any) {
      alert(err?.response?.data?.message || 'Xóa tài khoản thất bại.');
    }
  };

  // Lọc dữ liệu
  const filteredUsers = users.filter((u) => {
    const matchSearch =
      u.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      u.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      (u.employeeCode && u.employeeCode.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.employeeName && u.employeeName.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (u.departmentName && u.departmentName.toLowerCase().includes(searchTerm.toLowerCase()));

    const matchRole = roleFilter === 'all' || u.role === roleFilter;

    let matchDept = true;
    if (deptFilter !== 'all') {
      if (deptFilter === 'unassigned') {
        matchDept = !u.departmentId;
      } else {
        matchDept = String(u.departmentId) === deptFilter;
      }
    }

    let matchFace = true;
    if (faceFilter === 'enrolled') {
      matchFace = Boolean(u.employeeId && u.hasFace);
    } else if (faceFilter === 'pending') {
      matchFace = Boolean(u.employeeId && !u.hasFace);
    } else if (faceFilter === 'system') {
      matchFace = !u.employeeId;
    }

    return matchSearch && matchRole && matchDept && matchFace;
  });

  // Thống kê nhanh
  const totalUsers = users.length;
  const linkedUsers = users.filter((u) => u.employeeId).length;
  const managerUsers = users.filter((u) => u.role === 'manager' || u.role === 'hr');
  const faceEnrolledUsers = users.filter((u) => u.employeeId && u.hasFace).length;
  const facePendingUsers = users.filter((u) => u.employeeId && !u.hasFace).length;

  const columns: Column<User>[] = [
    {
      key: 'user',
      label: 'Tài khoản đăng nhập',
      render: (u) => (
        <div>
          <div style={{ fontWeight: 600, color: '#1e293b' }}>{u.name}</div>
          <div style={{ fontSize: 12, color: '#64748b' }}>{u.email}</div>
        </div>
      ),
    },
    {
      key: 'role',
      label: 'Phân loại Tài khoản',
      render: (u) => <RoleBadge role={u.role} departmentName={u.departmentName} />,
    },
    {
      key: 'departmentScope',
      label: 'Bộ phận / Phòng ban quản lý',
      render: (u) => {
        if (u.role === 'admin') {
          return (
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#dc2626',
                background: '#fef2f2',
                border: '1px solid #fecaca',
                padding: '3px 10px',
                borderRadius: 6,
                display: 'inline-block',
              }}
            >
              🌐 Toàn hệ thống (System Admin)
            </span>
          );
        }
        if (u.role === 'hr') {
          return (
            <span
              style={{
                fontSize: 12,
                fontWeight: 700,
                color: '#7c3aed',
                background: '#f5f3ff',
                border: '1px solid #ddd6fe',
                padding: '3px 10px',
                borderRadius: 6,
                display: 'inline-block',
              }}
            >
              🏢 Bộ phận Nhân sự (Toàn công ty)
            </span>
          );
        }
        if (u.role === 'manager') {
          if (u.departmentName) {
            return (
              <span
                style={{
                  fontSize: 12.5,
                  fontWeight: 700,
                  color: '#1d4ed8',
                  background: '#dbeafe',
                  border: '1px solid #93c5fd',
                  padding: '4px 10px',
                  borderRadius: 6,
                  display: 'inline-block',
                }}
              >
                🏢 Quản lý: {u.departmentName}
              </span>
            );
          }
          return (
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 600,
                  color: '#d97706',
                  background: '#fffbeb',
                  border: '1px solid #fde68a',
                  padding: '3px 8px',
                  borderRadius: 6,
                }}
              >
                ⚠ Chưa phân bộ phận
              </span>
              <button
                type="button"
                onClick={() => openEditModal(u)}
                style={{
                  padding: '3px 8px',
                  fontSize: 11,
                  background: '#eff6ff',
                  color: '#2563eb',
                  border: '1px solid #bfdbfe',
                  borderRadius: 4,
                  cursor: 'pointer',
                  fontWeight: 600,
                }}
              >
                + Gán bộ phận
              </button>
            </div>
          );
        }
        return (
          <span style={{ fontSize: 12.5, color: '#334155', fontWeight: 500 }}>
            🏢 {u.departmentName || 'Chưa phân bộ phận'}
          </span>
        );
      },
    },
    {
      key: 'employee',
      label: 'Hồ sơ Nhân viên liên kết',
      render: (u) => {
        if (!u.employeeId) {
          return (
            <span
              style={{
                fontSize: 12,
                color: '#64748b',
                background: '#f1f5f9',
                padding: '3px 8px',
                borderRadius: 4,
                fontStyle: 'italic',
              }}
            >
              Tài khoản hệ thống (Không gắn NV)
            </span>
          );
        }
        return (
          <div>
            <div style={{ fontWeight: 500, color: '#0f172a' }}>
              <span style={{ color: '#2563eb', fontWeight: 600, marginRight: 6 }}>[{u.employeeCode}]</span>
              {u.employeeName}
            </div>
            <div style={{ fontSize: 12, color: '#64748b' }}>
              {u.employeePosition || 'Nhân viên'} · {u.departmentName || 'Chưa phân phòng'}
            </div>
          </div>
        );
      },
    },
    {
      key: 'faceStatus',
      label: 'Trạng thái khuôn mặt',
      render: (u) => {
        if (!u.employeeId) {
          return <span style={{ color: '#94a3b8', fontSize: 12 }}>—</span>;
        }
        if (u.hasFace) {
          return (
            <span
              style={{
                color: '#16a34a',
                background: '#f0fdf4',
                border: '1px solid #bbf7d0',
                padding: '3px 10px',
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 12,
                display: 'inline-flex',
                alignItems: 'center',
                gap: 4,
              }}
            >
              ✓ Đã đăng ký
            </span>
          );
        }
        return (
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span
              style={{
                color: '#d97706',
                background: '#fffbeb',
                border: '1px solid #fde68a',
                padding: '3px 8px',
                borderRadius: 6,
                fontWeight: 600,
                fontSize: 12,
              }}
            >
              ⚠ Chưa đăng ký
            </span>
            <button
              type="button"
              onClick={() => navigate(`/employees/${u.employeeId}/face-enrollment`)}
              style={{
                padding: '3px 8px',
                fontSize: 11,
                background: '#eff6ff',
                color: '#2563eb',
                border: '1px solid #bfdbfe',
                borderRadius: 4,
                cursor: 'pointer',
                fontWeight: 600,
              }}
              title="Đăng ký khuôn mặt ngay"
            >
              + Đăng ký
            </button>
          </div>
        );
      },
    },
    {
      key: 'createdAt',
      label: 'Ngày tạo',
      render: (u) => (
        <span style={{ fontSize: 12, color: '#64748b' }}>
          {u.createdAt ? new Date(u.createdAt).toLocaleDateString('vi-VN') : '—'}
        </span>
      ),
    },
    {
      key: 'actions',
      label: '',
      render: (u) => (
        <div style={{ display: 'flex', gap: 6 }}>
          <Button variant="secondary" onClick={() => openEditModal(u)}>
            Sửa
          </Button>
          {u.id !== currentUser?.id && (
            <Button variant="danger" onClick={() => handleDelete(u)}>
              Xóa
            </Button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 20, flexWrap: 'wrap', gap: 12 }}>
        <div>
          <h1 style={{ fontSize: 24, fontWeight: 700, margin: '0 0 6px 0', color: '#0f172a' }}>
            Quản lý tài khoản hệ thống & Phân quyền Bộ phận
          </h1>
          <p style={{ color: '#64748b', margin: 0, fontSize: 14 }}>
            Phân chia rõ tài khoản Quản trị (Admin), Nhân sự (HR), Quản lý theo từng Bộ phận và Nhân viên
          </p>
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <Button variant="secondary" onClick={() => openCreateModal('manager')}>
            + Cấp TK Quản lý Bộ phận
          </Button>
          <Button onClick={() => openCreateModal()}>+ Thêm tài khoản mới</Button>
        </div>
      </div>

      {/* Thẻ thống kê tổng quan */}
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(210px, 1fr))', gap: 16, marginBottom: 20 }}>
        <div style={statCardStyle}>
          <div style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>Tổng số tài khoản</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: '#0f172a', marginTop: 4 }}>{totalUsers}</div>
          <div style={{ fontSize: 12, color: '#94a3b8', marginTop: 2 }}>{linkedUsers} tài khoản đã gắn NV</div>
        </div>

        <div style={{ ...statCardStyle, borderLeft: '4px solid #2563eb' }}>
          <div style={{ fontSize: 13, color: '#2563eb', fontWeight: 600 }}>Tài khoản Quản lý Bộ phận</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: '#1d4ed8', marginTop: 4 }}>{managerUsers.length}</div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>
            Phân theo {departments.length} bộ phận / phòng ban
          </div>
        </div>

        <div style={{ ...statCardStyle, borderLeft: '4px solid #16a34a' }}>
          <div style={{ fontSize: 13, color: '#16a34a', fontWeight: 600 }}>Khuôn mặt đã đăng ký</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: '#16a34a', marginTop: 4 }}>{faceEnrolledUsers}</div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>Sẵn sàng chấm công AI</div>
        </div>

        <div style={{ ...statCardStyle, borderLeft: '4px solid #d97706' }}>
          <div style={{ fontSize: 13, color: '#d97706', fontWeight: 600 }}>Chưa đăng ký khuôn mặt</div>
          <div style={{ fontSize: 28, fontWeight: 700, color: '#d97706', marginTop: 4 }}>{facePendingUsers}</div>
          <div style={{ fontSize: 12, color: '#64748b', marginTop: 2 }}>Cần chụp ảnh bổ sung</div>
        </div>
      </div>

      {/* BẢNG PHÂN CHIA TÀI KHOẢN QUẢN LÝ THEO TỪNG BỘ PHẬN */}
      {departments.length > 0 && (
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #bfdbfe',
            borderRadius: 12,
            padding: '16px 18px',
            marginBottom: 18,
            boxShadow: '0 2px 6px rgba(37, 99, 235, 0.05)',
          }}
        >
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 12, flexWrap: 'wrap', gap: 8 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <Building2 size={18} color="#1d4ed8" />
              <span style={{ fontWeight: 700, fontSize: 14.5, color: '#0f172a' }}>
                Phân bổ Tài khoản Quản lý theo từng Bộ phận ({departments.length} bộ phận)
              </span>
            </div>
            <span style={{ fontSize: 12, color: '#64748b' }}>
              Bấm vào từng bộ phận để lọc danh sách tài khoản thuộc bộ phận đó
            </span>
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(250px, 1fr))', gap: 12 }}>
            {departments.map((dept) => {
              const deptManagers = users.filter(
                (u) => (u.role === 'manager' || u.role === 'hr') && (Number(u.departmentId) === Number(dept.id) || u.departmentName === dept.name)
              );
              const deptTotalUsers = users.filter(
                (u) => Number(u.departmentId) === Number(dept.id) || u.departmentName === dept.name
              );
              const isSelected = deptFilter === String(dept.id);

              return (
                <div
                  key={dept.id}
                  onClick={() => setDeptFilter(isSelected ? 'all' : String(dept.id))}
                  style={{
                    padding: '12px 14px',
                    borderRadius: 10,
                    border: isSelected ? '2px solid #2563eb' : '1px solid #e2e8f0',
                    background: isSelected ? '#eff6ff' : '#f8fafc',
                    cursor: 'pointer',
                    transition: 'all 0.15s ease',
                  }}
                >
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <span style={{ fontWeight: 700, fontSize: 13.5, color: '#1e293b' }}>
                      🏢 {dept.name}
                    </span>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        padding: '2px 7px',
                        borderRadius: 999,
                        background: '#e0e7ff',
                        color: '#1d4ed8',
                      }}
                    >
                      {deptTotalUsers.length} TK
                    </span>
                  </div>

                  {deptManagers.length > 0 ? (
                    deptManagers.map((mgr) => (
                      <div
                        key={mgr.id}
                        style={{
                          fontSize: 12,
                          color: '#1e40af',
                          background: '#dbeafe',
                          padding: '5px 8px',
                          borderRadius: 6,
                          marginTop: 4,
                        }}
                      >
                        <div style={{ fontWeight: 700 }}>👤 Quản lý: {mgr.name}</div>
                        <div style={{ fontSize: 11, color: '#3b82f6' }}>✉️ {mgr.email}</div>
                      </div>
                    ))
                  ) : (
                    <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                      <span style={{ fontSize: 12, color: '#d97706', fontStyle: 'italic' }}>
                        ⚠ Chưa có TK Quản lý
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          openCreateModal('manager', dept.id);
                        }}
                        style={{
                          padding: '3px 8px',
                          fontSize: 11,
                          fontWeight: 600,
                          borderRadius: 5,
                          border: '1px solid #93c5fd',
                          background: '#ffffff',
                          color: '#2563eb',
                          cursor: 'pointer',
                        }}
                      >
                        + Cấp TK Quản lý
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Bộ lọc & Tìm kiếm */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 10,
          padding: '14px 16px',
          marginBottom: 16,
          display: 'flex',
          flexWrap: 'wrap',
          gap: 12,
          alignItems: 'center',
          justifyContent: 'space-between',
        }}
      >
        <div style={{ display: 'flex', gap: 12, flex: 1, minWidth: 240 }}>
          <input
            style={{ ...inputStyle, width: '100%', maxWidth: 300 }}
            placeholder="🔍 Tìm theo tên, email, mã NV, bộ phận..."
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
          />
        </div>

        <div style={{ display: 'flex', gap: 12, alignItems: 'center', flexWrap: 'wrap' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>Bộ phận:</span>
            <select
              style={{ ...inputStyle, width: 'auto', padding: '6px 12px' }}
              value={deptFilter}
              onChange={(e) => setDeptFilter(e.target.value)}
            >
              <option value="all">Tất cả bộ phận</option>
              {departments.map((d) => (
                <option key={d.id} value={String(d.id)}>
                  Bộ phận: {d.name}
                </option>
              ))}
              <option value="unassigned">Tài khoản độc lập / Chưa phân phòng</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>Vai trò:</span>
            <select
              style={{ ...inputStyle, width: 'auto', padding: '6px 12px' }}
              value={roleFilter}
              onChange={(e) => setRoleFilter(e.target.value)}
            >
              <option value="all">Tất cả vai trò</option>
              <option value="admin">Quản trị viên (Admin)</option>
              <option value="hr">Quản lý Nhân sự (HR)</option>
              <option value="manager">Quản lý Bộ phận (Manager)</option>
              <option value="employee">Nhân viên (Employee)</option>
            </select>
          </div>

          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <span style={{ fontSize: 13, color: '#64748b', fontWeight: 500 }}>Khuôn mặt:</span>
            <select
              style={{ ...inputStyle, width: 'auto', padding: '6px 12px' }}
              value={faceFilter}
              onChange={(e) => setFaceFilter(e.target.value)}
            >
              <option value="all">Tất cả trạng thái</option>
              <option value="enrolled">✓ Đã đăng ký</option>
              <option value="pending">⚠ Chưa đăng ký</option>
              <option value="system">Tài khoản hệ thống</option>
            </select>
          </div>
        </div>
      </div>

      {/* Bảng danh sách tài khoản */}
      {loading ? (
        <div style={{ textAlign: 'center', padding: 40, color: '#64748b' }}>Đang tải danh sách tài khoản...</div>
      ) : (
        <Table columns={columns} data={filteredUsers} />
      )}

      {/* Modal Thêm / Chỉnh sửa tài khoản */}
      <Modal
        open={modalOpen}
        title={editTarget ? `Chỉnh sửa tài khoản: ${editTarget.email}` : 'Cấp tài khoản mới'}
        onClose={handleCloseModal}
        footer={
          <>
            <Button type="button" variant="secondary" onClick={handleCloseModal}>
              Hủy
            </Button>
            <Button type="submit" form="user-form" disabled={saving}>
              {saving ? 'Đang lưu...' : editTarget ? 'Cập nhật' : 'Tạo tài khoản'}
            </Button>
          </>
        }
      >
        <form id="user-form" onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
          {errorMsg && (
            <div
              style={{
                background: '#fef2f2',
                border: '1px solid #fecaca',
                color: '#dc2626',
                borderRadius: 8,
                padding: '10px 14px',
                fontSize: 13,
              }}
            >
              {errorMsg}
            </div>
          )}

          <div>
            <label style={labelStyle}>Vai trò hệ thống (Phân loại tài khoản) *</label>
            <select
              style={inputStyle}
              value={form.role}
              onChange={(e) => setForm({ ...form, role: e.target.value as UserRole })}
            >
              <option value="employee">Nhân viên (Employee) - Chấm công cá nhân, xem công, làm đơn</option>
              <option value="manager">Quản lý Bộ phận (Manager) - Quản lý nhân sự, chấm công & duyệt đơn theo Bộ phận</option>
              <option value="hr">Quản lý Nhân sự (HR) - Quản lý hồ sơ, chấm công, ca làm, bảng lương toàn công ty</option>
              <option value="admin">Quản trị viên (Admin) - Toàn quyền quản lý tài khoản, cấu hình, audit log</option>
            </select>
          </div>

          {(form.role === 'manager' || form.role === 'employee') && (
            <div
              style={{
                padding: '12px 14px',
                borderRadius: 8,
                background: form.role === 'manager' ? '#eff6ff' : '#f8fafc',
                border: form.role === 'manager' ? '1px solid #93c5fd' : '1px solid #e2e8f0',
              }}
            >
              <label style={{ ...labelStyle, color: form.role === 'manager' ? '#1e40af' : '#334155' }}>
                {form.role === 'manager'
                  ? '🏢 Bộ phận / Phòng ban quản lý (Bắt buộc cho TK Quản lý) *'
                  : '🏢 Bộ phận / Phòng ban trực thuộc'}
              </label>
              <select
                style={inputStyle}
                value={form.departmentId}
                onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                required={form.role === 'manager'}
              >
                <option value="">-- Chọn bộ phận / phòng ban --</option>
                {departments.map((d) => (
                  <option key={d.id} value={d.id}>
                    Bộ phận: {d.name} {d.manager ? `(Trưởng bộ phận hiện tại: ${d.manager})` : ''}
                  </option>
                ))}
              </select>
              {form.role === 'manager' && (
                <span style={{ fontSize: 12, color: '#1d4ed8', marginTop: 4, display: 'block' }}>
                  ✓ Tài khoản Quản lý này sẽ được phân quyền quản lý nhân sự, ca làm, chấm công và duyệt đơn riêng cho bộ phận được chọn.
                </span>
              )}
            </div>
          )}

          <div>
            <label style={labelStyle}>Liên kết với hồ sơ nhân viên</label>
            <select
              style={inputStyle}
              value={form.employeeId}
              onChange={(e) => handleEmployeeSelect(e.target.value)}
            >
              <option value="">
                {form.departmentId
                  ? '-- Tự động tạo/gắn hồ sơ theo Bộ phận đã chọn --'
                  : '-- Không gắn nhân viên (Tài khoản quản trị độc lập) --'}
              </option>
              {availableEmployees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.code} - {emp.name} ({emp.department || 'Chưa phân phòng'} - {emp.position || 'Nhân viên'})
                  {emp.hasFace ? ' [✓ Đã có mặt AI]' : ' [⚠ Chưa có mặt AI]'}
                </option>
              ))}
            </select>
            <span style={{ fontSize: 12, color: '#64748b', marginTop: 4, display: 'block' }}>
              💡 Chọn nhân viên sẽ tự động điền họ tên, email & bộ phận. Nếu để trống mà có chọn Bộ phận, hệ thống sẽ tự tạo hồ sơ gắn với bộ phận đó.
            </span>
          </div>

          <div>
            <label style={labelStyle}>Họ và tên *</label>
            <input
              style={inputStyle}
              placeholder="Nguyễn Văn A"
              value={form.name}
              onChange={(e) => setForm({ ...form, name: e.target.value })}
              required
            />
          </div>

          <div>
            <label style={labelStyle}>Email đăng nhập *</label>
            <input
              style={inputStyle}
              type="email"
              placeholder="user@visionhr.vn"
              value={form.email}
              onChange={(e) => setForm({ ...form, email: e.target.value })}
              required
            />
          </div>

          <div>
            <label style={labelStyle}>
              {editTarget ? 'Đổi mật khẩu mới (Bỏ trống nếu không thay đổi)' : 'Mật khẩu khởi tạo *'}
            </label>
            <input
              style={inputStyle}
              type="password"
              placeholder={editTarget ? 'Để trống nếu giữ mật khẩu cũ' : 'Nhập mật khẩu (tối thiểu 6 ký tự)'}
              value={form.password}
              onChange={(e) => setForm({ ...form, password: e.target.value })}
              required={!editTarget}
            />
          </div>
        </form>
      </Modal>
    </div>
  );
}

function RoleBadge({ role, departmentName }: { role: UserRole; departmentName?: string | null }) {
  const styles: Record<UserRole, { label: string; bg: string; color: string; border: string }> = {
    admin: { label: 'Quản trị (Admin)', bg: '#fef2f2', color: '#dc2626', border: '#fecaca' },
    hr: { label: 'Quản lý Nhân sự (HR)', bg: '#f5f3ff', color: '#7c3aed', border: '#ddd6fe' },
    manager: {
      label: departmentName ? `Quản lý · ${departmentName}` : 'Quản lý Bộ phận',
      bg: '#eff6ff',
      color: '#2563eb',
      border: '#bfdbfe',
    },
    employee: { label: 'Nhân viên', bg: '#f8fafc', color: '#475569', border: '#e2e8f0' },
  };
  const conf = styles[role] || styles.employee;
  return (
    <span
      style={{
        background: conf.bg,
        color: conf.color,
        border: `1px solid ${conf.border}`,
        padding: '3px 10px',
        borderRadius: 6,
        fontWeight: 600,
        fontSize: 12,
        display: 'inline-block',
      }}
    >
      {conf.label}
    </span>
  );
}

const statCardStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 10,
  padding: '16px 20px',
  boxShadow: '0 1px 2px rgba(0,0,0,0.04)',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  color: '#334155',
  marginBottom: 6,
};

const inputStyle: React.CSSProperties = {
  padding: '9px 12px',
  border: '1px solid #cbd5e1',
  borderRadius: 8,
  fontSize: 14,
  width: '100%',
  outline: 'none',
  boxSizing: 'border-box',
  transition: 'border-color 0.2s',
};
