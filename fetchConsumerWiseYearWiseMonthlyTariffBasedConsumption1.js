const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

const monthNames = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

// --- Tariff Logic ---
function getTariffBucket(hour) {
  if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 'Peak';
  if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
  return 'Normal';
}

// Format helper for timestamp matching
function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Format helper for YYYY-MM-DD
function formatLocalDate(d) {
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

router.get('/', async (req, res) => {
  try {
    const { scno, year } = req.query;
    if (!scno || !year) {
      return res.status(400).json({ message: 'Missing scno or year' });
    }

    const y = parseInt(year);
    const yearlyData = {};

    // Initialize months
    for (const m of monthNames) {
      yearlyData[m] = { totalConsumption: 0, Peak: 0, Normal: 0, 'Off-Peak': 0 };
    }

    // Loop through 12 months
    for (let i = 0; i < 12; i++) {
      const startDate = new Date(y, i, 1, 0, 30, 0);
      const endDate = new Date(y, i + 1, 1, 0, 30, 0);

      const query = `
        SELECT ts, wh_imp
        FROM ht_blp_combined
        WHERE scno = $1 AND ts >= $2 AND ts < $3
        ORDER BY ts ASC;
      `;
      const result = await pool.query(query, [scno, startDate, endDate]);
      const rows = result.rows;

      if (rows.length === 0) continue;

      const tariffTotals = { Peak: 0, Normal: 0, 'Off-Peak': 0 };

      for (const row of rows) {
        const ts = new Date(row.ts);
        const hour = ts.getHours();
        const bucket = getTariffBucket(hour);
        tariffTotals[bucket] += row.wh_imp / 1000; // Wh → kWh
      }

      // kWh → MWh
      const PeakMWh = tariffTotals.Peak / 1000;
      const NormalMWh = tariffTotals.Normal / 1000;
      const OffPeakMWh = tariffTotals['Off-Peak'] / 1000;
      const totalConsumptionMWh = PeakMWh + NormalMWh + OffPeakMWh;

      yearlyData[monthNames[i]] = {
        totalConsumption: parseFloat(totalConsumptionMWh.toFixed(2)),
        Peak: parseFloat(PeakMWh.toFixed(2)),
        Normal: parseFloat(NormalMWh.toFixed(2)),
        'Off-Peak': parseFloat(OffPeakMWh.toFixed(2)),
      };
    }

    res.json(yearlyData);
  } catch (error) {
    console.error('Error in fetchConsumerWiseYearWiseMonthlyTariffBasedConsumption:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
