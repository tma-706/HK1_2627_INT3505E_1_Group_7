# UC12 – Tìm kiếm và lọc bài đăng

Bản đối chiếu mã nguồn ngày 03/12/2026 trên worktree `implementation/core-api`, HEAD `56b5b630`. [Đặc tả UC12](uc-12-spec.md)

## Tìm bài nhặt công khai

```mermaid
sequenceDiagram
    actor U as Khách hoặc thành viên
    participant M as Mobile
    participant C as Core API
    participant D as PostgreSQL
    U->>M: Nhập từ khóa hoặc chọn khoảng ngày và vùng tròn
    M->>C: GET /api/v1/posts với type=found và tiêu chí đang áp dụng
    Note over C,D: Core còn nhận areaId để khớp mã khu vực chính xác
    alt Tham số, khoảng thời gian hoặc cursor không hợp lệ
        C-->>M: 400 INVALID_REQUEST
    else Tham số hợp lệ
        C->>D: Giới hạn found, open và visible
        C->>D: So chuỗi con trên tiêu đề và mô tả công khai, lọc occurredAt và areaId nếu có
        opt Có bộ ba tâm và bán kính
            C->>C: Chọn mã tiểu khu theo điểm đại diện và ràng buộc cursor với phiên bản hình học
            C->>D: Chỉ lấy bài có mã tiểu khu công khai khớp
        end
        C->>D: Đọc trang theo publishedAt và postId giảm dần cùng ảnh công khai
        alt Truy vấn thành công
            C-->>M: 200 items và nextCursor, kể cả kết quả rỗng
            M-->>U: Hiển thị kết quả theo truy vấn hiện hành
        else Lỗi phụ thuộc
            C-->>M: 503, có thể thử lại
        end
    end
    opt Tải trang tiếp
        M->>C: GET /api/v1/posts với cùng tham số và nextCursor
        C-->>M: 200 trang tiếp hoặc 400 nếu cursor sai hay lệch tham số
    end
    opt Mở kết quả theo UC13
        M->>C: GET /api/v1/posts/{postId}
        C-->>M: 200 chi tiết công khai hoặc 404 khi không còn khả dụng
    end
```

- `q` so chuỗi con không phân biệt hoa thường. `from` bao gồm cận đầu, `to` loại trừ cận cuối. Đổi tiêu chí thì bắt đầu từ trang đầu. Cursor ràng buộc với tham số lọc, thứ tự và kích thước trang. Tìm kiếm thực hiện qua truy vấn PostgreSQL, độc lập với đối sánh AI.
- Core nhận cả `searchLat`, `searchLng`, `searchRadiusM` theo bộ ba và ký cursor cùng phiên bản hình học. Dữ liệu mẫu có mã tiểu khu. Bài từ luồng xuất bản Found hiện chưa ghi tiểu khu, nên chỉ tham gia truy vấn tương ứng khi bỏ vòng tròn.
- `categoryId` vẫn tồn tại ở API để tương thích. Bước tải danh mục và bộ lọc loại bài trong bản gốc đã được bỏ khỏi luồng UC12.

## Nguồn

- [Ảnh sơ đồ gốc](uc-12-sequence-original.jpg) · [Tab sequence diagram trong Google Docs](https://docs.google.com/document/d/1sUPLgq-Ugn4T2OmtpGmVfY5bQ2HEt98omAPbA4RPYRU/edit?tab=t.ehymr1wwcdth)
- Mã Core API. [modules/posts/feed.ts](../../../../apps/core/src/modules/posts/feed.ts)
