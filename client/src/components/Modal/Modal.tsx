import React from 'react';

export interface ModalProps {
  open: boolean;
  title: string;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  width?: string | number;
  maxWidth?: string | number;
}

export default function Modal({
  open,
  title,
  onClose,
  children,
  footer,
  width = 680,
  maxWidth = '95vw',
}: ModalProps) {
  if (!open) return null;

  return (
    <div
      className="vhr-modal-backdrop"
      style={{
        position: 'fixed',
        inset: 0,
        backgroundColor: 'rgba(15, 23, 42, 0.55)',
        backdropFilter: 'blur(4px)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        zIndex: 50,
        padding: 20,
      }}
      onClick={onClose}
    >
      <div
        className="vhr-modal-card"
        style={{
          background: '#ffffff',
          borderRadius: 16,
          width: width,
          maxWidth: maxWidth,
          maxHeight: '90vh',
          overflow: 'hidden',
          boxShadow: '0 24px 48px -12px rgba(15, 23, 42, 0.25), 0 12px 20px -8px rgba(15, 23, 42, 0.12)',
          display: 'flex',
          flexDirection: 'column',
          border: '1px solid #dbeafe',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        <div
          className="vhr-modal-header"
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'center',
            padding: '18px 26px',
            background: 'linear-gradient(135deg, #f8fafc 0%, #eff6ff 100%)',
            borderBottom: '1px solid #dbeafe',
          }}
        >
          <h3 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: '#0f172a', letterSpacing: '-0.01em' }}>
            {title}
          </h3>
          <button
            type="button"
            style={{
              border: '1px solid #e2e8f0',
              background: '#ffffff',
              width: 32,
              height: 32,
              borderRadius: 8,
              fontSize: 18,
              cursor: 'pointer',
              color: '#475569',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              lineHeight: 1,
              fontWeight: 600,
            }}
            onClick={onClose}
            title="Đóng"
          >
            ×
          </button>
        </div>
        <div className="vhr-modal-body" style={{ padding: '20px 26px', flex: 1, overflowY: 'auto', minHeight: 0 }}>{children}</div>
        {footer && (
          <div
            className="vhr-modal-footer"
            style={{
              padding: '16px 28px',
              background: '#f8fafc',
              borderTop: '1px solid #e2e8f0',
              display: 'flex',
              justifyContent: 'flex-end',
              gap: 10,
            }}
          >
            {footer}
          </div>
        )}
      </div>
    </div>
  );
}
