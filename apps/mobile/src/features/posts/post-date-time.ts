const dayLabel = new Intl.DateTimeFormat('vi-VN', { day: '2-digit', month: '2-digit', year: 'numeric' });
export const twoDigits = (value: number) => String(value).padStart(2, '0');
export const formatPostTime = (date: Date) => twoDigits(date.getHours()) + ':' + twoDigits(date.getMinutes());

export const formatPostDate = (date: Date) => dayLabel.format(date);
export const formatPostDateTime = (date: Date) => formatPostDate(date) + ' ' + formatPostTime(date);
export type DateTimeValue = { day?: Date; time?: Date };
export type TimeRange = { from: DateTimeValue; to: DateTimeValue };
export const dateTimeValue = (date: Date): DateTimeValue => ({ day: date, time: date });
export function selectedDateTime(value: DateTimeValue): Date | undefined {
  if (!value.day || !value.time) return undefined;
  const result = new Date(value.day);
  result.setHours(value.time.getHours(), value.time.getMinutes(), 0, 0);
  return result;
}
