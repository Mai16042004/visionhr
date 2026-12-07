/**
 * Dịch vụ tính toán bảng lương chi tiết theo quy chế VisionHR & BLLĐ 2019
 */
function calculateEmployeePayroll({
  baseSalary,
  actualWorkDays,
  standardDays = 26,
  weightedOtHours = 0,
  position = '',
  insuranceSalary = null,
  salaryPercentage = 100,
}) {
  const pct = Number.isFinite(Number(salaryPercentage)) ? Number(salaryPercentage) : 100;
  const effectiveBaseSalary = Math.round(Number(baseSalary || 0) * (pct / 100));
  const salaryByDays = Math.round((effectiveBaseSalary / standardDays) * actualWorkDays);
  const hourlyRate = effectiveBaseSalary / (standardDays * 8);
  const otPay = Math.round(weightedOtHours * hourlyRate);
  // Khấu trừ 10.5% (8% BHXH + 1.5% BHYT + 1% BHTN) tính trên mức lương đóng BHXH của hợp đồng
  const bhxhBase =
    insuranceSalary !== null && insuranceSalary !== undefined ? Math.max(0, Number(insuranceSalary)) : effectiveBaseSalary;
  const insuranceDeduction = Math.round(bhxhBase * 0.105);
  const allowance = position === 'Trưởng phòng' ? 1500000 : 800000;
  const netSalary = Math.max(0, salaryByDays + otPay + allowance - insuranceDeduction);

  return { effectiveBaseSalary, salaryByDays, otPay, insuranceDeduction, allowance, netSalary };
}

function calculateNetSalary({ baseSalary, otHours, otRatePerHour }) {
  const otPay = otHours * otRatePerHour;
  const netSalary = baseSalary + otPay;
  return { otPay, netSalary };
}

module.exports = { calculateEmployeePayroll, calculateNetSalary };
