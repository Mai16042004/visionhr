import React, { useEffect, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  User,
  GraduationCap,
  Calendar,
  CreditCard,
  MapPin,
  Briefcase,
  Eye,
  AlertCircle,
  Sparkles,
} from 'lucide-react';
import {
  createEmployee,
  updateEmployee,
  getEmployeeById,
  getDepartments,
  getUnlinkedAccounts,
  getNextEmployeeCode,
} from '../../services/employeeApi';
import Button from '../../components/Button/Button';
import OnboardingEmailModal from '../../components/OnboardingEmailModal/OnboardingEmailModal';
import { Department, EmployeeStatus, UserRole } from '../../types';
import { STANDARD_POSITIONS } from '../../constants/jobPositions';
import { onlyDigits, blockNonNumericKeys, validatePhone, validateIdCard, validateDob } from '../../utils/inputGuards';
import EmployeeCvSection from './EmployeeCvSection';
import EmployeeAccountSection from './EmployeeAccountSection';
import { useAuthStore } from '../../store/authStore';

interface UnlinkedAccount {
  id: number;
  name: string;
  email: string;
  role: string;
  employeeId?: number;
}

interface FormState {
  name: string;
  code: string;
  email: string;
  phone: string;
  departmentId: string | number;
  position: string;
  status: EmployeeStatus;

  // Thông tin mở rộng hồ sơ
  joinDate: string;
  education: string;
  major: string;
  dob: string;
  gender: 'nam' | 'nu' | 'khac';
  idCard: string;
  address: string;
  cv?: {
    name: string;
    size?: number;
    type?: string;
    data?: string;
    url?: string;
    uploadedAt?: string;
  } | null;

  // Trạng thái tài khoản
  accountId?: number | null;
  accountEmail?: string | null;
  accountRole?: UserRole | null;

  // Thao tác với tài khoản
  accountAction: 'keep' | 'link' | 'create' | 'unlink' | 'update' | 'none';
  linkAccountId: string | number;
  newAccountEmail: string;
  newAccountRole: UserRole;
  newAccountPassword: string;
  currentAccountRole: UserRole;
  currentAccountPassword: string;
}

const generateRandomPassword = () => `VisionHR@${Math.floor(1000 + Math.random() * 9000)}`;

const initialForm: FormState = {
  name: '',
  code: '',
  email: '',
  phone: '',
  departmentId: '',
  position: '',
  status: 'dang_lam_viec',

  joinDate: new Date().toISOString().slice(0, 10),
  education: 'Đại học',
  major: '',
  dob: '',
  gender: 'nam',
  idCard: '',
  address: '',
  cv: null,

  accountId: null,
  accountEmail: null,
  accountRole: null,

  // Mặc định tự động bật cấp tài khoản khi thêm nhân sự mới
  accountAction: 'create',
  linkAccountId: '',
  newAccountEmail: '',
  newAccountRole: 'employee',
  newAccountPassword: generateRandomPassword(),
  currentAccountRole: 'employee',
  currentAccountPassword: '',
};

export default function EmployeeForm() {
  const { id } = useParams<{ id: string }>();
  const isEdit = Boolean(id);
  const [form, setForm] = useState<FormState>(initialForm);
  const [departments, setDepartments] = useState<Department[]>([]);
  const [unlinkedAccounts, setUnlinkedAccounts] = useState<UnlinkedAccount[]>([]);
  const [saving, setSaving] = useState(false);
  const [loading, setLoading] = useState(isEdit);
  const [errorMsg, setErrorMsg] = useState('');
  const [showEmailModal, setShowEmailModal] = useState(false);
  const [createdEmpData, setCreatedEmpData] = useState<any | null>(null);
  const [isCustomPosition, setIsCustomPosition] = useState(false);
  const navigate = useNavigate();
  const currentUser = useAuthStore((s) => s.user);
  const isManagerRole = currentUser?.role === 'manager';

  useEffect(() => {
    getDepartments().then(setDepartments).catch(() => {});
    getUnlinkedAccounts(id).then(setUnlinkedAccounts).catch(() => setUnlinkedAccounts([]));

    if (isEdit && id) {
      getEmployeeById(id)
        .then((emp) => {
          setForm({
            name: emp.name || '',
            code: emp.code || '',
            email: emp.email || '',
            phone: emp.phone || '',
            departmentId: emp.department_id || '',
            position: emp.position || '',
            status: emp.status || 'dang_lam_viec',

            joinDate: emp.joinDate ? emp.joinDate.slice(0, 10) : new Date().toISOString().slice(0, 10),
            education: emp.education || 'Đại học',
            major: emp.major || '',
            dob: emp.dob ? emp.dob.slice(0, 10) : '',
            gender: (emp.gender as 'nam' | 'nu' | 'khac') || 'nam',
            idCard: emp.idCard || '',
            address: emp.address || '',
            cv: emp.cv || null,

            accountId: emp.accountId || null,
            accountEmail: emp.accountEmail || null,
            accountRole: (emp.accountRole as UserRole) || 'employee',

            accountAction: emp.accountId ? 'keep' : 'create',
            linkAccountId: '',
            newAccountEmail: emp.email || '',
            newAccountRole: 'employee',
            newAccountPassword: generateRandomPassword(),
            currentAccountRole: (emp.accountRole as UserRole) || 'employee',
            currentAccountPassword: '',
          });
          if (emp.position && !STANDARD_POSITIONS.includes(emp.position as any)) {
            setIsCustomPosition(true);
          }
        })
        .catch(() => navigate('/employees'))
        .finally(() => setLoading(false));
    } else {
      // Khi thêm mới: Tự động lấy mã nhân viên tăng dần tiếp theo từ database
      if (isManagerRole && currentUser?.departmentId) {
        setForm((prev) => ({ ...prev, departmentId: currentUser.departmentId! }));
      }
      getNextEmployeeCode()
        .then((res) => {
          if (res?.nextCode) {
            setForm((prev) => ({
              ...prev,
              code: res.nextCode,
              departmentId: isManagerRole && currentUser?.departmentId ? currentUser.departmentId : prev.departmentId,
            }));
          }
        })
        .catch(() => {});
    }
  }, [id, isEdit, navigate, isManagerRole, currentUser?.departmentId]);

  const handleChange = (field: keyof FormState) => (
    e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>
  ) => {
    let value = e.target.value;
    if (field === 'phone') {
      value = onlyDigits(value, 11);
    } else if (field === 'idCard') {
      value = onlyDigits(value, 12);
    }
    setForm((prev) => {
      const next = { ...prev, [field]: value };
      if (field === 'email' && prev.accountAction === 'create') {
        next.newAccountEmail = value;
      }
      return next;
    });
  };

  const handleCvFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 10 * 1024 * 1024) {
      alert('Dung lượng tệp CV không được vượt quá 10MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      setForm((prev) => ({
        ...prev,
        cv: {
          name: file.name,
          size: file.size,
          type: file.type,
          data: reader.result as string,
          uploadedAt: new Date().toISOString(),
        },
      }));
    };
    reader.readAsDataURL(file);
  };

  const handleRemoveCv = () => {
    setForm((prev) => ({ ...prev, cv: null }));
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErrorMsg('');

    if (!form.phone.trim()) {
      setErrorMsg('Vui lòng nhập Số điện thoại nhân viên.');
      setSaving(false);
      return;
    }

    const phoneErr = validatePhone(form.phone);
    if (phoneErr) {
      setErrorMsg(phoneErr);
      setSaving(false);
      return;
    }

    if (!form.departmentId) {
      setErrorMsg('Vui lòng chọn Phòng ban cho nhân viên.');
      setSaving(false);
      return;
    }

    if (!form.position.trim()) {
      setErrorMsg('Vui lòng chọn hoặc nhập Chức vụ cho nhân viên.');
      setSaving(false);
      return;
    }

    if (!form.dob) {
      setErrorMsg('Vui lòng nhập Ngày sinh nhân viên.');
      setSaving(false);
      return;
    }

    const dobErr = validateDob(form.dob);
    if (dobErr) {
      setErrorMsg(dobErr);
      setSaving(false);
      return;
    }

    if (!form.idCard.trim()) {
      setErrorMsg('Vui lòng nhập Số CCCD / CMND nhân viên.');
      setSaving(false);
      return;
    }

    const idCardErr = validateIdCard(form.idCard);
    if (idCardErr) {
      setErrorMsg(idCardErr);
      setSaving(false);
      return;
    }

    if (!form.address.trim()) {
      setErrorMsg('Vui lòng nhập Địa chỉ thường trú / Nơi ở hiện tại.');
      setSaving(false);
      return;
    }

    if (form.accountAction === 'create') {
      if (!form.newAccountPassword || !form.newAccountPassword.trim()) {
        setErrorMsg('Vui lòng nhập mật khẩu khởi tạo cho tài khoản mới.');
        setSaving(false);
        return;
      }
    }

    if (form.accountAction === 'link') {
      if (!form.linkAccountId) {
        setErrorMsg('Vui lòng chọn một tài khoản có sẵn trong danh sách để liên kết.');
        setSaving(false);
        return;
      }
    }

    try {
      if (isEdit && id) {
        await updateEmployee(id, form);
        alert(`Cập nhật thông tin nhân viên "${form.name}" thành công!`);
        navigate('/employees');
      } else {
        const res = await createEmployee(form);
        if (form.accountAction === 'create') {
          if (res?.emailDelivery?.success) {
            alert(
              `Thêm nhân viên "${form.name}" (${res?.code || form.code || ''}) thành công!\nHệ thống đã tự động gửi email thông tin tài khoản đến: ${form.newAccountEmail || form.email}`
            );
            navigate('/employees');
          } else {
            // Đã lưu nhân viên & tài khoản nhưng gửi email lỗi -> mở Modal để HR xem lý do & lấy mật khẩu tạm gửi tay nếu cần
            setCreatedEmpData({
              ...form,
              saved: true,
              code: res?.code || form.code,
              department: res?.department || departments.find((d) => String(d.id) === String(form.departmentId))?.name,
              accountEmail: form.newAccountEmail || form.email,
              emailDelivery: res?.emailDelivery || {
                success: false,
                message: 'Chưa gửi được email tự động. Bạn có thể sao chép thông tin đăng nhập bên dưới.',
              },
            });
            setShowEmailModal(true);
            return;
          }
        } else {
          alert(`Thêm nhân viên "${form.name}" (${res?.code || form.code || ''}) thành công!`);
          navigate('/employees');
        }
      }
    } catch (err: any) {
      setErrorMsg(err?.response?.data?.message || 'Có lỗi xảy ra khi lưu thông tin.');
    } finally {
      setSaving(false);
    }
  };

  if (loading) return <p>Đang tải thông tin nhân viên...</p>;

  const hasExistingAccount = Boolean(form.accountId);

  return (
    <>
      <form
        onSubmit={handleSubmit}
        style={{
          maxWidth: 1120,
          width: '100%',
          margin: '0 auto',
          display: 'flex',
          flexDirection: 'column',
          gap: 18,
        }}
      >
        {/* HEADER BANNER */}
        <div
          style={{
            background: '#ffffff',
            border: '1px solid #e2e8f0',
            borderRadius: 14,
            boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
            padding: '18px 24px',
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 12,
          }}
        >
          <div>
            <h1 style={{ fontSize: 22, fontWeight: 700, margin: '0 0 4px 0', color: '#0f172a' }}>
              {isEdit ? 'Chỉnh sửa hồ sơ nhân viên' : 'Thêm nhân viên mới'}
            </h1>
            <p style={{ color: '#64748b', margin: 0, fontSize: 13 }}>
              Điền đầy đủ thông tin vị trí, định danh cá nhân, tệp CV và thiết lập tài khoản đăng nhập
            </p>
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <Button
              type="button"
              variant="secondary"
              onClick={() => {
                setCreatedEmpData(form);
                setShowEmailModal(true);
              }}
            >
              <Eye size={14} style={{ marginRight: 6 }} />
              Xem trước Email cấp TK
            </Button>
          </div>
        </div>

        {errorMsg && (
          <div
            style={{
              background: '#fef2f2',
              border: '1px solid #fecaca',
              color: '#dc2626',
              borderRadius: 10,
              padding: '12px 16px',
              fontSize: 13.5,
              display: 'flex',
              alignItems: 'center',
              gap: 8,
              fontWeight: 500,
            }}
          >
            <AlertCircle size={16} />
            <span>{errorMsg}</span>
          </div>
        )}

        {/* BỐ CỤC 2 CỘT CÂN ĐỐI TRÊN DESKTOP */}
        <div
          className="vhr-emp-form-grid"
          style={{
            display: 'grid',
            gridTemplateColumns: '1.15fr 0.85fr',
            gap: 20,
            alignItems: 'start',
          }}
        >
          {/* CỘT TRÁI: THÔNG TIN VỊ TRÍ + HỌC VẤN & ĐỊNH DANH */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            {/* CARD 1: THÔNG TIN VỊ TRÍ & LIÊN HỆ */}
            <div style={cardSectionStyle}>
              <div style={sectionHeaderStyle}>
                <Briefcase size={16} />
                <span>THÔNG TIN VỊ TRÍ & LIÊN HỆ</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '2fr 1fr', gap: 14 }}>
                <div>
                  <label style={labelStyle}>Họ và tên *</label>
                  <input
                    style={inputStyle}
                    placeholder="Ví dụ: Nguyễn Văn An"
                    value={form.name}
                    onChange={handleChange('name')}
                    required
                  />
                </div>
                <div>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
                    <label style={{ ...labelStyle, marginBottom: 0 }}>Mã nhân viên *</label>
                    {!isEdit && (
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            const res = await getNextEmployeeCode();
                            if (res?.nextCode) {
                              setForm((prev) => ({ ...prev, code: res.nextCode }));
                            }
                          } catch (e) {}
                        }}
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 4,
                          fontSize: 11,
                          color: '#2563eb',
                          background: '#eff6ff',
                          border: '1px solid #bfdbfe',
                          borderRadius: 6,
                          padding: '2px 7px',
                          cursor: 'pointer',
                          fontWeight: 600,
                        }}
                        title="Hệ thống tự động tăng dần mã nhân viên tiếp theo"
                      >
                        <Sparkles size={11} />
                        <span>Tự động</span>
                      </button>
                    )}
                  </div>
                  <input
                    style={{
                      ...inputStyle,
                      background: !isEdit && form.code ? '#f8fafc' : '#ffffff',
                      fontWeight: 600,
                      letterSpacing: '0.5px',
                      color: '#1e40af',
                    }}
                    placeholder="Tự động sinh (NV010)"
                    value={form.code}
                    onChange={handleChange('code')}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={labelStyle}>Email nhân sự *</label>
                  <input
                    style={inputStyle}
                    placeholder="an.nguyen@visionhr.corp"
                    type="email"
                    value={form.email}
                    onChange={handleChange('email')}
                    required
                  />
                </div>
                <div>
                  <label style={labelStyle}>Số điện thoại *</label>
                  <input
                    style={inputStyle}
                    type="tel"
                    inputMode="numeric"
                    maxLength={11}
                    placeholder="0987654321"
                    value={form.phone}
                    onKeyDown={blockNonNumericKeys(false, 11)}
                    onChange={handleChange('phone')}
                    required
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={labelStyle}>Phòng ban *</label>
                  <select
                    style={{
                      ...inputStyle,
                      background: isManagerRole && currentUser?.departmentId ? '#f1f5f9' : '#ffffff',
                    }}
                    value={form.departmentId}
                    onChange={handleChange('departmentId')}
                    disabled={Boolean(isManagerRole && currentUser?.departmentId)}
                    required
                  >
                    <option value="">-- Chọn phòng ban --</option>
                    {departments.map((d) => (
                      <option key={d.id} value={d.id}>
                        {d.name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Chức vụ *</label>
                  <select
                    style={inputStyle}
                    value={isCustomPosition ? '__custom__' : (form.position || '')}
                    onChange={(e) => {
                      const val = e.target.value;
                      if (val === '__custom__') {
                        setIsCustomPosition(true);
                        setForm((prev) => ({ ...prev, position: '' }));
                      } else {
                        setIsCustomPosition(false);
                        setForm((prev) => ({ ...prev, position: val }));
                      }
                    }}
                    required
                  >
                    <option value="">-- Chọn chức vụ --</option>
                    {STANDARD_POSITIONS.map((pos) => (
                      <option key={pos} value={pos}>
                        {pos}
                      </option>
                    ))}
                    <option value="__custom__">Khác (Tự nhập chức danh)...</option>
                  </select>

                  {isCustomPosition && (
                    <input
                      style={{ ...inputStyle, marginTop: 8 }}
                      placeholder="Nhập tên chức vụ cụ thể..."
                      value={form.position}
                      onChange={handleChange('position')}
                      required
                      autoFocus
                    />
                  )}
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={labelStyle}>Ngày vào làm *</label>
                  <input
                    style={inputStyle}
                    type="date"
                    value={form.joinDate}
                    onChange={handleChange('joinDate')}
                    required
                  />
                </div>
                {isEdit && (
                  <div>
                    <label style={labelStyle}>Trạng thái làm việc</label>
                    <select style={inputStyle} value={form.status} onChange={handleChange('status')}>
                      <option value="dang_lam_viec">Đang làm việc</option>
                      <option value="da_nghi_viec">Đã nghỉ việc</option>
                    </select>
                  </div>
                )}
              </div>
            </div>

            {/* CARD 2: HỌC VẤN & ĐỊNH DANH CÁ NHÂN */}
            <div style={cardSectionStyle}>
              <div style={sectionHeaderStyle}>
                <GraduationCap size={16} />
                <span>HỌC VẤN, BẰNG CẤP & ĐỊNH DANH CÁ NHÂN</span>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 14 }}>
                <div>
                  <label style={labelStyle}>Bằng cấp / Trình độ</label>
                  <select style={inputStyle} value={form.education} onChange={handleChange('education')}>
                    <option value="Đại học">Đại học</option>
                    <option value="Thạc sĩ">Thạc sĩ</option>
                    <option value="Tiến sĩ">Tiến sĩ</option>
                    <option value="Cao đẳng">Cao đẳng</option>
                    <option value="Trung cấp">Trung cấp</option>
                    <option value="Chứng chỉ nghề">Chứng chỉ nghề</option>
                    <option value="Khác">Khác</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Chuyên ngành đào tạo</label>
                  <input
                    style={inputStyle}
                    placeholder="Công nghệ thông tin, Quản trị..."
                    value={form.major}
                    onChange={handleChange('major')}
                  />
                </div>
              </div>

              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 14 }}>
                <div>
                  <label style={labelStyle}>Ngày sinh *</label>
                  <input
                    style={inputStyle}
                    type="date"
                    value={form.dob}
                    onChange={handleChange('dob')}
                    required
                  />
                </div>
                <div>
                  <label style={labelStyle}>Giới tính</label>
                  <select style={inputStyle} value={form.gender} onChange={handleChange('gender')}>
                    <option value="nam">Nam</option>
                    <option value="nu">Nữ</option>
                    <option value="khac">Khác</option>
                  </select>
                </div>
                <div>
                  <label style={labelStyle}>Số CCCD / CMND *</label>
                  <input
                    style={inputStyle}
                    type="text"
                    inputMode="numeric"
                    maxLength={12}
                    placeholder="012345678901"
                    value={form.idCard}
                    onKeyDown={blockNonNumericKeys(false, 12)}
                    onChange={handleChange('idCard')}
                    required
                  />
                </div>
              </div>

              <div>
                <label style={labelStyle}>Địa chỉ thường trú / Nơi ở hiện tại *</label>
                <input
                  style={inputStyle}
                  placeholder="Số nhà, đường, phường/xã, quận/huyện, tỉnh/TP..."
                  value={form.address}
                  onChange={handleChange('address')}
                  required
                />
              </div>
            </div>
          </div>

          {/* CỘT PHẢI: HỒ SƠ CV + TÀI KHOẢN ĐĂNG NHẬP + THANH HÀNH ĐỘNG */}
          <div style={{ display: 'flex', flexDirection: 'column', gap: 20 }}>
            <div style={cardSectionStyle}>
              <EmployeeCvSection
                cv={form.cv}
                onFileChange={handleCvFileChange}
                onRemoveCv={handleRemoveCv}
              />
            </div>

            <div style={cardSectionStyle}>
              <EmployeeAccountSection
                form={form}
                setForm={setForm}
                hasExistingAccount={hasExistingAccount}
                unlinkedAccounts={unlinkedAccounts}
                generateRandomPassword={generateRandomPassword}
                labelStyle={labelStyle}
                inputStyle={inputStyle}
              />
            </div>

            {/* THANH LƯU / HỦY */}
            <div
              style={{
                background: '#ffffff',
                border: '1px solid #e2e8f0',
                borderRadius: 14,
                padding: '16px 20px',
                boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
                display: 'flex',
                justifyContent: 'flex-end',
                alignItems: 'center',
                gap: 10,
              }}
            >
              <Button type="button" variant="secondary" onClick={() => navigate('/employees')}>
                Hủy bỏ
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? 'Đang lưu...' : isEdit ? 'Cập nhật nhân viên' : 'Lưu nhân viên'}
              </Button>
            </div>
          </div>
        </div>
      </form>

    <OnboardingEmailModal
      isOpen={showEmailModal}
      onClose={() => {
        setShowEmailModal(false);
        if (!isEdit && createdEmpData?.saved) {
          navigate('/employees');
        }
      }}
      employee={{
        name: createdEmpData?.name || form.name || 'Nhân viên mới',
        code: createdEmpData?.code || form.code || 'NV---',
        email: createdEmpData?.email || form.email || 'employee@visionhr.corp',
        position: createdEmpData?.position || form.position,
        department:
          departments.find((d) => String(d.id) === String(form.departmentId))?.name || undefined,
        joinDate: form.joinDate,
        accountEmail: form.accountAction === 'create' ? form.newAccountEmail : form.email,
        accountRole: form.accountAction === 'create' ? form.newAccountRole : form.accountRole || 'employee',
        emailDelivery: createdEmpData?.emailDelivery,
      }}
      tempPassword={form.newAccountPassword || generateRandomPassword()}
    />
  </>
  );
}

const cardSectionStyle: React.CSSProperties = {
  background: '#ffffff',
  border: '1px solid #e2e8f0',
  borderRadius: 14,
  boxShadow: '0 2px 10px rgba(15, 23, 42, 0.04)',
  padding: 22,
  display: 'flex',
  flexDirection: 'column',
  gap: 14,
};

const sectionHeaderStyle: React.CSSProperties = {
  fontSize: 13.5,
  fontWeight: 700,
  color: '#184a8c',
  borderBottom: '1px solid #e2e8f0',
  paddingBottom: 8,
  display: 'flex',
  alignItems: 'center',
  gap: 7,
  letterSpacing: '0.2px',
};

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 13,
  fontWeight: 600,
  color: '#374151',
  marginBottom: 6,
};

const inputStyle: React.CSSProperties = {
  padding: '9px 12px',
  border: '1px solid #d1d5db',
  borderRadius: 8,
  fontSize: 14,
  outline: 'none',
  width: '100%',
  boxSizing: 'border-box',
};
