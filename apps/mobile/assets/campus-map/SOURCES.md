# Nền OpenFreeMap đi kèm APK Android

`campus.pmtiles` chứa 22 tile vector z12–14 trích từ gói PMTiles OpenFreeMap `20261122_124456_pt` quanh VNU Xuân Thủy. Dữ liệu từ OpenStreetMap theo giấy phép ODbL, sử dụng lược đồ OpenMapTiles. `style.json` định nghĩa nền bản đồ đóng gói trong ứng dụng. Mobile dùng đường bao OpenStreetMap 1582527687 v1 để che nền ngoài campus. [Đường bao dùng trong ứng dụng](https://www.openstreetmap.org/way/1582527687/history/1) [OpenFreeMap · Full planet downloads](https://github.com/hyperknot/openfreemap#full-planet-downloads) · [OpenMapTiles](https://openmaptiles.org/) · [OpenStreetMap · ODbL](https://www.openstreetmap.org/copyright)

Phông Noto Sans Regular lấy từ kho glyph của OpenFreeMap. Các dải Unicode đóng gói bao phủ chữ Latin và dấu tiếng Việt. Giấy phép SIL Open Font License 1.1 đi kèm trong [fonts/OFL.txt](fonts/OFL.txt).

Nhãn tòa nhà được đóng gói cùng ứng dụng và hiện từ mức zoom 17 khi có đủ chỗ. Ở mức này, lớp nhãn tổng quan của nền được ẩn để ưu tiên mã và tên từng tòa. File [campus-building-labels.ts](../../src/features/geo/campus-building-labels.ts) ghi ID way hoặc relation OpenStreetMap của từng tòa để đối chiếu vị trí. [Sơ đồ ULIS](https://ulis.vnu.edu.vn/files/uploads/2025/05/SDTong_2025.pdf) · [C1T](https://lic-demo.vnu.edu.vn/about) · [E3](https://uet.vnu.edu.vn/en/address/) · [E5 và G7](https://vnu.edu.vn/truong-quoc-te-vnu-is-post69.html) · [Sunwah](https://vnu.edu.vn/dhqghn-to-chuc-cac-hoat-dong-nghien-cuu-khoa-hoc-sinh-vien-cap-dhqghn-nam-2026-tu-ngay-19-den-21-10-post40697.html) · [Y1](https://ump.vnu.edu.vn/index.html/uploads/PhotoAlbum/2023_10_22_12_32_37/Uploads/Article/Ngoclinh.ump/2026_10/acategory-khoa-truc-thuoc-3561-1.html)

- **A5–A7, B1, C1–C6, D1–D2, E2–E4, G2, G4–G6, G8 và 14A–14D.** Đối chiếu mã và vị trí tương đối theo sơ đồ toàn khu, với hình dạng các khối nhà của OpenStreetMap. Các mã nhà giúp nhận diện công trình qua nhiều thời kỳ sử dụng. [Sơ đồ ĐH Công nghệ, trang 14](https://www.fit.uet.vnu.edu.vn/dmss2016/files/DMSS2016-Information.pdf#page=14) · [Quy định mã công trình của ĐHQGHN](https://cdnportal.vnu.edu.vn/data/upload/vanban/2012/08/28/2012_05_02-1384_DHQGHN-KHTC_Quy-dinh-quan-ly-danh-ma-so-chuong-trinh-vat-kien-truc.pdf#page=2)
- **C3, C6, E4 và Y2.** Tên hoặc đơn vị hiển thị trên nhãn được đối chiếu riêng. [Sơ đồ ULIS 2025](https://ulis.vnu.edu.vn/files/uploads/2025/05/SDTong_2025.pdf) · [Hội trường Vũ Đình Liên, tòa C6](https://ulis.vnu.edu.vn/thong-bao-ve-ulis-japan-day-2024/) · [ĐH Kinh tế, nhà E4](https://ueb.vnu.edu.vn/Sinh-Vien-Hoc-Vien/UEB/thong-tin-chung/1779/1786/1822) · [ĐH Y Dược, nhà Y2](https://ump.vnu.edu.vn/article-trung-tam-dao-tao-theo-nhu-cau-xa-hoi-19712-19713.html)

Chỉ gắn nhãn khi đối chiếu được khối nhà cụ thể trong đường bao. Ví dụ, sơ đồ ULIS có tên B2 nhưng vị trí theo sơ đồ cũ chưa khớp với khối nhà trong dữ liệu bản đồ đóng gói.

Từ thư mục này, dùng PMTiles CLI để tạo lại vùng từ bản phát hành công khai và kiểm tra cấu trúc gói. [PMTiles CLI](https://docs.protomaps.com/pmtiles/cli)

```sh
pmtiles extract https://btrfs.openfreemap.com/areas/planet/20261122_124456_pt/tiles.pmtiles \
  campus.pmtiles --bbox=105.750,21.005,105.814,21.068 --minzoom=12 --maxzoom=14 --download-threads=3 --overfetch=0.05
pmtiles verify campus.pmtiles
```

Khi cập nhật snapshot, kiểm tra khung zoom và vùng kéo của camera trong `OpenFreeMap.tsx`, tên đường tiếng Việt và thao tác chọn vùng trên APK khi ngắt mạng để kiểm tài nguyên bản đồ đóng gói.
