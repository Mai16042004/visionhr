import React, { useEffect, useState } from 'react';
import Modal from '../../components/Modal/Modal';
import Button from '../../components/Button/Button';
import { Contract, ContractType } from '../../services/contractApi';
import { Shift } from '../../types';
import { formatDisplayDate, formatVND } from '../../utils/formatters';
import { blockNonNumericKeys, onlyDigits } from '../../utils/inputGuards';

export interface RenewFormData {
  newContractCode: string;
  newContractType: ContractType;
  newEffectiveDate: string;
  newExpireDate: string;
  newBaseSalary: string;
  newInsuranceSalary: string;
  shiftId: string;
  note: string;
}

interface ContractRenewModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  contract: Contract | null;
  renewForm: RenewFormData;
  setRenewForm: React.Dispatch<React.SetStateAction<RenewFormData>>;
  shifts: Shift[];
  saving: boolean;
}

const labelStyle: React.CSSProperties = {
  display: 'block',
  fontSize: 12.5,
  fontWeight: 600,
  color: '#374151',
  marginBottom: 4,
};

const inputStyle: React.CSSProperties = {
  width: '100%',
  padding: '8px 12px',
  borderRadius: 6,
  border: '1px solid #d1d5db',
  fontSize: 13,
  boxSizing: 'border-box',
  outline: 'none',
};

export default function ContractRenewModal({
  open,
  onClose,
  onSubmit,
  contract,
  renewForm,
  setRenewForm,
  shifts,
  saving,
}: ContractRenewModalProps) {
  const [isInsuranceManual, setIsInsuranceManual] = useState(false);

  useEffect(() => {
    if (open) setIsInsuranceManual(false);
  }, [open]);

  const insNum = Number(renewForm.newInsuranceSalary) || 0;
  const insDeduction = Math.round(insNum * 0.105);

  return (
    <Modal
      open={open}
      title={`Gia Hạn Hợp Đồng: ${contract?.employeeName || ''}`}
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" form="renew-contract-form" disabled={saving}>
            {saving ? 'Đang xử lý...' : 'Xác Nhận Gia Hạn'}
          </Button>
        </>
      }
    >
      <form id="renew-contract-form" onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        <div style={{ padding: 10, background: '#fffbeb', border: '1px solid #fde68a', borderRadius: 8, fontSize: 13, color: '#92400e' }}>
          Hệ thống sẽ tạo một hợp đồng mới tiếp nối hợp đồng cũ (<strong>{contract?.contractCode}</strong>).
        </div>

        <div>
          <label style={labelStyle}>Số Hợp Đồng Mới *</label>
          <input
            style={{ ...inputStyle, fontFamily: 'monospace', fontWeight: 600 }}
            required
            value={renewForm.newContractCode}
            onChange={(e) => setRenewForm((prev) => ({ ...prev, newContractCode: e.target.value }))}
          />
        </div>

        <div>
          <label style={labelStyle}>Loại Hợp Đồng Mới</label>
          <select
            style={inputStyle}
            value={renewForm.newContractType}
            onChange={(e) => setRenewForm((prev) => ({ ...prev, newContractType: e.target.value as ContractType }))}
          >
            <option value="xac_dinh_thoi_han">Xác định thời hạn (1 - 3 năm)</option>
            <option value="khong_xac_dinh_thoi_han">Không xác định thời hạn</option>
          </select>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Ngày Hiệu Lực Mới (Ngày/Tháng/Năm) *</label>
            <input
              type="date"
              style={inputStyle}
              required
              value={renewForm.newEffectiveDate}
              onChange={(e) => setRenewForm((prev) => ({ ...prev, newEffectiveDate: e.target.value }))}
            />
            {renewForm.newEffectiveDate && (
              <div style={{ fontSize: 11.5, color: '#2563eb', fontWeight: 600, marginTop: 4 }}>
                📅 Ngày hiệu lực: {formatDisplayDate(renewForm.newEffectiveDate)}
              </div>
            )}
          </div>

          <div>
            <label style={labelStyle}>
              Ngày Hết Hạn Mới (Ngày/Tháng/Năm) {renewForm.newContractType !== 'khong_xac_dinh_thoi_han' ? '*' : ''}
            </label>
            <input
              type="date"
              style={{ ...inputStyle, background: renewForm.newContractType === 'khong_xac_dinh_thoi_han' ? '#f3f4f6' : '#fff' }}
              disabled={renewForm.newContractType === 'khong_xac_dinh_thoi_han'}
              required={renewForm.newContractType !== 'khong_xac_dinh_thoi_han'}
              value={renewForm.newExpireDate}
              onChange={(e) => setRenewForm((prev) => ({ ...prev, newExpireDate: e.target.value }))}
            />
            {renewForm.newContractType !== 'khong_xac_dinh_thoi_han' && renewForm.newExpireDate && (
              <div style={{ fontSize: 11.5, color: '#2563eb', fontWeight: 600, marginTop: 4 }}>
                📅 Ngày hết hạn: {formatDisplayDate(renewForm.newExpireDate)}
              </div>
            )}
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Mức Lương Mới Sau Gia Hạn (VNĐ) *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              onKeyDown={blockNonNumericKeys(false, 12)}
              style={{ ...inputStyle, fontWeight: 700, color: '#15803d' }}
              required
              value={renewForm.newBaseSalary}
              onChange={(e) => {
                const nextBase = onlyDigits(e.target.value, 12);
                setRenewForm((prev) => ({
                  ...prev,
                  newBaseSalary: nextBase,
                  newInsuranceSalary: !isInsuranceManual ? nextBase : prev.newInsuranceSalary,
                }));
              }}
            />
            <span style={{ fontSize: 11, color: '#15803d', fontWeight: 600 }}>
              {(Number(renewForm.newBaseSalary) || 0) > 0 ? formatVND(Number(renewForm.newBaseSalary)) : 'Nhập mức lương mới'}
            </span>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>Lương Đóng BHXH Mới (VNĐ)</label>
              {isInsuranceManual && (
                <button
                  type="button"
                  onClick={() => {
                    setIsInsuranceManual(false);
                    setRenewForm((prev) => ({ ...prev, newInsuranceSalary: prev.newBaseSalary }));
                  }}
                  style={{
                    background: 'none',
                    border: 'none',
                    padding: 0,
                    fontSize: 11,
                    fontWeight: 600,
                    color: '#2563eb',
                    cursor: 'pointer',
                  }}
                >
                  ↺ Theo lương cơ bản
                </button>
              )}
            </div>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              onKeyDown={blockNonNumericKeys(false, 12)}
              style={inputStyle}
              value={renewForm.newInsuranceSalary}
              onChange={(e) => {
                setIsInsuranceManual(true);
                setRenewForm((prev) => ({ ...prev, newInsuranceSalary: onlyDigits(e.target.value, 12) }));
              }}
            />
            <span style={{ fontSize: 11, color: insNum > 0 ? '#047857' : '#6b7280', fontWeight: insNum > 0 ? 600 : 400 }}>
              {insNum > 0 ? `Trích 10.5% BH: ${formatVND(insDeduction)}/tháng` : 'Không trích BHXH (0 đ)'}
            </span>
          </div>
        </div>

        <div>
          <label style={labelStyle}>Ca Làm Việc Kỳ Hợp Đồng Mới (Tự động phân lịch) *</label>
          <select
            style={{ ...inputStyle, borderColor: '#86efac', background: '#f0fdf4', fontWeight: 600 }}
            value={renewForm.shiftId}
            onChange={(e) => setRenewForm((prev) => ({ ...prev, shiftId: e.target.value }))}
          >
            {shifts.length === 0 ? (
              <option value="">Ca Hành chính mặc định (08:00 - 17:00)</option>
            ) : (
              shifts.map((s) => (
                <option key={s.id} value={String(s.id)}>
                  {s.name} ({s.startTime} - {s.endTime})
                </option>
              ))
            )}
          </select>
          <div style={{ fontSize: 11.5, color: '#15803d', marginTop: 4 }}>
            🗓️ Hệ thống tự động tạo tiếp lịch làm việc T2–T7 đến ngày hết hạn hợp đồng mới.
          </div>
        </div>

        <div>
          <label style={labelStyle}>Ghi Chú</label>
          <textarea
            style={{ ...inputStyle, height: 60 }}
            value={renewForm.note}
            onChange={(e) => setRenewForm((prev) => ({ ...prev, note: e.target.value }))}
          />
        </div>
      </form>
    </Modal>
  );
}
