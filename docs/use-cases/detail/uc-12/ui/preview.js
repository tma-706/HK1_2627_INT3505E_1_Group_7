'use strict';

const byId = (id) => document.getElementById(id);
const areas = { 'vnu-xuan-thuy': 'VNU Xuân Thủy', library: 'Thư viện', gym: 'Nhà thể chất' };
const demoZones = { west: [116, 95], center: [176, 88], east: [226, 95] };
const campusOutline = [[94, 66], [186, 39], [251, 62], [244, 126], [160, 149], [86, 123], [94, 66]];
const scene = new URLSearchParams(location.search).get('scene');
const posts = [
  ['found', 'Ví vải màu xanh', 'vnu-xuan-thuy', '2026-11-26', '16:40', 'wallet'],
  ['found', 'Ví da nâu', 'vnu-xuan-thuy', '2026-11-25', '12:10'],
  ['lost', 'Ví đen có khóa kéo', 'vnu-xuan-thuy', '2026-11-24', '09:20'],
  ['found', 'Ví thẻ màu xám', 'library', '2026-11-23', '10:05'],
  ['found', 'Chùm chìa khóa dây xanh', 'gym', '2026-11-22', '08:55', 'keys'],
  ['lost', 'Thẻ sinh viên', 'vnu-xuan-thuy', '2026-11-21', '08:00'],
  ['found', 'Ví đỏ đã ẩn', 'vnu-xuan-thuy', '2026-11-20', '10:00', null, 'hidden'],
  ['found', 'Ví trắng đã trả', 'vnu-xuan-thuy', '2026-11-19', '10:00', null, 'returned'],
  ['found', 'Ví đen chờ xác nhận', 'vnu-xuan-thuy', '2026-11-18', '10:00', null, 'pending'],
  ['found', 'Ví tím đã đóng', 'vnu-xuan-thuy', '2026-11-17', '10:00', null, 'closed'],
  ['found', 'Ví vàng đã gỡ', 'vnu-xuan-thuy', '2026-11-16', '10:00', null, 'removed'],
].map(([type, title, area, day, time, photo, unavailable], index) => ({
  type, title, area, day, time, photo, unavailable, zone: ['center', 'center', null, 'west', 'east'][index],
}));

const criteria = { keyword: '', region: null, from: '', to: '' };
const mapWidth = 350;
const mapHeight = 182;
const metersPerUnit = 4;
const defaultRadius = 150;
const demoMonth = '2026-11';
let draft = { region: null, from: '', to: '' };
let visibleMonth = demoMonth;
const pageSize = 3;
let limit = pageSize;
let state = '';
let mapAvailable = scene !== 'map-error';
let request = 0;

function element(tag, label, className) {
  const node = document.createElement(tag);
  if (label) node.textContent = label;
  if (className) node.className = className;
  return node;
}

const formatDay = (day) => day.split('-').reverse().join('/');
const dateRange = (from, to) => from && to ? formatDay(from) + ' – ' + formatDay(to) : '';

function postContent(post) {
  const content = element('div', '', 'copy');
  content.append(
    element('strong', post.title),
    element('small', areas[post.area]),
    element('small', post.time + ' · ' + formatDay(post.day)),
  );
  return content;
}

function openPost(post) {
  byId('detailBody').replaceChildren(post
    ? postContent(post)
    : element('p', 'Bài này không còn khả dụng.'));
  byId('detail').showModal();
}

function render() {
  const count = Number(Boolean(criteria.region)) + Number(Boolean(criteria.from && criteria.to));
  const badge = byId('filterBadge');
  badge.hidden = count === 0;
  badge.textContent = count;
  byId('filtersButton').setAttribute('aria-label', count ? 'Bộ lọc, đang áp dụng ' + count : 'Bộ lọc');
  const results = byId('results');
  results.replaceChildren();
  const status = byId('status');
  const heading = byId('resultsHeading');
  heading.classList.remove('sr-only');
  byId('more').hidden = true;

  if (state === 'loading') {
    status.textContent = 'Đang tìm bài…';
    return;
  }
  if (state === 'error') {
    status.textContent = 'Chưa tải được kết quả.';
    const retry = element('button', 'Thử lại', 'primary');
    retry.onclick = search;
    results.append(retry);
    return;
  }
  if (state === 'invalid-region') {
    status.textContent = 'Kiểm tra lại vùng tìm kiếm hoặc bỏ vùng.';
    const edit = element('button', 'Mở bộ lọc', 'primary');
    edit.onclick = openFilters;
    results.append(edit);
    return;
  }
  const matched = posts.filter((post) => post.type === 'found' && !post.unavailable
    && (!criteria.keyword || post.title.toLowerCase().includes(criteria.keyword.toLowerCase()))
    && (!criteria.region || withinRegion(demoZones[post.zone], criteria.region))
    && (!criteria.from || post.day >= criteria.from)
    && (!criteria.to || post.day <= criteria.to));

  status.textContent = criteria.region ? 'Kết quả theo khu vực công khai gần đúng' : '';
  if (!matched.length) {
    heading.classList.add('sr-only');
    status.textContent = 'Không tìm thấy bài phù hợp';
    return;
  }
  for (const post of matched.slice(0, limit)) {
    const card = element('button', '', 'card' + (post.photo ? '' : ' no-photo'));
    if (post.photo) card.append(element('span', '', 'photo ' + post.photo));
    const arrow = element('span', '›', 'arrow');
    arrow.setAttribute('aria-hidden', 'true');
    card.append(postContent(post), arrow);
    card.onclick = () => openPost(post);
    results.append(card);
  }
  const more = byId('more');
  more.hidden = matched.length <= limit;
  more.disabled = state === 'loading-more';
  more.textContent = 'Xem thêm';
  if (state === 'loading-more') more.textContent = 'Đang tải thêm…';
  if (state === 'more-error' || state === 'cursor-error') {
    more.hidden = true;
    const cursorError = state === 'cursor-error';
    const notice = element('div', '', 'notice');
    notice.append(element('p', cursorError ? 'Cần tải lại kết quả từ đầu.' : 'Chưa tải được trang tiếp theo.'));
    const retry = element('button', cursorError ? 'Tải lại từ đầu' : 'Thử lại', 'secondary');
    retry.onclick = cursorError ? search : loadMore;
    notice.append(retry);
    results.append(notice);
  }
}

function search() {
  const current = ++request;
  state = 'loading';
  limit = pageSize;
  render();
  window.setTimeout(() => {
    if (current !== request) return;
    state = '';
    render();
  }, 280);
}

function withinRegion(point, { x, y, radius }) {
  return Boolean(point && Math.hypot(point[0] - x, point[1] - y) * metersPerUnit <= radius);
}

function drawMap() {
  const canvas = element('canvas');
  canvas.width = mapWidth * 2;
  canvas.height = mapHeight * 2;
  canvas.setAttribute('aria-hidden', 'true');
  const context = canvas.getContext('2d');
  context.scale(2, 2);
  context.fillStyle = '#e9f1e8';
  context.fillRect(0, 0, 350, 182);

  function stroke(points, color, width, fill) {
    context.beginPath();
    points.forEach(([x,y], index) => index ? context.lineTo(x,y) : context.moveTo(x,y));
    if (fill) {
      context.fillStyle = fill;
      context.fill();
    }
    context.lineWidth = width;
    context.strokeStyle = color;
    context.stroke();
  }

  stroke([[2,44],[106,52],[218,19],[360,29]], '#fff', 12);
  stroke([[12,156],[119,143],[232,153],[354,120]], '#fff', 12);
  stroke([[47,-10],[77,70],[69,133],[96,200]], '#fff', 9);
  stroke([[284,-10],[254,64],[260,121],[300,189]], '#fff', 9);
  stroke(campusOutline, '#4d78c0', 1.5, '#d7e6fa');
  stroke([[92,100],[161,109],[246,86]], '#f7fbff', 5);
  for (const [x,y,w,h] of [[106,72,28,12],[158,58,34,13],[111,114,26,11],[168,120,28,12],[211,108,17,11],[282,74,37,15],[12,96,31,12],[268,150,22,12]]) {
    context.fillStyle = '#b7c9d8';
    context.fillRect(x,y,w,h);
  }
  context.fillStyle = '#39556c';
  context.font = '600 11px system-ui';
  context.fillText('Đường Xuân Thủy', 11, 29);
  context.fillText('Khuôn viên', 12, 174);
  return canvas;
}

const map = element('button', '', 'map');
map.type = 'button';
map.setAttribute('aria-label', 'Bản đồ VNU Xuân Thủy. Nhấn Enter để đặt tâm, dùng phím mũi tên để dịch tâm.');
map.setAttribute('aria-describedby', 'mapHint');
const ring = element('span', '', 'map-ring');
ring.setAttribute('aria-hidden', 'true');
const mapLabel = element('span', 'VNU Xuân Thủy', 'map-label');
map.append(drawMap(), ring, mapLabel);
byId('areaMap').append(map);

function renderRegion() {
  const { region } = draft;
  byId('areaMap').hidden = !mapAvailable;
  byId('mapIssue').hidden = mapAvailable;
  byId('mapHint').hidden = !mapAvailable;
  ring.hidden = !region;
  byId('radiusField').hidden = !region || !mapAvailable;
  byId('clearArea').hidden = !region;
  if (!region) return;
  ring.style.left = (region.x / mapWidth * 100) + '%';
  ring.style.top = (region.y / mapHeight * 100) + '%';
  ring.style.width = (region.radius * 2 / metersPerUnit / mapWidth * 100) + '%';
  byId('radius').value = region.radius;
  byId('radiusValue').value = region.radius + ' m';
  byId('radius').setAttribute('aria-valuetext', region.radius + ' mét');
}

function setCenter(x, y) {
  let inside = false;
  for (let index = 1; index < campusOutline.length; index++) {
    const [ax, ay] = campusOutline[index - 1];
    const [bx, by] = campusOutline[index];
    if ((ay > y) !== (by > y) && x < ax + (y - ay) * (bx - ax) / (by - ay)) inside = !inside;
  }
  byId('mapHint').textContent = inside ? 'Chạm để dời tâm trong khuôn viên.' : 'Chọn tâm trong khuôn viên.';
  if (!inside) return;
  draft.region = {
    x, y,
    radius: draft.region?.radius ?? defaultRadius,
  };
  renderRegion();
}

map.onclick = (event) => {
  const bounds = map.getBoundingClientRect();
  if (event.detail === 0) {
    if (!draft.region) setCenter(mapWidth / 2, mapHeight / 2);
    return;
  }
  setCenter((event.clientX - bounds.left) / bounds.width * mapWidth,
    (event.clientY - bounds.top) / bounds.height * mapHeight);
};
map.onkeydown = (event) => {
  const direction = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] }[event.key];
  if (!direction) return;
  event.preventDefault();
  setCenter((draft.region?.x ?? mapWidth / 2) + direction[0],
    (draft.region?.y ?? mapHeight / 2) + direction[1]);
};
byId('radius').oninput = (event) => {
  draft.region.radius = Number(event.target.value);
  renderRegion();
};
byId('clearArea').onclick = () => {
  draft.region = null;
  renderRegion();
  (mapAvailable ? map : byId('retryMap')).focus();
};

const dayId = (date) => date.toISOString().slice(0, 10);
const monthDate = () => new Date(visibleMonth + '-01T12:00:00Z');
function changeMonth(amount) {
  const date = monthDate();
  date.setUTCMonth(date.getUTCMonth() + amount);
  visibleMonth = dayId(date).slice(0, 7);
  renderCalendar();
}

function selectDay(id) {
  if (!draft.from || draft.to) {
    draft.from = id;
    draft.to = '';
  } else {
    [draft.from, draft.to] = [draft.from, id].sort();
  }
  renderCalendar();
  renderDates();
  byId('days').querySelector('[data-day="' + id + '"]').focus();
}

function renderCalendar() {
  const date = monthDate();
  const month = date.getUTCMonth();
  byId('monthLabel').textContent = 'Tháng ' + (month + 1) + ', ' + date.getUTCFullYear();
  const days = byId('days');
  days.replaceChildren();
  for (const label of ['T2', 'T3', 'T4', 'T5', 'T6', 'T7', 'CN']) days.append(element('span', label, 'weekday'));
  for (let blank = 0; blank < (date.getUTCDay() + 6) % 7; blank++) days.append(element('span'));
  while (date.getUTCMonth() === month) {
    const id = dayId(date);
    const edge = id === draft.from || id === draft.to;
    const inside = Boolean(draft.to && id > draft.from && id < draft.to);
    const button = element('button', String(date.getUTCDate()), inside ? 'in-range' : '');
    button.type = 'button';
    button.dataset.day = id;
    button.setAttribute('aria-label', 'Ngày ' + formatDay(id));
    button.setAttribute('aria-pressed', edge || inside);
    if (edge) button.classList.add('range-edge');
    button.onclick = () => selectDay(id);
    days.append(button);
    date.setUTCDate(date.getUTCDate() + 1);
  }
}

function renderDates() {
  byId('clearDates').hidden = !draft.from;
  byId('calendarHint').textContent = draft.to ? 'Đã chọn ' + dateRange(draft.from, draft.to)
    : draft.from ? 'Chọn ngày kết thúc.' : 'Chọn ngày bắt đầu.';
}

byId('previousMonth').onclick = () => changeMonth(-1);
byId('nextMonth').onclick = () => changeMonth(1);
byId('clearDates').onclick = () => {
  draft.from = draft.to = '';
  renderDates();
  renderCalendar();
  byId('calendarHint').focus();
};

function openFilters() {
  draft = { region: criteria.region && { ...criteria.region }, from: criteria.from, to: criteria.to };
  visibleMonth = criteria.from.slice(0, 7) || demoMonth;
  renderRegion();
  renderDates();
  renderCalendar();
  byId('filters').showModal();
  byId('filters').querySelector('.filter-scroll').scrollTop = 0;
}
byId('filtersButton').onclick = openFilters;
byId('retryMap').onclick = () => {
  mapAvailable = true;
  renderRegion();
  map.focus();
};
byId('filterForm').onsubmit = (event) => {
  event.preventDefault();
  if (draft.from && !draft.to) {
    byId('calendarHint').textContent = 'Chọn ngày kết thúc hoặc bỏ khoảng ngày để tiếp tục.';
    byId('calendarHint').focus();
    return;
  }
  Object.assign(criteria, draft, { keyword: byId('keyword').value.trim() });
  byId('filters').close();
  search();
};
byId('search').onsubmit = (event) => {
  event.preventDefault();
  criteria.keyword = byId('keyword').value.trim();
  search();
};
function loadMore() {
  const current = request;
  const firstNew = limit;
  state = 'loading-more';
  render();
  window.setTimeout(() => {
    if (request !== current) return;
    limit += pageSize;
    state = '';
    render();
    byId('results').children[firstNew]?.focus();
  }, 280);
}
byId('more').onclick = loadMore;
document.querySelectorAll('[data-close]').forEach((button) => button.onclick = () => button.closest('dialog').close());
if (['filtered', 'invalid-region', 'empty'].includes(scene)) byId('keyword').value = criteria.keyword = 'ví';
if (['filtered', 'invalid-region', 'map-error'].includes(scene)) Object.assign(criteria, { region: { x: 176, y: 88, radius: 150 }, from: '2026-11-24', to: '2026-11-26' });
if (scene === 'empty') byId('keyword').value = criteria.keyword = 'tai nghe';
if (['loading', 'error', 'loading-more', 'more-error', 'cursor-error', 'invalid-region'].includes(scene)) state = scene;
render();
if (['area', 'outside-area', 'filters', 'time', 'date-error', 'map-error'].includes(scene)) openFilters();
if (scene === 'area' || scene === 'outside-area') setCenter(176, 88);
if (scene === 'outside-area') setCenter(10, 10);
if (scene === 'time') {
  draft.from = '2026-11-24';
  draft.to = '2026-11-27';
  renderDates();
  renderCalendar();
  byId('timeTitle').scrollIntoView({ block: 'start' });
}
if (scene === 'date-error') {
  draft.from = '2026-11-24';
  renderDates();
  renderCalendar();
  byId('filterForm').requestSubmit();
  byId('timeTitle').scrollIntoView({ block: 'start' });
}
if (scene === 'detail' || scene === 'unavailable') openPost(scene === 'detail' ? posts[0] : null);
