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
        FROM ht_blp
        WHERE scno = $1 AND ts >= $2 AND ts < $3
        ORDER BY ts ASC;
      `;
      const result = await pool.query(query, [scno, startDate, endDate]);
      const rows = result.rows;

      if (rows.length === 0) continue;

      const whMap = new Map();
      for (const row of rows) {
        const formattedTs = formatLocalTS(row.ts);
        whMap.set(formattedTs, row.wh_imp);
      }

      const tariffTotals = { Peak: 0, Normal: 0, 'Off-Peak': 0 };
      const pad = (n) => n.toString().padStart(2, '0');
      const daysInMonth = new Date(y, i + 1, 0).getDate();

      for (let d = 1; d <= daysInMonth; d++) {
        const currentDate = new Date(y, i, d);
        const formattedCurrentDate = formatLocalDate(currentDate);

        for (let hour = 0; hour < 24; hour++) {
          const halfHourKey = `${formattedCurrentDate} ${pad(hour)}:30:00`;
          let nextHourKey;

          if (hour === 23) {
            const nextDay = new Date(currentDate);
            nextDay.setDate(currentDate.getDate() + 1);
            const formattedNextDay = formatLocalDate(nextDay);
            nextHourKey = `${formattedNextDay} 00:00:00`;
          } else {
            nextHourKey = `${formattedCurrentDate} ${pad(hour + 1)}:00:00`;
          }

          const val1 = whMap.get(halfHourKey);
          const val2 = whMap.get(nextHourKey);

          if (val1 !== undefined || val2 !== undefined) {
            const v1 = val1 ?? 0;
            const v2 = val2 ?? 0;
            const consumption = (v1 + v2) / 1000; // Wh → kWh (internal)

            const bucket = getTariffBucket(hour);
            tariffTotals[bucket] += consumption;
          }
        }
      }

      // kWh → MWh conversion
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
