import React from 'react';
import { Download, FileCheck, ShieldCheck } from 'lucide-react';
import Modal from '../../components/Modal/Modal';
import Button from '../../components/Button/Button';
import { Contract, ContractType } from '../../services/contractApi';
import { formatVND, formatDisplayDate } from '../../utils/formatters';

function escapeHtml(val?: string | number | null): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildContractWordHtml(
  contract: Contract,
  typeLabel: string
): string {
  const shiftDesc = contract.shiftName
    ? `${escapeHtml(contract.shiftName)}${
        contract.shiftStartTime && contract.shiftEndTime
          ? ` (${escapeHtml(String(contract.shiftStartTime).slice(0, 5))} - ${escapeHtml(String(contract.shiftEndTime).slice(0, 5))})`
          : ''
      } — Tự động phân lịch xuyên suốt thời hạn hợp đồng.`
    : 'Ca Hành chính (08:00 - 17:00, nghỉ trưa 12:00 - 13:00).';

  const statusText =
    contract.status === 'da_cham_dut'
      ? 'ĐÃ CHẤM DỨT'
      : contract.status === 'het_han'
        ? 'ĐÃ HẾT HẠN / ĐÃ GIA HẠN'
        : contract.status === 'sap_het_han'
          ? 'SẮP HẾT HẠN'
          : 'ĐANG HIỆU LỰC';

  const expireText = contract.expireDate
    ? `đến hết ngày <strong>${escapeHtml(formatDisplayDate(contract.expireDate))}</strong>`
    : '(Không xác định thời hạn)';

  const noteBlock = contract.note
    ? `<div style="margin-top:12px;padding:10px 12px;border:1px solid #d97706;background:#fffbeb;font-size:12pt;"><strong>Ghi chú / Quyết định nhân sự:</strong> ${escapeHtml(contract.note)}</div>`
    : '';

  return `\ufeff<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="utf-8" />
  <title>Hợp Đồng Lao Động - ${escapeHtml(contract.contractCode)}</title>
  <style>
    @page { size: A4; margin: 2cm 2cm 2cm 2.5cm; }
    body { font-family: 'Times New Roman', Times, serif; font-size: 13pt; line-height: 1.55; color: #111111; margin: 0; }
    .center { text-align: center; }
    .upper { text-transform: uppercase; }
    .bold { font-weight: bold; }
    .italic { font-style: italic; }
    .box { border: 1px solid #cbd5e1; padding: 10px 14px; margin: 10px 0; background: #f8fafc; }
    .clause-title { font-weight: bold; margin-top: 14px; margin-bottom: 4px; text-transform: uppercase; }
    p { margin: 4px 0; }
    table.info { width: 100%; border-collapse: collapse; margin-top: 4px; }
    table.info td { padding: 3px 6px 3px 0; vertical-align: top; font-size: 12.5pt; }
    table.sign { width: 100%; border-collapse: collapse; margin-top: 28px; }
    table.sign td { width: 50%; text-align: center; vertical-align: top; }
  </style>
</head>
<body>
  <div class="center">
    <div class="upper bold" style="font-size:13pt;">CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM</div>
    <div class="bold italic" style="font-size:12.5pt;text-decoration:underline;margin-top:2px;">Độc lập - Tự do - Hạnh phúc</div>
    <div style="margin:14px 0 4px 0;font-size:17pt;" class="upper bold">HỢP ĐỒNG LAO ĐỘNG</div>
    <div style="font-size:12pt;">Số HĐ: <strong>${escapeHtml(contract.contractCode)}</strong> &nbsp;|&nbsp; Loại HĐ: <strong>${escapeHtml(typeLabel)}</strong> &nbsp;|&nbsp; Trạng thái: <strong>${statusText}</strong></div>
  </div>
  <hr style="border:none;border-top:1.5px solid #111111;margin:14px 0;" />

  <div class="box">
    <div class="bold upper">BÊN A (NGƯỜI SỬ DỤNG LAO ĐỘNG): CÔNG TY CỔ PHẦN CÔNG NGHỆ VISIONHR</div>
    <p>• Đại diện ký kết: <strong>Bà Trần Thị Bình</strong> — Chức vụ: <strong>Trưởng phòng Nhân sự (HR)</strong></p>
    <p>• Địa chỉ: Trụ sở chính Công nghệ VisionHR — Hệ thống Quản trị Nhân sự &amp; Chấm công AI</p>
  </div>

  <div class="box">
    <div class="bold upper">BÊN B (NGƯỜI LAO ĐỘNG): Ông/Bà ${escapeHtml(contract.employeeName)}</div>
    <table class="info">
      <tr>
        <td style="width:50%;">• Mã số nhân viên: <strong>${escapeHtml(contract.employeeCode)}</strong></td>
        <td style="width:50%;">• Chức vụ / Vị trí: <strong>${escapeHtml(contract.position || 'Nhân viên')}</strong></td>
      </tr>
      <tr>
        <td>• Phòng ban: <strong>${escapeHtml(contract.departmentName || 'Công ty')}</strong></td>
        <td>• Email: <strong>${escapeHtml(contract.employeeEmail)}</strong></td>
      </tr>
      <tr>
        <td>• Số CCCD/CMND: <strong>${escapeHtml(contract.employeeIdCard || '07919800xxxx')}</strong></td>
        <td>• Địa điểm làm việc: <strong>${escapeHtml(contract.workLocation || 'Trụ sở chính VisionHR')}</strong></td>
      </tr>
    </table>
  </div>

  <div class="clause-title">ĐIỀU 1: LOẠI HỢP ĐỒNG VÀ THỜI HẠN LÀM VIỆC</div>
  <p>- Loại hợp đồng: <strong>${escapeHtml(typeLabel)}</strong>.</p>
  <p>- Thời hạn hiệu lực: Từ ngày <strong>${escapeHtml(formatDisplayDate(contract.effectiveDate))}</strong> ${expireText}.</p>
  <p>- Ngày ký văn bản: <strong>${escapeHtml(formatDisplayDate(contract.signDate))}</strong>.</p>

  <div class="clause-title">ĐIỀU 2: CHẾ ĐỘ LÀM VIỆC VÀ CHẤM CÔNG NHẬN DIỆN KHUÔN MẶT</div>
  <p>- Số ngày công tiêu chuẩn: <strong>${escapeHtml(contract.standardWorkDays)} ngày công / tháng</strong> (từ Thứ 2 đến Thứ 7 hàng tuần, nghỉ Chủ Nhật).</p>
  <p>- Ca làm việc áp dụng: ${shiftDesc}</p>
  <p>- Hình thức điểm danh: Bắt buộc quét nhận diện khuôn mặt người thật (Anti-Spoofing AI Kiosk) khi vào ca và ra ca.</p>

  <div class="clause-title">ĐIỀU 3: CHẾ ĐỘ TIỀN LƯƠNG, BẢO HIỂM VÀ PHÚC LỢI NGHỈ PHÉP</div>
  <p>- Mức lương cơ bản thỏa thuận: <strong>${escapeHtml(formatVND(contract.baseSalary))}</strong>/tháng (Hưởng <strong>${escapeHtml(contract.salaryPercentage)}%</strong> mức lương).</p>
  <p>- Mức lương làm căn cứ đóng BHXH / BHYT / BHTN: <strong>${escapeHtml(formatVND(contract.insuranceSalary))}</strong>/tháng (trích đóng NLĐ theo quy định Luật BHXH 2024: 8% BHXH, 1.5% BHYT, 1% BHTN).</p>
  <p>- Số ngày nghỉ phép năm hưởng nguyên lương: <strong>${escapeHtml(contract.annualLeaveDays)} ngày phép / năm</strong> (cộng thêm thâm niên theo Điều 114 BLLĐ 2019).</p>

  <div class="clause-title">ĐIỀU 4: ĐIỀU KHOẢN THI HÀNH</div>
  <p>- Hai bên cam kết thực hiện đầy đủ các quyền và nghĩa vụ theo Hợp đồng này, Nội quy lao động của Công ty Cổ phần Công nghệ VisionHR và Bộ luật Lao động 2019.</p>
  <p>- Hợp đồng có hiệu lực kể từ ngày ký và được lưu trữ điện tử trên hệ thống quản trị nhân sự VisionHR.</p>

  ${noteBlock}

  <table class="sign">
    <tr>
      <td>
        <div class="bold upper">NGƯỜI LAO ĐỘNG</div>
        <div class="italic" style="font-size:11.5pt;">(Ký và ghi rõ họ tên)</div>
        <div style="height:68px;"></div>
        <div class="bold">${escapeHtml(contract.employeeName)}</div>
      </td>
      <td>
        <div class="bold upper">ĐẠI DIỆN CÔNG TY VISIONHR</div>
        <div class="italic" style="font-size:11.5pt;">(Ký tên và đóng dấu xác nhận)</div>
        <div style="height:68px;padding-top:16px;color:#dc2626;font-weight:bold;font-size:10.5pt;">[CÔNG TY VISIONHR — ĐÃ KÝ ĐÓNG DẤU]</div>
        <div class="bold">Trần Thị Bình</div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

interface ContractDetailModalProps {
  open: boolean;
  onClose: () => void;
  contract: Contract | null;
  historyContracts?: Contract[];
  onSelectContract?: (c: Contract) => void;
  typeMap: Record<ContractType, { label: string; bg: string; color: string; border: string }>;
}

export default function ContractDetailModal({
  open,
  onClose,
  contract,
  historyContracts = [],
  onSelectContract,
  typeMap,
}: ContractDetailModalProps) {
  const handleDownloadContract = () => {
    if (!contract) return;
    const typeLabel = typeMap[contract.contractType]?.label || contract.contractType;
    const html = buildContractWordHtml(contract, typeLabel);
    const blob = new Blob([html], { type: 'application/msword;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const safeCode = String(contract.contractCode || 'HDLD').replace(/[^a-zA-Z0-9_-]/g, '_');
    const safeEmp = String(contract.employeeCode || 'NV').replace(/[^a-zA-Z0-9_-]/g, '_');
    const link = document.createElement('a');
    link.href = url;
    link.download = `HopDong_${safeCode}_${safeEmp}.doc`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  return (
    <Modal
      open={open}
      title="Văn Bản Hợp Đồng Lao Động"
      width={820}
      onClose={onClose}
      footer={
        <div style={{ display: 'flex', justifyContent: 'space-between', width: '100%', alignItems: 'center' }}>
          <div style={{ fontSize: 12, color: '#64748b' }}>
            Trạng thái: <strong style={{ color: contract?.status === 'da_cham_dut' ? '#dc2626' : contract?.status === 'het_han' ? '#64748b' : '#15803d' }}>
              {contract?.status === 'da_cham_dut' ? 'ĐÃ CHẤM DỨT' : contract?.status === 'het_han' ? 'ĐÃ HẾT HẠN / ĐÃ GIA HẠN' : contract?.status === 'sap_het_han' ? 'SẮP HẾT HẠN' : 'ĐANG HIỆU LỰC'}
            </strong>
          </div>
          <div style={{ display: 'flex', gap: 10 }}>
            <Button variant="secondary" onClick={handleDownloadContract} disabled={!contract}>
              <Download size={15} style={{ marginRight: 6 }} />
              Tải Hợp Đồng (.doc)
            </Button>
            <Button onClick={onClose}>Đóng</Button>
          </div>
        </div>
      }
    >
      {historyContracts.length > 1 && contract && (
        <div
          style={{
            marginBottom: 14,
            padding: '10px 14px',
            background: '#f8fafc',
            border: '1px solid #e2e8f0',
            borderRadius: 10,
          }}
        >
          <div style={{ fontSize: 12, fontWeight: 700, color: '#334155', marginBottom: 8 }}>
            Lịch sử hợp đồng của {contract.employeeName} ({historyContracts.length} hợp đồng — bấm để chuyển xem):
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {historyContracts.map((item, i) => {
              const isSelected = Number(item.id) === Number(contract.id);
              const isCurrent = i === 0;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onSelectContract && onSelectContract(item)}
                  style={{
                    padding: '6px 11px',
                    borderRadius: 8,
                    border: isSelected ? '1.5px solid #2563eb' : '1px solid #cbd5e1',
                    background: isSelected ? '#eff6ff' : '#ffffff',
                    color: isSelected ? '#1d4ed8' : '#334155',
                    fontSize: 12,
                    fontWeight: isSelected ? 700 : 600,
                    cursor: 'pointer',
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                  }}
                >
                  <span style={{ fontFamily: 'monospace' }}>{item.contractCode}</span>
                  <span
                    style={{
                      fontSize: 10.5,
                      padding: '1px 6px',
                      borderRadius: 999,
                      background: isCurrent ? '#dcfce7' : '#f1f5f9',
                      color: isCurrent ? '#166534' : '#64748b',
                    }}
                  >
                    {isCurrent ? 'Hiện tại' : 'HĐ cũ'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {contract && (
        <div
          id="printable-contract"
          style={{
            padding: '32px 36px',
            background: '#ffffff',
            border: '1.5px solid #cbd5e1',
            borderRadius: 12,
            fontSize: 13.5,
            lineHeight: 1.7,
            color: '#1e293b',
            boxShadow: '0 4px 20px rgba(0, 0, 0, 0.06)',
            position: 'relative',
          }}
        >
          {/* Header Quốc hiệu */}
          <div style={{ textAlign: 'center', marginBottom: 24, borderBottom: '2px solid #0f172a', paddingBottom: 16 }}>
            <h4 style={{ margin: 0, fontSize: 13, textTransform: 'uppercase', fontWeight: 800, letterSpacing: '0.5px' }}>
              CỘNG HÒA XÃ HỘI CHỦ NGHĨA VIỆT NAM
            </h4>
            <p style={{ margin: '4px 0 16px 0', fontSize: 12.5, fontStyle: 'italic', textDecoration: 'underline', fontWeight: 600 }}>
              Độc lập - Tự do - Hạnh phúc
            </p>
            <h2 style={{ margin: 0, fontSize: 20, textTransform: 'uppercase', fontWeight: 900, color: '#1e3a8a', letterSpacing: '0.5px' }}>
              HỢP ĐỒNG LAO ĐỘNG
            </h2>
            <div style={{ display: 'flex', justifyContent: 'center', alignItems: 'center', gap: 12, marginTop: 6 }}>
              <span style={{ fontSize: 12.5, fontFamily: 'monospace', color: '#475569', fontWeight: 700 }}>
                Số HĐ: <strong style={{ color: '#2563eb' }}>{contract.contractCode}</strong>
              </span>
              <span style={{ color: '#cbd5e1' }}>•</span>
              <span
                style={{
                  fontSize: 12,
                  fontWeight: 700,
                  padding: '2px 10px',
                  borderRadius: 999,
                  background: typeMap[contract.contractType]?.bg || '#eff6ff',
                  color: typeMap[contract.contractType]?.color || '#1d4ed8',
                  border: `1px solid ${typeMap[contract.contractType]?.border || '#bfdbfe'}`,
                }}
              >
                {typeMap[contract.contractType]?.label || contract.contractType}
              </span>
            </div>
          </div>

          <div style={{ display: 'flex', flexDirection: 'column', gap: 14 }}>
            {/* Bên A */}
            <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <ShieldCheck size={16} color="#2563eb" />
                BÊN A (NGƯỜI SỬ DỤNG LAO ĐỘNG): CÔNG TY CỔ PHẦN CÔNG NGHỆ VISIONHR
              </div>
              <div style={{ color: '#475569', fontSize: 13 }}>
                • Đại diện ký kết: <strong>Bà Trần Thị Bình</strong> — Chức vụ: <strong>Trưởng phòng Nhân sự (HR)</strong><br />
                • Địa chỉ: Trụ sở chính Công nghệ VisionHR — Hệ thống Quản trị Nhân sự & Chấm công AI
              </div>
            </div>

            {/* Bên B */}
            <div style={{ background: '#f8fafc', padding: '14px 16px', borderRadius: 8, border: '1px solid #e2e8f0' }}>
              <div style={{ fontWeight: 800, color: '#0f172a', marginBottom: 4, display: 'flex', alignItems: 'center', gap: 6 }}>
                <FileCheck size={16} color="#16a34a" />
                BÊN B (NGƯỜI LAO ĐỘNG): Ông/Bà {contract.employeeName}
              </div>
              <div style={{ color: '#475569', fontSize: 13, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
                <div>• Mã số nhân viên: <strong style={{ color: '#2563eb' }}>{contract.employeeCode}</strong></div>
                <div>• Chức vụ / Vị trí: <strong style={{ color: '#0f172a' }}>{contract.position || 'Nhân viên'}</strong></div>
                <div>• Phòng ban: <strong>{contract.departmentName || 'Công ty'}</strong></div>
                <div>• Email: <strong>{contract.employeeEmail}</strong></div>
                <div>• Số CCCD/CMND: <strong>{contract.employeeIdCard || '07919800xxxx'}</strong></div>
                <div>• Địa điểm làm việc: <strong>{contract.workLocation || 'Trụ sở chính VisionHR'}</strong></div>
              </div>
            </div>

            {/* Điều khoản */}
            <div style={{ padding: '4px 6px' }}>
              <strong style={{ color: '#0f172a' }}>ĐIỀU 1: LOẠI HỢP ĐỒNG & THỜI HẠN LÀM VIỆC</strong>
              <div style={{ marginTop: 4, color: '#334155' }}>
                - Loại hợp đồng: <strong>{typeMap[contract.contractType]?.label || contract.contractType}</strong>.<br />
                - Thời hạn hiệu lực: Từ ngày <strong>{formatDisplayDate(contract.effectiveDate)}</strong> {contract.expireDate ? <>đến hết ngày <strong>{formatDisplayDate(contract.expireDate)}</strong></> : '(Không xác định thời hạn)'}.<br />
                - Ngày ký văn bản: <strong>{formatDisplayDate(contract.signDate)}</strong>.
              </div>
            </div>

            <div style={{ padding: '4px 6px' }}>
              <strong style={{ color: '#0f172a' }}>ĐIỀU 2: CHẾ ĐỘ LÀM VIỆC & CHẤM CÔNG NHẬN DIỆN KHUÔN MẶT</strong>
              <div style={{ marginTop: 4, color: '#334155' }}>
                - <strong>Số ngày công tiêu chuẩn:</strong> <span style={{ color: '#2563eb', fontWeight: 800 }}>{contract.standardWorkDays} ngày công / tháng</span> (từ Thứ 2 đến Thứ 7 hàng tuần, nghỉ Chủ Nhật).<br />
                - <strong>Ca làm việc áp dụng:</strong>{' '}
                {contract.shiftName
                  ? <><strong>{contract.shiftName}</strong>{contract.shiftStartTime && contract.shiftEndTime ? ` (${String(contract.shiftStartTime).slice(0, 5)} - ${String(contract.shiftEndTime).slice(0, 5)})` : ''} — Tự động phân lịch xuyên suốt thời hạn hợp đồng.</>
                  : 'Ca Hành chính (08:00 - 17:00, nghỉ trưa 12:00 - 13:00).'}<br />
                - <strong>Hình thức điểm danh:</strong> Bắt buộc quét nhận diện khuôn mặt người thật (Anti-Spoofing AI Kiosk) khi vào ca và ra ca.
              </div>
            </div>

            <div style={{ padding: '4px 6px' }}>
              <strong style={{ color: '#0f172a' }}>ĐIỀU 3: CHẾ ĐỘ TIỀN LƯƠNG & PHÚC LỢI NGHỈ PHÉP</strong>
              <div style={{ marginTop: 4, color: '#334155' }}>
                - Mức lương cơ bản thỏa thuận: <strong style={{ color: '#16a34a', fontSize: 14 }}>{formatVND(contract.baseSalary)}</strong>/tháng (Hưởng {contract.salaryPercentage}% mức lương).<br />
                - Mức lương đóng BHXH / BHYT: <strong>{formatVND(contract.insuranceSalary)}</strong>/tháng.<br />
                - <strong>Số ngày nghỉ phép năm hưởng lương:</strong> <span style={{ color: '#2563eb', fontWeight: 800 }}>{contract.annualLeaveDays} ngày phép / năm</span>.
              </div>
            </div>

            {contract.note && (
              <div style={{ background: '#fffbeb', padding: '10px 14px', borderRadius: 6, border: '1px solid #fde68a', fontSize: 12.5, color: '#92400e' }}>
                <strong>Ghi chú / Quyết định nhân sự:</strong> {contract.note}
              </div>
            )}

            {/* Chữ ký 2 bên */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', textAlign: 'center', marginTop: 20, paddingTop: 16, borderTop: '1.5px dashed #cbd5e1' }}>
              <div>
                <strong style={{ color: '#0f172a' }}>NGƯỜI LAO ĐỘNG</strong><br />
                <span style={{ fontSize: 11.5, fontStyle: 'italic', color: '#64748b' }}>(Ký và ghi rõ họ tên)</span>
                <div style={{ height: 75, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', fontWeight: 700, fontSize: 14, color: '#1e293b' }}>
                  {contract.employeeName}
                </div>
              </div>
              <div style={{ position: 'relative' }}>
                <strong style={{ color: '#0f172a' }}>ĐẠI DIỆN VISIONHR</strong><br />
                <span style={{ fontSize: 11.5, fontStyle: 'italic', color: '#64748b' }}>(Ký tên và đóng dấu xác nhận)</span>

                {/* Dấu đỏ mô phỏng công ty */}
                <div
                  style={{
                    position: 'absolute',
                    top: 24,
                    left: '50%',
                    transform: 'translateX(-50%) rotate(-6deg)',
                    border: '2px solid #dc2626',
                    borderRadius: 8,
                    padding: '6px 12px',
                    color: '#dc2626',
                    fontWeight: 900,
                    fontSize: 11,
                    textTransform: 'uppercase',
                    letterSpacing: '0.5px',
                    opacity: 0.85,
                    pointerEvents: 'none',
                  }}
                >
                  ✓ CÔNG TY VISIONHR<br />ĐÃ KÝ ĐÓNG DẤU
                </div>

                <div style={{ height: 75, display: 'flex', alignItems: 'flex-end', justifyContent: 'center', fontWeight: 800, fontSize: 14, color: '#1e3a8a' }}>
                  Trần Thị Bình
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
