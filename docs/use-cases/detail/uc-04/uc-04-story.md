# UC-04 · Story

Mục tiêu: Cho phép người dùng đã đăng nhập xem hồ sơ và tự cập nhật tên hiển thị, ảnh đại diện, mật khẩu. Thông tin liên hệ và dữ liệu nhận dạng không công khai; chỉ chủ tài khoản được xem và sửa hồ sơ
Người thực hiện: Người dùng đã đăng nhập. Admin chỉ truy cập khi được cấp quyền quản trị và có ghi nhật ký
Tiền điều kiện: Đã đăng nhập (UC02), tài khoản đã xác thực email (UC01), không bị khoá (UC02, UC27), Core cần kết nối tới máy chủ. Bản Android lưu hồ sơ và mật khẩu cục bộ.
Sự kiện kích hoạt: Người dùng mở "Hồ sơ", rồi chọn "Chỉnh sửa hồ sơ" hoặc "Đổi mật khẩu"
Luồng chính (đổi tên hiển thị, ảnh đại diện)
Hệ thống hiển thị hồ sơ của chính người dùng (ảnh, tên, email chỉ đọc)
Người dùng chọn "Chỉnh sửa hồ sơ", sửa tên và/hoặc chọn ảnh mới, rồi chọn "Lưu"
Máy chủ kiểm tra phiên, tình trạng khoá, tên hiển thị (1–50 ký tự, không chứa email, số điện thoại, số giấy tờ, liên kết) và ảnh (JPG/PNG/WEBP, ≤ 10 MB)
Hệ thống loại EXIF/GPS khỏi ảnh, lưu (hoặc lưu hết, hoặc không lưu gì), ghi nhật ký và báo "Đã cập nhật hồ sơ"
Luồng phụ và ngoại lệ
Đổi mật khẩu: nhập mật khẩu hiện tại, mật khẩu mới, nhập lại. Máy chủ kiểm tra mật khẩu hiện tại đúng, mật khẩu mới đạt chính sách, khác mật khẩu cũ, hai lần khớp. Sau đó lưu dạng băm, vô hiệu các phiên khác, gửi email bảo mật (UC20), ghi nhật ký
Huỷ chỉnh sửa: thoát không lưu, hỏi xác nhận nếu có thay đổi, dữ liệu giữ nguyên
Lỗi dữ liệu: tên hoặc ảnh không hợp lệ thì không lưu gì, nêu lý do. Ảnh lỗi thì tên đi kèm cũng không được lưu
Mật khẩu hiện tại sai 5 lần trong 15 phút: khoá thao tác đổi mật khẩu 15 phút; sửa tên và ảnh vẫn dùng được
Mất mạng hoặc lỗi máy chủ: không lưu, cho thử lại, giữ dữ liệu đã nhập
Phiên hết hạn hoặc tài khoản bị khoá giữa chừng: từ chối lưu, chuyển về đăng nhập hoặc báo bị khoá
Hai thiết bị cùng sửa: bản lưu sau được chấp nhận
Trạng thái sau khi hoàn tất
Thành công: tên, ảnh hoặc mật khẩu mới có hiệu lực. Ảnh công khai không còn EXIF/GPS. Nếu đổi mật khẩu, các phiên khác bị đăng xuất. Có bản ghi nhật ký
Thất bại hoặc huỷ: không có dữ liệu nào thay đổi
Tiêu chí chấp nhận
Người dùng chỉ xem và sửa được hồ sơ của chính mình; truy cập hồ sơ người khác bị từ chối
Người khác chỉ thấy tên hiển thị và ảnh đại diện, không thấy email, số điện thoại, dữ liệu nhận dạng
Tên hợp lệ được lưu và hiển thị; tên trống, sai độ dài hoặc chứa thông tin liên hệ bị từ chối kèm lý do
Ảnh hợp lệ thay ảnh cũ và không còn EXIF/GPS; ảnh sai định dạng, quá 10 MB hoặc hỏng bị từ chối, không lưu thay đổi nào
Đổi mật khẩu thành công khi nhập đúng mật khẩu hiện tại và mật khẩu mới hợp lệ; sau đó mật khẩu cũ không đăng nhập được
Sai mật khẩu hiện tại 5 lần trong 15 phút thì chặn đổi mật khẩu 15 phút, kể cả nhập đúng
Đổi mật khẩu xong: phiên trên thiết bị khác không dùng được, phiên hiện tại vẫn đăng nhập, tài khoản nhận email bảo mật không chứa mật khẩu
Không nơi nào lưu mật khẩu thô; mọi lần cập nhật và truy cập của Admin đều có nhật ký
Lỗi giữa lúc lưu không để hồ sơ ở trạng thái nửa chừng
Thao tác Lưu phản hồi trong 3 giây ở 95% lượt
