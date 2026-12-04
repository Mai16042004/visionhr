import { useEffect, useState } from 'react';
import { getAuditLogs, getEmailLogs } from '../../services/authApi';
import Table, { Column } from '../../components/Table/Table';
import { ShieldCheck, Mail, RefreshCw, CheckCircle2, XCircle, Search, Clock, User } from 'lucide-react';
import { useAuthStore } from '../../store/authStore';

interface AuditItem {
  id?: number;
  user?: string;
  userName?: string;
  userRole?: string;
  action: string;
  module: string;
  timestamp?: string;
  createdAt?: string;
}

interface EmailItem {
  id: number;
  recipient: string;
  subject: string;
  preview?: string;
  type?: string;
  status: 'thanh_cong' | 'that_bai';
  error?: string;
  sentAt?: string;
}

export default function AuditLog() {
  const currentUser = useAuthStore((s) => s.user);
  const [activeTab, setActiveTab] = useState<'system' | 'email'>('system');
  const [auditLogs, setAuditLogs] = useState<AuditItem[]>([]);
  const [emailLogs, setEmailLogs] = useState<EmailItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');

  const loadData = () => {
    setLoading(true);
    if (activeTab === 'system') {
      getAuditLogs()
        .then(setAuditLogs)
        .catch(() => setAuditLogs([]))
        .finally(() => setLoading(false));
    } else {
      getEmailLogs()
        .then(setEmailLogs)
        .catch(() => setEmailLogs([]))
        .finally(() => setLoading(false));
    }
  };

  useEffect(() => {
    loadData();
  }, [activeTab]);

  const filteredAudit = auditLogs.filter(
    (l) =>
      !searchTerm ||
      (l.user && l.user.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (l.action && l.action.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (l.module && l.module.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const filteredEmail = emailLogs.filter(
    (e) =>
      !searchTerm ||
      (e.recipient && e.recipient.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (e.subject && e.subject.toLowerCase().includes(searchTerm.toLowerCase())) ||
      (e.type && e.type.toLowerCase().includes(searchTerm.toLowerCase()))
  );

  const auditColumns: Column<AuditItem>[] = [
    {
      key: 'user',
      label: 'Người thực hiện',
      render: (r) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <span style={{ fontWeight: 600, color: '#1e293b' }}>{r.user || r.userName || 'Hệ thống'}</span>
          {r.userRole && (
            <span
              style={{
                fontSize: 11,
                padding: '2px 6px',
                borderRadius: 4,
                background: r.userRole === 'admin' ? '#eff6ff' : '#f1f5f9',
                color: r.userRole === 'admin' ? '#2563eb' : '#475569',
                fontWeight: 600,
              }}
            >
              {r.userRole}
            </span>
          )}
        </div>
      ),
    },
    {
      key: 'action',
      label: 'Nội dung hành động',
      render: (r) => <span style={{ color: '#334155', fontWeight: 500 }}>{r.action}</span>,
    },
    {
      key: 'module',
      label: 'Phân hệ / Module',
      render: (r) => (
        <span
          style={{
            fontSize: 12,
            padding: '3px 8px',
            borderRadius: 6,
            background: '#e0f2fe',
            color: '#0369a1',
            fontWeight: 600,
          }}
        >
          {r.module}
        </span>
      ),
    },
    {
      key: 'timestamp',
      label: 'Thời gian thao tác',
      render: (r) => {
        const time = r.timestamp || r.createdAt;
        return (
          <span style={{ color: '#64748b', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
            <Clock size={13} />
            {time ? new Date(time).toLocaleString('vi-VN') : '--:--'}
          </span>
        );
      },
    },
  ];

  const emailColumns: Column<EmailItem>[] = [
    {
      key: 'recipient',
      label: 'Người nhận',
      render: (r) => (
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Mail size={14} color="#2563eb" />
          <strong style={{ color: '#1e293b', fontSize: 13 }}>{r.recipient}</strong>
        </div>
      ),
    },
    {
      key: 'subject',
      label: 'Tiêu đề Email',
      render: (r) => (
        <div>
          <span style={{ color: '#0f172a', fontWeight: 600, fontSize: 13, display: 'block' }}>{r.subject}</span>
          {r.preview && (
            <span style={{ color: '#64748b', fontSize: 12, display: 'block', marginTop: 2 }}>{r.preview}</span>
          )}
        </div>
      ),
    },
    {
      key: 'type',
      label: 'Loại Email',
      render: (r) => (
        <span
          style={{
            fontSize: 12,
            padding: '2px 8px',
            borderRadius: 6,
            background: '#f1f5f9',
            color: '#475569',
            fontWeight: 600,
          }}
        >
          {r.type === 'thu_moi_nhan_viec'
            ? 'Thư mời làm việc'
            : r.type === 'doi_mat_khau'
              ? 'Đổi mật khẩu'
              : r.type === 'quen_mat_khau'
                ? 'Cấp mật khẩu'
                : r.type || 'Thông báo'}
        </span>
      ),
    },
    {
      key: 'status',
      label: 'Trạng thái',
      render: (r) => (
        <span
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 4,
            fontSize: 12,
            padding: '3px 8px',
            borderRadius: 6,
            background: r.status === 'thanh_cong' ? '#f0fdf4' : '#fef2f2',
            color: r.status === 'thanh_cong' ? '#166534' : '#991b1b',
            fontWeight: 700,
          }}
        >
          {r.status === 'thanh_cong' ? <CheckCircle2 size={13} /> : <XCircle size={13} />}
          {r.status === 'thanh_cong' ? 'Thành công' : 'Thất bại'}
        </span>
      ),
    },
    {
      key: 'sentAt',
      label: 'Thời gian gửi',
      render: (r) => (
        <span style={{ color: '#64748b', fontSize: 13, display: 'inline-flex', alignItems: 'center', gap: 4 }}>
          <Clock size={13} />
          {r.sentAt ? new Date(r.sentAt).toLocaleString('vi-VN') : '--:--'}
        </span>
      ),
    },
  ];

  return (
    <div style={{ maxWidth: 1280, margin: '0 auto', paddingBottom: 40 }}>
      {/* Header */}
      <div
        style={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'flex-start',
          flexWrap: 'wrap',
          gap: 12,
          marginBottom: 20,
        }}
      >
        <div>
          <div
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
              fontSize: 12,
              fontWeight: 700,
              color: '#2563eb',
              background: '#eff6ff',
              padding: '3px 10px',
              borderRadius: 20,
              marginBottom: 6,
            }}
          >
            <ShieldCheck size={14} />
            <span>Giám sát An ninh & Lưu vết Hệ thống (Audit Trail)</span>
          </div>
          <h1 style={{ fontSize: 22, fontWeight: 700, margin: 0, color: '#0f172a' }}>
            Quản Lý Nhật Ký Hệ Thống (Audit & Email Logs)
          </h1>
          <p style={{ color: '#64748b', margin: '4px 0 0 0', fontSize: 14 }}>
            Theo dõi chi tiết mọi thay đổi dữ liệu, đăng nhập và nhật ký chuyển phát email trong thời gian thực
          </p>
        </div>

        <button
          type="button"
          onClick={loadData}
          disabled={loading}
          style={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 6,
            padding: '8px 14px',
            borderRadius: 8,
            border: '1px solid #cbd5e1',
            background: '#ffffff',
            color: '#1e293b',
            fontSize: 13,
            fontWeight: 600,
            cursor: 'pointer',
          }}
        >
          <RefreshCw size={14} className={loading ? 'spin' : ''} />
          <span>{loading ? 'Đang tải...' : 'Làm mới'}</span>
        </button>
      </div>

      {/* Tabs & Search */}
      <div
        style={{
          background: '#ffffff',
          border: '1px solid #e2e8f0',
          borderRadius: 12,
          padding: '12px 16px',
          marginBottom: 16,
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 12,
        }}
      >
        <div style={{ display: 'flex', gap: 8 }}>
          <button
            type="button"
            onClick={() => {
              setActiveTab('system');
              setSearchTerm('');
            }}
            style={{
              padding: '8px 14px',
              borderRadius: 8,
              border: activeTab === 'system' ? '1px solid #2563eb' : '1px solid #e2e8f0',
              background: activeTab === 'system' ? '#2563eb' : '#ffffff',
              color: activeTab === 'system' ? '#ffffff' : '#475569',
              fontSize: 13,
              fontWeight: 700,
              cursor: 'pointer',
              display: 'inline-flex',
              alignItems: 'center',
              gap: 6,
            }}
          >
            <ShieldCheck size={15} />
            <span>Nhật ký Thao tác ({auditLogs.length})</span>
          </button>

          {(currentUser?.role === 'admin' || currentUser?.role === 'hr') && (
            <button
              type="button"
              onClick={() => {
                setActiveTab('email');
                setSearchTerm('');
              }}
              style={{
                padding: '8px 14px',
                borderRadius: 8,
                border: activeTab === 'email' ? '1px solid #2563eb' : '1px solid #e2e8f0',
                background: activeTab === 'email' ? '#2563eb' : '#ffffff',
                color: activeTab === 'email' ? '#ffffff' : '#475569',
                fontSize: 13,
                fontWeight: 700,
                cursor: 'pointer',
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
              }}
            >
              <Mail size={15} />
              <span>Nhật ký Gửi Email ({emailLogs.length})</span>
            </button>
          )}
        </div>

        <div style={{ position: 'relative', width: 280, maxWidth: '100%' }}>
          <Search size={15} style={{ position: 'absolute', left: 10, top: 10, color: '#94a3b8' }} />
          <input
            type="text"
            placeholder={activeTab === 'system' ? 'Tìm theo người dùng, hành động...' : 'Tìm người nhận, tiêu đề email...'}
            value={searchTerm}
            onChange={(e) => setSearchTerm(e.target.value)}
            style={{
              width: '100%',
              padding: '8px 12px 8px 32px',
              borderRadius: 8,
              border: '1px solid #cbd5e1',
              fontSize: 13,
              outline: 'none',
              boxSizing: 'border-box',
            }}
          />
        </div>
      </div>

      {/* Table content */}
      <div style={{ background: '#ffffff', borderRadius: 12, border: '1px solid #e2e8f0', overflow: 'hidden' }}>
        {loading ? (
          <div style={{ padding: 40, textAlign: 'center', color: '#64748b' }}>Đang tải nhật ký...</div>
        ) : activeTab === 'system' ? (
          <Table columns={auditColumns} data={filteredAudit} />
        ) : (
          <Table columns={emailColumns} data={filteredEmail} />
        )}
      </div>
    </div>
  );
}
