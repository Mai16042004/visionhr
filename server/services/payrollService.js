/**
 * Dịch vụ tính toán bảng lương chi tiết theo quy chế VisionHR, BLLĐ 2019 & Luật BHXH 2024
 */
function calculateEmployeePayroll({
  baseSalary,
  actualWorkDays,
  standardDays = 26,
  weightedOtHours = 0,
  position = '',
  insuranceSalary = null,
  salaryPercentage = 100,
  insuranceRates = { bhxhRate: 8.0, bhytRate: 1.5, bhtnRate: 1.0 },
  exemptSocialUnemployment = false, // Nghỉ không lương / chế độ BHXH >= 14 ngày làm việc/tháng -> miễn 8% BHXH & 1% BHTN
  exemptBhyt = false, // Hợp đồng thời vụ / thử việc / thai sản miễn toàn bộ
}) {
  const pct = Number.isFinite(Number(salaryPercentage)) ? Number(salaryPercentage) : 100;
  const effectiveBaseSalary = Math.round(Number(baseSalary || 0) * (pct / 100));
  const salaryByDays = Math.round((effectiveBaseSalary / standardDays) * Number(actualWorkDays || 0));
  const hourlyRate = effectiveBaseSalary / (standardDays * 8);
  const otPay = Math.round(Number(weightedOtHours || 0) * hourlyRate);

  // Tách chi tiết 3 khoản bảo hiểm: 8% BHXH + 1.5% BHYT + 1% BHTN
  const bhxhBase =
    insuranceSalary !== null && insuranceSalary !== undefined ? Math.max(0, Number(insuranceSalary)) : effectiveBaseSalary;
  const bhxhRate = Number(insuranceRates?.bhxhRate ?? 8.0) / 100;
  const bhytRate = Number(insuranceRates?.bhytRate ?? 1.5) / 100;
  const bhtnRate = Number(insuranceRates?.bhtnRate ?? 1.0) / 100;

  const bhxhDeduction = exemptSocialUnemployment || exemptBhyt ? 0 : Math.round(bhxhBase * bhxhRate);
  const bhtnDeduction = exemptSocialUnemployment || exemptBhyt ? 0 : Math.round(bhxhBase * bhtnRate);
  const bhytDeduction = exemptBhyt ? 0 : Math.round(bhxhBase * bhytRate);
  const insuranceDeduction = bhxhDeduction + bhytDeduction + bhtnDeduction;

  const allowance = position === 'Trưởng phòng' ? 1500000 : 800000;
  const netSalary = Math.max(0, salaryByDays + otPay + allowance - insuranceDeduction);

  return {
    effectiveBaseSalary,
    salaryByDays,
    otPay,
    bhxhDeduction,
    bhytDeduction,
    bhtnDeduction,
    insuranceDeduction,
    allowance,
    netSalary,
  };
}

function calculateNetSalary({ baseSalary, otHours, otRatePerHour }) {
  const otPay = otHours * otRatePerHour;
  const netSalary = baseSalary + otPay;
  return { otPay, netSalary };
}

module.exports = { calculateEmployeePayroll, calculateNetSalary };
