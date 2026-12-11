export interface KuetDepartment {
  short: string
  name: string
}

export const KUET_DEPARTMENTS: readonly KuetDepartment[] = [
  { short: 'CE', name: 'Civil Engineering' },
  { short: 'EEE', name: 'Electrical and Electronic Engineering' },
  { short: 'ME', name: 'Mechanical Engineering' },
  { short: 'CSE', name: 'Computer Science and Engineering' },
  { short: 'ECE', name: 'Electronics and Communication Engineering' },
  { short: 'IEM', name: 'Industrial Engineering and Management' },
  { short: 'LE', name: 'Leather Engineering' },
  { short: 'TE', name: 'Textile Engineering' },
  { short: 'URP', name: 'Urban and Regional Planning' },
  { short: 'BECM', name: 'Building Engineering and Construction Management' },
  { short: 'BME', name: 'Biomedical Engineering' },
  { short: 'ARCH', name: 'Architecture' },
  { short: 'MSE', name: 'Materials Science and Engineering' },
  { short: 'ESE', name: 'Energy Science and Engineering' },
  { short: 'ChE', name: 'Chemical Engineering' },
  { short: 'MTE', name: 'Mechatronics Engineering' },
  { short: 'AICS', name: 'Artificial Intelligence and Cyber Security' },
  { short: 'MATH', name: 'Mathematics' },
  { short: 'PHY', name: 'Physics' },
  { short: 'CHEM', name: 'Chemistry' },
  { short: 'HUM', name: 'Humanities and Business' },
] as const

export const TEACHER_DESIGNATIONS = [
  'Professor',
  'Associate Professor',
  'Assistant Professor',
  'Lecturer',
] as const

export const YEAR_OPTIONS = ['1st', '2nd', '3rd', '4th', '5th'] as const
export const TERM_OPTIONS = ['1st', '2nd'] as const

export function getDepartmentByShort(short: string): KuetDepartment {
  return (
    KUET_DEPARTMENTS.find((d) => d.short.toLowerCase() === short.trim().toLowerCase()) ??
    KUET_DEPARTMENTS[0]
  )
}

export function formatDepartmentHeading(short: string): string {
  const dept = getDepartmentByShort(short)
  return `Department of ${dept.name}`
}
