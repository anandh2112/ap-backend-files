const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

// Format timestamp to "YYYY-MM-DD HH:mm:ss" (local time)
function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

// Format date to "YYYY-MM-DD" (local time, no UTC conversion)
function formatLocalDate(d) {
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getTariffRate(hour) {
  if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 7.8;
  if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 5.55;
  return 6.3;
}

router.get('/', async (req, res) => {
  try {
    const { scno, date } = req.query;
    if (!scno || !date) {
      return res.status(400).json({ message: 'Missing scno or date' });
    }

    // Compute 7-day range (previous 6 days + selected date)
    const endDate = new Date(date);
    const startDate = new Date(date);
    startDate.setDate(startDate.getDate() - 6);

    const formattedStartDate = formatLocalDate(startDate);
    const formattedEndDate = formatLocalDate(endDate);

    // Include next day's 00:00 for the 23:00 hour calculation
    const nextDay = new Date(endDate);
    nextDay.setDate(endDate.getDate() + 1);
    const formattedNextDay = formatLocalDate(nextDay);

    const query = `SELECT ts, wh_imp FROM ht_blp WHERE scno = $1 AND (ts::date BETWEEN $2 AND $3 OR ts::date = $4) ORDER BY ts ASC;`;

    const result = await pool.query(query, [scno, formattedStartDate, formattedEndDate, formattedNextDay]);
    const rows = result.rows;

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No readings found for the given range' });
    }

    const whMap = new Map();
    for (const row of rows) {
      const formattedTs = formatLocalTS(row.ts);
      whMap.set(formattedTs, row.wh_imp);
    }

    const hourlySums = Array(24).fill(0);
    const pad = (n) => n.toString().padStart(2, '0');

    for (let d = 0; d < 7; d++) {
      const currentDate = new Date(startDate);
      currentDate.setDate(startDate.getDate() + d);
      const formattedCurrentDate = formatLocalDate(currentDate);

      for (let hour = 0; hour < 24; hour++) {
        const halfHourKey = `${formattedCurrentDate} ${pad(hour)}:30:00`;
        let nextHourKey;

        if (hour === 23) {
          const nextDayKey = new Date(currentDate);
          nextDayKey.setDate(currentDate.getDate() + 1);
          const formattedNextDayKey = formatLocalDate(nextDayKey);
          nextHourKey = `${formattedNextDayKey} 00:00:00`;
        } else {
          nextHourKey = `${formattedCurrentDate} ${pad(hour + 1)}:00:00`;
        }

        const val1 = whMap.get(halfHourKey) ?? 0;
        const val2 = whMap.get(nextHourKey) ?? 0;

        if (val1 !== 0 || val2 !== 0) {
          hourlySums[hour] += val1 + val2;
        }
      }
    }

    // === UPDATED SECTION: Convert Wh → kWh ===
    const weeklySumHourlyConsumptionCost = hourlySums.map((sum, hour) => {
      const sumKwh = sum / 1000; // convert to kWh
      const cost = sumKwh * getTariffRate(hour);

      return {
        hour: `${pad(hour)}:00`,
        totalConsumption: parseFloat(sumKwh.toFixed(2)),
        cost: parseFloat(cost.toFixed(2))
      };
    });

    return res.json(weeklySumHourlyConsumptionCost);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
