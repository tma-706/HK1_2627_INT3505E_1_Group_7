# UC16 – Duyệt yêu cầu nhận đồ

Sơ đồ nghiệp vụ gốc. Bước 2–8 được thực hiện bằng `listPostClaims` rồi `getClaim` khi người dùng mở một yêu cầu. Bước 10–17 và 22–23 dùng `decideClaim`. Core ghi hội thoại khi chấp nhận và ghi sự kiện vào outbox trong giao dịch quyết định. UC20 xử lý giao thông báo sau commit. [Đặc tả UC16](uc-16-spec.md) · [Sơ đồ nguồn](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)

![Sơ đồ trình tự UC16 – Duyệt yêu cầu nhận đồ](uc-16-sequence-original.jpg)
