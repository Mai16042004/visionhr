export const STANDARD_POSITIONS = [
  'Trưởng phòng',
  'Phó phòng',
  'Nhân viên',
  'Thực tập sinh',
] as const;

export type StandardPosition = typeof STANDARD_POSITIONS[number];
