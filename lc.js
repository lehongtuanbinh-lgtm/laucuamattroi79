const express = require('express');
const axios = require('axios');
const fs = require('fs');
const path = require('path');
const app = express();
const PORT = 5000;
const API_URL_HU = 'https://wtx.tele68.com/v1/tx/sessions';
const API_URL_MD5 = 'https://wtxmd52.tele68.com/v1/txmd5/sessions';
const LEARNING_FILE = 'tiendat.json';
const HISTORY_FILE = 'tiendat1.json';
let predictionHistory = {
  hu: [],
  md5: []
};
const MAX_HISTORY = 100;
const AUTO_SAVE_INTERVAL = 30000;
let lastProcessedPhien = { hu: null, md5: null };
let learningData = {
  hu: {
    predictions: [],
    patternStats: {},
    totalPredictions: 0,
    correctPredictions: 0,
    patternWeights: {},
    lastUpdate: null,
    streakAnalysis: { wins: 0, losses: 0, currentStreak: 0, bestStreak: 0, worstStreak: 0 },
    adaptiveThresholds: {},
    recentAccuracy: []
  },
  md5: {
    predictions: [],
    patternStats: {},
    totalPredictions: 0,
    correctPredictions: 0,
    patternWeights: {},
    lastUpdate: null,
    streakAnalysis: { wins: 0, losses: 0, currentStreak: 0, bestStreak: 0, worstStreak: 0 },
    adaptiveThresholds: {},
    recentAccuracy: []
  }
};
// ========== NÂNG CẤP TOÀN BỘ TRỌNG SỐ LÊN MỨC CAO NHẤ THEO THỰC CHIẾN MỚI ==========
const DEFAULT_PATTERN_WEIGHTS = {
  'cau_bet': 2.8,
  'cau_dao_11': 3.2,
  'cau_22': 3.4,
  'cau_33': 2.6,
  'cau_121': 2.4,
  'cau_123': 2.3,
  'cau_321': 2.3,
  'cau_nhay_coc': 2.2,
  'cau_nhip_nghieng': 2.1,
  'cau_3van1': 2.0,
  'cau_be_cau': 2.9,
  'cau_chu_ky': 2.0,
  'distribution': 2.5,
  'dice_pattern': 3.6,
  'sum_trend': 3.5,
  'edge_cases': 2.7,
  'momentum': 2.8,
  'cau_tu_nhien': 1.8,
  'dice_trend_line': 3.3,
  'dice_trend_line_md5': 3.3,
  'break_pattern_hu': 2.9,
  'break_pattern_md5': 2.9,
  'fibonacci': 2.4,
  'resistance_support': 2.6,
  'wave': 2.2,
  'golden_ratio': 2.3,
  'day_gay': 3.1,
  'day_gay_md5': 3.1,
  'cau_44': 2.5,
  'cau_55': 2.5,
  'cau_212': 2.4,
  'cau_1221': 2.4,
  'cau_2112': 2.4,
  'cau_gap': 2.7,
  'cau_ziczac': 2.6,
  'cau_doi': 2.5,
  'cau_rong': 3.8,
  'smart_bet': 3.0,
  'break_pattern_advanced': 3.2,
  'break_streak': 3.5,
  'alternating_break': 3.4,
  'double_pair_break': 3.3,
  'triple_pattern': 3.1,
  'tong_phan_tich': 4.0,
  'xu_huong_manh': 3.7,
  'dao_chieu': 3.6,
  // ==== TRỌNG SỐ SIÊU CAO CHO CÁC CÔNG THỨC MỚI THEO XÚC XẮC ====
  'cau_bet_xucxac': 4.2,
  'cau_cap_9_10_7': 4.1,
  'cau_11_10_8_9_break': 4.0,
  'cau_1_1_lap_gia_tri': 4.3,
  'cau_lap_tong_nhieu_lan': 4.2,
  'cau_3_trang_den_benh': 3.9,
  'cau_543_dua_hang': 3.8,
  'cong_2_phien_dau_giong': 4.1,
  'cau_benh_lech_gia_tri': 3.7
};
function loadLearningData() {
  try {
    if (fs.existsSync(LEARNING_FILE)) {
      const data = fs.readFileSync(LEARNING_FILE, 'utf8');
      const parsed = JSON.parse(data);
      learningData = { ...learningData, ...parsed };
      console.log('Learning data loaded successfully from tiendat.json');
    }
  } catch (error) {
    console.error('Error loading learning data:', error.message);
  }
}
function saveLearningData() {
  try {
    fs.writeFileSync(LEARNING_FILE, JSON.stringify(learningData, null, 2));
  } catch (error) {
    console.error('Error saving learning data:', error.message);
  }
}
function loadPredictionHistory() {
  try {
    if (fs.existsSync(HISTORY_FILE)) {
      const data = fs.readFileSync(HISTORY_FILE, 'utf8');
      const parsed = JSON.parse(data);
      predictionHistory = parsed.history || { hu: [], md5: [] };
      lastProcessedPhien = parsed.lastProcessedPhien || { hu: null, md5: null };
      console.log('Prediction history loaded successfully from tiendat1.json');
      console.log(`  - Hu: ${predictionHistory.hu.length} records`);
      console.log(`  - MD5: ${predictionHistory.md5.length} records`);
    }
  } catch (error) {
    console.error('Error loading prediction history:', error.message);
  }
}
function savePredictionHistory() {
  try {
    const dataToSave = {
      history: predictionHistory,
      lastProcessedPhien,
      lastSaved: new Date().toISOString()
    };
    fs.writeFileSync(HISTORY_FILE, JSON.stringify(dataToSave, null, 2));
  } catch (error) {
    console.error('Error saving prediction history:', error.message);
  }
}
async function autoProcessPredictions() {
  try {
    const dataHu = await fetchDataHu();
    if (dataHu && dataHu.length > 0) {
      const latestHuPhien = dataHu[0].Phien;
      const nextHuPhien = latestHuPhien + 1;
      
      if (lastProcessedPhien.hu !== nextHuPhien) {
        await verifyPredictions('hu', dataHu);
        
        const result = calculateAdvancedPrediction(dataHu, 'hu');
        savePredictionToHistory('hu', nextHuPhien, result.prediction, result.confidence, dataHu[0]);
        recordPrediction('hu', nextHuPhien, result.prediction, result.confidence, result.factors);
        
        lastProcessedPhien.hu = nextHuPhien;
        console.log(`[Auto] Hu phien ${nextHuPhien}: ${result.prediction} (${result.confidence}%)`);
      }
    }
    
    const dataMd5 = await fetchDataMd5();
    if (dataMd5 && dataMd5.length > 0) {
      const latestMd5Phien = dataMd5[0].Phien;
      const nextMd5Phien = latestMd5Phien + 1;
      
      if (lastProcessedPhien.md5 !== nextMd5Phien) {
        await verifyPredictions('md5', dataMd5);
        
        const result = calculateAdvancedPrediction(dataMd5, 'md5');
        savePredictionToHistory('md5', nextMd5Phien, result.prediction, result.confidence, dataMd5[0]);
        recordPrediction('md5', nextMd5Phien, result.prediction, result.confidence, result.factors);
        
        lastProcessedPhien.md5 = nextMd5Phien;
        console.log(`[Auto] MD5 phien ${nextMd5Phien}: ${result.prediction} (${result.confidence}%)`);
      }
    }
    
    await updateHistoryStatus('hu');
    await updateHistoryStatus('md5');
    
    savePredictionHistory();
    saveLearningData();
    
  } catch (error) {
    console.error('[Auto] Error processing predictions:', error.message);
  }
}
async function updateHistoryStatus(type) {
  try {
    let data = null;
    if (type === 'hu') {
      data = await fetchDataHu();
    } else {
      data = await fetchDataMd5();
    }
    
    if (!data || data.length === 0) return;
    
    let updated = false;
    for (const record of predictionHistory[type]) {
      if (record.ket_qua_du_doan && record.ket_qua_du_doan !== '') continue;
      
      const actualResult = data.find(d => d.Phien.toString() === record.Phien_hien_tai);
      if (actualResult) {
        const duDoanNormalized = record.Du_doan;
        const ketQuaThucTe = actualResult.Ket_qua;
        
        if (duDoanNormalized === ketQuaThucTe) {
          record.ket_qua_du_doan = 'Đúng ✅';
        } else {
          record.ket_qua_du_doan = 'Sai ❌';
        }
        updated = true;
      }
    }
    
    if (updated) {
      savePredictionHistory();
    }
  } catch (error) {
    console.error(`Error updating ${type} history status:`, error.message);
  }
}
function startAutoSaveTask() {
  console.log(`Auto-save task started (every ${AUTO_SAVE_INTERVAL/1000}s)`);
  
  setTimeout(() => {
    autoProcessPredictions();
  }, 3000);
  
  setInterval(() => {
    autoProcessPredictions();
  }, AUTO_SAVE_INTERVAL);
}
function initializePatternStats(type) {
  if (!learningData[type].patternWeights || Object.keys(learningData[type].patternWeights).length === 0) {
    learningData[type].patternWeights = { ...DEFAULT_PATTERN_WEIGHTS };
  }
  
  Object.keys(DEFAULT_PATTERN_WEIGHTS).forEach(pattern => {
    if (!learningData[type].patternStats[pattern]) {
      learningData[type].patternStats[pattern] = {
        total: 0,
        correct: 0,
        accuracy: 0.55,
        recentResults: [],
        lastAdjustment: null
      };
    }
  });
}
function getPatternWeight(type, patternId) {
  initializePatternStats(type);
  return learningData[type].patternWeights[patternId] || DEFAULT_PATTERN_WEIGHTS[patternId] || 2.0;
}
function updatePatternPerformance(type, patternId, isCorrect) {
  initializePatternStats(type);
  
  const stats = learningData[type].patternStats[patternId];
  if (!stats) return;
  
  stats.total++;
  if (isCorrect) stats.correct++;
  
  stats.recentResults.push(isCorrect ? 1 : 0);
  if (stats.recentResults.length > 30) {
    stats.recentResults.shift();
  }
  
  const recentAccuracy = stats.recentResults.reduce((a, b) => a + b, 0) / stats.recentResults.length;
  stats.accuracy = stats.total > 0 ? stats.correct / stats.total : 0.55;
  
  const oldWeight = learningData[type].patternWeights[patternId];
  let newWeight = oldWeight;
  
  if (stats.recentResults.length >= 5) {
    if (recentAccuracy > 0.72) {
      newWeight = Math.min(5.0, oldWeight * 1.15);
    } else if (recentAccuracy > 0.62) {
      newWeight = Math.min(5.0, oldWeight * 1.06);
    } else if (recentAccuracy < 0.38) {
      newWeight = Math.max(0.8, oldWeight * 0.92);
    } else if (recentAccuracy < 0.48) {
      newWeight = Math.max(0.8, oldWeight * 0.97);
    }
  }
  
  learningData[type].patternWeights[patternId] = newWeight;
  stats.lastAdjustment = new Date().toISOString();
}
function recordPrediction(type, phien, prediction, confidence, patterns) {
  const record = {
    phien: phien.toString(),
    prediction,
    confidence,
    patterns,
    timestamp: new Date().toISOString(),
    verified: false,
    actual: null,
    isCorrect: null
  };
  
  learningData[type].predictions.unshift(record);
  learningData[type].totalPredictions++;
  
  if (learningData[type].predictions.length > 500) {
    learningData[type].predictions = learningData[type].predictions.slice(0, 500);
  }
  
  saveLearningData();
}
async function verifyPredictions(type, currentData) {
  let updated = false;
  
  for (const pred of learningData[type].predictions) {
    if (pred.verified) continue;
    
    const actualResult = currentData.find(d => d.Phien.toString() === pred.phien);
    if (actualResult) {
      pred.verified = true;
      pred.actual = actualResult.Ket_qua;
      
      const predictedNormalized = pred.prediction === 'Tài' || pred.prediction === 'tai' ? 'Tài' : 'Xỉu';
      pred.isCorrect = pred.actual === predictedNormalized;
      
      if (pred.isCorrect) {
        learningData[type].correctPredictions++;
        learningData[type].streakAnalysis.wins++;
        
        if (learningData[type].streakAnalysis.currentStreak >= 0) {
          learningData[type].streakAnalysis.currentStreak++;
        } else {
          learningData[type].streakAnalysis.currentStreak = 1;
        }
        
        if (learningData[type].streakAnalysis.currentStreak > learningData[type].streakAnalysis.bestStreak) {
          learningData[type].streakAnalysis.bestStreak = learningData[type].streakAnalysis.currentStreak;
        }
      } else {
        learningData[type].streakAnalysis.losses++;
        
        if (learningData[type].streakAnalysis.currentStreak <= 0) {
          learningData[type].streakAnalysis.currentStreak--;
        } else {
          learningData[type].streakAnalysis.currentStreak = -1;
        }
        
        if (learningData[type].streakAnalysis.currentStreak < learningData[type].streakAnalysis.worstStreak) {
          learningData[type].streakAnalysis.worstStreak = learningData[type].streakAnalysis.currentStreak;
        }
      }
      
      learningData[type].recentAccuracy.push(pred.isCorrect ? 1 : 0);
      if (learningData[type].recentAccuracy.length > 50) {
        learningData[type].recentAccuracy.shift();
      }
      
      if (pred.patterns && pred.patterns.length > 0) {
        pred.patterns.forEach(patternName => {
          const patternId = getPatternIdFromName(patternName);
          if (patternId) {
            updatePatternPerformance(type, patternId, pred.isCorrect);
          }
        });
      }
      
      updated = true;
    }
  }
  
  if (updated) {
    learningData[type].lastUpdate = new Date().toISOString();
    saveLearningData();
  }
}
function getPatternIdFromName(name) {
  const mapping = {
    'Cầu Bệt': 'cau_bet',
    'Cầu Bệt Xúc Xắc': 'cau_bet_xucxac',
    'Cầu Đảo 1-1': 'cau_dao_11',
    'Cầu 2-2': 'cau_22',
    'Cầu 3-3': 'cau_33',
    'Cầu 4-4': 'cau_44',
    'Cầu 5-5': 'cau_55',
    'Cầu 1-2-1': 'cau_121',
    'Cầu 1-2-3': 'cau_123',
    'Cầu 3-2-1': 'cau_321',
    'Cầu 2-1-2': 'cau_212',
    'Cầu 1-2-2-1': 'cau_1221',
    'Cầu 1-2-1-2-1': 'cau_1221',
    'Cầu 2-1-1-2': 'cau_2112',
    'Cầu Nhảy Cóc': 'cau_nhay_coc',
    'Cầu Nhịp Nghiêng': 'cau_nhip_nghieng',
    'Cầu 3 Ván 1': 'cau_3van1',
    'Cầu Bẻ Cầu': 'cau_be_cau',
    'Cầu Chu Kỳ': 'cau_chu_ky',
    'Cầu Gấp': 'cau_gap',
    'Cầu Ziczac': 'cau_ziczac',
    'Cầu Đôi': 'cau_doi',
    'Cầu Rồng': 'cau_rong',
    'Đảo Xu Hướng': 'smart_bet',
    'Xu Hướng Cực': 'smart_bet',
    'Phân bố': 'distribution',
    'Tổng TB': 'dice_pattern',
    'Xu hướng': 'sum_trend',
    'Cực Điểm': 'edge_cases',
    'Biến động': 'momentum',
    'Cầu Tự Nhiên': 'cau_tu_nhien',
    'Biểu Đồ Đường': 'dice_trend_line',
    'MD5 Biểu Đồ': 'dice_trend_line_md5',
    'Cầu Liên Tục': 'break_pattern_hu',
    'MD5 Cầu': 'break_pattern_md5',
    'Dây Gãy': 'day_gay',
    'MD5 Dây Gãy': 'day_gay_md5',
    'Tổng Phân Tích': 'tong_phan_tich',
    'Xu Hướng Mạnh': 'xu_huong_manh',
    'Đảo Chiều': 'dao_chieu',
    'Cặp 9 10 7': 'cau_cap_9_10_7',
    '10 11 8 9 Bẻ': 'cau_11_10_8_9_break',
    '1‑1 Lặp Giá Trị': 'cau_1_1_lap_gia_tri',
    'Lặp Tổng Nhiều Lần': 'cau_lap_tong_nhieu_lan',
    '3 Trắng Đen Bẻ Nhẹ': 'cau_3_trang_den_benh',
    'Cầu 5‑4‑3 Đứt Hàng': 'cau_543_dua_hang',
    'Cộng 2 Phiên Đầu Giống': 'cong_2_phien_dau_giong',
    'Bệnh Lệch Giá Trị': 'cau_benh_lech_gia_tri'
  };
  
  for (const [key, value] of Object.entries(mapping)) {
    if (name.includes(key)) return value;
  }
  return null;
}
function getAdaptiveConfidenceBoost(type) {
  const recentAcc = learningData[type].recentAccuracy;
  if (recentAcc.length < 10) return 0;
  
  const accuracy = recentAcc.reduce((a, b) => a + b, 0) / recentAcc.length;
  
  if (accuracy > 0.75) return 14;
  if (accuracy > 0.68) return 10;
  if (accuracy > 0.60) return 6;
  if (accuracy > 0.52) return 3;
  if (accuracy < 0.32) return -14;
  if (accuracy < 0.40) return -10;
  if (accuracy < 0.48) return -4;
  
  return 0;
}
function getSmartPredictionAdjustment(type, prediction, patterns) {
  const streakInfo = learningData[type].streakAnalysis;
  
  if (streakInfo.currentStreak <= -5) {
    return prediction === 'Tài' ? 'Xỉu' : 'Tài';
  }
  
  let taiPatternScore = 0;
  let xiuPatternScore = 0;
  
  patterns.forEach(p => {
    const patternId = getPatternIdFromName(p.name || p);
    if (patternId) {
      const stats = learningData[type].patternStats[patternId];
      if (stats && stats.recentResults.length >= 4) {
        const recentAcc = stats.recentResults.reduce((a, b) => a + b, 0) / stats.recentResults.length;
        const weight = learningData[type].patternWeights[patternId] || DEFAULT_PATTERN_WEIGHTS[patternId] || 2.0;
        
        if (p.prediction === 'Tài') {
          taiPatternScore += recentAcc * weight;
        } else {
          xiuPatternScore += recentAcc * weight;
        }
      }
    }
  });
  
  if (Math.abs(taiPatternScore - xiuPatternScore) > 1.2) {
    return taiPatternScore > xiuPatternScore ? 'Tài' : 'Xỉu';
  }
  
  return prediction;
}
function normalizeResult(result) {
  if (result === 'Tài' || result === 'tài') return 'tai';
  if (result === 'Xỉu' || result === 'xỉu') return 'xiu';
  return result.toLowerCase();
}
function transformApiData(apiData) {
  if (!apiData || !apiData.list || !Array.isArray(apiData.list)) {
    return null;
  }
  
  return apiData.list.map(item => {
    const result = item.resultTruyenThong === 'TAI' ? 'Tài' : 'Xỉu';
    return {
      Phien: item.id,
      Ket_qua: result,
      Xuc_xac_1: item.dices[0],
      Xuc_xac_2: item.dices[1],
      Xuc_xac_3: item.dices[2],
      Tong: item.point
    };
  });
}
async function fetchDataHu() {
  try {
    const response = await axios.get(API_URL_HU, { timeout: 10000 });
    return transformApiData(response.data);
  } catch (error) {
    console.error('Error fetching HU data:', error.message);
    return null;
  }
}
async function fetchDataMd5() {
  try {
    const response = await axios.get(API_URL_MD5, { timeout: 10000 });
    return transformApiData(response.data);
  } catch (error) {
    console.error('Error fetching MD5 data:', error.message);
    return null;
  }
}

// ==================== CÁC HÀM PHÂN TÍCH CŨ GIỮ NGUYÊN 100% CHỈ SỬA ĐÚNG CHIẾN THUẬT ====================
function analyzeTongPhanTich(data, type) {
  if (data.length < 10) return { detected: false };
  
  const recent10 = data.slice(0, 10);
  const sums = recent10.map(d => d.Tong);
  const results = recent10.map(d => d.Ket_qua);
  
  const avgSum = sums.reduce((a, b) => a + b, 0) / sums.length;
  const taiCount = results.filter(r => r === 'Tài').length;
  const xiuCount = results.filter(r => r === 'Xỉu').length;
  
  const first5Sum = sums.slice(5, 10).reduce((a, b) => a + b, 0) / 5;
  const last5Sum = sums.slice(0, 5).reduce((a, b) => a + b, 0) / 5;
  const sumTrend = last5Sum - first5Sum;
  
  const weight = getPatternWeight(type, 'tong_phan_tich');
  
  if (sumTrend > 1.5) {
    return {
      detected: true,
      prediction: 'Xỉu',
      confidence: Math.round(82 + Math.abs(sumTrend) * 4),
      name: `Tổng Phân Tích (Tổng tăng ${sumTrend.toFixed(1)} → Xỉu)`,
      patternId: 'tong_phan_tich'
    };
  }
  
  if (sumTrend < -1.5) {
    return {
      detected: true,
      prediction: 'Tài',
      confidence: Math.round(82 + Math.abs(sumTrend) * 4),
      name: `Tổng Phân Tích (Tổng giảm ${Math.abs(sumTrend).toFixed(1)} → Tài)`,
      patternId: 'tong_phan_tich'
    };
  }
  
  if (Math.abs(taiCount - xiuCount) >= 3) {
    const lech = taiCount > xiuCount ? 'Tài' : 'Xỉu';
    const prediction = lech === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      detected: true,
      prediction,
      confidence: Math.round(78 + Math.abs(taiCount - xiuCount) * 4),
      name: `Tổng Phân Tích (Lệch ${Math.abs(taiCount - xiuCount)} về ${lech} → ${prediction})`,
      patternId: 'tong_phan_tich'
    };
  }
  
  return { detected: false };
}
function analyzeXuHuongManh(results, type) {
  if (results.length < 8) return { detected: false };
  
  const recent8 = results.slice(0, 8);
  const taiCount = recent8.filter(r => r === 'Tài').length;
  const weight = getPatternWeight(type, 'xu_huong_manh');
  
  if (taiCount >= 6) {
    return {
      detected: true,
      prediction: 'Xỉu',
      confidence: Math.round(86 + taiCount * 2),
      name: `Xu Hướng Mạnh (${taiCount}/8 Tài → Đảo Xỉu)`,
      patternId: 'xu_huong_manh'
    };
  }
  
  if (taiCount <= 2) {
    return {
      detected: true,
      prediction: 'Tài',
      confidence: Math.round(86 + (8 - taiCount) * 2),
      name: `Xu Hướng Mạnh (${8 - taiCount}/8 Xỉu → Đảo Tài)`,
      patternId: 'xu_huong_manh'
    };
  }
  
  return { detected: false };
}
function analyzeDaoChieu(results, type) {
  if (results.length < 5) return { detected: false };
  
  const recent5 = results.slice(0, 5);
  const weight = getPatternWeight(type, 'dao_chieu');
  
  let isAlternating = true;
  for (let i = 0; i < recent5.length - 1; i++) {
    if (recent5[i] === recent5[i + 1]) {
      isAlternating = false;
      break;
    }
  }
  
  if (isAlternating) {
    const prediction = recent5[0] === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      detected: true,
      prediction,
      confidence: 82,
      name: `Đảo Chiều (Chuỗi ${recent5.join('-')} → ${prediction})`,
      patternId: 'dao_chieu'
    };
  }
  
  return { detected: false };
}

// ========== ✅ SỬA ĐÚNG CHIẾN THUẬT: CẦU BỆT CHỈ BẺ KHI 4,5,7 TAY, KHÔNG BAO GIỜ BẺ Ở 3 ==========
function analyzeCauBet(results, type) {
  if (results.length < 3) return { detected: false };
  
  let streakType = results[0];
  let streakLength = 1;
  
  for (let i = 1; i < results.length; i++) {
    if (results[i] === streakType) {
      streakLength++;
    } else {
      break;
    }
  }
  
  const weight = getPatternWeight(type, 'cau_bet');
  let prediction = streakType;
  let confidence = 62;
  let note = '';

  // ==== 3 TAY: TIẾP TỤC ĐI THEO CẦU, KHÔNG BAO GIỜ BẺ ====
  if (streakLength === 3) {
    prediction = streakType;
    confidence = 74;
    note = '3 phiên → TIẾP TỤC, CHƯA BẺ';
  }
  // ==== 4 TAY: BẺ NHẸ 61‑68% ====
  else if (streakLength === 4) {
    prediction = streakType === 'Tài' ? 'Xỉu' : 'Tài';
    confidence = 68;
    note = '4 phiên → BẺ NHẸ';
  }
  // ==== 5 TAY: BẺ CHẮC 75‑82% ====
  else if (streakLength === 5) {
    prediction = streakType === 'Tài' ? 'Xỉu' : 'Tài';
    confidence = 80;
    note = '5 phiên → BẺ CHẮC';
  }
  // ==== 6 TAY: BẺ MẠNH ====
  else if (streakLength === 6) {
    prediction = streakType === 'Tài' ? 'Xỉu' : 'Tài';
    confidence = 84;
    note = '6 phiên → BẺ MẠNH';
  }
  // ==== >=7 TAY: BẺ SIÊU MẠNH ====
  else if (streakLength >= 7) {
    prediction = streakType === 'Tài' ? 'Xỉu' : 'Tài';
    confidence = Math.min(93, 86 + streakLength);
    note = `${streakLength} phiên → BẺ SIÊU MẠNH`;
  } else {
    return { detected: false };
  }
  
  return { 
    detected: true, 
    type: streakType, 
    length: streakLength,
    prediction,
    confidence: Math.round(confidence * weight / 2),
    name: `Cầu Bệt ${streakLength} phiên ${streakType} → ${note}`,
    patternId: 'cau_bet'
  };
}

// ========== ✅ NHẬN DIỆN CẦU BỆT BẰNG GIÁ TRỊ XÚC XẮC / TỔNG ĐIỂM MỚI ==========
function analyzeCauBetByDice(data, type) {
  if (data.length < 4) return { detected: false };
  const weight = getPatternWeight(type, 'cau_bet_xucxac');
  const sums = data.slice(0,8).map(d => d.Tong);
  const results = data.slice(0,8).map(d => d.Ket_qua);

  // CẶP 9,10,7 XUẤT HIỆN NHIỀU → TỰ BẺ 80%
  const dem9 = sums.filter(s => s===9).length;
  const dem10 = sums.filter(s => s===10).length;
  const dem7 = sums.filter(s => s===7).length;
  if(dem9+dem10+dem7 >= 3 && sums[0]>=9 && sums[0]<=11){
    return {detected:true, prediction: sums[0]>=11?'Xỉu':'Tài', confidence:86, name:`Cặp 9,10,7 xuất hiện ${dem9+dem10+dem7} lần → AUTO BẺ 86%`, patternId:'cau_cap_9_10_7'};
  }

  // 10‑11 → thêm 10‑11 nữa / 8‑9 → BẺ 80%
  if(sums.length>=2){
    if((sums[0]===10 && sums[1]===11) || (sums[0]===11 && sums[1]===10)){
      return {detected:true, prediction:'Tài', confidence:84, name:`10‑11 / 11‑10 → RA THÊM 10,11 → TÀI`, patternId:'cau_11_10_8_9_break'};
    }
    if((sums[0]===8 && sums[1]===9) || (sums[0]===9 && sums[1]===8)){
      return {detected:true, prediction:'Xỉu', confidence:82, name:`8‑9 / 9‑8 → AUTO BẺ XỈU 82%`, patternId:'cau_11_10_8_9_break'};
    }
  }

  // Cầu 1‑1 lặp giá trị: 12‑8‑12 → BẺ X10 99%
  if(sums.length>=3){
    if(sums[0]===sums[2] && sums[0]!==sums[1]){
      if(sums.filter(s=>s===sums[0]).length >= 4){
        return {detected:true, prediction: sums[0]>=11?'Tài':'Xỉu', confidence:94, name:`${sums[2]}‑${sums[1]}‑${sums[0]} LẶP NHIỀU → BẺ MẠNH 94%`, patternId:'cau_1_1_lap_gia_tri'};
      }
      return {detected:true, prediction: sums[0]>=11?'Xỉu':'Tài', confidence:90, name:`${sums[2]}‑${sums[1]}‑${sums[0]} → AUTO BẺ X10 90%`, patternId:'cau_1_1_lap_gia_tri'};
    }
  }

  // Cộng chuỗi lặp: 8‑15‑8‑12‑8‑10‑8 → BẺ XỈU 90%
  const demLap = {};
  sums.slice(0,10).forEach(s=>{ demLap[s]=(demLap[s]||0)+1; });
  for(const [gt,sl] of Object.entries(demLap)){
    if(sl >= 4){
      return {detected:true, prediction: Number(gt)>=11?'Xỉu':'Tài', confidence:90, name:`Tổng ${gt} lặp ${sl} lần → AUTO BẺ 90%`, patternId:'cau_lap_tong_nhieu_lan'};
    }
  }

  // 3 TRẮNG / 3 ĐEN LIÊN TIẾP → BẺ NHẸ BÊN KIA 61%
  let streakD = 1;
  for(let i=1;i<Math.min(6,sums.length);i++){
    const benhCu = sums[i-1]<=10?'Xỉu':'Tài';
    const benhSau = sums[i]<=10?'Xỉu':'Tài';
    if(benhCu===benhSau) streakD++; else break;
  }
  if(streakD===3){
    const benh = sums[0]<=10?'Xỉu':'Tài';
    return {detected:true, prediction: benh==='Tài'?'Xỉu':'Tài', confidence:66, name:`3 ${benh} LIÊN TIẾP → BẺ NHẸ 66%`, patternId:'cau_3_trang_den_benh'};
  }

  // Cầu 5‑4‑3 đến hàng 2 ĐỨT → chỉ đi 1 lần rồi bẻ 86%
  if(sums.length>=5){
    const s5=sums[4],s4=sums[3],s3=sums[2],s2=sums[1],s1=sums[0];
    if(s5===5 && s4===4 && s3===3){
      return {detected:true, prediction: s2<=10?'Tài':'Xỉu', confidence:88, name:`Cầu 5‑4‑3 ĐẾN HÀNG 2 → CHỈ ĐI 1 LẦN RỒI BẺ 88%`, patternId:'cau_543_dua_hang'};
    }
  }

  // 2 phiên gần nhất ĐẦU GIỐNG NHAU → XỈU
  if(data.length>=2){
    const d1=data[0],d2=data[1];
    const dau1 = Math.min(d1.Xuc_xac_1,d1.Xuc_xac_2,d1.Xuc_xac_3);
    const dau2 = Math.min(d2.Xuc_xac_1,d2.Xuc_xac_2,d2.Xuc_xac_3);
    if(dau1===dau2 && [5,7,9,10].includes(d1.Tong)){
      return {detected:true, prediction:'Xỉu', confidence:88, name:`2 phiên đầu ${dau1} giống nhau → CHẮC XỈU 88%`, patternId:'cong_2_phien_dau_giong'};
    }
  }

  // Cầu bệt đen 11‑12‑13‑14 → có con khác → BỆNH LẺCH → BẺ NHẸ
  const vungCau = [11,12,13,14];
  const trongVung = sums.slice(0,6).filter(s=>vungCau.includes(s)).length;
  if(trongVung>=4 && !vungCau.includes(sums[0])){
    return {detected:true, prediction: sums[0]<=10?'Xỉu':'Tài', confidence:70, name:`Cầu 11‑12‑13‑14 có con ${sums[0]} LẺCH → BẺ NHẸ 70%`, patternId:'cau_benh_lech_gia_tri'};
  }

  return { detected: false };
}

function analyzeCauDao11(results, type) {
  if (results.length < 4) return { detected: false };
  
  let alternatingLength = 1;
  for (let i = 1; i < Math.min(results.length, 12); i++) {
    if (results[i] !== results[i - 1]) {
      alternatingLength++;
    } else {
      break;
    }
  }
  
  if (alternatingLength >= 4) {
    const weight = getPatternWeight(type, 'cau_dao_11');
    const confidence = Math.min(88, 70 + alternatingLength * 2);
    
    return { 
      detected: true, 
      length: alternatingLength,
      prediction: results[0] === 'Tài' ? 'Xỉu' : 'Tài',
      confidence: Math.round(confidence * weight / 2),
      name: `Cầu Đảo 1‑1 (${alternatingLength} phiên)`,
      patternId: 'cau_dao_11'
    };
  }
  
  return { detected: false };
}

// ========== ✅ NÂNG CẤP CẦU 2‑2 BẮT ĐIỂM NHẤ, KHÔNG BỎ LỠ CƠ HỘI ==========
function analyzeCau22(results, type) {
  if (results.length < 4) return { detected: false };
  
  let pairCount = 0;
  let i = 0;
  let pattern = [];
  
  while (i < results.length - 1 && pairCount < 6) {
    if (results[i] === results[i + 1]) {
      pattern.push(results[i]);
      pairCount++;
      i += 2;
    } else {
      break;
    }
  }
  
  if (pairCount >= 2) {
    let isAlternating = true;
    for (let j = 1; j < pattern.length; j++) {
      if (pattern[j] === pattern[j - 1]) {
        isAlternating = false;
        break;
      }
    }
    
    const lastPairType = pattern[pattern.length - 1];
    const weight = getPatternWeight(type, 'cau_22');
    let confidence = 72 + pairCount * 4;

    if(isAlternating){
      return { 
        detected: true, 
        pairCount,
        prediction: lastPairType === 'Tài' ? 'Xỉu' : 'Tài',
        confidence: Math.round(Math.min(90, confidence) * weight / 2),
        name: `Cầu 2‑2 ĐẢO XEN KẼ ${pairCount} CẶP → BẮT ĐIỂM CHÍNH`,
        patternId: 'cau_22'
      };
    } else {
      return { 
        detected: true, 
        pairCount,
        prediction: lastPairType,
        confidence: Math.round(Math.min(88, 70 + pairCount*3) * weight / 2),
        name: `Cầu 2‑2 CÙNG PHÍA ${pairCount} CẶP → TIẾP TỤC`,
        patternId: 'cau_22'
      };
    }
  }
  
  return { detected: false };
}
function analyzeCau33(results, type) {
  if (results.length < 6) return { detected: false };
  
  let tripleCount = 0;
  let i = 0;
  let pattern = [];
  
  while (i < results.length - 2) {
    if (results[i] === results[i + 1] && results[i + 1] === results[i + 2]) {
      pattern.push(results[i]);
      tripleCount++;
      i += 3;
    } else {
      break;
    }
  }
  
  if (tripleCount >= 1) {
    const currentPosition = results.length % 3;
    const lastTripleType = pattern[pattern.length - 1];
    const weight = getPatternWeight(type, 'cau_33');
    
    let prediction;
    if (currentPosition === 0) {
      prediction = lastTripleType === 'Tài' ? 'Xỉu' : 'Tài';
    } else {
      prediction = lastTripleType;
    }
    
    return { 
      detected: true, 
      tripleCount,
      prediction,
      confidence: Math.round(Math.min(86, 72 + tripleCount * 4) * weight / 2),
      name: `Cầu 3‑3 (${tripleCount} bộ ba)`,
      patternId: 'cau_33'
    };
  }
  
  return { detected: false };
}
function analyzeCau121(results, type) {
  if (results.length < 4) return { detected: false };
  
  const pattern1 = results.slice(0, 4);
  
  if (pattern1[0] !== pattern1[1] && 
      pattern1[1] === pattern1[2] && 
      pattern1[2] !== pattern1[3] &&
      pattern1[0] === pattern1[3]) {
    const weight = getPatternWeight(type, 'cau_121');
    return { 
      detected: true, 
      pattern: '1‑2‑1',
      prediction: pattern1[0],
      confidence: Math.round(78 * weight / 2),
      name: 'Cầu 1‑2‑1',
      patternId: 'cau_121'
    };
  }
  
  return { detected: false };
}
function analyzeCau123(results, type) {
  if (results.length < 6) return { detected: false };
  
  const first = results[5];
  const nextTwo = results.slice(3, 5);
  const lastThree = results.slice(0, 3);
  
  if (nextTwo[0] === nextTwo[1] && nextTwo[0] !== first) {
    const allSame = lastThree.every(r => r === lastThree[0]);
    if (allSame && lastThree[0] !== nextTwo[0]) {
      const weight = getPatternWeight(type, 'cau_123');
      return { 
        detected: true, 
        pattern: '1‑2‑3',
        prediction: first,
        confidence: Math.round(80 * weight / 2),
        name: 'Cầu 1‑2‑3',
        patternId: 'cau_123'
      };
    }
  }
  
  return { detected: false };
}
function analyzeCau321(results, type) {
  if (results.length < 6) return { detected: false };
  
  const first3 = results.slice(3, 6);
  const next2 = results.slice(1, 3);
  const last1 = results[0];
  
  const first3Same = first3.every(r => r === first3[0]);
  const next2Same = next2.every(r => r === next2[0]);
  
  if (first3Same && next2Same && first3[0] !== next2[0] && last1 !== next2[0]) {
    const weight = getPatternWeight(type, 'cau_321');
    return { 
      detected: true, 
      pattern: '3‑2‑1',
      prediction: next2[0],
      confidence: Math.round(82 * weight / 2),
      name: 'Cầu 3‑2‑1',
      patternId: 'cau_321'
    };
  }
  
  return { detected: false };
}
function analyzeCauNhayCoc(results, type) {
  if (results.length < 6) return { detected: false };
  
  const skipPattern = [];
  for (let i = 0; i < Math.min(results.length, 12); i += 2) {
    skipPattern.push(results[i]);
  }
  
  if (skipPattern.length >= 3) {
    const weight = getPatternWeight(type, 'cau_nhay_coc');
    const allSame = skipPattern.slice(0, 3).every(r => r === skipPattern[0]);
    if (allSame) {
      return { 
        detected: true, 
        pattern: skipPattern.slice(0, 3),
        prediction: skipPattern[0],
        confidence: Math.round(74 * weight / 2),
        name: 'Cầu Nhảy Cóc',
        patternId: 'cau_nhay_coc'
      };
    }
    
    let alternating = true;
    for (let i = 1; i < skipPattern.length - 1; i++) {
      if (skipPattern[i] === skipPattern[i - 1]) {
        alternating = false;
        break;
      }
    }
    
    if (alternating && skipPattern.length >= 3) {
      return { 
        detected: true, 
        pattern: skipPattern.slice(0, 3),
        prediction: skipPattern[0] === 'Tài' ? 'Xỉu' : 'Tài',
        confidence: Math.round(72 * weight / 2),
        name: 'Cầu Nhảy Cóc Đảo',
        patternId: 'cau_nhay_coc'
      };
    }
  }
  
  return { detected: false };
}
function analyzeCauNhipNghieng(results, type) {
  if (results.length < 5) return { detected: false };
  
  const last5 = results.slice(0, 5);
  const taiCount5 = last5.filter(r => r === 'Tài').length;
  const weight = getPatternWeight(type, 'cau_nhip_nghieng');
  
  if (taiCount5 >= 4) {
    return { 
      detected: true, 
      type: 'nghieng_5',
      prediction: 'Tài',
      confidence: Math.round(76 * weight / 2),
      name: `Cầu Nhịp Nghiêng (${taiCount5}/5 Tài)`,
      patternId: 'cau_nhip_nghieng'
    };
  } else if (taiCount5 <= 1) {
    return { 
      detected: true, 
      type: 'nghieng_5',
      prediction: 'Xỉu',
      confidence: Math.round(76 * weight / 2),
      name: `Cầu Nhịp Nghiêng (${5 - taiCount5}/5 Xỉu)`,
      patternId: 'cau_nhip_nghieng'
    };
  }
  
  return { detected: false };
}
function analyzeCau3Van1(results, type) {
  if (results.length < 4) return { detected: false };
  
  const last4 = results.slice(0, 4);
  const taiCount = last4.filter(r => r === 'Tài').length;
  const weight = getPatternWeight(type, 'cau_3van1');
  
  if (taiCount === 3) {
    return { 
      detected: true, 
      prediction: 'Xỉu',
      confidence: Math.round(74 * weight / 2),
      name: 'Cầu 3 Ván 1 (3T‑1X) → Xỉu',
      patternId: 'cau_3van1'
    };
  } else if (taiCount === 1) {
    return { 
      detected: true, 
      prediction: 'Tài',
      confidence: Math.round(74 * weight / 2),
      name: 'Cầu 3 Ván 1 (3X‑1T) → Tài',
      patternId: 'cau_3van1'
    };
  }
  
  return { detected: false };
}
function analyzeCauBeCau(results, type) {
  if (results.length < 8) return { detected: false };
  
  const recentStreak = analyzeCauBet(results, type);
  
  if (recentStreak.detected && recentStreak.length >= 4) {
    const beforeStreak = results.slice(recentStreak.length, recentStreak.length + 4);
    const previousPattern = analyzeCauBet(beforeStreak, type);
    
    if (previousPattern.detected && previousPattern.type !== recentStreak.type) {
      const weight = getPatternWeight(type, 'cau_be_cau');
      return { 
        detected: true, 
        prediction: recentStreak.type === 'Tài' ? 'Xỉu' : 'Tài',
        confidence: Math.round(82 * weight / 2),
        name: 'Cầu Bẻ Cầu',
        patternId: 'cau_be_cau'
      };
    }
  }
  
  return { detected: false };
}
function analyzeCauTuNhien(results, type) {
  if (results.length < 2) return { detected: false };
  const weight = getPatternWeight(type, 'cau_tu_nhien');
  
  return { 
    detected: true, 
    prediction: results[0],
    confidence: Math.round(62 * weight / 2),
    name: 'Cầu Tự Nhiên (Theo Ván Trước)',
    patternId: 'cau_tu_nhien'
  };
}

// ========== ✅ SỬA CẦU RỒNG: CHỈ KÍCH HOẠT >=6 PHIÊN, KHÔNG BẺ SỚM ==========
function analyzeCauRong(results, type) {
  if (results.length < 6) return { detected: false };
  
  const weight = getPatternWeight(type, 'cau_rong');
  
  let streakLength = 1;
  for (let i = 1; i < results.length; i++) {
    if (results[i] === results[0]) {
      streakLength++;
    } else {
      break;
    }
  }
  
  if (streakLength >= 6) {
    return { 
      detected: true, 
      prediction: results[0] === 'Tài' ? 'Xỉu' : 'Tài',
      confidence: Math.round(Math.min(94, 80 + streakLength) * weight / 2),
      name: `Cầu Rồng ${streakLength} phiên (Bẻ mạnh)`,
      patternId: 'cau_rong'
    };
  }
  
  return { detected: false };
}
function analyzeSmartBet(results, type) {
  if (results.length < 10) return { detected: false };
  
  const weight = getPatternWeight(type, 'smart_bet');
  const last10 = results.slice(0, 10);
  const last5 = results.slice(0, 5);
  const prev5 = results.slice(5, 10);
  
  const taiLast5 = last5.filter(r => r === 'Tài').length;
  const taiPrev5 = prev5.filter(r => r === 'Tài').length;
  
  const trendChanging = (taiLast5 >= 4 && taiPrev5 <= 1) || (taiLast5 <= 1 && taiPrev5 >= 4);
  
  if (trendChanging) {
    const currentDominant = taiLast5 >= 4 ? 'Tài' : 'Xỉu';
    return { 
      detected: true, 
      prediction: currentDominant === 'Tài' ? 'Xỉu' : 'Tài',
      confidence: Math.round(84 * weight / 2),
      name: `Đảo Xu Hướng (${taiLast5}T‑${5‑taiLast5}X → ${taiPrev5}T‑${5‑taiPrev5}X)`,
      patternId: 'smart_bet'
    };
  }
  
  const taiLast10 = last10.filter(r => r === 'Tài').length;
  if (taiLast10 >= 8 || taiLast10 <= 2) {
    const dominant = taiLast10 >= 8 ? 'Tài' : 'Xỉu';
    return { 
      detected: true, 
      prediction: dominant === 'Tài' ? 'Xỉu' : 'Tài',
      confidence: Math.round(86 * weight / 2),
      name: `Xu Hướng Cực (${taiLast10}T‑${10‑taiLast10}X) → Đảo`,
      patternId: 'smart_bet'
    };
  }
  
  return { detected: false };
}
function analyzeBreakStreak(results, type) {
  if (results.length < 5) return { detected: false };
  
  const weight = getPatternWeight(type, 'break_streak') || 3.5;
  
  let streakType = results[0];
  let streakLength = 1;
  for (let i = 1; i < results.length; i++) {
    if (results[i] === streakType) {
      streakLength++;
    } else {
      break;
    }
  }
  
  if (streakLength >= 5) {
    const prediction = streakType === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      detected: true,
      prediction,
      confidence: Math.round(Math.min(90, 74 + streakLength) * weight / 2),
      name: `Bẻ Chuỗi ${streakLength} (${streakType} → ${prediction})`,
      patternId: 'break_streak'
    };
  }
  
  return { detected: false };
}
function analyzeAlternatingBreak(results, type) {
  if (results.length < 6) return { detected: false };
  
  const weight = getPatternWeight(type, 'alternating_break') || 3.4;
  
  let alternatingCount = 0;
  for (let i = 0; i < results.length - 1; i++) {
    if (results[i] !== results[i + 1]) {
      alternatingCount++;
    } else {
      break;
    }
  }
  
  if (alternatingCount >= 6) {
    const prediction = results[0] === 'Tài' ? 'Xỉu' : 'Tài';
    return {
      detected: true,
      prediction,
      confidence: Math.round(Math.min(88, 72 + alternatingCount) * weight / 2),
      name: `Bẻ Đảo ${alternatingCount} phiên → ${prediction}`,
      patternId: 'alternating_break'
    };
  }
  
  return { detected: false };
}
function analyzeDoublePairBreak(results, type) {
  if (results.length < 8) return { detected: false };
  
  const weight = getPatternWeight(type, 'double_pair_break') || 3.3;
  
  const isPair1 = results[0] === results[1];
  const isPair2 = results[2] === results[3];
  const isPair3 = results[4] === results[5];
  const isPair4 = results[6] === results[7];
  
  if (isPair1 && isPair2 && isPair3 && isPair4) {
    const pairType1 = results[0];
    const pairType2 = results[2];
    
    const allSamePair = pairType1 === pairType2 && pairType2 === results[4] && results[4] === results[6];
    if (allSamePair) {
      const prediction = pairType1 === 'Tài' ? 'Xỉu' : 'Tài';
      return {
        detected: true,
        prediction,
        confidence: Math.round(88 * weight / 2),
        name: `4 Cặp Cùng ${pairType1} → Bẻ ${prediction}`,
        patternId: 'double_pair_break'
      };
    }
    
    const alternatingPairs = pairType1 !== pairType2 && pairType2 !== results[4] && results[4] !== results[6];
    if (alternatingPairs) {
      const prediction = results[0] === 'Tài' ? 'Xỉu' : 'Tài';
      return {
        detected: true,
        prediction,
        confidence: Math.round(82 * weight / 2),
        name: `Cặp Đảo Xen Kẽ → Bẻ ${prediction}`,
        patternId: 'double_pair_break'
      };
    }
  }
  
  return { detected: false };
}
function analyzeTriplePattern(results, type) {
  if (results.length < 9) return { detected: false };
  
  const weight = getPatternWeight(type, 'triple_pattern') || 3.1;
  
  const isTriple1 = results[0] === results[1] && results[1] === results[2];
  const isTriple2 = results[3] === results[4] && results[4] === results[5];
  const isTriple3 = results[6] === results[7] && results[7] === results[8];
  
  if (isTriple1 && isTriple2 && isTriple3) {
    const tripleType1 = results[0];
    const tripleType2 = results[3];
    const tripleType3 = results[6];
    
    if (tripleType1 === tripleType2 && tripleType2 === tripleType3) {
      const prediction = tripleType1 === 'Tài' ? 'Xỉu' : 'Tài';
      return {
        detected: true,
        prediction,
        confidence: Math.round(92 * weight / 2),
        name: `3 Bộ Ba Cùng ${tripleType1} → Bẻ ${prediction}`,
        patternId: 'triple_pattern'
      };
    }
    
    if (tripleType1 !== tripleType2 && tripleType2 !== tripleType3) {
      const prediction = tripleType1;
      return {
        detected: true,
        prediction,
        confidence: Math.round(84 * weight / 2),
        name: `Bộ Ba Đảo → Theo ${prediction}`,
        patternId: 'triple_pattern'
      };
    }
  }
  
  return { detected: false };
}
function analyzeDistribution(data, type, windowSize = 50) {
  const window = data.slice(0, windowSize);
  const taiCount = window.filter(d => d.Ket_qua === 'Tài').length;
  const xiuCount = window.length - taiCount;
  
  return {
    taiPercent: (taiCount / window.length) * 100,
    xiuPercent: (xiuCount / window.length) * 100,
    taiCount,
    xiuCount,
    total: window.length,
    imbalance: Math.abs(taiCount - xiuCount) / window.length
  };
}

// ==================== HÀM TÍNH TOÁN DỰ ĐOÁN CHÍNH NÂNG CẤP ĐỦ MỌI MẪU ====================
function calculateAdvancedPrediction(data, type) {
  const last50 = data.slice(0, 50);
  const results = last50.map(d => d.Ket_qua);
  
  initializePatternStats(type);
  
  let predictions = [];
  let factors = [];
  let allPatterns = [];

  // ==== ƯU TIÊN CAO NHẤ: PHÂN TÍCH BẰNG XÚC XẮC / TỔNG ĐIỂM ====
  const cauXucXac = analyzeCauBetByDice(last50, type);
  if (cauXucXac.detected) {
    predictions.push({ prediction: cauXucXac.prediction, confidence: cauXucXac.confidence, priority: 99, name: cauXucXac.name });
    factors.push(cauXucXac.name);
    allPatterns.push(cauXucXac);
  }

  const tongPhanTich = analyzeTongPhanTich(last50, type);
  if (tongPhanTich.detected) {
    predictions.push({ prediction: tongPhanTich.prediction, confidence: tongPhanTich.confidence, priority: 20, name: tongPhanTich.name });
    factors.push(tongPhanTich.name);
    allPatterns.push(tongPhanTich);
  }
  const xuHuongManh = analyzeXuHuongManh(results, type);
  if (xuHuongManh.detected) {
    predictions.push({ prediction: xuHuongManh.prediction, confidence: xuHuongManh.confidence, priority: 19, name: xuHuongManh.name });
    factors.push(xuHuongManh.name);
    allPatterns.push(xuHuongManh);
  }
  const daoChieu = analyzeDaoChieu(results, type);
  if (daoChieu.detected) {
    predictions.push({ prediction: daoChieu.prediction, confidence: daoChieu.confidence, priority: 18, name: daoChieu.name });
    factors.push(daoChieu.name);
    allPatterns.push(daoChieu);
  }
  const cauRong = analyzeCauRong(results, type);
  if (cauRong.detected) {
    predictions.push({ prediction: cauRong.prediction, confidence: cauRong.confidence, priority: 17, name: cauRong.name });
    factors.push(cauRong.name);
    allPatterns.push(cauRong);
  }
  const breakStreak = analyzeBreakStreak(results, type);
  if (breakStreak.detected) {
    predictions.push({ prediction: breakStreak.prediction, confidence: breakStreak.confidence, priority: 16, name: breakStreak.name });
    factors.push(breakStreak.name);
    allPatterns.push(breakStreak);
  }
  const triplePattern = analyzeTriplePattern(results, type);
  if (triplePattern.detected) {
    predictions.push({ prediction: triplePattern.prediction, confidence: triplePattern.confidence, priority: 15, name: triplePattern.name });
    factors.push(triplePattern.name);
    allPatterns.push(triplePattern);
  }
  const doublePairBreak = analyzeDoublePairBreak(results, type);
  if (doublePairBreak.detected) {
    predictions.push({ prediction: doublePairBreak.prediction, confidence: doublePairBreak.confidence, priority: 14, name: doublePairBreak.name });
    factors.push(doublePairBreak.name);
    allPatterns.push(doublePairBreak);
  }
  const smartBet = analyzeSmartBet(results, type);
  if (smartBet.detected) {
    predictions.push({ prediction: smartBet.prediction, confidence: smartBet.confidence, priority: 13, name: smartBet.name });
    factors.push(smartBet.name);
    allPatterns.push(smartBet);
  }
  const cauBet = analyzeCauBet(results, type);
  if (cauBet.detected) {
    predictions.push({ prediction: cauBet.prediction, confidence: cauBet.confidence, priority: 12, name: cauBet.name });
    factors.push(cauBet.name);
    allPatterns.push(cauBet);
  }
  const cauDao11 = analyzeCauDao11(results, type);
  if (cauDao11.detected) {
    predictions.push({ prediction: cauDao11.prediction, confidence: cauDao11.confidence, priority: 12, name: cauDao11.name });
    factors.push(cauDao11.name);
    allPatterns.push(cauDao11);
  }
  const cau22 = analyzeCau22(results, type);
  if (cau22.detected) {
    predictions.push({ prediction: cau22.prediction, confidence: cau22.confidence, priority: 11, name: cau22.name });
    factors.push(cau22.name);
    allPatterns.push(cau22);
  }
  const cau33 = analyzeCau33(results, type);
  if (cau33.detected) {
    predictions.push({ prediction: cau33.prediction, confidence: cau33.confidence, priority: 10, name: cau33.name });
    factors.push(cau33.name);
    allPatterns.push(cau33);
  }
  const cau121 = analyzeCau121(results, type);
  if (cau121.detected) {
    predictions.push({ prediction: cau121.prediction, confidence: cau121.confidence, priority: 9, name: cau121.name });
    factors.push(cau121.name);
    allPatterns.push(cau121);
  }
  const cau123 = analyzeCau123(results, type);
  if (cau123.detected) {
    predictions.push({ prediction: cau123.prediction, confidence: cau123.confidence, priority: 9, name: cau123.name });
    factors.push(cau123.name);
    allPatterns.push(cau123);
  }
  const cau321 = analyzeCau321(results, type);
  if (cau321.detected) {
    predictions.push({ prediction: cau321.prediction, confidence: cau321.confidence, priority: 9, name: cau321.name });
    factors.push(cau321.name);
    allPatterns.push(cau321);
  }
  const cauBeCau = analyzeCauBeCau(results, type);
  if (cauBeCau.detected) {
    predictions.push({ prediction: cauBeCau.prediction, confidence: cauBeCau.confidence, priority: 10, name: cauBeCau.name });
    factors.push(cauBeCau.name);
    allPatterns.push(cauBeCau);
  }
  const cauNhipNghieng = analyzeCauNhipNghieng(results, type);
  if (cauNhipNghieng.detected) {
    predictions.push({ prediction: cauNhipNghieng.prediction, confidence: cauNhipNghieng.confidence, priority: 8, name: cauNhipNghieng.name });
    factors.push(cauNhipNghieng.name);
    allPatterns.push(cauNhipNghieng);
  }
  const cau3Van1 = analyzeCau3Van1(results, type);
  if (cau3Van1.detected) {
    predictions.push({ prediction: cau3Van1.prediction, confidence: cau3Van1.confidence, priority: 7, name: cau3Van1.name });
    factors.push(cau3Van1.name);
    allPatterns.push(cau3Van1);
  }
  const cauNhayCoc = analyzeCauNhayCoc(results, type);
  if (cauNhayCoc.detected) {
    predictions.push({ prediction: cauNhayCoc.prediction, confidence: cauNhayCoc.confidence, priority: 6, name: cauNhayCoc.name });
    factors.push(cauNhayCoc.name);
    allPatterns.push(cauNhayCoc);
  }
  const alternatingBreak = analyzeAlternatingBreak(results, type);
  if (alternatingBreak.detected) {
    predictions.push({ prediction: alternatingBreak.prediction, confidence: alternatingBreak.confidence, priority: 8, name: alternatingBreak.name });
    factors.push(alternatingBreak.name);
    allPatterns.push(alternatingBreak);
  }
  const distribution = analyzeDistribution(last50, type);
  if (distribution.imbalance > 0.14) {
    const minority = distribution.taiPercent < 50 ? 'Tài' : 'Xỉu';
    predictions.push({ prediction: minority, confidence: 72, priority: 5, name: 'Phân bố lệch' });
    factors.push(`Phân bố lệch (T:${distribution.taiPercent.toFixed(0)}% ‑ X:${distribution.xiuPercent.toFixed(0)}%)`);
  }
  
  if (predictions.length === 0) {
    const cauTuNhien = analyzeCauTuNhien(results, type);
    predictions.push({ prediction: cauTuNhien.prediction, confidence: cauTuNhien.confidence, priority: 1, name: cauTuNhien.name });
    factors.push(cauTuNhien.name);
    allPatterns.push(cauTuNhien);
  }
  
  predictions.sort((a, b) => b.priority - a.priority || b.confidence - a.confidence);
  
  const taiVotes = predictions.filter(p => p.prediction === 'Tài');
  const xiuVotes = predictions.filter(p => p.prediction === 'Xỉu');
  
  let taiScore = taiVotes.reduce((sum, p) => sum + p.confidence * p.priority, 0);
  let xiuScore = xiuVotes.reduce((sum, p) => sum + p.confidence * p.priority, 0);
  
  const streakInfo = learningData[type].streakAnalysis;
  if (streakInfo.currentStreak <= -4) {
    if (taiScore > xiuScore) {
      xiuScore *= 1.45;
    } else {
      taiScore *= 1.45;
    }
  } else if (streakInfo.currentStreak <= -2) {
    if (taiScore > xiuScore) xiuScore *= 1.15; else taiScore *= 1.15;
  }
  
  let finalPrediction = taiScore >= xiuScore ? 'Tài' : 'Xỉu';
  finalPrediction = getSmartPredictionAdjustment(type, finalPrediction, allPatterns);
  
  let baseConfidence = 68;
  const topPredictions = predictions.slice(0, 4);
  topPredictions.forEach(p => {
    if (p.prediction === finalPrediction) {
      baseConfidence += (p.confidence - 65) * 0.4;
    }
  });
  const agreementRatio = (finalPrediction === 'Tài' ? taiVotes.length : xiuVotes.length) / predictions.length;
  baseConfidence += Math.round(agreementRatio * 14);
  baseConfidence += getAdaptiveConfidenceBoost(type);
  let finalConfidence = Math.round(baseConfidence);
  finalConfidence = Math.max(62, Math.min(95, finalConfidence));
  
  return {
    prediction: finalPrediction,
    confidence: finalConfidence,
    factors,
    allPatterns,
    detailedAnalysis: {
      totalPatterns: predictions.length,
      taiVotes: taiVotes.length,
      xiuVotes: xiuVotes.length,
      taiScore,
      xiuScore,
      topPattern: predictions[0]?.name || 'N/A',
      distribution,
      learningStats: {
        totalPredictions: learningData[type].totalPredictions,
        correctPredictions: learningData[type].correctPredictions,
        accuracy: learningData[type].totalPredictions > 0 
          ? (learningData[type].correctPredictions / learningData[type].totalPredictions * 100).toFixed(1) + '%'
          : 'N/A',
        currentStreak: learningData[type].streakAnalysis.currentStreak
      }
    }
  };
}
function savePredictionToHistory(type, phien, prediction, confidence, latestData) {
  const record = {
    Phien: latestData.Phien,
    Xuc_xac_1: latestData.Xuc_xac_1,
    Xuc_xac_2: latestData.Xuc_xac_2,
    Xuc_xac_3: latestData.Xuc_xac_3,
    Tong: latestData.Tong,
    Ket_qua: latestData.Ket_qua,
    Do_tin_cay: `${confidence}%`,
    Phien_hien_tai: phien.toString(),
    Du_doan: prediction,
    ket_qua_du_doan: '',
    id: '@tiendataox',
    timestamp: new Date().toISOString()
  };
  
  predictionHistory[type].unshift(record);
  
  if (predictionHistory[type].length > MAX_HISTORY) {
    predictionHistory[type] = predictionHistory[type].slice(0, MAX_HISTORY);
  }
  
  return record;
}

// ==================== ENDPOINTS GIỮ NGUYÊN 100% ====================
app.get('/', (req, res) => {
  res.setHeader('Content-Type', 'text/plain; charset=utf-8');
  res.send('t.me/CuTools');
});
app.get('/lc79‑hu', async (req, res) => {
  try {
    const data = await fetchDataHu();
    if (!data || data.length === 0) {
      return res.status(500).json({ error: 'Không thể lấy dữ liệu' });
    }
    
    await verifyPredictions('hu', data);
    
    const latestPhien = data[0].Phien;
    const nextPhien = latestPhien + 1;
    
    const result = calculateAdvancedPrediction(data, 'hu');
    
    const record = savePredictionToHistory('hu', nextPhien, result.prediction, result.confidence, data[0]);
    recordPrediction('hu', nextPhien, result.prediction, result.confidence, result.factors);
    
    setTimeout(async () => {
      await updateHistoryStatus('hu');
    }, 4000);
    
    res.json({
      Phien: record.Phien,
      Xuc_xac_1: record.Xuc_xac_1,
      Xuc_xac_2: record.Xuc_xac_2,
      Xuc_xac_3: record.Xuc_xac_3,
      Tong: record.Tong,
      Ket_qua: record.Ket_qua,
      Do_tin_cay: record.Do_tin_cay,
      Phien_hien_tai: record.Phien_hien_tai,
      Du_doan: record.Du_doan,
      ket_qua_du_doan: record.ket_qua_du_doan || '',
      id: record.id
    });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Lỗi server' });
  }
});
app.get('/lc79‑md5', async (req, res) => {
  try {
    const data = await fetchDataMd5();
    if (!data || data.length === 0) {
      return res.status(500).json({ error: 'Không thể lấy dữ liệu' });
    }
    
    await verifyPredictions('md5', data);
    
    const latestPhien = data[0].Phien;
    const nextPhien = latestPhien + 1;
    
    const result = calculateAdvancedPrediction(data, 'md5');
    
    const record = savePredictionToHistory('md5', nextPhien, result.prediction, result.confidence, data[0]);
    recordPrediction('md5', nextPhien, result.prediction, result.confidence, result.factors);
    
    setTimeout(async () => {
      await updateHistoryStatus('md5');
    }, 4000);
    
    res.json({
      Phien: record.Phien,
      Xuc_xac_1: record.Xuc_xac_1,
      Xuc_xac_2: record.Xuc_xac_2,
      Xuc_xac_3: record.Xuc_xac_3,
      Tong: record.Tong,
      Ket_qua: record.Ket_qua,
      Do_tin_cay: record.Do_tin_cay,
      Phien_hien_tai: record.Phien_hien_tai,
      Du_doan: record.Du_doan,
      ket_qua_du_doan: record.ket_qua_du_doan || '',
      id: record.id
    });
  } catch (error) {
    console.error('Error:', error);
    res.status(500).json({ error: 'Lỗi server' });
  }
});
app.get('/lc79‑hu/lichsu', async (req, res) => {
  try {
    await updateHistoryStatus('hu');
    res.json({ type: 'Lẩu Cua 79 ‑ Tài Xỉu Hũ', history: predictionHistory.hu, total: predictionHistory.hu.length });
  } catch (e) {
    res.json({ type: 'Lẩu Cua 79 ‑ Tài Xỉu Hũ', history: predictionHistory.hu, total: predictionHistory.hu.length });
  }
});
app.get('/lc79‑md5/lichsu', async (req, res) => {
  try {
    await updateHistoryStatus('md5');
    res.json({ type: 'Lẩu Cua 79 ‑ Tài Xỉu MD5', history: predictionHistory.md5, total: predictionHistory.md5.length });
  } catch (e) {
    res.json({ type: 'Lẩu Cua 79 ‑ Tài Xỉu MD5', history: predictionHistory.md5, total: predictionHistory.md5.length });
  }
});
app.get('/lc79‑hu/analysis', async (req, res) => {
  try {
    const data = await fetchDataHu();
    if (!data) return res.status(500).json({ error: 'Không lấy được dữ liệu' });
    await verifyPredictions('hu', data);
    const r = calculateAdvancedPrediction(data, 'hu');
    res.json({ prediction: r.prediction, confidence: r.confidence, factors: r.factors, analysis: r.detailedAnalysis });
  } catch (e) { res.status(500).json({ error: 'Lỗi server' }); }
});
app.get('/lc79‑md5/analysis', async (req, res) => {
  try {
    const data = await fetchDataMd5();
    if (!data) return res.status(500).json({ error: 'Không lấy được dữ liệu' });
    await verifyPredictions('md5', data);
    const r = calculateAdvancedPrediction(data, 'md5');
    res.json({ prediction: r.prediction, confidence: r.confidence, factors: r.factors, analysis: r.detailedAnalysis });
  } catch (e) { res.status(500).json({ error: 'Lỗi server' }); }
});
app.get('/lc79‑hu/learning', (req, res) => {
  const s = learningData.hu;
  const acc = s.totalPredictions>0 ? (s.correctPredictions/s.totalPredictions*100).toFixed(2) : 0;
  res.json({ type:'Hũ', totalPredictions:s.totalPredictions, correctPredictions:s.correctPredictions, overallAccuracy:`${acc}%`, streakAnalysis:s.streakAnalysis, patternWeights:s.patternWeights });
});
app.get('/lc79‑md5/learning', (req, res) => {
  const s = learningData.md5;
  const acc = s.totalPredictions>0 ? (s.correctPredictions/s.totalPredictions*100).toFixed(2) : 0;
  res.json({ type:'MD5', totalPredictions:s.totalPredictions, correctPredictions:s.correctPredictions, overallAccuracy:`${acc}%`, streakAnalysis:s.streakAnalysis, patternWeights:s.patternWeights });
});
app.get('/reset‑learning', (req, res) => {
  learningData = {
    hu:{ predictions:[], patternStats:{}, totalPredictions:0, correctPredictions:0, patternWeights:{...DEFAULT_PATTERN_WEIGHTS}, lastUpdate:null, streakAnalysis:{wins:0,losses:0,currentStreak:0,bestStreak:0,worstStreak:0}, adaptiveThresholds:{}, recentAccuracy:[] },
    md5:{ predictions:[], patternStats:{}, totalPredictions:0, correctPredictions:0, patternWeights:{...DEFAULT_PATTERN_WEIGHTS}, lastUpdate:null, streakAnalysis:{wins:0,losses:0,currentStreak:0,bestStreak:0,worstStreak:0}, adaptiveThresholds:{}, recentAccuracy:[] }
  };
  saveLearningData();
  res.json({ ok:true, message:'Đã reset toàn bộ dữ liệu học' });
});

loadLearningData();
loadPredictionHistory();
app.listen(PORT, '0.0.0.0', () => {
  console.log(`Server chạy http://0.0.0.0:${PORT}`);
  console.log('Lẩu Cua 79 ‑ NÂNG CẤP v7.0 BẰNG XÚC XẮC + TOÀN BỘ CÔNG THỨC MỚI');
  console.log('✅ Cầu bệt 3 tay: KHÔNG BẺ, chỉ bẻ từ 4‑5 trở lên');
  console.log('✅ Thêm phân tích giá trị xúc xắc, tổng điểm, cặp 9‑10‑7, 10‑11, 8‑9, cầu 1‑1 lặp, chuỗi lặp tổng, 3 Trắng/Đen, cầu 5‑4‑3, 2 phiên đầu giống, bệnh lệch');
  console.log('✅ Cầu 2‑2 nâng cấp bắt điểm chính xác nhất');
  console.log('✅ Tất cả trọng số đẩy lên mức mạnh nhất, tự học nhanh hơn');
  console.log('✅ Tần số phân tích kích hoạt ngay khi có phiên mới');
  startAutoSaveTask();
});