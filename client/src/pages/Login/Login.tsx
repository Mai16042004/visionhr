import React, { useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { Mail, Lock, LogIn, Camera, ArrowLeft, KeyRound, CheckCircle2, AlertCircle, Copy, Check, Eye, EyeOff } from 'lucide-react';
import { login as loginApi, forgotPassword as forgotPasswordApi } from '../../services/authApi';
import { useAuthStore } from '../../store/authStore';
import Modal from '../../components/Modal/Modal';

export default function Login() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const login = useAuthStore((s) => s.login);
  const navigate = useNavigate();

  // Quên mật khẩu modal state
  const [forgotModalOpen, setForgotModalOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotLoading, setForgotLoading] = useState(false);
  const [forgotSuccess, setForgotSuccess] = useState('');
  const [forgotError, setForgotError] = useState('');
  const [newTempPassword, setNewTempPassword] = useState('');
  const [copied, setCopied] = useState(false);

  const handleForgotSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!forgotEmail.trim()) {
      setForgotError('Vui lòng nhập địa chỉ email tài khoản của bạn.');
      return;
    }
    setForgotLoading(true);
    setForgotError('');
    setForgotSuccess('');
    try {
      const res = await forgotPasswordApi(forgotEmail.trim());
      setForgotSuccess(res.message || 'Mật khẩu tạm thời đã được gửi đến email của bạn!');
      if (res.tempPassword) {
        setNewTempPassword(res.tempPassword);
      }
    } catch (err: any) {
      setForgotError(err?.response?.data?.message || 'Có lỗi xảy ra khi khôi phục mật khẩu. Vui lòng thử lại!');
    } finally {
      setForgotLoading(false);
    }
  };

  const handleCopyPassword = () => {
    if (newTempPassword) {
      navigator.clipboard.writeText(newTempPassword);
      setCopied(true);
      setTimeout(() => setCopied(false), 2500);
    }
  };

  const handleUseTempPassword = () => {
    setEmail(forgotEmail);
    setPassword(newTempPassword);
    setForgotModalOpen(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const { user, token } = await loginApi({ email, password });
      login(user, token);
      navigate('/dashboard');
    } catch (err: any) {
      setError(err?.response?.data?.message || 'Đăng nhập thất bại. Vui lòng kiểm tra lại thông tin.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div
      style={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        background: 'linear-gradient(135deg, #f0f4f9 0%, #f8fafc 50%, #edf2f8 100%)',
        padding: 20,
      }}
    >
      <div
        style={{
          width: '100%',
          maxWidth: 420,
          background: '#ffffff',
          borderRadius: 16,
          boxShadow: '0 10px 30px -5px rgba(24, 74, 140, 0.12), 0 4px 6px -2px rgba(24, 74, 140, 0.04)',
          border: '1px solid #e2e8f0',
          padding: '36px 32px',
        }}
      >
        {/* Brand header */}
        <div style={{ display: 'flex', alignItems: 'center', gap: 12, marginBottom: 20 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: '#184a8c',
              color: '#ffffff',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              fontWeight: 800,
              fontSize: 20,
              boxShadow: '0 4px 10px rgba(24, 74, 140, 0.3)',
              flexShrink: 0,
            }}
          >
            V
          </div>
          <div>
            <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <h1 style={{ margin: 0, color: '#184a8c', fontSize: 22, fontWeight: 800, letterSpacing: -0.4 }}>
                VisionHR
              </h1>
              <span
                style={{
                  fontSize: 10,
                  fontWeight: 700,
                  padding: '2px 6px',
                  borderRadius: 4,
                  background: '#eff6ff',
                  color: '#184a8c',
                  border: '1px solid #bfdbfe',
                }}
              >
                AI HRM
              </span>
            </div>
            <p style={{ color: '#64748b', margin: '2px 0 0 0', fontSize: 13 }}>
              Đăng nhập vào hệ thống quản trị nhân sự
            </p>
          </div>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <div>
            <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6, color: '#334155' }}>
              Email
            </label>
            <div style={{ position: 'relative' }}>
              <Mail
                size={16}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8',
                  pointerEvents: 'none',
                }}
              />
              <input
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 12px 10px 38px',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  fontSize: 13.5,
                  outline: 'none',
                  background: '#f8fafc',
                  color: '#0f172a',
                  transition: 'all 0.15s ease',
                }}
                onFocus={(e) => {
                  e.target.style.background = '#ffffff';
                  e.target.style.borderColor = '#184a8c';
                  e.target.style.boxShadow = '0 0 0 3px rgba(24, 74, 140, 0.12)';
                }}
                onBlur={(e) => {
                  e.target.style.background = '#f8fafc';
                  e.target.style.borderColor = '#e2e8f0';
                  e.target.style.boxShadow = 'none';
                }}
                type="email"
                placeholder="admin@visionhr.vn"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                required
              />
            </div>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
              <label style={{ fontSize: 13, fontWeight: 600, color: '#334155' }}>
                Mật khẩu
              </label>
              <button
                type="button"
                onClick={() => {
                  setForgotEmail(email || '');
                  setForgotModalOpen(true);
                  setForgotSuccess('');
                  setForgotError('');
                  setNewTempPassword('');
                  setCopied(false);
                }}
                style={{
                  background: 'none',
                  border: 'none',
                  padding: 0,
                  color: '#184a8c',
                  fontSize: 12.5,
                  fontWeight: 600,
                  cursor: 'pointer',
                  textDecoration: 'underline',
                }}
              >
                Quên mật khẩu?
              </button>
            </div>
            <div style={{ position: 'relative' }}>
              <Lock
                size={16}
                style={{
                  position: 'absolute',
                  left: 12,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  color: '#94a3b8',
                  pointerEvents: 'none',
                }}
              />
              <input
                style={{
                  width: '100%',
                  boxSizing: 'border-box',
                  padding: '10px 38px 10px 38px',
                  border: '1px solid #e2e8f0',
                  borderRadius: 8,
                  fontSize: 13.5,
                  outline: 'none',
                  background: '#f8fafc',
                  color: '#0f172a',
                  transition: 'all 0.15s ease',
                }}
                onFocus={(e) => {
                  e.target.style.background = '#ffffff';
                  e.target.style.borderColor = '#184a8c';
                  e.target.style.boxShadow = '0 0 0 3px rgba(24, 74, 140, 0.12)';
                }}
                onBlur={(e) => {
                  e.target.style.background = '#f8fafc';
                  e.target.style.borderColor = '#e2e8f0';
                  e.target.style.boxShadow = 'none';
                }}
                type={showPassword ? 'text' : 'password'}
                placeholder="••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <button
                type="button"
                onClick={() => setShowPassword((prev) => !prev)}
                title={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
                style={{
                  position: 'absolute',
                  right: 10,
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'none',
                  border: 'none',
                  padding: 4,
                  cursor: 'pointer',
                  color: '#64748b',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>
          </div>

          {error && (
            <div
              style={{
                color: '#b91c1c',
                background: '#fef2f2',
                border: '1px solid #fecdd3',
                borderRadius: 8,
                padding: '8px 12px',
                fontSize: 12.5,
                fontWeight: 500,
              }}
            >
              {error}
            </div>
          )}

          <button
            type="submit"
            disabled={loading}
            style={{
              marginTop: 8,
              padding: '11px 16px',
              borderRadius: 8,
              background: '#184a8c',
              color: '#ffffff',
              border: 'none',
              fontSize: 14,
              fontWeight: 600,
              cursor: loading ? 'not-allowed' : 'pointer',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              gap: 8,
              boxShadow: '0 2px 6px rgba(24, 74, 140, 0.3)',
              transition: 'all 0.15s ease',
              opacity: loading ? 0.7 : 1,
            }}
            onMouseEnter={(e) => {
              if (!loading) e.currentTarget.style.background = '#153e77';
            }}
            onMouseLeave={(e) => {
              if (!loading) e.currentTarget.style.background = '#184a8c';
            }}
          >
            <LogIn size={16} />
            <span>{loading ? 'Đang xác thực...' : 'Đăng nhập'}</span>
          </button>

          <div
            style={{
              marginTop: 10,
              paddingTop: 16,
              borderTop: '1px solid #f1f5f9',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
              fontSize: 13,
            }}
          >
            <Link
              to="/"
              style={{
                color: '#184a8c',
                fontWeight: 600,
                textDecoration: 'none',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 5,
              }}
            >
              <ArrowLeft size={14} />
              <span>Về trang chủ</span>
            </Link>
          </div>
        </form>
      </div>

      {/* Modal Khôi phục mật khẩu */}
      <Modal
        open={forgotModalOpen}
        title="Khôi phục mật khẩu tài khoản"
        onClose={() => setForgotModalOpen(false)}
        width={480}
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
          <p style={{ margin: 0, fontSize: 13.5, color: '#475569', lineHeight: 1.5 }}>
            Vui lòng nhập email tài khoản của bạn. Hệ thống sẽ tạo mật khẩu ngẫu nhiên mới và gửi thông tin xác thực bảo mật trực tiếp đến hộp thư của bạn.
          </p>

          {forgotSuccess ? (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
              <div
                style={{
                  background: '#f0fdf4',
                  border: '1px solid #bbf7d0',
                  borderRadius: 10,
                  padding: '16px',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 12,
                }}
              >
                <CheckCircle2 size={24} color="#16a34a" style={{ flexShrink: 0, marginTop: 2 }} />
                <div>
                  <div style={{ fontWeight: 700, color: '#15803d', fontSize: 14 }}>
                    Cấp lại mật khẩu thành công!
                  </div>
                  <div style={{ fontSize: 13, color: '#166534', marginTop: 6, lineHeight: 1.5 }}>
                    {forgotSuccess}
                  </div>
                  <div style={{ fontSize: 12, color: '#15803d', marginTop: 8, fontStyle: 'italic' }}>
                    * Vì lý do bảo mật, mật khẩu chỉ gửi đến hòm thư và không hiển thị trên màn hình.
                  </div>
                </div>
              </div>

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 4 }}>
                <button
                  type="button"
                  onClick={() => {
                    setForgotModalOpen(false);
                    setForgotSuccess('');
                    setForgotEmail('');
                  }}
                  style={{
                    padding: '8px 20px',
                    borderRadius: 6,
                    border: 'none',
                    background: '#184a8c',
                    color: '#ffffff',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: 'pointer',
                  }}
                >
                  Đã hiểu, quay lại Đăng nhập
                </button>
              </div>
            </div>
          ) : (
            <form onSubmit={handleForgotSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
              <div>
                <label style={{ display: 'block', fontSize: 13, fontWeight: 600, marginBottom: 6, color: '#334155' }}>
                  Email đăng ký
                </label>
                <div style={{ position: 'relative' }}>
                  <Mail
                    size={16}
                    style={{
                      position: 'absolute',
                      left: 12,
                      top: '50%',
                      transform: 'translateY(-50%)',
                      color: '#94a3b8',
                      pointerEvents: 'none',
                    }}
                  />
                  <input
                    type="email"
                    placeholder="nhanvien@visionhr.vn"
                    value={forgotEmail}
                    onChange={(e) => setForgotEmail(e.target.value)}
                    required
                    style={{
                      width: '100%',
                      boxSizing: 'border-box',
                      padding: '10px 12px 10px 38px',
                      border: '1px solid #e2e8f0',
                      borderRadius: 8,
                      fontSize: 13.5,
                      outline: 'none',
                    }}
                  />
                </div>
              </div>

              {forgotError && (
                <div
                  style={{
                    color: '#b91c1c',
                    background: '#fef2f2',
                    border: '1px solid #fecdd3',
                    borderRadius: 8,
                    padding: '8px 12px',
                    fontSize: 12.5,
                    fontWeight: 500,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 8,
                  }}
                >
                  <AlertCircle size={15} style={{ flexShrink: 0 }} />
                  <span>{forgotError}</span>
                </div>
              )}

              <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10, marginTop: 6 }}>
                <button
                  type="button"
                  onClick={() => setForgotModalOpen(false)}
                  disabled={forgotLoading}
                  style={{
                    padding: '8px 14px',
                    borderRadius: 6,
                    border: '1px solid #e2e8f0',
                    background: '#ffffff',
                    color: '#475569',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: forgotLoading ? 'not-allowed' : 'pointer',
                  }}
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={forgotLoading}
                  style={{
                    padding: '8px 18px',
                    borderRadius: 6,
                    border: 'none',
                    background: '#184a8c',
                    color: '#ffffff',
                    fontSize: 13,
                    fontWeight: 600,
                    cursor: forgotLoading ? 'not-allowed' : 'pointer',
                    display: 'flex',
                    alignItems: 'center',
                    gap: 6,
                    opacity: forgotLoading ? 0.7 : 1,
                  }}
                >
                  <KeyRound size={15} />
                  <span>{forgotLoading ? 'Đang gửi...' : 'Gửi mật khẩu mới'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </Modal>
    </div>
  );
}
