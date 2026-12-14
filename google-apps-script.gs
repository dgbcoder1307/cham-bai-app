/**
 * B-Checker Google Apps Script — Dán vào file Google Sheet "Checker"
 * (Tiện ích mở rộng -> Apps Script -> Dán code -> Triển khai -> Ứng dụng web -> Ai cũng có quyền truy cập)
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

function getMainSheet_(ss) {
  var sheets = ss.getSheets();
  for (var i = 0; i < sheets.length; i++) {
    if (sheets[i].getName() !== "B-Checker Log") {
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

function doGet(e) {
  try {
    var ss = SpreadsheetApp.getActiveSpreadsheet();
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
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = getMainSheet_(ss);
    var data = readSheetStructure_(sheet);

    var targetColName = String(body.columnName || body.examDate || "B-Checker").trim();
    var colIndex = -1;
    for (var i = 0; i < data.columns.length; i++) {
      if (normalizeVN_(data.columns[i].name) === normalizeVN_(targetColName)) {
        colIndex = data.columns[i].colIndex;
        break;
      }
    }

    // Nếu chưa có cột bài thi này -> tự tạo cột mới ở cuối hàng 2
    if (colIndex === -1) {
      colIndex = Math.max(6, sheet.getLastColumn() + 1);
      sheet.getRange(2, colIndex).setValue(targetColName).setFontWeight("bold");
      if (body.examDate) {
        sheet.getRange(3, colIndex).setValue(body.examDate);
      }
    }

    var inputName = String(body.studentName || "").trim();
    var inputClass = normalizeVN_(body.className || "");
    var normInput = normalizeVN_(inputName);
    var asciiInput = stripAccents_(inputName);

    // Lọc ưu tiên học sinh cùng lớp nếu khớp tên lớp (VD: 10L1)
    var pool = data.students;
    if (inputClass) {
      var classPool = data.students.filter(function (s) {
        var sc = normalizeVN_(s.className);
        return sc === inputClass || sc.indexOf(inputClass) === 0 || inputClass.indexOf(sc) === 0;
      });
      if (classPool.length > 0) pool = classPool;
    }

    var matched = null;
    // 1. Khớp chính xác có dấu
    for (var i = 0; i < pool.length; i++) {
      if (normalizeVN_(pool[i].fullName) === normInput) {
        matched = pool[i];
        break;
      }
    }
    // 2. Khớp không dấu
    if (!matched) {
      for (var i = 0; i < pool.length; i++) {
        if (stripAccents_(pool[i].fullName) === asciiInput) {
          matched = pool[i];
          break;
        }
      }
    }
    // 3. Khớp gần đúng (sai lệch <= 2 ký tự do đọc chữ viết tay)
    if (!matched && asciiInput.length >= 5) {
      var bestDist = 99;
      var bestCandidate = null;
      for (var i = 0; i < pool.length; i++) {
        var d = levenshtein_(asciiInput, stripAccents_(pool[i].fullName));
        if (d < bestDist) {
          bestDist = d;
          bestCandidate = pool[i];
        }
      }
      if (bestCandidate && bestDist <= 2) {
        matched = bestCandidate;
      }
    }

    var scoreVal = Number(body.score);
    var nowStr = Utilities.formatDate(new Date(), "Asia/Ho_Chi_Minh", "yyyy-MM-dd HH:mm:ss");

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
