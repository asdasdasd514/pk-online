# PokeWeb Online (Giai đoạn 1 — Local Test)

Web chơi chung ROM Pokémon **GBA & NDS** (hỗ trợ mọi ROM gốc, ROM Hack & Fakemon) ngay trên trình duyệt.

## Tính năng hiện có (Giai đoạn 1)
- Upload bất kỳ file ROM `.gba`, `.nds`, `.gb`, `.gbc`, `.zip` để tạo phòng chơi chung.
- Chạy game ngay trên trình duyệt bằng **EmulatorJS** (mGBA cho GBA, DeSmuME / melonDS cho NDS).
- **Phòng chơi chung & Link mời**: Copy link mời gửi bạn bè vào cùng phòng.
- **Chat realtime** & danh sách Trainer đang online.
- **Spectate (Xem màn hình nhau)** trực tiếp trong phòng.
- **Cloud Save**: Lưu và tự động nạp lại file `.sav` theo từng phòng & tên Trainer, kèm nút tải/nạp `.sav` thủ công.

## Cách chạy trên Local
```bash
npm install
npm start
```
Sau đó mở trình duyệt tại: `http://localhost:3000`

### Cách test nhiều người trên 1 máy
Mở thêm 1 tab ẩn danh (Incognito) hoặc trình duyệt khác vào `http://localhost:3000`, đổi tên Trainer khác rồi vào cùng Mã phòng để test **Chat** và **Xem màn hình (Spectate)**.

## Lộ trình tiếp theo (Giai đoạn 2)
- Tích hợp **Link Server** (chạy `mGBA` cho GBA & `melonDS` cho NDS ở backend) để **PvP & Trade** trực tiếp qua trình duyệt và tự đồng bộ `.sav`.
