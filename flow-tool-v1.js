/* =========================================================================
 * flow-tool-v1.js
 * -------------------------------------------------------------------------
 * Prototype Console-Injection cho Chrome Extension "Auto Flow" (v1).
 *
 * Cách dùng:
 *   1. Mở https://labs.google/fx/vi/tools/flow
 *   2. Mở DevTools > Console
 *   3. Copy toàn bộ file này, paste vào Console, Enter.
 *
 * Scope v1:
 *   - Hiển thị floating panel (kéo thả, minimize, close)
 *   - 3 field: Tên dự án, ID Drive Output, Prompt
 *   - Nút "Bắt đầu tạo video": tìm textarea prompt của Flow và điền giá trị
 *     (dùng native setter + dispatch input event để React nhận được)
 *   - Nút "Hủy": xóa 3 field và localStorage (có xác nhận)
 *   - Lưu / khôi phục dữ liệu qua localStorage
 *
 * KHÔNG làm ở v1: tự bấm submit, batch prompt, auto download, webhook, queue.
 * ========================================================================= */

(function () {
  'use strict';

  var ROOT_ID = 'ksss-flow-tool';
  var STYLE_ID = 'ksss-flow-style';
  var STORAGE_KEY = 'ksss_flow_tool_form';

  // =========================================================================
  // === CLEANUP =============================================================
  // =========================================================================
  // Xóa instance cũ trước khi tạo mới. Cho phép paste lại code nhiều lần
  // mà không tạo UI trùng.
  (function cleanup() {
    var oldRoot = document.getElementById(ROOT_ID);
    if (oldRoot && oldRoot.parentNode) {
      oldRoot.parentNode.removeChild(oldRoot);
    }
    var oldStyle = document.getElementById(STYLE_ID);
    if (oldStyle && oldStyle.parentNode) {
      oldStyle.parentNode.removeChild(oldStyle);
    }
  })();

  // =========================================================================
  // === STYLE ===============================================================
  // =========================================================================
  // Tất cả CSS được scope dưới #ksss-flow-tool để không ảnh hưởng trang Flow.
  var css = [
    '#' + ROOT_ID + ' * {',
    '  box-sizing: border-box;',
    '  margin: 0;',
    '  padding: 0;',
    '  font-family: "Google Sans", "Segoe UI", Roboto, system-ui, -apple-system, sans-serif;',
    '}',
    '',
    '#' + ROOT_ID + ' {',
    '  position: fixed;',
    '  top: 20px;',
    '  right: 20px;',
    '  width: 380px;',
    '  background: #1f1f1f;',
    '  color: #e8eaed;',
    '  border: 1px solid #3c4043;',
    '  border-radius: 12px;',
    '  box-shadow: 0 10px 40px rgba(0, 0, 0, 0.55);',
    '  z-index: 2147483647;',
    '  font-size: 13px;',
    '  line-height: 1.4;',
    '  user-select: none;',
    '  overflow: hidden;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-header {',
    '  display: flex;',
    '  align-items: center;',
    '  gap: 8px;',
    '  padding: 10px 12px;',
    '  background: linear-gradient(90deg, #4285f4 0%, #9b72cb 50%, #f9a825 100%);',
    '  color: #fff;',
    '  cursor: grab;',
    '  font-weight: 600;',
    '  letter-spacing: 0.2px;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-header.kfx-dragging {',
    '  cursor: grabbing;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-title {',
    '  flex: 1;',
    '  font-size: 13px;',
    '  text-shadow: 0 1px 2px rgba(0, 0, 0, 0.35);',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-header-btn {',
    '  width: 22px;',
    '  height: 22px;',
    '  display: inline-flex;',
    '  align-items: center;',
    '  justify-content: center;',
    '  background: rgba(255, 255, 255, 0.18);',
    '  border: none;',
    '  color: #fff;',
    '  border-radius: 4px;',
    '  cursor: pointer;',
    '  font-size: 14px;',
    '  line-height: 1;',
    '  padding: 0;',
    '  transition: background 0.15s ease;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-header-btn:hover {',
    '  background: rgba(255, 255, 255, 0.32);',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-body {',
    '  padding: 14px;',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 10px;',
    '  user-select: text;',
    '}',
    '',
    '#' + ROOT_ID + '.kfx-collapsed .kfx-body {',
    '  display: none;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-field {',
    '  display: flex;',
    '  flex-direction: column;',
    '  gap: 4px;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-label {',
    '  font-size: 11px;',
    '  font-weight: 600;',
    '  color: #9aa0a6;',
    '  text-transform: uppercase;',
    '  letter-spacing: 0.4px;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-input,',
    '#' + ROOT_ID + ' .kfx-textarea {',
    '  width: 100%;',
    '  background: #2a2a2a;',
    '  color: #e8eaed;',
    '  border: 1px solid #3c4043;',
    '  border-radius: 6px;',
    '  padding: 8px 10px;',
    '  font-size: 13px;',
    '  outline: none;',
    '  transition: border-color 0.15s ease, box-shadow 0.15s ease;',
    '  font-family: inherit;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-textarea {',
    '  min-height: 90px;',
    '  max-height: 220px;',
    '  resize: vertical;',
    '  line-height: 1.5;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-input:focus,',
    '#' + ROOT_ID + ' .kfx-textarea:focus {',
    '  border-color: #8ab4f8;',
    '  box-shadow: 0 0 0 2px rgba(138, 180, 248, 0.25);',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-actions {',
    '  display: flex;',
    '  gap: 8px;',
    '  margin-top: 4px;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-btn {',
    '  flex: 1;',
    '  padding: 9px 12px;',
    '  border-radius: 6px;',
    '  border: none;',
    '  cursor: pointer;',
    '  font-size: 13px;',
    '  font-weight: 600;',
    '  font-family: inherit;',
    '  transition: background 0.15s ease, transform 0.05s ease;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-btn:active {',
    '  transform: translateY(1px);',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-btn-primary {',
    '  background: #8ab4f8;',
    '  color: #1f1f1f;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-btn-primary:hover {',
    '  background: #aecbfa;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-btn-secondary {',
    '  background: transparent;',
    '  color: #e8eaed;',
    '  border: 1px solid #5f6368;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-btn-secondary:hover {',
    '  background: #2a2a2a;',
    '  border-color: #8ab4f8;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-log {',
    '  margin-top: 4px;',
    '  background: #121212;',
    '  border: 1px solid #3c4043;',
    '  border-radius: 6px;',
    '  padding: 8px 10px;',
    '  max-height: 120px;',
    '  overflow-y: auto;',
    '  font-family: "SFMono-Regular", Consolas, "Liberation Mono", Menlo, monospace;',
    '  font-size: 11.5px;',
    '  line-height: 1.45;',
    '  user-select: text;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-log-empty {',
    '  color: #5f6368;',
    '  font-style: italic;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-log-line {',
    '  white-space: pre-wrap;',
    '  word-break: break-word;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-log-time {',
    '  color: #5f6368;',
    '  margin-right: 6px;',
    '}',
    '',
    '#' + ROOT_ID + ' .kfx-log-ok  { color: #81c995; }',
    '#' + ROOT_ID + ' .kfx-log-err { color: #f28b82; }',
    '#' + ROOT_ID + ' .kfx-log-info { color: #8ab4f8; }',
    '',
    '#' + ROOT_ID + ' .kfx-log::-webkit-scrollbar { width: 6px; }',
    '#' + ROOT_ID + ' .kfx-log::-webkit-scrollbar-thumb {',
    '  background: #3c4043; border-radius: 3px;',
    '}',
    ''
  ].join('\n');

  var styleEl = document.createElement('style');
  styleEl.id = STYLE_ID;
  styleEl.textContent = css;
  document.head.appendChild(styleEl);

  // =========================================================================
  // === UI ==================================================================
  // =========================================================================
  var root = document.createElement('div');
  root.id = ROOT_ID;

  root.innerHTML = [
    '<div class="kfx-header" data-drag-handle="1">',
    '  <span class="kfx-title">✨ KSSS Flow Tool v1</span>',
    '  <button class="kfx-header-btn" data-action="minimize" title="Thu gọn">_</button>',
    '  <button class="kfx-header-btn" data-action="close" title="Đóng">×</button>',
    '</div>',
    '<div class="kfx-body">',
    '  <div class="kfx-field">',
    '    <label class="kfx-label" for="kfx-project">Tên dự án</label>',
    '    <input id="kfx-project" class="kfx-input" type="text" placeholder="Ví dụ: Chiến dịch Tết 2026" autocomplete="off" spellcheck="false" />',
    '  </div>',
    '  <div class="kfx-field">',
    '    <label class="kfx-label" for="kfx-drive">ID Drive Output</label>',
    '    <input id="kfx-drive" class="kfx-input" type="text" placeholder="Ví dụ: 1AbC2DeFg3HiJkLmN..." autocomplete="off" spellcheck="false" />',
    '  </div>',
    '  <div class="kfx-field">',
    '    <label class="kfx-label" for="kfx-prompt">Prompt</label>',
    '    <textarea id="kfx-prompt" class="kfx-textarea" placeholder="Mô tả video bạn muốn tạo..." spellcheck="false"></textarea>',
    '  </div>',
    '  <div class="kfx-actions">',
    '    <button class="kfx-btn kfx-btn-primary" data-action="start">▶ Bắt đầu tạo video</button>',
    '    <button class="kfx-btn kfx-btn-secondary" data-action="cancel">Hủy</button>',
    '  </div>',
    '  <div class="kfx-log" id="kfx-log">',
    '    <div class="kfx-log-empty">Log sẽ hiển thị ở đây…</div>',
    '  </div>',
    '</div>'
  ].join('\n');

  document.body.appendChild(root);

  var header = root.querySelector('.kfx-header');
  var inputProject = root.querySelector('#kfx-project');
  var inputDrive = root.querySelector('#kfx-drive');
  var inputPrompt = root.querySelector('#kfx-prompt');
  var logEl = root.querySelector('#kfx-log');
  var btnMinimize = root.querySelector('[data-action="minimize"]');
  var btnClose = root.querySelector('[data-action="close"]');
  var btnStart = root.querySelector('[data-action="start"]');
  var btnCancel = root.querySelector('[data-action="cancel"]');

  // =========================================================================
  // === HELPERS =============================================================
  // =========================================================================
  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function nowStr() {
    var d = new Date();
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes()) + ':' + pad2(d.getSeconds());
  }

  function log(msg, type) {
    var cls = 'kfx-log-info';
    if (type === 'ok') cls = 'kfx-log-ok';
    else if (type === 'err') cls = 'kfx-log-err';

    var empty = logEl.querySelector('.kfx-log-empty');
    if (empty) empty.remove();

    var line = document.createElement('div');
    line.className = 'kfx-log-line ' + cls;
    var time = document.createElement('span');
    time.className = 'kfx-log-time';
    time.textContent = '[' + nowStr() + ']';
    line.appendChild(time);
    line.appendChild(document.createTextNode(msg));
    logEl.appendChild(line);
    logEl.scrollTop = logEl.scrollHeight;
  }

  function loadForm() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return;
      var data = JSON.parse(raw);
      if (data && typeof data === 'object') {
        if (typeof data.project === 'string') inputProject.value = data.project;
        if (typeof data.drive === 'string') inputDrive.value = data.drive;
        if (typeof data.prompt === 'string') inputPrompt.value = data.prompt;
        log('Đã khôi phục dữ liệu từ localStorage.', 'info');
      }
    } catch (e) {
      log('Không đọc được localStorage: ' + e.message, 'err');
    }
  }

  function saveForm() {
    try {
      var data = {
        project: inputProject.value,
        drive: inputDrive.value,
        prompt: inputPrompt.value
      };
      localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch (e) {
      log('Không ghi được localStorage: ' + e.message, 'err');
    }
  }

  function clearForm() {
    inputProject.value = '';
    inputDrive.value = '';
    inputPrompt.value = '';
    try {
      localStorage.removeItem(STORAGE_KEY);
    } catch (e) {
      log('Không xóa được localStorage: ' + e.message, 'err');
    }
  }

  function isVisible(el) {
    if (!el) return false;
    if (!el.offsetParent && el.tagName !== 'BODY') return false;
    var rect = el.getBoundingClientRect();
    if (rect.width < 20 || rect.height < 20) return false;
    var style = window.getComputedStyle(el);
    if (style.visibility === 'hidden' || style.display === 'none' || style.opacity === '0') {
      return false;
    }
    return true;
  }

  function findFlowPromptInput() {
    var selectors = [
      'textarea[placeholder*="prompt" i]',
      'textarea[placeholder*="mô tả" i]',
      'textarea[aria-label*="prompt" i]',
      'textarea[aria-label*="mô tả" i]',
      'textarea',
      '[contenteditable="true"]'
    ];

    for (var i = 0; i < selectors.length; i++) {
      var nodes = document.querySelectorAll(selectors[i]);
      for (var j = 0; j < nodes.length; j++) {
        var el = nodes[j];
        if (root.contains(el)) continue; // Bỏ qua textarea của chính tool
        if (!isVisible(el)) continue;
        return { el: el, selector: selectors[i] };
      }
    }
    return null;
  }

  function setReactInputValue(el, value) {
    if (el.tagName === 'TEXTAREA') {
      var setter = Object.getOwnPropertyDescriptor(
        window.HTMLTextAreaElement.prototype, 'value'
      ).set;
      setter.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.tagName === 'INPUT') {
      var setterInput = Object.getOwnPropertyDescriptor(
        window.HTMLInputElement.prototype, 'value'
      ).set;
      setterInput.call(el, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      return true;
    }
    if (el.getAttribute && el.getAttribute('contenteditable') === 'true') {
      el.focus();
      // Chọn toàn bộ nội dung hiện tại rồi thay thế
      var range = document.createRange();
      range.selectNodeContents(el);
      var sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(range);
      document.execCommand('insertText', false, value);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    }
    return false;
  }

  // =========================================================================
  // === EVENT HANDLERS ======================================================
  // =========================================================================
  function onInputChange() { saveForm(); }
  inputProject.addEventListener('input', onInputChange);
  inputDrive.addEventListener('input', onInputChange);
  inputPrompt.addEventListener('input', onInputChange);

  btnMinimize.addEventListener('click', function () {
    root.classList.toggle('kfx-collapsed');
    btnMinimize.textContent = root.classList.contains('kfx-collapsed') ? '▢' : '_';
    btnMinimize.title = root.classList.contains('kfx-collapsed') ? 'Mở rộng' : 'Thu gọn';
  });

  btnClose.addEventListener('click', function () {
    if (root.parentNode) root.parentNode.removeChild(root);
    if (styleEl.parentNode) styleEl.parentNode.removeChild(styleEl);
  });

  btnStart.addEventListener('click', function () {
    var prompt = inputPrompt.value.trim();
    if (!prompt) {
      log('Prompt không được trống.', 'err');
      inputPrompt.focus();
      return;
    }

    var projectName = inputProject.value.trim();
    log('Bắt đầu điền prompt' + (projectName ? ' cho dự án "' + projectName + '"' : '') + '…', 'info');

    var found = findFlowPromptInput();
    if (!found) {
      log('Không tìm thấy ô prompt của Google Flow trên trang. Hãy chắc chắn bạn đang ở đúng trang Flow.', 'err');
      return;
    }

    log('Đã tìm thấy element qua selector: ' + found.selector, 'info');

    try {
      var ok = setReactInputValue(found.el, prompt);
      if (ok) {
        log('Điền prompt thành công (' + prompt.length + ' ký tự). Người dùng hãy tự bấm nút tạo của Flow.', 'ok');
      } else {
        log('Không điền được giá trị vào element tìm thấy (không hỗ trợ).', 'err');
      }
    } catch (e) {
      log('Lỗi khi điền prompt: ' + e.message, 'err');
    }
  });

  btnCancel.addEventListener('click', function () {
    var hasData = inputProject.value || inputDrive.value || inputPrompt.value;
    if (hasData) {
      var ok = window.confirm('Xóa toàn bộ 3 field và dữ liệu đã lưu trong localStorage?');
      if (!ok) return;
    }
    clearForm();
    log('Đã reset form và xóa localStorage.', 'ok');
  });

  // =========================================================================
  // === DRAG ================================================================
  // =========================================================================
  (function initDrag() {
    var dragging = false;
    var offsetX = 0;
    var offsetY = 0;

    header.addEventListener('mousedown', function (e) {
      // Không kéo khi bấm vào nút trong header
      if (e.target.closest('.kfx-header-btn')) return;
      dragging = true;
      header.classList.add('kfx-dragging');
      var rect = root.getBoundingClientRect();
      offsetX = e.clientX - rect.left;
      offsetY = e.clientY - rect.top;
      // Bỏ right để kéo thả dựa trên left/top
      root.style.right = 'auto';
      root.style.left = rect.left + 'px';
      root.style.top = rect.top + 'px';
      e.preventDefault();
    });

    document.addEventListener('mousemove', function (e) {
      if (!dragging) return;
      var x = e.clientX - offsetX;
      var y = e.clientY - offsetY;
      // Giới hạn trong viewport
      var maxX = window.innerWidth - root.offsetWidth;
      var maxY = window.innerHeight - root.offsetHeight;
      if (x < 0) x = 0;
      if (y < 0) y = 0;
      if (x > maxX) x = maxX;
      if (y > maxY) y = maxY;
      root.style.left = x + 'px';
      root.style.top = y + 'px';
    });

    document.addEventListener('mouseup', function () {
      if (!dragging) return;
      dragging = false;
      header.classList.remove('kfx-dragging');
    });
  })();

  // =========================================================================
  // === BOOT ================================================================
  // =========================================================================
  loadForm();
  log('Tool đã sẵn sàng. Dán prompt rồi bấm "Bắt đầu tạo video".', 'info');

  console.log(
    '%c[KSSS Flow Tool v1] %cLoaded',
    'color:#8ab4f8;font-weight:bold;',
    'color:#81c995;font-weight:bold;'
  );
})();
