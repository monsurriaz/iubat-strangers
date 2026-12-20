export interface DepartmentItem {
  readonly key: string;
  readonly label: string;
}

export const DEPARTMENTS = [
  { key: 'cse', label: 'CSE (Computer Science and Engineering)' },
  { key: 'civil', label: 'Civil Engineering' },
  { key: 'eee', label: 'EEE (Electrical and Electronic Engineering)' },
  { key: 'me', label: 'ME (Mechanical Engineering)' },
  { key: 'english', label: 'English' },
  { key: 'economics', label: 'Economics' },
  { key: 'thm', label: 'Tourism and Hospitality Management' },
  { key: 'nursing', label: 'Nursing' },
  { key: 'agriculture', label: 'Agriculture' },
  { key: 'other', label: 'Other / not listed' },
] as const satisfies readonly DepartmentItem[];

export type DepartmentKey = (typeof DEPARTMENTS)[number]['key'];
