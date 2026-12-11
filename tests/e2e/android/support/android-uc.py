"""Drive the staging APK against the isolated Core stack using Android accessibility labels."""

from functools import lru_cache
from datetime import date, timedelta
import json
import os
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import quote, urlsplit
from urllib.request import urlopen
from uuid import uuid4


PACKAGE = 'vn.campus.lostfound.staging'
WINDOW = '/sdcard/lf-staging-uc-window.xml'


def adb(*args):
    return subprocess.check_output(['adb', *args], text=True, encoding='utf-8', timeout=35).strip()


def hierarchy():
    try:
        if 'dumped to' not in adb('shell', 'uiautomator', 'dump', WINDOW):
            return []
        return list(ET.fromstring(adb('shell', 'cat', WINDOW)).iter('node'))
    except (ET.ParseError, subprocess.CalledProcessError):
        return []


def locate(label, *, prefix=False, editable=False, clickable=False):
    wanted = label.casefold()
    for node in hierarchy():
        if node.get('package') != PACKAGE or node.get('enabled') == 'false':
            continue
        if editable and node.get('class') != 'android.widget.EditText':
            continue
        if clickable and node.get('clickable') != 'true':
            continue
        labels = [node.get('text', '').casefold(), node.get('content-desc', '').casefold()]
        if wanted in labels or (prefix and any(value.startswith(wanted) for value in labels)):
            point = center(node)
            if point:
                return point
    return None


def center(node):
    bounds = node_bounds(node)
    if bounds:
        x1, y1, x2, y2 = bounds
        return (str((x1 + x2) // 2), str((y1 + y2) // 2))
    return None


def node_bounds(node):
    bounds = re.findall(r'\d+', node.get('bounds', ''))
    if len(bounds) == 4:
        x1, y1, x2, y2 = map(int, bounds)
        if x2 > x1 and y2 > y1:
            return x1, y1, x2, y2
    return None


def find(label, **options):
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        point = locate(label, **options)
        if point:
            return point
        time.sleep(.25)
    raise AssertionError(f'Cannot see {label!r} in the Android UI')


def tap(label, **options):
    adb('shell', 'input', 'tap', *find(label, **options))


def tap_in_list(label):
    tap_visible(label, prefix=True)


def tap_visible(label, *, edge=False, **options):
    for _ in range(6):
        point = locate(label, **options)
        if point:
            adb('shell', 'input', 'tap', *point)
            return
        swipe(True, edge=edge)
    tap(label, **options)


def back():
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')


@lru_cache(maxsize=1)
def display_size():
    sizes = re.findall(r'(\d+)x(\d+)', adb('shell', 'wm', 'size'))
    assert sizes, 'Cannot read Android display dimensions'
    return tuple(map(int, sizes[-1]))


def swipe(up, *, edge=False):
    width, height = display_size()
    x = str(width // (60 if edge else 2))
    lower, upper = str(height * 81 // 100), str(height * 26 // 100)
    adb('shell', 'input', 'swipe', x, lower if up else upper, x, upper if up else lower, '400')


def input_text(label, value):
    # Fixture inputs use only shell-safe ASCII. Android input encodes spaces as %s.
    assert re.fullmatch(r'[a-zA-Z0-9@. \-]+', value)
    tap(label, editable=True)
    deadline = time.monotonic() + 10
    while time.monotonic() < deadline:
        if any(node.get('class') == 'android.widget.EditText' and node.get('content-desc') == label
               and node.get('focused') == 'true' for node in hierarchy()):
            break
    else:
        raise AssertionError(f'Cannot focus {label!r} before typing')
    adb('shell', 'input', 'text', value.replace(' ', '%s'))
    for node in hierarchy():
        if node.get('class') != 'android.widget.EditText' or node.get('content-desc') != label:
            continue
        observed = node.get('text', '')
        if node.get('password') == 'true':
            assert len(observed) == len(value), 'Password entry was incomplete'
        else:
            assert observed == value, f'Text entry for {label!r} was incomplete'
        return
    raise AssertionError(f'Cannot verify text entry for {label!r}')


def open_as_guest():
    adb('shell', 'pm', 'clear', PACKAGE)
    launcher = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.MAIN',
                   '-c', 'android.intent.category.LAUNCHER', PACKAGE).splitlines()[-1]
    assert launcher.startswith(PACKAGE + '/')
    adb('shell', 'am', 'start', '-W', '-n', launcher)


def enter_credentials(email, password):
    input_text('Email', email)
    input_text('Mật khẩu', password)
    back()
    tap('Đăng nhập', clickable=True)


def login(email, password):
    open_as_guest()
    tap('Hồ sơ')
    enter_credentials(email, password)
    find('Yêu cầu của tôi')


def check_guest_login_and_resend(fixtures):
    resend = 'Gửi lại email xác thực'
    open_link = 'Nhập liên kết xác thực'

    def check_login_entry(label):
        tap(label)
        find('Email', editable=True)
        find('Mật khẩu', editable=True)
        swipe(True)
        find('Đăng nhập', clickable=True)
        assert locate(resend) is None, f'{label} showed resend before login was refused'
        assert locate(open_link) is None, f'{label} showed the verification link entry on login'

    open_as_guest()
    for label in ('Đăng bài', 'Tin nhắn', 'Hồ sơ'):
        check_login_entry(label)
        tap('Về bảng tin')

    tap('Đăng ký', clickable=True)
    input_text('Email', f'android-{uuid4().hex}@example.test')
    input_text('Mật khẩu', fixtures['password'])
    back()
    tap_visible('Đăng ký', clickable=True)
    find('Kiểm tra email')
    find(open_link, clickable=True)
    tap('Về bảng tin')

    for label in ('Hồ sơ', 'Tin nhắn'):
        check_login_entry(label)
        swipe(False)
        input_text('Mật khẩu', fixtures['password'])
        back()
        tap_visible('Đăng nhập', clickable=True)
        find('Chưa thể đăng nhập. Kiểm tra thông tin hoặc thử lại.')
        swipe(True)
        find(resend, clickable=True)
        assert locate(open_link) is None, 'Login refusal showed the verification link entry'
        if label == 'Hồ sơ':
            tap('Về bảng tin')

    tap(resend, clickable=True)
    find('Email', editable=True)
    assert locate('Mật khẩu', editable=True) is None, 'Resend form retained the password field'
    tap_visible('Gửi lại email', clickable=True)
    find('Kiểm tra email')
    tap_visible(open_link, clickable=True)
    find('Liên kết xác thực', editable=True)


def reset_link_from_mailbox(email):
    mailbox = os.getenv('LF_TEST_MAILBOX_URL', 'http://127.0.0.1:8025').rstrip('/')
    parsed = urlsplit(mailbox)
    assert parsed.scheme == 'http' and parsed.hostname == '127.0.0.1' and not parsed.path, 'Expected a local test mailbox'

    def read_json(path):
        with urlopen(mailbox + path, timeout=5) as response:
            return json.load(response)

    deadline = time.monotonic() + 20
    while time.monotonic() < deadline:
        for message in read_json('/api/v1/messages?limit=100')['messages']:
            if message['Subject'] != 'Đặt lại mật khẩu Campus Lost & Found':
                continue
            if not any(recipient['Address'] == email for recipient in message['To']):
                continue
            body = read_json('/api/v1/message/' + quote(message['ID'], safe=''))['Text']
            link = re.search(r'(?m)^campus-lost-found(?:-staging)?://reset-password/?#token=[A-Za-z0-9_-]{43}$', body)
            assert link, 'The test email did not contain an Android reset link'
            return link.group()
        time.sleep(.25)
    raise AssertionError('Password reset email did not arrive in the test mailbox')


def open_reset_link(link):
    # Keep the one-time link out of assertion output and captured command lines in test reports.
    try:
        launched = subprocess.run(['adb', 'shell', 'am', 'start', '-W', '-a', 'android.intent.action.VIEW',
                                   '-c', 'android.intent.category.BROWSABLE', '-d', link, '-p', PACKAGE],
                                  capture_output=True, text=True, encoding='utf-8', timeout=35)
    except subprocess.TimeoutExpired:
        raise AssertionError('Android timed out opening the reset link') from None
    assert launched.returncode == 0 and 'Error' not in launched.stdout, 'Android could not open the reset link'


def check_password_reset(fixtures):
    email = fixtures['resetMember']
    new_password = 'synthetic-android-reset-password'
    open_as_guest()
    tap('Hồ sơ')
    tap_visible('Quên mật khẩu?', clickable=True)
    input_text('Email', email)
    back()
    tap('Gửi yêu cầu', clickable=True)
    find('Kiểm tra email đặt lại mật khẩu')
    link = reset_link_from_mailbox(email)

    open_reset_link(link)
    find('Mật khẩu mới', editable=True)
    adb('shell', 'am', 'force-stop', PACKAGE)
    open_reset_link(link)
    input_text('Mật khẩu mới', new_password)
    input_text('Xác nhận mật khẩu mới', new_password)
    back()
    tap_visible('Đặt lại mật khẩu', clickable=True)
    find('Đã đặt lại mật khẩu')
    tap('Đăng nhập', clickable=True)
    enter_credentials(email, fixtures['password'])
    find('Email hoặc mật khẩu không đúng.')
    tap('Về bảng tin')
    tap('Hồ sơ')
    input_text('Mật khẩu', new_password)
    back()
    tap('Đăng nhập', clickable=True)
    find('Yêu cầu của tôi')


def review(post, answer):
    tap_in_list(post['title'])
    tap_in_list('Yêu cầu nhận đồ')
    tap('Mở yêu cầu, Đang chờ, gửi lúc ', prefix=True)
    find('Chi tiết yêu cầu')
    find(answer)


def drop_next_response(directory, path):
    (directory / 'response-dropped').unlink(missing_ok=True)
    (directory / 'drop-response').write_text(path, encoding='utf-8')


def check_review_and_return(directory, fixtures):
    approved, rejected = fixtures['approved'], fixtures['rejected']
    login(fixtures['owner'], fixtures['password'])
    review(rejected, fixtures['answer'])
    tap('Từ chối')
    find('Từ chối yêu cầu?')
    tap('Quay lại', clickable=True)
    find('Đang chờ')
    tap('Từ chối')
    find('Từ chối yêu cầu?')
    tap('Từ chối')
    find('Đã từ chối')
    back()
    find('Yêu cầu nhận đồ')
    swipe(False)
    find('Mở yêu cầu, Đã từ chối, gửi lúc ', prefix=True)
    for _ in range(12):
        swipe(True)
        if any(node.get('content-desc', '').startswith('Mở yêu cầu, Đã rút, gửi lúc ') for node in hierarchy()):
            break
    find('Mở yêu cầu, Đã rút, gửi lúc ', prefix=True)
    back()
    find(rejected['title'])
    tap('Quay lại')
    swipe(False)
    print('UC16 rejection, dialog cancellation, accessible row, refresh, pagination and Back passed.', flush=True)

    review(approved, fixtures['answer'])
    tap('Chấp nhận')
    find('Chấp nhận yêu cầu?')
    drop_next_response(directory, f"/api/v1/posts/{approved['postId']}/claims/{approved['claimId']}/decisions")
    tap('Chấp nhận')
    find('Chưa xác nhận được kết quả. Hãy kiểm tra trạng thái yêu cầu.')
    find('Đã chấp nhận')
    assert (directory / 'response-dropped').is_file(), 'Approval response was not dropped after Core committed'
    tap('Trò chuyện')
    find(fixtures['answer'])
    tap('Trao trả')
    tap('Tôi đã trả đồ')
    find('Bạn đã trả đồ cho người mất?')
    tap('Xác nhận')
    find('Chờ xác nhận trao trả')
    find('Đang chờ người mất xác nhận đã nhận đồ.')
    assert locate('Xác nhận tôi đã trả đồ', clickable=True) is None
    print('UC16 recovered the committed approval after network loss and opened its conversation.', flush=True)

    login(fixtures['partner'], fixtures['password'])
    tap('Tin nhắn')
    # Starting the return updates the target's conversation. Use the first Found conversation.
    tap('Mở hội thoại, Yêu cầu nhận đồ, ', prefix=True)
    find(fixtures['answer'])
    tap('Trao trả')
    drop_next_response(directory, f"/api/v1/posts/{approved['postId']}/return-confirmations")
    tap('Xác nhận tôi đã nhận lại đồ')
    find('Chưa xác định được kết quả. Vuốt xuống để làm mới.')
    assert (directory / 'response-dropped').is_file(), 'Return confirmation response was not dropped after Core committed'
    swipe(False)
    find('Đã trao trả')
    tap('Quay lại')
    find('Hội thoại chỉ đọc.')
    print('UC10 recovered the second account’s confirmation after network loss and chat became read-only.', flush=True)


def check_notifications(fixtures):
    login(fixtures['owner'], fixtures['password'])
    tap('Tin nhắn')
    tap('Thông báo')
    prefix = 'Yêu cầu nhận đồ mới · '
    find(prefix, prefix=True)
    for _ in range(10):
        labels = list(dict.fromkeys(
            label for node in hierarchy() if node.get('package') == PACKAGE and center(node)
            for label in (node.get('content-desc', ''), node.get('text', '')) if label.startswith(prefix)
        ))
        if len(labels) >= 2:
            break
        swipe(False)
    else:
        raise AssertionError('The two claim notifications did not appear')

    for label, answer in zip(labels[:2], (fixtures['secondNoticeAnswer'], fixtures['answer'])):
        tap(label)
        find('Chi tiết yêu cầu')
        find(answer)
        find('Chấp nhận', clickable=True)
        back()
        find('Thông báo')

    login(fixtures['partner'], fixtures['password'])
    tap('Tin nhắn')
    tap('Thông báo')
    tap('Nhắc xác nhận trao trả', prefix=True)
    find('Chờ xác nhận trao trả')
    find('Xác nhận tôi đã nhận lại đồ', clickable=True)
    print('UC20 opened the pending request from the recipient notification list.', flush=True)


def check_chat(directory, fixtures):
    login(fixtures['chatPartner'], fixtures['password'])
    tap('Tin nhắn')
    tap('Mở hội thoại, Yêu cầu nhận đồ, ', prefix=True)
    find(fixtures['chatMessage'])
    assert locate('Gửi tin nhắn', clickable=True) is None, 'Empty message was enabled'
    tap('Báo cáo tin nhắn', clickable=True)
    find('Lý do báo cáo')
    assert locate('Gửi báo cáo', clickable=True) is None, 'Report was enabled without a reason'
    tap('Tin nhắn rác')
    tap('Gửi báo cáo', clickable=True)
    find('Đã tiếp nhận báo cáo')
    find('Mã biên nhận ', prefix=True)
    tap('Về hội thoại', clickable=True)

    message = 'Minh se den luc ba gio'
    input_text('Tin nhắn', message)
    back()
    drop_next_response(directory, f"/api/v1/conversations/{fixtures['chatId']}/messages")
    tap('Gửi tin nhắn', clickable=True)
    find('Chưa xác nhận được tin đã gửi. Hãy tải lại và kiểm tra lịch sử trước khi soạn tin mới.')
    assert (directory / 'response-dropped').is_file(), 'Message response was not dropped after Core committed'
    find(message)
    tap('Soạn tin mới', clickable=True)
    find('Tin nhắn', editable=True)


def check_feed_recovery(directory, fixtures):
    retry = directory / 'fail-next-read'
    retry.write_text('/api/v1/posts', encoding='utf-8')
    try:
        open_as_guest()
        find('Chưa tải được bảng tin.')
        assert not retry.exists(), 'Initial feed request was not failed by the proxy'
        tap('Thử lại', clickable=True)
        find(fixtures['claimTitle'], prefix=True)
    finally:
        retry.unlink(missing_ok=True)


def check_discovery_and_claim(directory, fixtures):
    open_as_guest()
    tap('Tìm bài đăng', clickable=True)
    input_text('Từ khóa', fixtures['searchTerm'])
    back()
    tap('Tìm', clickable=True)
    tap_in_list(fixtures['claimTitle'])
    find('Chi tiết bài')
    tap('Quay lại kết quả', clickable=True)
    find('Tìm bài đăng')
    find(fixtures['claimTitle'], prefix=True)
    tap('Bộ lọc', clickable=True)
    tap('Hủy chỉnh sửa bộ lọc', clickable=True)
    find(fixtures['claimTitle'], prefix=True)
    tap_in_list(fixtures['claimTitle'])
    tap('Gửi yêu cầu nhận đồ', clickable=True)
    enter_credentials(fixtures['partner'], fixtures['password'])
    find(fixtures['claimTitle'])
    find('Chi tiết bài')
    retry = directory / 'fail-next-read'
    retry.write_text(f"/api/v1/posts/{fixtures['claimPostId']}/claim-questions", encoding='utf-8')
    tap('Gửi yêu cầu nhận đồ', clickable=True)
    find('Chưa tải được câu hỏi. Vuốt xuống để thử lại.')
    assert not retry.exists(), 'Claim question read was not failed by the proxy'
    swipe(False)
    find(fixtures['claimQuestions'][0], editable=True)
    assert locate('Gửi yêu cầu', clickable=True) is None, 'Empty claim was enabled'
    for question in fixtures['claimQuestions']:
        input_text(question, fixtures['answer'])
        back()
    drop_next_response(directory, f"/api/v1/posts/{fixtures['claimPostId']}/claims")
    tap('Gửi yêu cầu', clickable=True)
    find('Chưa rõ yêu cầu đã được gửi hay chưa. Hãy kiểm tra trong Yêu cầu của tôi.')
    assert (directory / 'response-dropped').is_file(), 'Claim response was not dropped after Core committed'
    tap('Yêu cầu của tôi', clickable=True)
    tap('Yêu cầu cho bài đang xem, Đang chờ, ', prefix=True)
    find('Chi tiết yêu cầu')
    find(fixtures['answer'])
    print('UC15 recovered the committed claim after network loss from the sender history.', flush=True)


def choose_location(is_lost):
    find('Phóng to bản đồ', clickable=True)
    for node in hierarchy():
        if node.get('package') == PACKAGE and node.get('resource-id', '').rsplit('/', 1)[-1] == 'campus-map':
            bounds = node_bounds(node)
            if bounds:
                left, top, right, bottom = bounds
                # The default camera reserves space for the controls on the east side.
                adb('shell', 'input', 'tap', str(left + (right - left) * 42 // 100), str((top + bottom) // 2))
                return
    raise AssertionError('Cannot locate the campus map in the Android UI')


def choose_past_datetime(label, days_ago):
    today = date.fromisoformat(adb('shell', 'date', '+%Y-%m-%d'))
    day = today - timedelta(days=days_ago)
    tap_visible(f'Ngày · {label} · Chưa chọn', clickable=True, edge=True)
    if today.month != day.month:
        tap('Tháng trước', clickable=True)
    tap(f'Ngày {day.day} tháng {day.month} năm {day.year}', clickable=True)
    tap_visible(f'Giờ · {label} · Chưa chọn', clickable=True, edge=True)
    tap('Xong', clickable=True)


def add_fixture_photo():
    tap_visible('Thêm ảnh', clickable=True, edge=True)
    deadline = time.monotonic() + 25
    while time.monotonic() < deadline:
        for node in hierarchy():
            if not (node.get('resource-id', '').endswith(':id/icon_thumbnail')
                    or node.get('content-desc', '').startswith('Photo taken on')):
                continue
            point = center(node)
            if point:
                adb('shell', 'input', 'tap', *point)
                tap_system_photo_confirm()
                find('Ảnh đã chọn 1')
                return
        time.sleep(.25)
    raise AssertionError('Cannot find the fixture photo in the Android photo picker')


def tap_system_photo_confirm():
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        for node in hierarchy():
            if node.get('enabled') == 'true' and (node.get('resource-id', '').endswith(':id/button_add')
                    or re.fullmatch(r'Done|Add(?: \(\d+\))?', node.get('text', ''))):
                point = center(node)
                if point:
                    adb('shell', 'input', 'tap', *point)
                    return
        time.sleep(.25)
    raise AssertionError('Cannot confirm the selected Android photo')


def check_publication(directory, fixtures, post_type):
    is_lost = post_type == 'lost'
    title = fixtures[post_type + 'Title']
    login(fixtures['owner'], fixtures['password'])
    tap('Đăng bài', clickable=True)
    tap('Báo mất' if is_lost else 'Báo nhặt', clickable=True)

    input_text('Tiêu đề', title)
    input_text('Mô tả', 'Day la bai dang thu nghiem Android')
    back()
    choose_location(is_lost)
    for label, days_ago in (('Từ', 2), ('Đến', 1)) if is_lost else (('nhặt đồ', 1),):
        choose_past_datetime(label, days_ago)
    add_fixture_photo()
    if is_lost:
        tap('Xem trước', clickable=True)
        find('VNU Xuân Thủy · Bán kính ', prefix=True)
        tap_visible('Xác nhận báo mất', clickable=True)
        find('Đã lưu bài báo mất')
    else:
        tap('Tiếp tục', clickable=True)
        input_text('Câu hỏi 1', 'Ben trong co dau hieu nao')
        back()
        tap_visible('Xem trước', clickable=True)
        tap('Đăng bài', clickable=True)
        find('Bài báo nhặt đã được đăng.')
    tap_visible('Xem bài của tôi', clickable=True)
    find(title)

    subprocess.run(['node', str(Path(__file__).with_name('verify-android-publication.mjs')),
                    str(directory / 'fixtures.json'), post_type], check=True, timeout=35)


def save_failure_screenshot(report_path, test_id):
    if report_path is None:
        return
    try:
        shot = subprocess.check_output(['adb', 'exec-out', 'screencap', '-p'], timeout=10)
        report_path.with_name(f'android-uc-{test_id}-failure.png').write_bytes(shot)
    except (OSError, subprocess.SubprocessError):
        print('Could not capture Android failure screenshot.', flush=True)


def main(directory, report_path=None):
    fixtures = json.loads((directory / 'fixtures.json').read_text(encoding='utf-8'))
    cases = [
        (('UC02',), 'Đăng nhập từ ba lối của khách và gửi lại email sau 403',
         lambda: check_guest_login_and_resend(fixtures)),
        (('UC03',), 'Nhận email, mở liên kết và đăng nhập bằng mật khẩu mới', lambda: check_password_reset(fixtures)),
        (('UC11',), 'Phục hồi lỗi tải bảng tin', lambda: check_feed_recovery(directory, fixtures)),
        (('UC10', 'UC16'), 'Duyệt và trao trả', lambda: check_review_and_return(directory, fixtures)),
        (('UC20',), 'Mở đúng yêu cầu nhận đồ và nhắc trao trả', lambda: check_notifications(fixtures)),
        (('UC19',), 'Báo cáo và đối chiếu tin đã gửi', lambda: check_chat(directory, fixtures)),
        (('UC12', 'UC13', 'UC15'), 'Tìm bài và gửi yêu cầu', lambda: check_discovery_and_claim(directory, fixtures)),
        (('UC05',), 'Đăng bài Lost riêng tư có ảnh và vị trí', lambda: check_publication(directory, fixtures, 'lost')),
        (('UC06', 'UC07'), 'Đăng bài Found có ảnh, vị trí và câu hỏi',
         lambda: check_publication(directory, fixtures, 'found')),
    ]
    selected = set(os.getenv('LF_ANDROID_TEST_CASES', '').split())
    known = {uc for ids, _, _ in cases for uc in ids}
    assert selected <= known, 'Unknown Android cases: ' + ', '.join(sorted(selected - known))
    if report_path:
        report_path.parent.mkdir(parents=True, exist_ok=True)
    results = []
    for ids, title, check in cases:
        if selected and not selected.intersection(ids):
            continue
        name = '/'.join(ids) + ' · ' + title
        try:
            check()
        except (AssertionError, subprocess.SubprocessError) as error:
            results.append({'useCases': ids, 'name': name, 'status': 'fail'})
            print(f'{name} FAIL: {error}', flush=True)
            save_failure_screenshot(report_path, ids[0])
        else:
            results.append({'useCases': ids, 'name': name, 'status': 'pass'})
            print(f'{name} PASS', flush=True)
    if report_path:
        report_path.write_text(json.dumps(results, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
    failures = [result['name'] for result in results if result['status'] == 'fail']
    assert not failures, 'Android cases failed: ' + ', '.join(failures)


if __name__ == '__main__':
    main(Path(sys.argv[1]), Path(sys.argv[2]) if len(sys.argv) > 2 else None)
