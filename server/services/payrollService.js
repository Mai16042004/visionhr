/**
 * Dịch vụ tính toán bảng lương chi tiết theo quy chế VisionHR & BLLĐ 2019
 */
function calculateEmployeePayroll({
  baseSalary,
  actualWorkDays,
  standardDays = 26,
  weightedOtHours = 0,
  position = '',
}) {
  const salaryByDays = Math.round((baseSalary / standardDays) * actualWorkDays);
  const hourlyRate = baseSalary / (standardDays * 8);
  const otPay = Math.round(weightedOtHours * hourlyRate);
  const insuranceDeduction = Math.round(baseSalary * 0.105);
  const allowance = position === 'Trưởng phòng' ? 1500000 : 800000;
  const netSalary = Math.max(0, salaryByDays + otPay + allowance - insuranceDeduction);

  return { salaryByDays, otPay, insuranceDeduction, allowance, netSalary };
}

function calculateNetSalary({ baseSalary, otHours, otRatePerHour }) {
  const otPay = otHours * otRatePerHour;
  const netSalary = baseSalary + otPay;
  return { otPay, netSalary };
}

module.exports = { calculateEmployeePayroll, calculateNetSalary };
