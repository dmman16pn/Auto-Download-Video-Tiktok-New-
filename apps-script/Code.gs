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
 * Copy URL Web App, lưu vào GitHub Secret APPS_SCRIPT_URL.
 * GitHub Actions sẽ gọi URL này mỗi 2 giờ kèm query ?token=<WEBAPP_SECRET>
 */

// ======================== CẤU HÌNH ========================
const CONFIG = {
  // TikTok
  TIKTOK_USER: '@khosishinsu',

  // RapidAPI
  RAPIDAPI_HOST: 'tiktok-video-no-watermark10.p.rapidapi.com',
  RAPIDAPI_KEY:  '58adf8a1cfmsh6e7fd383203f5b4p120a0bjsn8d74c2c17850',
  // Danh sách endpoint ứng viên — fetchUserVideos_() sẽ thử lần lượt tới khi 1 cái trả 200.
  // Nếu tất cả fail, xem Execution log để biết endpoint đúng rồi add vào list này.
  RAPIDAPI_PATHS: [
    '/index/Tiktok/getUserPostsWhole',
    '/index/Tiktok/getUserPostWhole',
    '/index/Tiktok/getUserPostVideos',
    '/index/Tiktok/getUserPosts',
    '/index/Tiktok/getUserPost',
    '/index/Tiktok/getUserVideo',
    '/index/Tiktok/userPostList',
    '/index/Tiktok/userPost',
  ],
  COUNT_PER_FETCH: 35,

  // Google Sheet (sheet mới bạn gửi)
  SHEET_ID:  '1anLTmbZpDj5jNDGWI6lxu60qt1IeZq7WiC1cEMIeuJU',
  SHEET_GID: 0,  // 0 = tab đầu tiên (mặc định)

  // Google Drive (folder VIDEO MARKETING)
  DRIVE_FOLDER_ID: '1lwLPUDT6sJfB32PoiaG8JeVuDiXlqhs',

  // Mật khẩu bảo vệ Web App (GitHub Actions sẽ gửi kèm ?token=...)
  // ĐỔI CHUỖI NÀY và đồng bộ trong GitHub Secret WEBAPP_TOKEN
  WEBAPP_SECRET: 'CHANGE_ME_RANDOM_STRING_xyz_2026',

  // Giới hạn an toàn (tránh quota Apps Script 6 phút)
  MAX_DOWNLOADS_PER_RUN: 8,
};

// Cấu trúc cột CHÍNH THỨC (khớp tab TikTok_Checkpoint)
// A: channel_name | B: video_id | C: video_title | D: file_name | E: updated_at
const DEFAULT_HEADERS = [
  'channel_name',
  'video_id',
  'video_title',
  'file_name',
  'updated_at',
];

// ======================== WEB APP ENTRYPOINT ========================
function doGet(e) {
  const token = e && e.parameter ? e.parameter.token : '';
  if (token !== CONFIG.WEBAPP_SECRET) {
    return jsonOutput({ ok: false, error: 'unauthorized' });
  }
  try {
    const result = runScrape();
    return jsonOutput(Object.assign({ ok: true }, result));
  } catch (err) {
    logError_(err);
    return jsonOutput({
      ok: false,
      error: String(err && err.message || err),
      stack: err && err.stack || ''
    });
  }
}

function doPost(e) {
  return doGet(e);
}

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

  // Sắp xếp video cũ -> mới để dòng mới nhất được ghi sau cùng
  newVideos.sort(function (a, b) {
    return (Number(a.create_time) || 0) - (Number(b.create_time) || 0);
  });

  const limited = newVideos.slice(0, CONFIG.MAX_DOWNLOADS_PER_RUN);
  const results = [];

  for (let i = 0; i < limited.length; i++) {
    const v = limited[i];
    try {
      const fileName  = buildFileName_(v);
      const driveFile = downloadAndUpload_(v, fileName);
      appendRow_(sheet, v, fileName);
      results.push({
        video_id:  v.video_id,
        status:    'ok',
        file_name: fileName,
        drive_id:  driveFile.getId(),
        drive_url: driveFile.getUrl()
      });
    } catch (err) {
      logError_(err, 'video ' + v.video_id);
      results.push({
        video_id: v.video_id,
        status:   'error',
        error:    String(err && err.message || err)
      });
    }
  }

  return {
    tiktok_user:     CONFIG.TIKTOK_USER,
    total_fetched:   videos.length,
    total_in_sheet:  existingIds.size,
    total_new_found: newVideos.length,
    total_processed: results.length,
    elapsed_ms:      Date.now() - t0,
    results:         results
  };
}

// ======================== SHEET HELPERS ========================
function getSheet_() {
  const ss = SpreadsheetApp.openById(CONFIG.SHEET_ID);
  const sheets = ss.getSheets();
  for (let i = 0; i < sheets.length; i++) {
    if (sheets[i].getSheetId() === CONFIG.SHEET_GID) {
      return sheets[i];
    }
  }
  return sheets[0];
}

function ensureHeaders_(sheet) {
  const lastCol = Math.max(sheet.getLastColumn(), 1);
  const headerRow = sheet.getRange(1, 1, 1, lastCol).getValues()[0];
  const hasAnyHeader = headerRow.some(function (h) {
    return h !== '' && h != null;
  });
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
  let idCol = -1;
  for (let i = 0; i < headers.length; i++) {
    if (headers[i] === 'video_id' || headers[i].indexOf('video_id') >= 0) {
      idCol = i;
      break;
    }
  }
  if (idCol < 0) idCol = 1; // fallback cột B

  const values = sheet.getRange(2, idCol + 1, lastRow - 1, 1).getValues();
  for (let i = 0; i < values.length; i++) {
    const v = values[i][0];
    if (v !== '' && v != null) set.add(String(v));
  }
  return set;
}

function appendRow_(sheet, video, fileName) {
  const headers = getHeaders_(sheet);
  const data = {
    channel_name: String(CONFIG.TIKTOK_USER).replace(/^@/, ''),
    video_id:     video.video_id,
    video_title:  video.title,
    file_name:    fileName,
    updated_at:   new Date()
  };

  const row = headers.map(function (h) {
    if (!h) return '';
    if (h === 'channel_name' || h.indexOf('channel') >= 0 || h.indexOf('kenh') >= 0) return data.channel_name;
    if (h === 'video_id' || h.indexOf('video_id') >= 0) return data.video_id;
    if (h === 'video_title' || h.indexOf('title') >= 0 || h.indexOf('caption') >= 0 || h.indexOf('desc') >= 0) return data.video_title;
    if (h === 'file_name' || h.indexOf('file_name') >= 0 || h.indexOf('filename') >= 0 || h.indexOf('ten_file') >= 0) return data.file_name;
    if (h === 'updated_at' || h.indexOf('updated') >= 0 || h.indexOf('upload') >= 0 || h.indexOf('time') >= 0) return data.updated_at;
    return '';
  });

  const allEmpty = row.every(function (x) { return x === '' || x == null; });
  if (allEmpty) {
    sheet.appendRow(DEFAULT_HEADERS.map(function (h) { return data[h]; }));
  } else {
    sheet.appendRow(row);
  }
}

/**
 * Format: YYYY-MM-DD_<video_title> (không kèm extension .mp4)
 * Dùng cho cột file_name trong Sheet và tên file trên Drive.
 */
function buildFileName_(video) {
  const datePrefix = Utilities.formatDate(new Date(), 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd');
  const rawTitle = String(video.title || video.video_id || 'video').trim();
  const clean = rawTitle
    .replace(/[\/\\?%*:|"<>\r\n\t]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  return datePrefix + '_' + clean.slice(0, 150);
}

// ======================== TIKTOK API ========================
function fetchUserVideos_() {
  const unique = CONFIG.TIKTOK_USER.charAt(0) === '@'
    ? CONFIG.TIKTOK_USER
    : '@' + CONFIG.TIKTOK_USER;

  const qs = '?unique_id=' + encodeURIComponent(unique) +
             '&count=' + CONFIG.COUNT_PER_FETCH +
             '&cursor=0';

  const headers = {
    'x-rapidapi-host': CONFIG.RAPIDAPI_HOST,
    'x-rapidapi-key':  CONFIG.RAPIDAPI_KEY,
    'Content-Type':    'application/json'
  };

  const attempts = [];
  let lastError = '';

  // Thử lần lượt các path trong CONFIG.RAPIDAPI_PATHS tới khi có 1 cái trả 200
  for (let i = 0; i < CONFIG.RAPIDAPI_PATHS.length; i++) {
    const path = CONFIG.RAPIDAPI_PATHS[i];
    const url = 'https://' + CONFIG.RAPIDAPI_HOST + path + qs;

    const res = UrlFetchApp.fetch(url, {
      method: 'get',
      headers: headers,
      muteHttpExceptions: true,
      followRedirects: true
    });

    const code = res.getResponseCode();
    const text = res.getContentText();
    attempts.push(path + ' -> HTTP ' + code);

    if (code === 200) {
      console.log('[TikTok API] OK endpoint: ' + path);

      let json;
      try {
        json = JSON.parse(text);
      } catch (e) {
        lastError = 'Non-JSON response from ' + path + ': ' + text.slice(0, 200);
        continue;
      }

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

      if (list.length > 0) {
        return list.map(normalizeVideo_);
      }
      lastError = 'Empty list from ' + path + '. Raw: ' + text.slice(0, 300);
      continue;
    }

    if (code !== 404) {
      lastError = 'HTTP ' + code + ' from ' + path + ': ' + text.slice(0, 300);
    }
  }

  console.log('[TikTok API] All attempts:\n' + attempts.join('\n'));
  throw new Error(
    'Khong tim thay endpoint hop le. Da thu:\n' + attempts.join('\n') +
    (lastError ? '\n\nLast error: ' + lastError : '')
  );
}

function normalizeVideo_(v) {
  const video_id = v.video_id || v.aweme_id || v.id ||
                   (v.statistics && v.statistics.aweme_id) || '';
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
    video_id:    String(video_id || ''),
    title:       String(title || ''),
    cover:       cover,
    hd_url:      hd_url,
    duration:    duration,
    create_time: create_t,
    author:      String(author).replace(/^@/, ''),
    tiktok_url:  tiktok_url
  };
}

// ======================== DOWNLOAD + DRIVE ========================
function downloadAndUpload_(video, fileName) {
  if (!video.hd_url) {
    throw new Error('Video ' + video.video_id + ' khong co hd_url');
  }

  const res = UrlFetchApp.fetch(video.hd_url, {
    method: 'get',
    muteHttpExceptions: true,
    followRedirects: true,
    headers: {
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
      'Referer':    'https://www.tiktok.com/'
    }
  });

  if (res.getResponseCode() !== 200) {
    throw new Error('Tai video that bai HTTP ' + res.getResponseCode());
  }

  const driveFileName = (fileName || (video.author + '_' + video.video_id)) + '.mp4';
  const blob = res.getBlob().setName(driveFileName).setContentType('video/mp4');

  const folder = DriveApp.getFolderById(CONFIG.DRIVE_FOLDER_ID);
  const file = folder.createFile(blob);
  if (video.title) {
    try {
      file.setDescription(video.title.slice(0, 1000));
    } catch (e) {}
  }
  return file;
}

// ======================== UTILITIES ========================
function logError_(err, ctx) {
  try {
    console.error('[scraper]' + (ctx ? ' [' + ctx + ']' : ''), err && err.stack || err);
  } catch (e) {}
}

/**
 * TIỆN ÍCH — chạy thử trực tiếp trong Apps Script editor (không cần token).
 * Chọn function `manualRun` trong dropdown và bấm Run.
 */
function manualRun() {
  const result = runScrape();
  console.log(JSON.stringify(result, null, 2));
  return result;
}

/**
 * TIỆN ÍCH — in ra 1 video mẫu từ API để kiểm tra cấu trúc JSON trả về.
 * Dùng khi cần debug endpoint / field name.
 */
function debugFetchSample() {
  const videos = fetchUserVideos_();
  console.log('Total:', videos.length);
  if (videos[0]) {
    console.log(JSON.stringify(videos[0], null, 2));
  }
  return videos[0] || null;
}
