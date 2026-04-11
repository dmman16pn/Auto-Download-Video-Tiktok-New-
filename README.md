# Auto Download TikTok Video → Google Drive

Tự động quét kênh TikTok `@khosishinsu` mỗi **2 giờ**, tải video HD (no watermark) mới và upload lên Google Drive, đồng thời cập nhật vào Google Sheet.

## Kiến trúc

```
GitHub Actions (cron 2h/lần)
         │  HTTPS GET ?token=...
         ▼
Apps Script Web App   ──►  RapidAPI (tiktok-video-no-watermark10)
         │                        │
         │                        ▼
         │                 danh sách video HD
         ▼
Google Sheet (so sánh video_id)
         │
         ▼ (video mới)
Download .mp4 → Upload Google Drive → Ghi dòng mới vào Sheet
```

- **Apps Script** xử lý toàn bộ logic (không cần Service Account).
- **GitHub Actions** chỉ đóng vai trò cron, gọi URL Web App của Apps Script.

## Cấu trúc thư mục

```
.
├── apps-script/
│   ├── Code.gs              # Toàn bộ logic (web app + scrape + drive)
│   └── appsscript.json      # Manifest (scope OAuth, timezone, webapp config)
├── .github/workflows/
│   └── trigger-scraper.yml  # Cron 2 giờ/lần
└── README.md
```

## Cấu hình trong `apps-script/Code.gs`

Mở file `apps-script/Code.gs`, kiểm tra block `CONFIG`:

| Key | Mô tả | Đã điền |
|---|---|---|
| `TIKTOK_USER` | Username TikTok cần quét | `@khosishinsu` |
| `RAPIDAPI_HOST` | Host RapidAPI | `tiktok-video-no-watermark10.p.rapidapi.com` |
| `RAPIDAPI_KEY` | API Key RapidAPI | đã điền |
| `RAPIDAPI_PATH` | Endpoint list user posts | `/index/Tiktok/getUserPost` ⚠️ **xem ghi chú dưới** |
| `SHEET_ID` | ID của Google Sheet | `1anLTmbZpDj5jNDGWI6lxu60qt1IeZq7WiC1cEMIeuJU` |
| `SHEET_GID` | GID tab cần ghi (0 = tab đầu tiên) | `0` |
| `DRIVE_FOLDER_ID` | ID folder Drive nhận video | `1lwLPUDT6sJfB32PoiaG8JeVuDiXlqhs` |
| `WEBAPP_SECRET` | Mật khẩu để bảo vệ Web App | **⚠️ ĐỔI chuỗi này** |
| `MAX_DOWNLOADS_PER_RUN` | Max video xử lý mỗi lần (tránh timeout 6 phút) | `8` |

### ⚠️ Ghi chú về endpoint TikTok

Trong screenshot bạn gửi, endpoint `get user post videos` URL có hiển thị nhưng mình không đọc rõ 100%. Mình đang set mặc định `/index/Tiktok/getUserPost`. Nếu chạy lỗi **HTTP 404**, mở RapidAPI, copy path chính xác từ tab **Code Snippets** (phần giữa host và `?`) và thay vào `CONFIG.RAPIDAPI_PATH`.

Các ứng cử viên phổ biến:
- `/index/Tiktok/getUserPost`
- `/index/Tiktok/getUserPostVideos`
- `/index/Tiktok/getPostUser`

## Cấu trúc Google Sheet

Tab sử dụng: **`TikTok_Checkpoint`** (gid `1792720372`).

Cấu trúc cột (khớp sheet hiện tại):

| A | B | C | D | E |
|---|---|---|---|---|
| `channel_name` | `video_id` | `video_title` | `file_name` | `updated_at` |

Ví dụ dòng dữ liệu:

| channel_name | video_id | video_title | file_name | updated_at |
|---|---|---|---|---|
| khosishinsu | 7627071195330143253 | Nóng 40 độ cặp đôi cùng | 2026-04-11_Nóng 40 độ cặp đôi cùng | 2026-04-11 02:00:19 |

- **`video_id`** là khóa so sánh để biết video đã có hay chưa.
- **`file_name`** có format `YYYY-MM-DD_<video_title>` (ngày lấy theo múi giờ `Asia/Ho_Chi_Minh`, lúc script chạy).
- Tên file video trên Drive = `file_name` + `.mp4`.
- Nếu sheet trống, script tự tạo 5 header trên. Nếu header khác thứ tự, script vẫn map đúng theo tên.

---

## Hướng dẫn triển khai (lần đầu)

### Bước 1 — Tạo Apps Script project

1. Mở Google Sheet: https://docs.google.com/spreadsheets/d/1TOVmgeljzj17yxA0v4BUBXQTjX9Unhi98IB_-dtJKuQ/edit
2. Menu **Extensions → Apps Script**.
3. Trong Apps Script editor, xóa nội dung mặc định của `Code.gs`, dán nội dung từ [`apps-script/Code.gs`](apps-script/Code.gs).
4. Bấm biểu tượng bánh răng **Project Settings** (bên trái) → tick **"Show appsscript.json manifest file"**.
5. Mở `appsscript.json`, dán nội dung từ [`apps-script/appsscript.json`](apps-script/appsscript.json).
6. Save.

### Bước 2 — Đổi `WEBAPP_SECRET`

Trong `Code.gs`, đổi dòng:
```js
WEBAPP_SECRET: 'CHANGE_ME_RANDOM_STRING_xyz_2026',
```
thành chuỗi ngẫu nhiên của riêng bạn (ví dụ chạy `openssl rand -hex 24` hoặc tự gõ 30+ ký tự random).

### Bước 3 — Chạy thử

1. Trong dropdown function ở thanh công cụ, chọn **`debugFetchSample`** → Run.
2. Lần đầu Apps Script sẽ yêu cầu cấp quyền (Authorize) cho Google Sheets, Drive, URL Fetch. Chọn tài khoản Google của bạn → Advanced → Go to project → Allow.
3. Xem Logs (menu **View → Logs**). Nếu in ra JSON 1 video → endpoint hoạt động.
4. Nếu báo lỗi `HTTP 404`, sửa `CONFIG.RAPIDAPI_PATH` theo ghi chú ở trên.
5. Sau khi `debugFetchSample` chạy OK, chọn **`manualRun`** → Run → xem Logs. Mở Sheet và Drive folder kiểm tra kết quả.

### Bước 4 — Deploy dạng Web App

1. Bấm **Deploy → New deployment**.
2. Icon bánh răng cạnh "Select type" → chọn **Web app**.
3. Điền:
   - **Description**: `TikTok Scraper v1`
   - **Execute as**: **Me (your email)**
   - **Who has access**: **Anyone**
4. Bấm **Deploy**. Lần đầu sẽ hỏi quyền lần nữa, cấp xong thì Apps Script hiện **Web app URL** dạng:
   ```
   https://script.google.com/macros/s/AKfycby.............../exec
   ```
5. **Copy URL này**. Đây là `APPS_SCRIPT_URL`.

> Mỗi khi bạn sửa code, phải **Deploy → Manage deployments → (icon bút)** và bấm **Deploy** lại (chọn New version) để URL cũ chạy code mới.

### Bước 5 — Test Web App

Trên trình duyệt (hoặc curl), mở:
```
https://script.google.com/macros/s/<DEPLOY_ID>/exec?token=<WEBAPP_SECRET>
```
Phải trả về JSON dạng:
```json
{
  "ok": true,
  "tiktok_user": "@khosishinsu",
  "total_fetched": 35,
  "total_in_sheet": 0,
  "total_new_found": 35,
  "total_processed": 8,
  "results": [ ... ]
}
```

### Bước 6 — Kết nối GitHub Actions

1. Push repo này lên GitHub (đã có workflow `.github/workflows/trigger-scraper.yml`).
2. Vào repo trên GitHub → **Settings → Secrets and variables → Actions → New repository secret**, tạo 2 secret:

   | Name | Value |
   |---|---|
   | `APPS_SCRIPT_URL` | URL Web App (không kèm `?token=...`) |
   | `WEBAPP_TOKEN` | Đúng giá trị `WEBAPP_SECRET` trong `Code.gs` |

3. Vào tab **Actions**, chọn workflow **"Trigger TikTok Scraper"**, bấm **Run workflow** để test thủ công.
4. Workflow sẽ tự chạy mỗi **2 giờ** (cron `0 */2 * * *` theo UTC).

## Troubleshooting

| Lỗi | Nguyên nhân | Cách fix |
|---|---|---|
| `HTTP 401 unauthorized` | Token trong URL không khớp `WEBAPP_SECRET` | Đồng bộ `WEBAPP_TOKEN` (GitHub) với `WEBAPP_SECRET` (Code.gs) |
| `HTTP 404` từ RapidAPI | Sai `RAPIDAPI_PATH` | Copy đúng path từ tab Code Snippets của RapidAPI |
| `HTTP 429` RapidAPI | Hết quota free plan | Nâng plan hoặc giảm `COUNT_PER_FETCH` / tần suất cron |
| `Service invoked too many times for one day: urlfetch` | Quota Apps Script | Giảm `MAX_DOWNLOADS_PER_RUN` hoặc `COUNT_PER_FETCH` |
| Video không tải được (`hd_url` rỗng) | API trả shape khác | Chạy `debugFetchSample` xem JSON thật, sửa hàm `normalizeVideo_` cho đúng field |
| Timeout 6 phút | Tải quá nhiều video cùng lúc | Giảm `MAX_DOWNLOADS_PER_RUN` xuống 5 hoặc 3 |
| Cron GitHub không chạy đúng giờ | GitHub có thể delay 5-15 phút | Bình thường, không phải lỗi |

## Ghi chú

- Apps Script có giới hạn **6 phút/execution**, mỗi video trung bình 10-30s download + upload → `MAX_DOWNLOADS_PER_RUN = 8` là an toàn.
- Do cron 2h/lần và kênh TikTok hiếm khi đăng > 8 video/2h nên đủ dùng. Nếu cần tải backlog lớn, chạy `manualRun` nhiều lần liên tiếp từ editor.
- File Drive được đặt tên `{author}_{video_id}.mp4` → dễ tra cứu và không trùng.
