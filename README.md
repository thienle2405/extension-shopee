# Shopee Affiliate Scraper

Bộ cào dữ liệu sản phẩm từ **Shopee Affiliate Open API** (`api/v3/offer/product`)
bằng cách điều khiển một Chrome đã đăng nhập thật — vượt qua được yêu cầu
cookie login + chống bot mà gọi HTTP trực tiếp sẽ bị chặn.

---

## 1. Kiến trúc — 3 mảnh

| File | Vai trò | Chạy ở đâu |
|------|---------|-----------|
| `server.js` | WebSocket server **port 8080** — đóng vai **người môi giới (relay)** | Node.js (terminal) |
| `content.js` | **Chrome Extension** (background service worker) — thằng đi cào thật | Trong Chrome |
| `manifest.json` | Khai báo extension (quyền `tabs` + `debugger`, host `affiliate.shopee.vn`) | — |

> ⚠️ File tên `content.js` nhưng trong `manifest.json` được khai báo là
> `background.service_worker` → **nó là background worker, KHÔNG phải content script**.

---

## 2. Flow chạy

```
  [ wscat / Postman ]                                  ┌─ Chrome đã LOGIN affiliate.shopee.vn ─┐
        │  (1) gửi lệnh JSON                            │                                        │
        │  {"taskId":"t1","url":"shopee.vn/...-i.A.B"}  │                                        │
        ▼                                               │                                        ▼
  ┌──────────────┐   (2) relay lệnh y nguyên   ┌───────────────┐  (3) mở tab ẩn + gắn debugger (CDP)
  │  server.js   │ ──────────────────────────▶ │  content.js   │ ──────────────────────────────┐
  │   :8080      │                             │ (extension)   │                                │
  └──────────────┘                             └───────────────┘                                ▼
        ▲                                                          affiliate.shopee.vn/api/v3/offer/product
        │  (5) nhận SUCCESS → log ra Terminal 1      ┌───────────────┐  (4) bắt response body qua CDP
        └───────────────────────────────────────────│  content.js   │◀───────────────────────────┘
                                                     └───────────────┘
```

1. Client (wscat/Postman) gửi JSON `{taskId, url}` — `url` là link sản phẩm Shopee thường.
2. `server.js` thấy message có `url` mà chưa có `data` → **forward sang client KHÁC** (extension).
3. Extension bóc `item_id` từ URL → mở **tab ẩn** → attach **Chrome Debugger (CDP)** →
   điều hướng tới `affiliate.shopee.vn/offer/product_offer/<item_id>`.
4. Extension nghe network của tab đó, chờ đúng API `api/v3/offer/product`, lấy **response body** →
   bắn về server (`type: SUCCESS`) → detach debugger + đóng tab. Timeout 20s nếu không bắt được.
5. `server.js` log kết quả ra **Terminal 1**.

> 📌 Với code hiện tại, **data chỉ in ra Terminal 1 (cửa sổ server), KHÔNG trả về wscat**.

---

## 3. Yêu cầu

- Node.js (đã test trên v22) + npm
- Google Chrome
- 1 tài khoản **đã đăng nhập `affiliate.shopee.vn`**
- WS client để gửi lệnh: `wscat` (`npm i -g wscat`) hoặc Postman (WebSocket request)

---

## 4. Cài đặt (lần đầu)

```bash
cd extensions
npm install        # cài 'ws' (đã có package.json)
```

---

## 5. Chạy — theo ĐÚNG thứ tự

### Terminal 1 — Server (để chạy luôn, đừng tắt)

```bash
cd extensions
node server.js
```
→ Thấy `🚀 WebSocket Server đang chạy tại ws://localhost:8080`.

### Bước 2 — Nạp / Reload Extension

1. Mở `chrome://extensions`
2. Bật **Developer mode** (góc phải trên)
3. **Lần đầu**: bấm **Load unpacked** → chọn thư mục `extensions`
   **Các lần sau** (hoặc sau khi restart server): bấm nút **reload 🔄** trên ô extension
4. Đảm bảo Chrome này **đã đăng nhập `affiliate.shopee.vn`**

✅ Khi extension vào, **Terminal 1 in thêm dòng `✅ Có client kết nối`**.

### Terminal 2 — Gửi lệnh cào

**Cách interactive (khuyên dùng — đứng chờ data):**
```bash
wscat -c ws://localhost:8080
```
Sau khi hiện dấu `>`, **chỉ paste 1 dòng JSON** (KHÔNG gõ lệnh shell vào prompt này):
```json
{"taskId":"test-1","url":"https://shopee.vn/<ten-san-pham>-i.<shop_id>.<item_id>"}
```

**Cách một lệnh (gửi rồi thoát sau 30s):**
```bash
wscat -c ws://localhost:8080 -w 30 -x '{"taskId":"test-1","url":"https://shopee.vn/...-i.<shop_id>.<item_id>"}'
```
(JSON bọc trong **nháy đơn** để dấu nháy kép bên trong không lỗi.)

### Bước 4 — Xem kết quả ở **Terminal 1**

- `🎉 NHẬN DATA THÀNH CÔNG` + cục JSON  → cào OK
- `❌ LỖI ... Timeout: Không bắt được API sau 20s` → thường do **chưa login Shopee** / Shopee chặn
- `⚠️ Không có client nào để forward — EXTENSION CHƯA KẾT NỐI?` → extension chưa nối (xem Bước 2)

---

## 6. ⚠️ Quy tắc vàng & cạm bẫy

- **Thứ tự bắt buộc:** server chạy trước → extension nối sau → rồi mới gửi wscat.
- **Mỗi lần restart `server.js` phải reload lại extension** — kết nối cũ đứt, và service worker
  MV3 hay "ngủ" nên không tự reconnect đáng tin (dù `content.js` có retry sau 5s).
- **Phải login `affiliate.shopee.vn`** trên đúng profile Chrome đang chạy extension. Quên = Timeout.
- **Sửa `server.js` không tự áp dụng** — phải `Ctrl+C` rồi `node server.js` lại (code chạy trong RAM).
- Trong prompt `>` của wscat **chỉ paste JSON**, đừng gõ lệnh shell (sẽ gửi nhầm chuỗi rác sang server).
- URL hỗ trợ 3 dạng (`content.js` → `extractItemId`):
  `...-i.<shop_id>.<item_id>` · `/product/<shop_id>/<item_id>` · query `?item_id=...`

---

## 7. Lệnh kiểm tra nhanh (debug)

```bash
# Server có đang listen 8080 không?
ss -ltnp | grep -w 8080

# Extension Chrome đã nối vào 8080 chưa? (kết nối thường trực)
ss -tnp | grep -w 8080 | grep -i estab | grep -i chrome

# Xem console của extension: chrome://extensions → bấm link "service worker"
```

| Triệu chứng | Nguyên nhân | Cách xử lý |
|-------------|-------------|------------|
| wscat báo `Disconnected (code: 1006)` | Server chết (crash hoặc chưa chạy) | Chạy lại `node server.js`; xem log Terminal 1 |
| `EXTENSION CHƯA KẾT NỐI?` | Extension chưa nối lúc gửi lệnh | Reload extension, đợi thấy `✅ Có client kết nối` rồi mới gửi |
| Gửi xong "không thấy gì" trong wscat | Data in ở Terminal 1, không trả về wscat | Nhìn cửa sổ server |
| `Timeout: Không bắt được API sau 20s` | Chưa login Shopee / bị chặn / sai URL | Đăng nhập affiliate.shopee.vn, thử lại |
| Server không lên, lỗi `EADDRINUSE` | Port 8080 đang bị chiếm | `ss -ltnp \| grep 8080` tìm pid cũ, kill rồi chạy lại |

---

## 8. Ghi chú kỹ thuật

- `server.js` đã được làm **chống crash**: bọc `try/catch` quanh `JSON.parse`, có `ws.on('error')`
  và `wss.on('error')`, guard `payload.data` rỗng → 1 message rác không còn làm chết server.
- Server chỉ là relay đơn giản, **broadcast cho mọi client khác** → local nên chạy 1 wscat + 1 extension;
  đừng mở nhiều client cùng lúc kẻo nhiễu chéo.
- Server **không** gửi kết quả ngược về client gửi lệnh (chỉ `console.log`). Nếu muốn thấy data
  ngay trong cửa sổ wscat thì cần sửa server để forward `SUCCESS`/`ERROR` về client.
```
