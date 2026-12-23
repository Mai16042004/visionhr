const Contract = require('../models/Contract');
const Employee = require('../models/Employee');
const User = require('../models/User');
const Schedule = require('../models/Schedule');
const { logAudit } = require('../utils/auditLogger');
const { notifyEmployee, notifyManagersAndHR } = require('../services/notificationService');
const pool = require('../config/db');
const { getVNDateStr, formatVNDateDisplay } = require('../utils/vnTime');

async function resolveUserEmployeeId(user) {
  if (!user) return null;
  if (user.employeeId) return Number(user.employeeId);
  if (user.id) {
    const emp = await Employee.findByAccountId(user.id);
    if (emp?.id) return Number(emp.id);
  }
  return null;
}

function validateContractFields({
  contractType,
  effectiveDate,
  expireDate,
  baseSalary,
  insuranceSalary,
  standardWorkDays,
  annualLeaveDays,
  salaryPercentage,
}) {
  if (baseSalary !== undefined && (!Number.isFinite(Number(baseSalary)) || Number(baseSalary) <= 0)) {
    return 'Lương cơ bản thỏa thuận phải lớn hơn 0 VNĐ.';
  }
  if (insuranceSalary !== undefined && insuranceSalary !== '' && (!Number.isFinite(Number(insuranceSalary)) || Number(insuranceSalary) < 0)) {
    return 'Lương đóng BHXH không được là số âm.';
  }
  if (standardWorkDays !== undefined && standardWorkDays !== '') {
    const swd = Number(standardWorkDays);
    if (!Number.isFinite(swd) || swd < 1 || swd > 31) {
      return 'Số ngày công chuẩn phải nằm trong khoảng từ 1 đến 31 ngày/tháng.';
    }
  }
  if (annualLeaveDays !== undefined && annualLeaveDays !== '') {
    const ald = Number(annualLeaveDays);
    if (!Number.isFinite(ald) || ald < 0 || ald > 30) {
      return 'Quỹ phép năm phải nằm trong khoảng từ 0 đến 30 ngày/năm.';
    }
  }
  if (salaryPercentage !== undefined && salaryPercentage !== '') {
    const pct = Number(salaryPercentage);
    if (!Number.isFinite(pct) || pct < 1 || pct > 100) {
      return 'Tỷ lệ phần trăm hưởng lương phải nằm trong khoảng từ 1% đến 100%.';
    }
  }
  if (contractType !== 'khong_xac_dinh_thoi_han' && effectiveDate && expireDate) {
    if (String(expireDate).slice(0, 10) <= String(effectiveDate).slice(0, 10)) {
      return 'Ngày hết hạn hợp đồng phải lớn hơn ngày hiệu lực.';
    }
  }
  return null;
}

// Lấy danh sách hợp đồng
async function getContracts(req, res) {
  try {
    const { departmentId, status, type, search } = req.query;
    const filter = { departmentId, status, type, search };

    // Phân quyền dữ liệu
    if (req.user.role === 'employee') {
      // Nhân viên thông thường chỉ xem hợp đồng của chính mình
      const myEmpId = await resolveUserEmployeeId(req.user);
      if (!myEmpId) {
        return res.json([]);
      }
      filter.employeeId = myEmpId;
      delete filter.departmentId;
    } else if (req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      const isHRDept = (mgrDept?.departmentName || req.user.departmentName || '').toLowerCase().includes('nhân sự');
      // Trưởng phòng các phòng ban khác (IT, Sales, MKT) chỉ xem nhân sự bộ phận mình.
      // Riêng Trưởng phòng Hành chính - Nhân sự (HR) có thẩm quyền xem và quản lý hợp đồng toàn công ty.
      if (!isHRDept) {
        if (!mgrDept?.departmentId) return res.json([]);
        filter.departmentId = mgrDept.departmentId;
      }
    }

    const contracts = await Contract.findAll(filter);
    res.json(contracts);
  } catch (err) {
    console.error('[ContractController] getContracts error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi lấy danh sách hợp đồng.', error: err.message });
  }
}

// Lấy thống kê hợp đồng (Thẻ KPI đầu trang)
async function getContractStats(req, res) {
  try {
    let filter = {};
    if (req.user.role === 'employee') {
      const myEmpId = await resolveUserEmployeeId(req.user);
      if (!myEmpId) {
        return res.json({ total: 0, active: 0, expiringSoon: 0, expired: 0, terminated: 0 });
      }
      filter = { employeeId: myEmpId };
    } else if (req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      const isHRDept = (mgrDept?.departmentName || req.user.departmentName || '').toLowerCase().includes('nhân sự');
      if (!isHRDept) {
        if (!mgrDept?.departmentId) {
          return res.json({ total: 0, active: 0, expiringSoon: 0, expired: 0, terminated: 0 });
        }
        filter = { departmentId: mgrDept.departmentId };
      }
    }

    const stats = await Contract.getStats(filter);
    res.json(stats);
  } catch (err) {
    console.error('[ContractController] getContractStats error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi lấy thống kê hợp đồng.', error: err.message });
  }
}

// Lấy chi tiết 1 hợp đồng
async function getContractById(req, res) {
  try {
    const contract = await Contract.findById(req.params.id);
    if (!contract) {
      return res.status(404).json({ message: 'Không tìm thấy hợp đồng yêu cầu.' });
    }

    // Bảo mật: Nếu là nhân viên, chỉ xem hợp đồng của mình
    if (req.user.role === 'employee') {
      const myEmpId = await resolveUserEmployeeId(req.user);
      if (!myEmpId || Number(myEmpId) !== Number(contract.employeeId)) {
        return res.status(403).json({ message: 'Bạn không có quyền xem hợp đồng của nhân viên khác.' });
      }
    } else if (req.user.role === 'manager') {
      const mgrDept = await User.resolveManagerDepartment(req.user);
      const isHRDept = (mgrDept?.departmentName || req.user.departmentName || '').toLowerCase().includes('nhân sự');
      if (!isHRDept && mgrDept?.departmentId && Number(mgrDept.departmentId) !== Number(contract.departmentId)) {
        return res.status(403).json({ message: 'Bạn chỉ có quyền xem hợp đồng thuộc phòng ban mình quản lý.' });
      }
    }

    res.json(contract);
  } catch (err) {
    console.error('[ContractController] getContractById error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi xem chi tiết hợp đồng.', error: err.message });
  }
}

// Lấy mã hợp đồng gợi ý tự động
async function getNextContractCode(req, res) {
  try {
    const type = req.query.type || 'HDLD';
    const nextCode = await Contract.generateNextCode(type);
    res.json({ nextCode });
  } catch (err) {
    res.status(500).json({ message: 'Không thể sinh mã hợp đồng.', error: err.message });
  }
}

// Tạo mới hợp đồng
async function createContract(req, res) {
  try {
    const {
      contractCode,
      employeeId,
      contractType,
      signDate,
      effectiveDate,
      expireDate,
      baseSalary,
      insuranceSalary,
      standardWorkDays,
      annualLeaveDays,
      salaryPercentage,
      shiftId,
      position,
      workLocation,
      note,
      status,
    } = req.body;

    if (!contractCode || !employeeId || !signDate || !effectiveDate) {
      return res.status(400).json({ message: 'Vui lòng điền đầy đủ: Mã HĐ, Nhân viên, Ngày ký và Ngày hiệu lực.' });
    }

    const contractErr = validateContractFields({
      contractType: contractType || 'xac_dinh_thoi_han',
      effectiveDate,
      expireDate,
      baseSalary,
      insuranceSalary,
      standardWorkDays,
      annualLeaveDays,
      salaryPercentage,
    });
    if (contractErr) {
      return res.status(400).json({ message: contractErr });
    }

    // Kiểm tra trùng mã hợp đồng
    const existing = await Contract.findByCode(contractCode.trim());
    if (existing) {
      return res.status(400).json({ message: `Mã hợp đồng "${contractCode}" đã tồn tại trên hệ thống.` });
    }

    // Kiểm tra nhân viên tồn tại
    const emp = await Employee.findById(employeeId);
    if (!emp) {
      return res.status(404).json({ message: 'Không tìm thấy nhân viên được chỉ định.' });
    }

    const resolvedShift = await Schedule.resolveDefaultShift(shiftId);
    const contractStatus = status || 'hieu_luc';

    const newId = await Contract.create({
      contractCode: contractCode.trim(),
      employeeId,
      contractType: contractType || 'xac_dinh_thoi_han',
      signDate,
      effectiveDate,
      expireDate: expireDate || null,
      baseSalary: Number(baseSalary) || 0,
      insuranceSalary: Number(insuranceSalary) || 0,
      standardWorkDays: Number(standardWorkDays) || 26,
      annualLeaveDays: Number(annualLeaveDays) || 12,
      salaryPercentage: Number(salaryPercentage) || 100,
      shiftId: resolvedShift?.id || null,
      position: position || emp.position,
      workLocation: workLocation || 'Trụ sở chính VisionHR',
      note,
      status: contractStatus,
    });

    let scheduledDays = 0;
    if ((contractStatus === 'hieu_luc' || contractStatus === 'sap_het_han') && resolvedShift) {
      const schedRes = await Schedule.assignForContract({
        employeeId: Number(employeeId),
        shiftId: resolvedShift.id,
        startDate: effectiveDate,
        endDate: expireDate || null,
        contractCode: contractCode.trim(),
        assignedBy: req.user?.id || null,
      });
      scheduledDays = schedRes.scheduledDays;
    }

    await logAudit(
      req.user?.id,
      `Tạo hợp đồng ${contractCode.trim()} cho ${emp.name} (${emp.code}) - Tự động phân công ${scheduledDays} ngày (${resolvedShift?.name || 'Mặc định'})`,
      'Hợp đồng'
    );

    notifyEmployee(Number(employeeId), {
      title: 'Hợp đồng lao động mới',
      message: `Bạn vừa được cấp hợp đồng ${contractCode.trim()} (hiệu lực từ ${effectiveDate}${scheduledDays > 0 ? `, kèm lịch ${resolvedShift?.name || 'làm việc'}` : ''}).`,
      type: 'contract',
      link: '/contracts',
      excludeUserId: req.user?.id,
    }).catch(() => {});

    res.status(201).json({
      id: newId,
      scheduledDays,
      shiftId: resolvedShift?.id || null,
      shiftName: resolvedShift?.name || null,
      message: scheduledDays > 0
        ? `Tạo hợp đồng thành công! Hệ thống đã tự động phân ${scheduledDays} ngày làm việc (${resolvedShift.name}) đến hết thời hạn hợp đồng.`
        : 'Tạo hợp đồng lao động mới thành công!',
    });
  } catch (err) {
    console.error('[ContractController] createContract error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi tạo hợp đồng.', error: err.message });
  }
}

// Cập nhật hợp đồng
async function updateContract(req, res) {
  try {
    const { id } = req.params;
    const existing = await Contract.findById(id);
    if (!existing) {
      return res.status(404).json({ message: 'Không tìm thấy hợp đồng để cập nhật.' });
    }

    const {
      contractCode,
      contractType,
      signDate,
      effectiveDate,
      expireDate,
      baseSalary,
      insuranceSalary,
      standardWorkDays,
      annualLeaveDays,
      salaryPercentage,
      shiftId,
      position,
      workLocation,
      note,
      status,
    } = req.body;

    // Kiểm tra trùng mã nếu đổi mã
    if (contractCode && contractCode.trim() !== existing.contractCode) {
      const dup = await Contract.findByCode(contractCode.trim(), id);
      if (dup) {
        return res.status(400).json({ message: `Mã hợp đồng "${contractCode}" đã được sử dụng.` });
      }
    }

    const resolvedShift = await Schedule.resolveDefaultShift(shiftId !== undefined ? shiftId : existing.shiftId);
    const nextCode = contractCode ? contractCode.trim() : existing.contractCode;
    const nextEff = effectiveDate || existing.effectiveDate;
    const nextExp = expireDate !== undefined ? expireDate : existing.expireDate;
    const nextStatus = status || existing.status;

    const contractErr = validateContractFields({
      contractType: contractType || existing.contractType,
      effectiveDate: nextEff,
      expireDate: nextExp,
      baseSalary: baseSalary !== undefined ? baseSalary : existing.baseSalary,
      insuranceSalary: insuranceSalary !== undefined ? insuranceSalary : existing.insuranceSalary,
      standardWorkDays: standardWorkDays !== undefined ? standardWorkDays : existing.standardWorkDays,
      annualLeaveDays: annualLeaveDays !== undefined ? annualLeaveDays : existing.annualLeaveDays,
      salaryPercentage: salaryPercentage !== undefined ? salaryPercentage : existing.salaryPercentage,
    });
    if (contractErr) {
      return res.status(400).json({ message: contractErr });
    }

    await Contract.update(id, {
      contractCode: nextCode,
      contractType: contractType || existing.contractType,
      signDate: signDate || existing.signDate,
      effectiveDate: nextEff,
      expireDate: nextExp,
      baseSalary: baseSalary !== undefined ? Number(baseSalary) : existing.baseSalary,
      insuranceSalary: insuranceSalary !== undefined ? Number(insuranceSalary) : existing.insuranceSalary,
      standardWorkDays: standardWorkDays !== undefined ? Number(standardWorkDays) : existing.standardWorkDays,
      annualLeaveDays: Number(annualLeaveDays !== undefined ? annualLeaveDays : existing.annualLeaveDays) || 12,
      salaryPercentage: salaryPercentage !== undefined ? Number(salaryPercentage) : existing.salaryPercentage,
      shiftId: resolvedShift?.id || null,
      position: position || existing.position,
      workLocation: workLocation || existing.workLocation,
      note: note !== undefined ? note : existing.note,
      status: nextStatus,
    });

    let scheduledDays = 0;
    if ((nextStatus === 'hieu_luc' || nextStatus === 'sap_het_han') && resolvedShift) {
      const schedRes = await Schedule.assignForContract({
        employeeId: existing.employeeId,
        shiftId: resolvedShift.id,
        startDate: nextEff,
        endDate: nextExp || null,
        contractCode: nextCode,
        assignedBy: req.user?.id || null,
      });
      scheduledDays = schedRes.scheduledDays;
    }

    notifyEmployee(Number(existing.employeeId), {
      title: 'Hợp đồng lao động được cập nhật',
      message: `Hợp đồng ${nextCode} của bạn vừa được Phòng Nhân sự cập nhật thông tin.`,
      type: 'contract',
      link: '/contracts',
      excludeUserId: req.user?.id,
    }).catch(() => {});

    res.json({
      scheduledDays,
      message: scheduledDays > 0
        ? `Cập nhật hợp đồng và đồng bộ lại ${scheduledDays} ngày lịch làm việc thành công!`
        : 'Cập nhật thông tin hợp đồng thành công!',
    });
  } catch (err) {
    console.error('[ContractController] updateContract error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi cập nhật hợp đồng.', error: err.message });
  }
}

// Gia hạn hợp đồng (Tạo hợp đồng mới tiếp nối và đánh dấu hợp đồng cũ)
async function renewContract(req, res) {
  try {
    const { id } = req.params;
    const oldContract = await Contract.findById(id);
    if (!oldContract) {
      return res.status(404).json({ message: 'Không tìm thấy hợp đồng gốc để gia hạn.' });
    }
    if (oldContract.status === 'da_cham_dut') {
      return res.status(400).json({ message: 'Hợp đồng này đã chấm dứt, không thể gia hạn.' });
    }
    if (oldContract.status === 'het_han' && String(oldContract.note || '').includes('Đã gia hạn sang HĐ')) {
      return res.status(400).json({ message: `Hợp đồng ${oldContract.contractCode} đã được gia hạn/chuyển sang hợp đồng mới trước đó rồi.` });
    }

    const {
      newContractCode,
      newContractType = 'xac_dinh_thoi_han',
      newEffectiveDate,
      newExpireDate,
      newBaseSalary,
      newInsuranceSalary,
      shiftId,
      note,
    } = req.body;

    // Tính ngày hiệu lực mới = ngày hôm sau của ngày hết hạn cũ nếu không truyền
    let effective = newEffectiveDate;
    if (!effective && oldContract.expireDate) {
      const [ey, em, ed] = String(oldContract.expireDate).slice(0, 10).split('-').map(Number);
      const nextUtc = new Date(Date.UTC(ey, (em || 1) - 1, (ed || 1) + 1));
      effective = nextUtc.toISOString().slice(0, 10);
    }
    const finalEffective = effective || getVNDateStr();

    // Tự sinh mã nếu không có
    const code = newContractCode ? newContractCode.trim() : (await Contract.generateNextCode(newContractType));
    const dupCode = await Contract.findByCode(code);
    if (dupCode) {
      return res.status(400).json({ message: `Mã hợp đồng gia hạn "${code}" đã tồn tại trên hệ thống.` });
    }
    const renewErr = validateContractFields({
      contractType: newContractType,
      effectiveDate: finalEffective,
      expireDate: newExpireDate || null,
      baseSalary: newBaseSalary !== undefined ? newBaseSalary : oldContract.baseSalary,
      insuranceSalary: newInsuranceSalary !== undefined ? newInsuranceSalary : oldContract.insuranceSalary,
    });
    if (renewErr) {
      return res.status(400).json({ message: renewErr });
    }
    const resolvedShift = await Schedule.resolveDefaultShift(shiftId !== undefined ? shiftId : oldContract.shiftId);

    // Nếu chuyển từ Hợp đồng thử việc lên Hợp đồng chính thức: Tự động cập nhật chức vụ thành 'Nhân viên'
    let newPosition = oldContract.position;
    if (oldContract.contractType === 'thu_viec' && (oldContract.position === 'Thực tập sinh' || !oldContract.position || oldContract.position === 'Nhân viên')) {
      newPosition = 'Nhân viên';
      await pool.query("UPDATE nhan_vien SET chuc_vu = 'Nhân viên' WHERE ma_nhan_vien = ?", [oldContract.employeeId]);
    }

    // 1. Tạo hợp đồng mới
    const newId = await Contract.create({
      contractCode: code,
      employeeId: oldContract.employeeId,
      contractType: newContractType,
      signDate: getVNDateStr(),
      effectiveDate: finalEffective,
      expireDate: newExpireDate || null,
      baseSalary: newBaseSalary !== undefined ? Number(newBaseSalary) : oldContract.baseSalary,
      insuranceSalary: newInsuranceSalary !== undefined ? Number(newInsuranceSalary) : oldContract.insuranceSalary,
      standardWorkDays: oldContract.standardWorkDays || 26,
      annualLeaveDays: oldContract.annualLeaveDays || 12,
      salaryPercentage: 100,
      shiftId: resolvedShift?.id || null,
      position: newPosition,
      workLocation: oldContract.workLocation,
      note: note ? `Gia hạn từ ${oldContract.contractCode}. Ghi chú: ${note}` : `Gia hạn từ hợp đồng ${oldContract.contractCode}`,
      status: 'hieu_luc',
    });

    // 2. Cập nhật ghi chú hợp đồng cũ
    await Contract.update(id, {
      ...oldContract,
      note: `${oldContract.note || ''}\n[Đã gia hạn sang HĐ ${code} vào ${formatVNDateDisplay()}]`,
      status: 'het_han',
    });

    // 3. Tự động phân công ca làm việc suốt thời hạn hợp đồng mới
    let scheduledDays = 0;
    if (resolvedShift) {
      const schedRes = await Schedule.assignForContract({
        employeeId: oldContract.employeeId,
        shiftId: resolvedShift.id,
        startDate: finalEffective,
        endDate: newExpireDate || null,
        contractCode: code,
        assignedBy: req.user?.id || null,
      });
      scheduledDays = schedRes.scheduledDays;
    }

    await logAudit(
      req.user?.id,
      `Gia hạn HĐ ${oldContract.contractCode} -> ${code}, tự động phân ${scheduledDays} ngày (${resolvedShift?.name || 'Mặc định'})`,
      'Hợp đồng'
    );

    notifyEmployee(Number(oldContract.employeeId), {
      title: 'Hợp đồng lao động đã được gia hạn',
      message: `Hợp đồng ${oldContract.contractCode} đã được gia hạn sang hợp đồng mới ${code} (hiệu lực từ ${finalEffective}).`,
      type: 'contract',
      link: '/contracts',
      excludeUserId: req.user?.id,
    }).catch(() => {});

    res.status(201).json({
      id: newId,
      newContractCode: code,
      scheduledDays,
      shiftName: resolvedShift?.name || null,
      message: scheduledDays > 0
        ? `Gia hạn thành công HĐ ${code} và tự động phân công ${scheduledDays} ngày làm việc (${resolvedShift.name}) đến hết hạn!`
        : `Gia hạn thành công! Hợp đồng mới ${code} đã được kích hoạt.`,
    });
  } catch (err) {
    console.error('[ContractController] renewContract error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi gia hạn hợp đồng.', error: err.message });
  }
}

// Chấm dứt / Thanh lý hợp đồng
async function terminateContract(req, res) {
  try {
    const { id } = req.params;
    const { note } = req.body;
    const existing = await Contract.findById(id);
    await Contract.terminate(id, note);
    let clearedDays = 0;
    if (existing?.employeeId) {
      clearedDays = await Schedule.clearFutureContractSchedules(existing.employeeId);
      notifyEmployee(Number(existing.employeeId), {
        title: 'Thông báo chấm dứt hợp đồng',
        message: `Hợp đồng ${existing.contractCode || ''} của bạn đã được chuyển sang trạng thái chấm dứt / thanh lý.`,
        type: 'contract',
        link: '/contracts',
        excludeUserId: req.user?.id,
      }).catch(() => {});
    }
    res.json({
      clearedDays,
      message: clearedDays > 0
        ? `Đã chấm dứt hợp đồng và gỡ bỏ ${clearedDays} ngày phân công tự động trong tương lai.`
        : 'Đã chấm dứt / thanh lý hợp đồng thành công.',
    });
  } catch (err) {
    console.error('[ContractController] terminateContract error:', err);
    res.status(500).json({ message: 'Lỗi máy chủ khi chấm dứt hợp đồng.', error: err.message });
  }
}

// Đồng bộ lại lịch làm việc tự động theo thời hạn của 1 hợp đồng
async function syncContractSchedule(req, res) {
  try {
    const { id } = req.params;
    const contract = await Contract.findById(id);
    if (!contract) {
      return res.status(404).json({ message: 'Không tìm thấy hợp đồng.' });
    }
    if (contract.status === 'da_cham_dut' || contract.status === 'het_han') {
      return res.status(400).json({ message: 'Hợp đồng đã hết hạn hoặc đã thanh lý, vui lòng gia hạn trước khi đồng bộ lịch.' });
    }
    const shift = await Schedule.resolveDefaultShift(req.body?.shiftId || contract.shiftId);
    if (!shift) {
      return res.status(400).json({ message: 'Chưa có danh mục ca làm việc trong hệ thống.' });
    }
    if (!contract.shiftId) {
      await Contract.update(id, { ...contract, shiftId: shift.id });
    }
    const schedRes = await Schedule.assignForContract({
      employeeId: contract.employeeId,
      shiftId: shift.id,
      startDate: contract.effectiveDate,
      endDate: contract.expireDate || null,
      contractCode: contract.contractCode,
      assignedBy: req.user?.id || null,
    });
    res.json({
      success: true,
      scheduledDays: schedRes.scheduledDays,
      shiftName: shift.name,
      message: `Đã tự động phân công ${schedRes.scheduledDays} ngày (${shift.name}) cho hợp đồng ${contract.contractCode}.`,
    });
  } catch (err) {
    console.error('[ContractController] syncContractSchedule error:', err);
    res.status(500).json({ message: 'Lỗi khi đồng bộ lịch hợp đồng.', error: err.message });
  }
}

// Nhân viên gửi đề xuất gia hạn hợp đồng sắp hết hạn tới Phòng Nhân sự / Quản lý
async function requestContractRenewal(req, res) {
  try {
    const { id } = req.params;
    const contract = await Contract.findById(id);
    if (!contract) {
      return res.status(404).json({ message: 'Không tìm thấy hợp đồng lao động.' });
    }

    const myEmpId = await resolveUserEmployeeId(req.user);
    if (!myEmpId || Number(contract.employeeId) !== Number(myEmpId)) {
      return res.status(403).json({ message: 'Bạn chỉ có thể gửi đề xuất gia hạn cho hợp đồng của chính mình.' });
    }

    if (contract.status === 'da_cham_dut') {
      return res.status(400).json({ message: 'Hợp đồng này đã chấm dứt / thanh lý.' });
    }
    if (contract.status === 'het_han' && String(contract.note || '').includes('Đã gia hạn sang HĐ')) {
      return res.status(400).json({ message: 'Hợp đồng này đã được gia hạn sang hợp đồng mới.' });
    }

    const note = String(req.body?.note || '').trim();
    const noteText = note ? ` Ghi chú: ${note}` : '';

    await logAudit(
      req.user?.id,
      `Nhân viên ${contract.employeeName} (${contract.employeeCode}) gửi đề xuất gia hạn HĐ ${contract.contractCode}`,
      'Hợp đồng'
    );

    await notifyManagersAndHR(contract.departmentId, {
      title: 'Nhân viên đề xuất gia hạn hợp đồng',
      message: `${contract.employeeName} (${contract.employeeCode}) đề xuất xem xét gia hạn hợp đồng ${contract.contractCode} (hết hạn ${contract.expireDate ? String(contract.expireDate).slice(0, 10) : '--'}).${noteText}`,
      type: 'contract',
      link: '/contracts',
      excludeUserId: req.user?.id,
    });

    notifyEmployee(Number(contract.employeeId), {
      title: 'Đã gửi đề xuất gia hạn hợp đồng',
      message: `Đề xuất gia hạn hợp đồng ${contract.contractCode} của bạn đã được chuyển tới Phòng Nhân sự & Quản lý xem xét.`,
      type: 'contract',
      link: '/contracts',
    }).catch(() => {});

    res.json({
      message: `Đã gửi đề xuất gia hạn hợp đồng ${contract.contractCode} tới Phòng Nhân sự (HR) và Quản lý bộ phận!`,
    });
  } catch (err) {
    console.error('[ContractController] requestContractRenewal error:', err);
    res.status(500).json({ message: 'Lỗi khi gửi đề xuất gia hạn hợp đồng.', error: err.message });
  }
}

module.exports = {
  getContracts,
  getContractStats,
  getContractById,
  getNextContractCode,
  createContract,
  updateContract,
  renewContract,
  terminateContract,
  syncContractSchedule,
  requestContractRenewal,
};
