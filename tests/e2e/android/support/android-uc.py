"""Drive the staging APK against the isolated Core stack using Android accessibility labels."""

import json
import re
import subprocess
import sys
import time
import xml.etree.ElementTree as ET
from pathlib import Path


PACKAGE = 'vn.campus.lostfound.staging'
WINDOW = '/sdcard/lf-staging-uc-window.xml'


def adb(*args):
    return subprocess.check_output(['adb', *args], text=True, encoding='utf-8', timeout=35).strip()


def hierarchy():
    try:
        adb('shell', 'uiautomator', 'dump', WINDOW)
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
            bounds = re.findall(r'\d+', node.get('bounds', ''))
            if len(bounds) == 4:
                x1, y1, x2, y2 = map(int, bounds)
                if x2 > x1 and y2 > y1:
                    return (str((x1 + x2) // 2), str((y1 + y2) // 2))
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
    for _ in range(6):
        point = locate(label, prefix=True)
        if point:
            adb('shell', 'input', 'tap', *point)
            return
        swipe(True)
    tap(label, prefix=True)


def back():
    adb('shell', 'input', 'keyevent', 'KEYCODE_BACK')


def swipe(up):
    lower, upper = '1190', '370'
    adb('shell', 'input', 'swipe', '350', lower if up else upper, '350', upper if up else lower, '400')


def input_text(label, value):
    tap(label, editable=True)
    # Fixture email and password use only shell-safe ASCII characters.
    assert re.fullmatch(r'[a-zA-Z0-9@.\-]+', value)
    adb('shell', 'input', 'text', value)


def login(email, password):
    adb('shell', 'pm', 'clear', PACKAGE)
    launcher = adb('shell', 'cmd', 'package', 'resolve-activity', '--brief', '-a', 'android.intent.action.MAIN',
                   '-c', 'android.intent.category.LAUNCHER', PACKAGE).splitlines()[-1]
    assert launcher.startswith(PACKAGE + '/')
    adb('shell', 'am', 'start', '-W', '-n', launcher)
    tap('Hồ sơ')
    input_text('Email', email)
    input_text('Mật khẩu', password)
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


def main(directory):
    fixtures = json.loads((directory / 'fixtures.json').read_text(encoding='utf-8'))
    approved, rejected = fixtures['approved'], fixtures['rejected']
    login(fixtures['owner'], fixtures['password'])
    review(rejected, fixtures['answer'])
    tap('Từ chối')
    find('Từ chối yêu cầu?')
    back()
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
    tap('Đã trao trả')
    find('Bạn đã trao hoặc nhận đồ?')
    tap('Xác nhận')
    find('Chờ xác nhận trao trả')
    print('UC16 recovered the committed approval after network loss and opened its conversation.', flush=True)

    login(fixtures['partner'], fixtures['password'])
    tap('Tin nhắn')
    tap('Mở hội thoại, Yêu cầu nhận đồ, ', prefix=True)
    find(fixtures['answer'])
    tap('Trao trả')
    drop_next_response(directory, f"/api/v1/posts/{approved['postId']}/return-confirmations")
    tap('Xác nhận đã nhận hoặc trao đồ')
    find('Chưa xác định được kết quả. Vuốt xuống để làm mới.')
    assert (directory / 'response-dropped').is_file(), 'Return confirmation response was not dropped after Core committed'
    swipe(False)
    find('Đã trao trả')
    tap('Quay lại')
    find('Hội thoại chỉ đọc.')
    print('UC10 recovered the second account’s confirmation after network loss and chat became read-only.', flush=True)


if __name__ == '__main__':
    main(Path(sys.argv[1]))
