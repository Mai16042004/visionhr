import axiosClient from '../utils/axiosClient';

export interface PublicHoliday {
  date: string;
  name: string;
  paid: boolean;
}

export interface HandbookSection {
  id: string;
  title: string;
  badge: string;
  items: string[];
}

export interface LaborPolicyConfig {
  annualLeave: {
    normalDays: number;
    hazardousDays: number;
    specialHazardousDays: number;
    seniorityYearsPerExtraDay: number;
    prorateFirstYear: boolean;
    probationDefaultDays: number;
  };
  specialPaidLeave: {
    selfMarriageDays: number;
    childMarriageDays: number;
    bereavementDays: number;
  };
  insurance: {
    bhxhRate: number;
    bhytRate: number;
    bhtnRate: number;
    unpaidThresholdWorkingDays: number;
    exemptBhytOnUnpaidThreshold: boolean;
  };
  overtimeRates: {
    weekdayMultiplier: number;
    weekendMultiplier: number;
    holidayMultiplier: number;
  };
  internalRules: {
    noticeShortLeaveDays: number;
    noticeLongLeaveDays: number;
    blockPastDatesForEmployee: boolean;
    allowHrRetroactiveLeave: boolean;
    requireRejectReason: boolean;
    lateGraceMinutes: number;
    standardWorkDaysPerMonth: number;
  };
  holidays: PublicHoliday[];
  handbookSections?: HandbookSection[];
}

export const getLaborPolicy = async (): Promise<LaborPolicyConfig> => {
  const { data } = await axiosClient.get('/policies');
  return data;
};

export const updateLaborPolicy = async (payload: Partial<LaborPolicyConfig>): Promise<{ message: string; policy: LaborPolicyConfig }> => {
  const { data } = await axiosClient.put('/policies', payload);
  return data;
};

export const upsertPublicHoliday = async (holiday: PublicHoliday): Promise<{ message: string; policy: LaborPolicyConfig }> => {
  const { data } = await axiosClient.post('/policies/holidays', holiday);
  return data;
};

export const deletePublicHoliday = async (date: string): Promise<{ message: string; policy: LaborPolicyConfig }> => {
  const { data } = await axiosClient.delete(`/policies/holidays/${date}`);
  return data;
};

