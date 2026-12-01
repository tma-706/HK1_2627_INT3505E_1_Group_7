const areaLabels = new Map([
  ['vnu-xuan-thuy', 'VNU Xuân Thủy'],
  ['library', 'Thư viện'],
  ['gym', 'Nhà thi đấu'],
]);

const timeFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
const dateFormat = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh', day: '2-digit', month: '2-digit', year: 'numeric',
});

export function publicAreaLabel(areaId: string) {
  return areaLabels.get(areaId) ?? 'Khu vực cũ';
}

export function foundTimeLabel(occurredAt: string) {
  const date = new Date(occurredAt);
  return `${timeFormat.format(date)} · ${dateFormat.format(date)}`;
}
