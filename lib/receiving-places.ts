export interface ReceivingPlace {
  id: string
  label: string
  isActive: boolean
  sortOrder: number
  createdAt?: string
}

export const DEFAULT_RECEIVING_PLACE_LABELS = [
  'Get the printed copy next class (8:00 AM - 9:40 AM)',
  'Receive from DR MA Rashid Hall (8:00 PM - 8:30 PM)',
  'Pick up from Laboratory School or Mohona Shop (Anytime)',
] as const
