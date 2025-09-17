const fs = require('fs');
const path = require('path');
const iconv = require('iconv-lite');
const csv = require('csv-parser');
const jschardet = require('jschardet');

const inputDir = path.join(__dirname, 'data');
const outputDir = path.join(__dirname, 'output_json');
const overridePath = path.join(__dirname, 'encoding_override.json');

if (!fs.existsSync(outputDir)) fs.mkdirSync(outputDir);

let encodingOverride = {};
if (fs.existsSync(overridePath)) {
  encodingOverride = JSON.parse(fs.readFileSync(overridePath, 'utf8'));
}

let allData = [];
let encodingLog = [];
let needsReview = [];

function tryDecode(buffer, encodings) {
  let bestText = '';
  let bestEncoding = '';
  let minUnknown = Infinity;

  encodings.forEach(enc => {
    try {
      const text = iconv.decode(buffer, enc);
      const unknownCount = (text.match(/�/g) || []).length;
      if (unknownCount < minUnknown) {
        minUnknown = unknownCount;
        bestText = text;
        bestEncoding = enc;
      }
    } catch {}
  });

  return { text: bestText, encoding: bestEncoding };
}

fs.readdirSync(inputDir).forEach(file => {
  if (path.extname(file).toLowerCase() === '.csv') {
    const filePath = path.join(inputDir, file);
    const fileName = path.basename(file, '.csv');
    const [year, language, ...typeParts] = fileName.split('-');
    const type = typeParts.join('-');

    const buffer = fs.readFileSync(filePath);

    let finalEncoding, decodedContent;

    if (encodingOverride[file]) {
      finalEncoding = encodingOverride[file];
      decodedContent = iconv.decode(buffer, finalEncoding);
      console.log(`📄 ${file} 使用 override 編碼：${finalEncoding}`);
    } else {
      const detected = jschardet.detect(buffer);
      let guess = detected.encoding ? detected.encoding.toLowerCase() : 'utf8';
      if (guess.includes('big5')) guess = 'big5-hkscs';
      if (guess === 'gb2312' || guess === 'gbk') guess = 'gbk';
      if (guess.includes('utf-16')) guess = 'utf16-le';
      const result = tryDecode(buffer, [guess, 'utf8', 'utf8-bom', 'utf16-le', 'utf16-be', 'big5-hkscs', 'gbk']);
      decodedContent = result.text;
      finalEncoding = result.encoding;
      console.log(`📄 ${file} 偵測編碼：${guess} → 使用：${finalEncoding}`);
    }

    encodingLog.push({ file, finalEncoding });

    const utf8CsvPath = path.join(outputDir, file.replace('.csv', '_utf8.csv'));
    fs.writeFileSync(utf8CsvPath, decodedContent, 'utf8');

    const results = [];
    fs.createReadStream(utf8CsvPath)
      .pipe(csv())
   .on('data', (row) => {
  // 過濾空列
  const keysToCheck = Object.keys(row).filter(k => !['year','language','type'].includes(k));
  const isEmpty = keysToCheck.every(k => !row[k] || row[k].trim() === '');
  if (isEmpty) return;
  const hasCallNumber = row['Call Number'] || row['索書號'];
if (!hasCallNumber || hasCallNumber.trim() === '') return;

  // 欄位名稱映射
  const mappedRow = {};
  for (let key in row) {
    let newKey = key.trim();

    // 英文轉中文
   if (newKey === 'Item' || newKey === '項目') newKey = '排名';
    if (newKey === 'BIB ID') newKey = '館藏編目號碼';
    if (newKey === 'Title') newKey = '書名';
    if (newKey === 'Author') newKey = '著者';
    if (newKey === 'Call Number') newKey = '索書號';
    if (newKey.startsWith('Number of Loans in')) {
      const yearMatch = newKey.match(/\d{4}/);
      if (yearMatch) newKey = `${yearMatch[0]} 年借閱量`;
    }
    if (newKey === 'Notes') newKey = '附註';
    if (newKey === 'URL in HKPL online catalogue') newKey = '圖書館目錄連結';

    mappedRow[newKey] = row[key];
  }

  // 刪除附註欄位
  delete mappedRow['附註'];

  // 加上年份、語言、類別
  mappedRow['年份'] = parseInt(year, 10);
  mappedRow['語言'] = language;
  mappedRow['類別'] = type;

  results.push(mappedRow);
  allData.push(mappedRow);
})
      .on('end', () => {
        const jsonPath = path.join(outputDir, file.replace('.csv', '.json'));
        fs.writeFileSync(jsonPath, JSON.stringify(results, null, 2), 'utf8');
        console.log(`✅ 已轉換：${file} → ${jsonPath}`);

        // 檢查亂碼比例
        const totalText = JSON.stringify(results);
        const unknownCount = (totalText.match(/�/g) || []).length;
        const ratio = totalText.length > 0 ? unknownCount / totalText.length : 0;
        if (ratio > 0.01) {
          needsReview.push({ file, finalEncoding, unknownRatio: ratio });
        }

        // 最後一檔時輸出合併檔與檢查結果
        if (file === fs.readdirSync(inputDir).slice(-1)[0]) {
          allData.sort((a, b) => a.year - b.year);
          fs.writeFileSync(path.join(outputDir, 'all_years_combined.json'), JSON.stringify(allData, null, 2), 'utf8');
          fs.writeFileSync(path.join(outputDir, 'encoding_log.json'), JSON.stringify(encodingLog, null, 2), 'utf8');
          fs.writeFileSync(path.join(outputDir, 'needs_review.json'), JSON.stringify(needsReview, null, 2), 'utf8');
          console.log(`📦 合併檔已生成：output_json/all_years_combined.json`);
          console.log(`📝 編碼紀錄：output_json/encoding_log.json`);
          console.log(`⚠️ 需檢查檔案清單：output_json/needs_review.json`);
        }
      });
  }
});