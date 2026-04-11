/**
 * Auto Download TikTok Video - Google Apps Script
 * -------------------------------------------------
 * Chức năng:
 *  1. Gọi RapidAPI (tiktok-video-no-watermark10) lấy danh sách video mới nhất của kênh
 *  2. So sánh video_id với dữ liệu đã có trong Google Sheet
 *  3. Với mỗi video mới: tải HD (no watermark) -> upload Google Drive -> ghi dòng mới vào Sheet
 *
 * Triển khai: Deploy -> New deployment -> Type: Web app
 *   - Execute as:       Me (tài khoản của bạn)
 *   - Who has access:   Anyone
 * Copy URL Web App, lưu vào GitHub Secret `APPS_SCRIPT_URL`
 * GitHub Actions sẽ gọi URL này mỗi 2 giờ kèm query `?token=<WEBAPP_SECRET>`
 */

// ======================== CẤU HÌNH ========================
const CONFIG = {
  // TikTok
  TIKTOK_USER: '@khosishinsu',

  // RapidAPI
  RAPIDAPI_HOST: 'tiktok-video-no-watermark10.p.rapidapi.com',
  RAPIDAPI_KEY:  '58adf8a1cfmsh6e7fd383203f5b4p120a0bjsn8d74c2c17850',
  // Endpoint lấy danh sách video của user. Nếu API trả lỗi 404, thử đổi sang:
  //   /index/Tiktok/getUserPostVideos
  //   /index/Tiktok/getPostUser
  RAPIDAPI_PATH: '/index/Tiktok/getUserPost',
  COUNT_PER_FETCH: 35,   // max 35 theo docs API

  // Google Sheet
  SHEET_ID:  '1TOVmgeljzj17yxA0v4BUBXQTjX9Unhi98IB_-dtJKuQ',
  SHEET_GID: 1792720372,

  // Google Drive (folder VIDEO MARKETING)
  DRIVE_FOLDER_ID: '1lwLPUDT6sJfB32PoiaG8JeVuDiXlqhs',

  // Mật khẩu bảo vệ Web App (GitHub Actions sẽ gửi kèm ?token=...)
  // ĐỔI CHUỖI NÀY và đồng bộ trong GitHub Secret WEBAPP_TOKEN
  WEBAPP_SECRET: 'CHANGE_ME_RANDOM_STRING_xyz_2026',

  // Giới hạn an toàn (tránh quota Apps Script 6 phút)
  MAX_DOWNLOADS_PER_RUN: 8,
};

// ======================== WEB APP ENTRYPOINT ========================
function doGet(e) {
  const token = e && e.parameter ? e.parameter.token : '';
  if (token !== CONFIG.WEBAPP_SECRET) {
    return jsonOutput({ ok: false, error: 'unauthorized' }, 401);
  }
  try {
    const result = runScrape();
    return jsonOutput({ ok: true, ...result });
  } catch (err) {
    logError_(err);
    return jsonOutput({ ok: false, error: String(err && err.message || err), stack: err && err.stack });
  }
}

function doPost(e) { return doGet(e); }

function jsonOutput(obj) {
  return ContentService
    .createTextOutput(JSON.stringify(obj, null, 2))
    .setMimeType(ContentService.MimeType.JSON);
}

// ======================== MAIN LOGIC ========================
function runScrape() {
  const t0 = Date.now();
  const sheet = getSheet_();
  ensureHeaders_(sheet);

  const existingIds = getExistingVideoIds_(sheet);
  const videos      = fetchUserVideos_();

  const newVideos = videos.filter(function (v) {
    return v.video_id && !existingIds.has(String(v.video_id));
  });

  // Tải mới nhất trước -> lật ngược để video cũ hơn ghi trước, mới hơn ghi sau cùng
  newVideos.sort(function (a, b) {
    return (Number(a.create_time) || 0) - (Number(b.create_time) || 0);
  });

  const limited = newVideos.slice(0, CONFIG.MAX_DOWNLOADS_PER_RUN);
  const results = [];

  for (let i = 0; i < limited.length; i++) {
    const v = limited[i];
    try {
      const driveFile = downloadAndUpload_(v);
      appendRow_(sheet, v, driveFile);
      results.push({ video_id: v.video_id, status: 'ok', drive_id: driveFile.getId(), drive_url: driveFile.getUrl() });
    } catch (err) {
      logError_(err, 'video ' + v.video_id);
      results.push({ video_id: v.video_id, status: 'error', error: String(err && err.message || err) });
    }
  }

  return {
    tiktok_user:     CONFIG.TIKTOK_USER,
    total_fetched:   videos.length,
    total_in_sheet:  existingIds.size,
    total_new_found: newVideos.length,
    total_processed: results.length,
    elapsed_ms:      Date.now() - t0,
    results:         results,
  };
}

// ======================== SHEET HELPERS ========================
function getSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === CONFIG.SHEET_GID) return sheets[i];
  }
  return sheets[0];
}

// Cấu trúc cột mặc định (nếu sheet chưa có header)
const DEFAULT_HEADERS = [
  'video_id',     // A - khóa so sánh
  'title',        // B - caption/desc
  'video_url',    // C - URL TikTok gốc
  'ngay_dang',    // D - thời gian đăng video
  'duration',     // E - thời lượng (giây)
  'author',       // F - username tác giả
  'drive_file_id',// G
  'drive_link',   // H
  'uploaded_at',  // I - thời điểm upload lên Drive
  'status',       // J
];

function ensureHeaders_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const hasAnyHeader = headerRow.some(function (h) { return h !== '' && h != null; });
  if (!hasAnyHeader) {
    sheet.getRange(1, 1, 1, DEFAULT_HEADERS.length)
      .setValues([DEFAULT_HEADERS])
      .setFontWeight('bold');
    sheet.setFrozenRows(1);
  }
}

function getHeaders_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  return sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(function (h) {
    return String(h || '').toLowerCase().trim();
  });
}

function getExistingVideoIds_(sheet) {
  const set = new Set();
  const lastRow = sheet.getLastRow();
  if (lastRow < 2) return set;

  const headers = getHeaders_(sheet);
  let idCol = headers.findIndex(function (h) { return h === 'video_id' || h.indexOf('video_id') >= 0; });
  if (idCol < 0) idCol = 0;

  const values = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const v = values[i][0];
    if (v !== '' && v != null) set.add(String(v));
  }
  return set;
}

function appendRow_(sheet, video, driveFile) {
  const headers = getHeaders_(sheet);
  const data = {
    video_id:      video.video_id,
    title:         video.title,
    video_url:     video.tiktok_url,
    ngay_dang:     video.create_time ? new Date(Number(video.create_time) * 1000) : '',
    duration:      video.duration || '',
    author:        video.author || CONFIG.TIKTOK_USER,
    drive_file_id: driveFile.getId(),
    drive_link:    driveFile.getUrl(),
    uploaded_at:   new Date(),
    status:        'uploaded',
  };

  const row = headers.map(function (h) {
    if (!h) return '';
    if (h === 'video_id' || h.indexOf('video_id') >= 0) return data.video_id;
    if (h.indexOf('title') >= 0 || h.indexOf('caption') >= 0 || h.indexOf('desc') >= 0 || h.indexOf('noi_dung') >= 0) return data.title;
    if (h.indexOf('video_url') >= 0 || h === 'url' || h.indexOf('link_tiktok') >= 0 || h.indexOf('tiktok_url') >= 0) return data.video_url;
    if (h.indexOf('ngay') >= 0 || h.indexOf('date') >= 0 || h.indexOf('create') >= 0 || h.indexOf('posted') >= 0) return data.ngay_dang;
    if (h.indexOf('duration') >= 0 || h.indexOf('thoi_luong') >= 0) return data.duration;
    if (h.indexOf('author') >= 0 || h.indexOf('user') >= 0 || h.indexOf('kenh') >= 0) return data.author;
    if (h.indexOf('drive_file_id') >= 0 || h.indexOf('file_id') >= 0) return data.drive_file_id;
    if (h.indexOf('drive') >= 0 || h.indexOf('link_drive') >= 0) return data.drive_link;
    if (h.indexOf('uploaded') >= 0 || h.indexOf('upload_at') >= 0) return data.uploaded_at;
    if (h.indexOf('status') >= 0 || h.indexOf('trang_thai') >= 0) return data.status;
    return '';
  });

  // Nếu sheet không có đủ cột để map, fallback append theo DEFAULT_HEADERS
  if (row.every(function (x) { return x === '' || x == null; })) {
    sheet.appendRow(DEFAULT_HEADERS.map(function (h) { return data[h]; }));
  } else {
    sheet.appendRow(row);
  }
}

// ======================== TIKTOK API ========================
function fetchUserVideos_() {
  const unique = CONFIG.TIKTOK_USER.charAt(0) === '@' ? CONFIG.TIKTOK_USER : '@' + CONFIG.TIKTOK_USER;
  const url = 'https://' + CONFIG.RAPIDAPI_HOST + CONFIG.RAPIDAPI_PATH +
              '?unique_id=' + encodeURIComponent(unique) +
              '&count=' + CONFIG.COUNT_PER_FETCH +
              '&cursor=0';

  const res = UrlFetchApp.fetch(url, {
    method: 'get',
    headers: {
      'x-rapidapi-host': CONFIG.RAPIDAPI_HOST,
      'x-rapidapi-key':  CONFIG.RAPIDAPI_KEY,
      'Content-Type':    'application/json',
    },
    muteHttpExceptions: true,
    followRedirects: true,
  });

  const code = res.getResponseCode();
  const text = res.getContentText();
  if (code !== 200) {
    throw new Error('TikTok API HTTP ' + code + ': ' + text.slice(0, 500));
  }

  let json;
  try { json = JSON.parse(text); }
  catch (e) { throw new Error('TikTok API returned non-JSON: ' + text.slice(0, 300)); }

  // Các shape response phổ biến
  //   { code: 0, data: { videos: [...], cursor, hasMore } }
  //   { data: { aweme_list: [...] } }
  //   { data: [...] }
  let list = [];
  if (json && json.data) {
    if (Array.isArray(json.data)) list = json.data;
    else if (Array.isArray(json.data.videos)) list = json.data.videos;
    else if (Array.isArray(json.data.aweme_list)) list = json.data.aweme_list;
    else if (Array.isArray(json.data.list)) list = json.data.list;
    else if (Array.isArray(json.data.items)) list = json.data.items;
  } else if (Array.isArray(json)) {
    list = json;
  }

  return list.map(normalizeVideo_);
}

function normalizeVideo_(v) {
  const video_id = v.video_id || v.aweme_id || v.id || (v.statistics && v.statistics.aweme_id);
  const title    = v.title || v.desc || v.description || '';
  const cover    = v.cover || v.origin_cover || (v.video && v.video.cover) || '';
  const hd_url   = v.hdplay || v.hd_url || v.hd_play || v.play ||
                   (v.video && (v.video.play_addr || v.video.download_addr || v.video.playAddr)) || '';
  const duration = v.duration || (v.video && v.video.duration) || 0;
  const create_t = v.create_time || v.createTime || v.created_at || '';
  const author   = (v.author && (v.author.unique_id || v.author.uniqueId || v.author.nickname)) ||
                   CONFIG.TIKTOK_USER;

  const username = String(author).charAt(0) === '@' ? author : ('@' + author);
  const tiktok_url = 'https://www.tiktok.com/' + username + '/video/' + video_id;

  return {
    video_id:   String(video_id || ''),
    title:      String(title || ''),
    cover:      cover,
    hd_url:     hd_url,
    duration:   duration,
    create_time: create_t,
    author:     String(author).replace(/^@/, ''),
    tiktok_url: tiktok_url,
  };
}

// ======================== DOWNLOAD + DRIVE ========================
function downloadAndUpload_(video) {
  if (!video.hd_url) {
    throw new Error('Video ' + video.video_id + ' khong co hd_url');
  }

  const res = UrlFetchApp.fetch(video.hd_url, {
    method: 'get',
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Referer': 'https://www.tiktok.com/',
    },
  });

  if (res.getResponseCode() !== 200) {
    throw new Error('Tai video that bai HTTP ' + res.getResponseCode());
  }

  const filename = sanitizeFileName_(video.author + '_' + video.video_id + '.mp4');
  const blob = res.getBlob().setName(filename).setContentType('video/mp4');

  const folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  const file = folder.createFile(blob);
  if (video.title) {
    try { file.setDescription(video.title.slice(0, 1000)); } catch (e) {}
  }
  return file;
}

function sanitizeFileName_(name) {
  return String(name).replace(/[\/\\?%*:|"<>\r\n\t]/g, '_').slice(0, 180);
}

// ======================== UTILITIES ========================
function logError_(err, ctx) {
  try {
    console.error('[scraper]' + (ctx ? ' [' + ctx + ']' : ''), err && err.stack || err);
  } catch (e) {}
}

/**
 * Hàm TIỆN ÍCH — chạy thử trực tiếp trong Apps Script editor (không cần token).
 * Mở file Code.gs, chọn function `manualRun` trong dropdown và bấm Run.
 */
function manualRun() {
  const result = runScrape();
  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * Hàm TIỆN ÍCH — in ra 1 video mẫu từ API để kiểm tra cấu trúc JSON trả về.
 * Dùng khi cần debug endpoint / field name.
 */
function debugFetchSample() {
  const videos = fetchUserVideos_();
  console.log('Total:', videos.length);
  if (videos[0]) console.log(JSON.stringify(videos[0], null, 2));
  return videos[0];
}
