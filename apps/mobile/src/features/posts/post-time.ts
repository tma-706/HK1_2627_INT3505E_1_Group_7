export type DateTimeValue = { day?: Date; time?: Date };
export type TimeRange = { from: DateTimeValue; to: DateTimeValue };
export const dateTimeValue = (date: Date): DateTimeValue => ({ day: date, time: date });
export function selectedDateTime(value: DateTimeValue): Date | undefined {
  if (!value.day || !value.time) return undefined;
  const result = new Date(value.day);
  result.setHours(value.time.getHours(), value.time.getMinutes(), 0, 0);
  return result;
}
