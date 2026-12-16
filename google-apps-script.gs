/**
 * checker Google Apps Script — Dán vào file Google Sheet "Checker"
 * (Tiện ích mở rộng -> Apps Script -> Dán code -> Triển khai -> Ứng dụng web -> Bất kỳ ai)
 */

function normalizeVN_(str) {
  return String(str || "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
}

function stripAccents_(str) {
  return normalizeVN_(str)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d");
}

function levenshtein_(a, b) {
  var m = a.length, n = b.length;
  var dp = [];
  for (var i = 0; i <= m; i++) {
    dp[i] = [i];
  }
  for (var j = 0; j <= n; j++) {
    dp[0][j] = j;
  }
  for (var i = 1; i <= m; i++) {
    for (var j = 1; j <= n; j++) {
      var cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
    }
  }
  return dp[m][n];
}

var FALLBACK_SPREADSHEET_ID = "1xT0UpVQD4TUA2ZCUsdSNHRY-_KWFffIASxQMoM5Y6bU";

function getSpreadsheet_() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  if (!ss) {
    ss = SpreadsheetApp.openById(FALLBACK_SPREADSHEET_ID);
  }
  return ss;
}

function getMainSheet_(ss) {
  var sheets = ss.getSheets();
  var skip = { "B-Checker Log": true, "B-Checker Sync": true };
  for (var i = 0; i < sheets.length; i++) {
    if (!skip[sheets[i].getName()]) {
      return sheets[i];
    }
  }
  return sheets[0];
}

function readSheetStructure_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 4) {
    return { columns: [], students: [] };
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headerRow = values[1]; // Row 2 (index 1)

  var columns = [];
  for (var c = 5; c < lastCol; c++) {
    var h = String(headerRow[c] || "").trim();
    if (h) columns.push({ colIndex: c + 1, name: h });
  }

  var students = [];
  var currentClass = "";
  for (var r = 2; r < lastRow; r++) {
    var row = values[r];
    var clsCell = String(row[1] || "").trim();
    if (clsCell) {
      currentClass = clsCell.split(/\r?\n/)[0].trim();
    }
    var stt = String(row[0] || "").trim();
    if (stt.toUpperCase().indexOf("NGÀY") === 0) continue;

    var ho = String(row[2] || "").trim();
    var ten = String(row[3] || "").trim();
    var fullName = (ho + " " + ten).replace(/\s+/g, " ").trim();
    if (!fullName) continue;

    students.push({
      row: r + 1,
      className: currentClass,
      fullName: fullName,
      school: String(row[4] || "").trim(),
    });
  }

  return { columns: columns, students: students };
}

function appendLog_(ss, rowData) {
  var logSheet = ss.getSheetByName("B-Checker Log");
  if (!logSheet) {
    logSheet = ss.insertSheet("B-Checker Log");
    logSheet.appendRow([
      "Thời gian",
      "Lớp chấm",
      "Tên đọc từ phiếu",
      "Khớp học sinh trên Sheet",
      "Cột điểm",
      "Tổng điểm",
      "Phần I",
      "Phần II",
      "Phần III",
      "Mã đề",
      "Trạng thái",
    ]);
    logSheet.getRange(1, 1, 1, 11).setFontWeight("bold");
  }
  logSheet.appendRow(rowData);
}

function getOrCreateSyncSheet_(ss) {
  var s = ss.getSheetByName("B-Checker Sync");
  if (!s) {
    s = ss.insertSheet("B-Checker Sync");
    s.appendRow(["type", "id", "updatedAt", "payload"]);
    s.getRange(1, 1, 1, 4).setFontWeight("bold");
    s.hideSheet();
  }
  return s;
}

function ensureColumn_(sheet, data, targetColName, examDate) {
  for (var i = 0; i < data.columns.length; i++) {
    if (normalizeVN_(data.columns[i].name) === normalizeVN_(targetColName)) {
      return data.columns[i].colIndex;
    }
  }
  var colIndex = Math.max(6, sheet.getLastColumn() + 1);
  sheet.getRange(2, colIndex).setValue(targetColName).setFontWeight("bold");
  if (examDate) {
    sheet.getRange(3, colIndex).setValue(examDate);
  }
  return colIndex;
}

function findStudentMatch_(students, inputName, className) {
  var normInput = normalizeVN_(inputName);
  var asciiInput = stripAccents_(inputName);
  var inputClass = normalizeVN_(className || "");

  var pool = students;
  if (inputClass) {
    var classPool = students.filter(function (s) {
      var sc = normalizeVN_(s.className);
      return sc === inputClass || sc.indexOf(inputClass) === 0 || inputClass.indexOf(sc) === 0;
    });
    if (classPool.length > 0) pool = classPool;
  }

  for (var i = 0; i < pool.length; i++) {
    if (normalizeVN_(pool[i].fullName) === normInput) return pool[i];
  }
  for (var i = 0; i < pool.length; i++) {
    if (stripAccents_(pool[i].fullName) === asciiInput) return pool[i];
  }
  if (asciiInput.length >= 5) {
    var bestDist = 99;
    var bestCandidate = null;
    for (var i = 0; i < pool.length; i++) {
      var d = levenshtein_(asciiInput, stripAccents_(pool[i].fullName));
      if (d < bestDist) {
        bestDist = d;
        bestCandidate = pool[i];
      }
    }
    if (bestCandidate && bestDist <= 2) return bestCandidate;
  }
  return null;
}

function doGet(e) {
  try {
    var action = (e && e.parameter && e.parameter.action) || "structure";
    var ss = getSpreadsheet_();

    if (action === "loadSync") {
      var syncSheet = getOrCreateSyncSheet_(ss);
      var lastRow = syncSheet.getLastRow();
      var keys = [];
      var papers = [];
      if (lastRow >= 2) {
        var rows = syncSheet.getRange(2, 1, lastRow - 1, 4).getValues();
        for (var i = 0; i < rows.length; i++) {
          var t = String(rows[i][0] || "");
          var raw = String(rows[i][3] || "");
          if (!raw) continue;
          try {
            var parsed = JSON.parse(raw);
            if (t === "key") keys.push(parsed);
            else if (t === "paper") papers.push(parsed);
          } catch (ignore) {}
        }
      }
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true, keys: keys, papers: papers })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var sheet = getMainSheet_(ss);
    var data = readSheetStructure_(sheet);
    return ContentService.createTextOutput(
      JSON.stringify({
        ok: true,
        spreadsheetTitle: ss.getName(),
        sheetName: sheet.getName(),
        columns: data.columns,
        students: data.students,
      })
    ).setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}

function doPost(e) {
  try {
    var body = JSON.parse(e.postData.contents || "{}");
    var ss = getSpreadsheet_();

    // Lưu / xóa dữ liệu đồng bộ giữa PC và điện thoại
    if (body.action === "upsertSync" || body.action === "deleteSync") {
      var syncSheet = getOrCreateSyncSheet_(ss);
      var lastRow = syncSheet.getLastRow();
      var type = String(body.type || "paper");
      var id = String(body.id || "");
      var foundRow = -1;
      if (lastRow >= 2) {
        var ids = syncSheet.getRange(2, 1, lastRow - 1, 2).getValues();
        for (var i = 0; i < ids.length; i++) {
          if (String(ids[i][0]) === type && String(ids[i][1]) === id) {
            foundRow = i + 2;
            break;
          }
        }
      }
      if (body.action === "deleteSync") {
        if (foundRow !== -1) syncSheet.deleteRow(foundRow);
        return ContentService.createTextOutput(
          JSON.stringify({ ok: true })
        ).setMimeType(ContentService.MimeType.JSON);
      }
      var nowIso = new Date().toISOString();
      var payloadStr = JSON.stringify(body.payload || {});
      if (foundRow !== -1) {
        syncSheet.getRange(foundRow, 3, 1, 2).setValues([[nowIso, payloadStr]]);
      } else {
        syncSheet.appendRow([type, id, nowIso, payloadStr]);
      }
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    var sheet = getMainSheet_(ss);
    var data = readSheetStructure_(sheet);
    var targetColName = String(body.columnName || body.examDate || "B-Checker").trim();
    var colIndex = ensureColumn_(sheet, data, targetColName, body.examDate);
    var nowStr = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "yyyy-MM-dd HH:mm:ss");

    // Batch update (đã được AI + người dùng xác nhận)
    if (body.action === "batchUpdate" && Array.isArray(body.updates)) {
      var results = [];
      for (var k = 0; k < body.updates.length; k++) {
        var u = body.updates[k];
        var scoreVal = Number(u.score);
        var rowNum = Number(u.row);
        if (rowNum >= 3) {
          sheet.getRange(rowNum, colIndex).setValue(scoreVal);
          appendLog_(ss, [
            nowStr,
            u.className || "",
            u.studentName || "",
            (u.matchedName || "") + " (Hàng " + rowNum + ")",
            targetColName,
            scoreVal,
            u.part1Score || 0,
            u.part2Score || 0,
            u.part3Score || 0,
            u.examCode || "",
            "Đã cập nhật (AI)",
          ]);
          results.push({ id: u.id, matched: true, matchedName: u.matchedName, row: rowNum });
        } else {
          appendLog_(ss, [
            nowStr,
            u.className || "",
            u.studentName || "",
            "KHÔNG TÌM THẤY",
            targetColName,
            scoreVal,
            u.part1Score || 0,
            u.part2Score || 0,
            u.part3Score || 0,
            u.examCode || "",
            "Chưa khớp tên - cần check tay",
          ]);
          results.push({ id: u.id, matched: false });
        }
      }
      return ContentService.createTextOutput(
        JSON.stringify({ ok: true, columnName: targetColName, colIndex: colIndex, results: results })
      ).setMimeType(ContentService.MimeType.JSON);
    }

    // Single update
    var inputName = String(body.studentName || "").trim();
    var matched = findStudentMatch_(data.students, inputName, body.className || "");
    var scoreVal = Number(body.score);

    if (matched) {
      sheet.getRange(matched.row, colIndex).setValue(scoreVal);
      appendLog_(ss, [
        nowStr,
        body.className || "",
        inputName,
        matched.fullName + " (Hàng " + matched.row + ")",
        targetColName,
        scoreVal,
        body.part1Score,
        body.part2Score,
        body.part3Score,
        body.examCode || "",
        "Đã cập nhật",
      ]);

      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          matched: true,
          matchedName: matched.fullName,
          row: matched.row,
          columnName: targetColName,
          colIndex: colIndex,
        })
      ).setMimeType(ContentService.MimeType.JSON);
    } else {
      appendLog_(ss, [
        nowStr,
        body.className || "",
        inputName,
        "KHÔNG TÌM THẤY",
        targetColName,
        scoreVal,
        body.part1Score,
        body.part2Score,
        body.part3Score,
        body.examCode || "",
        "Chưa khớp tên - cần check tay",
      ]);

      return ContentService.createTextOutput(
        JSON.stringify({
          ok: true,
          matched: false,
          columnName: targetColName,
          message: "Không tìm thấy học sinh '" + inputName + "' trong Sheet, đã ghi vào tab B-Checker Log.",
        })
      ).setMimeType(ContentService.MimeType.JSON);
    }
  } catch (err) {
    return ContentService.createTextOutput(
      JSON.stringify({ ok: false, error: String(err) })
    ).setMimeType(ContentService.MimeType.JSON);
  }
}
