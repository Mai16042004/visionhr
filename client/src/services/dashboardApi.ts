import axiosClient from '../utils/axiosClient';

export interface DashboardOverview {
  isPersonal?: boolean;
  isManager?: boolean;
  departmentName?: string | null;
  totalEmployees: number;
  workingToday: number;
  absentToday: number;
  lateToday: number;
  attendanceTrend: any[];
  departmentBreakdown: any[];
  employee?: {
    id: number;
    name: string;
    code: string;
    position: string;
    department: string;
  };
  myWorkDays?: number;
  myOtHours?: number;
  myRemainingLeaves?: number;
  myAnnualLeaveQuota?: number;
  myTodayCheckIn?: {
    ma_cham_cong?: number;
    gio_vao?: string;
    gio_ra?: string | null;
    trang_thai?: string;
    phuong_thuc?: string;
    shiftName?: string;
  } | null;
  weeklySchedule?: any[];
  recentLogs?: any[];
}

export const getDashboardOverview = async (): Promise<DashboardOverview> => {
  const { data } = await axiosClient.get('/reports/dashboard-overview');
  return data;
};
