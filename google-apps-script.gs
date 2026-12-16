/**
 * checker Google Apps Script — Hỗ trợ mọi file Google Sheet theo link người dùng chọn
 * Dán vào https://script.google.com -> Triển khai -> Ứng dụng web -> Bất kỳ ai (Anyone)
 */

var FALLBACK_SPREADSHEET_ID = "1xT0UpVQD4TUA2ZCUsdSNHRY-_KWFffIASxQMoM5Y6bU";

function extractSpreadsheetId_(urlOrId) {
  var s = String(urlOrId || "").trim();
  if (!s) return "";
  var m = s.match(/\/spreadsheets\/d\/([a-zA-Z0-9-_]+)/);
  if (m && m[1]) return m[1];
  if (/^[a-zA-Z0-9-_]{20,}$/.test(s)) return s;
  return "";
}

function getSpreadsheet_(urlOrId) {
  var id = extractSpreadsheetId_(urlOrId);
  if (id) {
    return SpreadsheetApp.openById(id);
  }
  var active = SpreadsheetApp.getActiveSpreadsheet();
  if (active) return active;
  return SpreadsheetApp.openById(FALLBACK_SPREADSHEET_ID);
}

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
  for (var i = 0; i <= m; i++) dp[i] = [i];
  for (var j = 0; j <= n; j++) dp[0][j] = j;
  for (var i = 1; i <= m; i++) {
    for (var j = 1; j <= n; j++) {
      var cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(dp[i - 1][j] + 1, dp[i][j - 1] + 1, dp[i - 1][j - 1] + cost);
    }
  }
  return dp[m][n];
}

function getMainSheet_(ss) {
  var sheets = ss.getSheets();
  var skip = { "B-Checker Log": true, "B-Checker Sync": true };
  for (var i = 0; i < sheets.length; i++) {
    if (!skip[sheets[i].getName()]) return sheets[i];
  }
  return sheets[0];
}

function readSheetStructure_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow < 2 || lastCol < 2) {
    return { headerRowIndex: 2, columns: [], students: [] };
  }

  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();

  // Tự động dò hàng tiêu đề (chứa HỌ/TÊN hoặc HỌ VÀ TÊN) trong 5 hàng đầu
  var headerIdx = 1;
  var classCol = -1, hoCol = -1, tenCol = -1, fullCol = -1, schoolCol = -1;
  for (var r = 0; r < Math.min(5, values.length); r++) {
    var row = values[r];
    var fHo = -1, fTen = -1, fFull = -1, fCls = -1, fSch = -1;
    for (var c = 0; c < row.length; c++) {
      var h = normalizeVN_(row[c]);
      if (!h) continue;
      if (h === "lớp" || h === "lop") fCls = c;
      else if (h === "họ" || h === "ho") fHo = c;
      else if (h === "tên" || h === "ten") fTen = c;
      else if (h.indexOf("họ") >= 0 && h.indexOf("tên") >= 0) fFull = c;
      else if (h.indexOf("trường") >= 0 || h.indexOf("truong") >= 0) fSch = c;
    }
    if ((fHo >= 0 && fTen >= 0) || fFull >= 0) {
      headerIdx = r;
      classCol = fCls;
      hoCol = fHo;
      tenCol = fTen;
      fullCol = fFull;
      schoolCol = fSch;
      break;
    }
  }

  // Fallback chuẩn mẫu Checker
  if (hoCol < 0 && fullCol < 0) {
    headerIdx = 1;
    classCol = 1;
    hoCol = 2;
    tenCol = 3;
    schoolCol = 4;
  }

  var nameEndCol = Math.max(classCol, hoCol, tenCol, fullCol, schoolCol);
  var startScoreCol = nameEndCol + 1;
  var headerRow = values[headerIdx];

  var columns = [];
  for (var c = startScoreCol; c < lastCol; c++) {
    var colTitle = String(headerRow[c] || "").trim();
    if (colTitle) columns.push({ colIndex: c + 1, name: colTitle });
  }

  var students = [];
  var currentClass = "";
  for (var r = headerIdx + 1; r < lastRow; r++) {
    var row = values[r];
    if (classCol >= 0) {
      var clsCell = String(row[classCol] || "").trim();
      if (clsCell) currentClass = clsCell.split(/\r?\n/)[0].trim();
    }
    var firstCell = String(row[0] || "").trim();
    if (firstCell.toUpperCase().indexOf("NGÀY") === 0) continue;

    var fullName = "";
    if (fullCol >= 0) {
      fullName = String(row[fullCol] || "").replace(/\s+/g, " ").trim();
    } else {
      var ho = hoCol >= 0 ? String(row[hoCol] || "").trim() : "";
      var ten = tenCol >= 0 ? String(row[tenCol] || "").trim() : "";
      fullName = (ho + " " + ten).replace(/\s+/g, " ").trim();
    }
    if (!fullName) continue;

    students.push({
      row: r + 1,
      className: currentClass,
      fullName: fullName,
      school: schoolCol >= 0 ? String(row[schoolCol] || "").trim() : "",
    });
  }

  return {
    headerRowIndex: headerIdx + 1,
    startScoreColIndex: startScoreCol + 1,
    columns: columns,
    students: students,
  };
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
  var colIndex = Math.max(data.startScoreColIndex || 6, sheet.getLastColumn() + 1);
  var hRow = data.headerRowIndex || 2;
  sheet.getRange(hRow, colIndex).setValue(targetColName).setFontWeight("bold");
  if (examDate && hRow + 1 <= sheet.getMaxRows()) {
    var subCell = String(sheet.getRange(hRow + 1, 1).getValue() || "").toUpperCase();
    if (subCell.indexOf("NGÀY") === 0) {
      sheet.getRange(hRow + 1, colIndex).setValue(examDate);
    }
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
      return sc && (sc === inputClass || sc.indexOf(inputClass) === 0 || inputClass.indexOf(sc) === 0);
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
    var params = (e && e.parameter) || {};
    var action = params.action || "structure";
    var ss = getSpreadsheet_(params.spreadsheetUrl || params.spreadsheetId || "");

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
        spreadsheetId: ss.getId(),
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
    var ss = getSpreadsheet_(body.spreadsheetUrl || body.spreadsheetId || "");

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
        return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
      }
      var nowIso = new Date().toISOString();
      var payloadStr = JSON.stringify(body.payload || {});
      if (foundRow !== -1) {
        syncSheet.getRange(foundRow, 3, 1, 2).setValues([[nowIso, payloadStr]]);
      } else {
        syncSheet.appendRow([type, id, nowIso, payloadStr]);
      }
      return ContentService.createTextOutput(JSON.stringify({ ok: true })).setMimeType(ContentService.MimeType.JSON);
    }

    var sheet = getMainSheet_(ss);
    var data = readSheetStructure_(sheet);
    var targetColName = String(body.columnName || body.examDate || "checker").trim();
    var colIndex = ensureColumn_(sheet, data, targetColName, body.examDate);
    var nowStr = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "yyyy-MM-dd HH:mm:ss");

    if (body.action === "batchUpdate" && Array.isArray(body.updates)) {
      var results = [];
      for (var k = 0; k < body.updates.length; k++) {
        var u = body.updates[k];
        var scoreVal = Number(u.score);
        var rowNum = Number(u.row);
        if (rowNum >= 2) {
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
