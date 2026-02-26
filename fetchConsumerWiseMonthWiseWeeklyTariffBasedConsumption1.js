const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();


function formatLocalDate(d) {
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}


function getTariffBucket(hour) {
  if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 'Peak';
  if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
  return 'Normal';
}

router.get('/', async (req, res) => {
  try {
    const { scno, month } = req.query;
    if (!scno || !month) {
      return res.status(400).json({ message: 'Missing scno or month' });
    }

    
    const startDate = new Date(`${month}-01 00:00:00`);
    const endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1, 0, 0, 0);

    
    const query = `
      SELECT DATE(ts) AS day, ARRAY_AGG(wh_imp ORDER BY ts ASC) AS values24
      FROM ht_blp_combined
      WHERE scno = $1 AND ts >= $2 AND ts < $3
      GROUP BY DATE(ts)
      ORDER BY DATE(ts);
    `;
    const result = await pool.query(query, [scno, startDate, endDate]);
    const rows = result.rows;

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No readings found for this month' });
    }

    
    const daysInMonth = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0).getDate();
    const totalWeeks = Math.ceil(daysInMonth / 7);

    const weeklyConsumption = {};
    for (let i = 1; i <= totalWeeks; i++) {
      weeklyConsumption[`Week-${i}`] = {
        totalConsumption: 0,
        Peak: 0,
        Normal: 0,
        'Off-Peak': 0
      };
    }

    
    for (const row of rows) {
      const day = formatLocalDate(new Date(row.day));
      const weekNumber = Math.ceil(new Date(row.day).getDate() / 7);
      const weekKey = `Week-${weekNumber}`;

      const values24 = row.values24.map(v => v ?? 0); 

      values24.forEach((consumptionWh, hour) => {
        const consumption = consumptionWh / 1000; 
        const bucket = getTariffBucket(hour);
        weeklyConsumption[weekKey][bucket] += consumption;
        weeklyConsumption[weekKey].totalConsumption += consumption;
      });
    }

    for (const week in weeklyConsumption) {
      for (const key in weeklyConsumption[week]) {
        weeklyConsumption[week][key] = parseFloat(weeklyConsumption[week][key].toFixed(2));
      }
    }

    res.json(weeklyConsumption);

  } catch (error) {
    console.error('Error in fetchConsumerWiseMonthWiseWeeklyTariffBasedConsumption:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
