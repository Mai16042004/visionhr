import React, { useEffect, useState } from 'react';
import Modal from '../../components/Modal/Modal';
import Button from '../../components/Button/Button';
import { Employee, Shift } from '../../types';
import { ContractType, ContractStatus } from '../../services/contractApi';
import { STANDARD_POSITIONS } from '../../constants/jobPositions';
import { blockNonNumericKeys, onlyDigits } from '../../utils/inputGuards';
import { formatVND } from '../../utils/formatters';

export interface ContractFormData {
  contractCode: string;
  employeeId: string;
  contractType: ContractType;
  signDate: string;
  effectiveDate: string;
  expireDate: string;
  baseSalary: string;
  insuranceSalary: string;
  standardWorkDays: string;
  annualLeaveDays: string;
  salaryPercentage: string;
  shiftId: string;
  position: string;
  workLocation: string;
  note: string;
  status: ContractStatus;
}

interface ContractFormModalProps {
  open: boolean;
  onClose: () => void;
  onSubmit: (e: React.FormEvent) => void;
  formData: ContractFormData;
  setFormData: React.Dispatch<React.SetStateAction<ContractFormData>>;
  employees: Employee[];
  shifts: Shift[];
  saving: boolean;
  formError: string;
  onEmployeeSelect: (empId: string) => void;
  onTypeChange: (type: ContractType) => void;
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

export default function ContractFormModal({
  open,
  onClose,
  onSubmit,
  formData,
  setFormData,
  employees,
  shifts,
  saving,
  formError,
  onEmployeeSelect,
  onTypeChange,
}: ContractFormModalProps) {
  const [isInsuranceManual, setIsInsuranceManual] = useState(false);

  useEffect(() => {
    if (open) {
      setIsInsuranceManual(false);
    }
  }, [open]);

  const baseNum = Number(formData.baseSalary) || 0;
  const insNum = Number(formData.insuranceSalary) || 0;
  const insDeduction = Math.round(insNum * 0.105);

  return (
    <Modal
      open={open}
      title="Soạn Thảo Hợp Đồng Lao Động Mới"
      onClose={onClose}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" form="create-contract-form" disabled={saving}>
            {saving ? 'Đang lưu...' : 'Lưu & Kích Hoạt'}
          </Button>
        </>
      }
    >
      <form id="create-contract-form" onSubmit={onSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
        {formError && (
          <div style={{ padding: 10, borderRadius: 8, background: '#fef2f2', border: '1px solid #fecaca', color: '#b91c1c', fontSize: 13 }}>
            {formError}
          </div>
        )}

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Số Hợp Đồng *</label>
            <input
              style={{ ...inputStyle, fontFamily: 'monospace', fontWeight: 600 }}
              required
              value={formData.contractCode}
              onChange={(e) => setFormData((prev) => ({ ...prev, contractCode: e.target.value }))}
            />
          </div>

          <div>
            <label style={labelStyle}>Nhân Viên *</label>
            <select
              style={inputStyle}
              required
              value={formData.employeeId}
              onChange={(e) => onEmployeeSelect(e.target.value)}
            >
              <option value="">-- Chọn nhân viên --</option>
              {employees.map((emp) => (
                <option key={emp.id} value={emp.id}>
                  {emp.code} - {emp.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Loại Hợp Đồng *</label>
            <select
              style={inputStyle}
              value={formData.contractType}
              onChange={(e) => onTypeChange(e.target.value as ContractType)}
            >
              <option value="thu_viec">HĐ Thử việc (02 tháng, 85% lương)</option>
              <option value="xac_dinh_thoi_han">HĐ Xác định thời hạn (01 năm, 100% lương)</option>
              <option value="khong_xac_dinh_thoi_han">HĐ Không xác định thời hạn (100% lương)</option>
              <option value="thoi_vu">HĐ Thực tập / Thời vụ (03 tháng, không BHXH)</option>
            </select>
          </div>

          <div>
            <label style={labelStyle}>Chức Danh Công Việc</label>
            <select
              style={inputStyle}
              value={formData.position}
              onChange={(e) => setFormData((prev) => ({ ...prev, position: e.target.value }))}
            >
              <option value="">-- Chọn chức danh --</option>
              {STANDARD_POSITIONS.map((pos) => (
                <option key={pos} value={pos}>
                  {pos}
                </option>
              ))}
              {formData.position && !STANDARD_POSITIONS.includes(formData.position as any) && (
                <option value={formData.position}>{formData.position}</option>
              )}
            </select>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Ngày Ký *</label>
            <input
              type="date"
              style={inputStyle}
              required
              value={formData.signDate}
              onChange={(e) => setFormData((prev) => ({ ...prev, signDate: e.target.value }))}
            />
          </div>

          <div>
            <label style={labelStyle}>Ngày Hiệu Lực *</label>
            <input
              type="date"
              style={inputStyle}
              required
              value={formData.effectiveDate}
              onChange={(e) => setFormData((prev) => ({ ...prev, effectiveDate: e.target.value }))}
            />
          </div>

          <div>
            <label style={labelStyle}>
              Ngày Hết Hạn {formData.contractType !== 'khong_xac_dinh_thoi_han' ? '*' : ''}
            </label>
            <input
              type="date"
              style={{ ...inputStyle, background: formData.contractType === 'khong_xac_dinh_thoi_han' ? '#f3f4f6' : '#fff' }}
              disabled={formData.contractType === 'khong_xac_dinh_thoi_han'}
              required={formData.contractType !== 'khong_xac_dinh_thoi_han'}
              value={formData.expireDate}
              onChange={(e) => setFormData((prev) => ({ ...prev, expireDate: e.target.value }))}
            />
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 12 }}>
          <div>
            <label style={labelStyle}>Lương Cơ Bản Thỏa Thuận (VNĐ) *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={12}
              onKeyDown={blockNonNumericKeys(false, 12)}
              style={{ ...inputStyle, fontWeight: 700, color: '#1d4ed8' }}
              required
              value={formData.baseSalary}
              onChange={(e) => {
                const nextBase = onlyDigits(e.target.value, 12);
                setFormData((prev) => ({
                  ...prev,
                  baseSalary: nextBase,
                  insuranceSalary: !isInsuranceManual && prev.contractType !== 'thoi_vu' ? nextBase : prev.insuranceSalary,
                }));
              }}
            />
            <span style={{ fontSize: 11, color: '#2563eb', fontWeight: 600 }}>
              {baseNum > 0 ? `Hiển thị: ${formatVND(baseNum)}` : 'Nhập mức lương cơ bản thỏa thuận'}
            </span>
          </div>

          <div>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
              <label style={{ ...labelStyle, marginBottom: 0 }}>Lương Đóng BHXH (VNĐ)</label>
              {isInsuranceManual && formData.contractType !== 'thoi_vu' && (
                <button
                  type="button"
                  onClick={() => {
                    setIsInsuranceManual(false);
                    setFormData((prev) => ({ ...prev, insuranceSalary: prev.baseSalary }));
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
              value={formData.insuranceSalary}
              onChange={(e) => {
                setIsInsuranceManual(true);
                setFormData((prev) => ({ ...prev, insuranceSalary: onlyDigits(e.target.value, 12) }));
              }}
            />
            <span style={{ fontSize: 11, color: insNum > 0 ? '#047857' : '#6b7280', fontWeight: insNum > 0 ? 600 : 400 }}>
              {formData.contractType === 'thoi_vu' || insNum === 0
                ? 'Không tham gia BHXH (khấu trừ 0 đ/tháng)'
                : `Trích 10.5% BH (8% BHXH + 1.5% BHYT + 1% BHTN): ${formatVND(insDeduction)}/tháng`}
            </span>
          </div>
        </div>

        {/* QUY CHUẨN 26 CÔNG & 12 PHÉP NĂM */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 12, background: '#f8fafc', padding: 12, borderRadius: 8, border: '1px solid #e2e8f0' }}>
          <div>
            <label style={labelStyle}>Công Chuẩn (ngày/tháng) *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              onKeyDown={blockNonNumericKeys(false, 2)}
              style={{ ...inputStyle, fontWeight: 700, color: '#1e3a8a', background: '#eff6ff' }}
              required
              value={formData.standardWorkDays}
              onChange={(e) => setFormData((prev) => ({ ...prev, standardWorkDays: onlyDigits(e.target.value, 2) }))}
            />
            <span style={{ fontSize: 11, color: '#6b7280' }}>Mặc định 26 công</span>
          </div>

          <div>
            <label style={labelStyle}>Phép Năm (ngày/năm) *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={2}
              onKeyDown={blockNonNumericKeys(false, 2)}
              style={{ ...inputStyle, fontWeight: 700, color: '#047857', background: '#ecfdf5' }}
              required
              value={formData.annualLeaveDays}
              onChange={(e) => setFormData((prev) => ({ ...prev, annualLeaveDays: onlyDigits(e.target.value, 2) }))}
            />
            <span style={{ fontSize: 11, color: '#6b7280' }}>Mặc định 12 ngày</span>
          </div>

          <div>
            <label style={labelStyle}>% Lương Hưởng *</label>
            <input
              type="text"
              inputMode="numeric"
              maxLength={3}
              onKeyDown={blockNonNumericKeys(false, 3)}
              style={{ ...inputStyle, fontWeight: 700 }}
              required
              value={formData.salaryPercentage}
              onChange={(e) => setFormData((prev) => ({ ...prev, salaryPercentage: onlyDigits(e.target.value, 3) }))}
            />
            <span style={{ fontSize: 11, color: '#6b7280' }}>Điều 26 BLLĐ: ≥ 85% thử việc / 100% chính thức</span>
          </div>
        </div>

        <div>
          <label style={labelStyle}>Ca Làm Việc Áp Dụng (Tự động phân lịch theo thời hạn HĐ) *</label>
          <select
            style={{ ...inputStyle, borderColor: '#93c5fd', background: '#f8fafc', fontWeight: 600 }}
            required={shifts.length > 0}
            value={formData.shiftId}
            onChange={(e) => setFormData((prev) => ({ ...prev, shiftId: e.target.value }))}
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
          <div style={{ fontSize: 11.5, color: '#1d4ed8', marginTop: 4, background: '#eff6ff', padding: '6px 10px', borderRadius: 6, border: '1px solid #bfdbfe' }}>
            🗓️ Sau khi lưu, hệ thống tự động phân công ca này (T2–T7, nghỉ CN) xuyên suốt từ <strong>Ngày hiệu lực</strong> đến <strong>Ngày hết hạn hợp đồng</strong> (với HĐ không thời hạn sẽ tự sinh trước 12 tháng).
          </div>
        </div>

        <div>
          <label style={labelStyle}>Địa Điểm Làm Việc</label>
          <input
            style={inputStyle}
            value={formData.workLocation}
            onChange={(e) => setFormData((prev) => ({ ...prev, workLocation: e.target.value }))}
          />
        </div>

        <div>
          <label style={labelStyle}>Ghi Chú</label>
          <textarea
            style={{ ...inputStyle, height: 60 }}
            value={formData.note}
            onChange={(e) => setFormData((prev) => ({ ...prev, note: e.target.value }))}
            placeholder="Quy định bổ sung..."
          />
        </div>
      </form>
    </Modal>
  );
}
