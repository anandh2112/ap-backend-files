const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

// Helper to format a JS Date object into "YYYY-MM-DD"
function formatLocalDate(d) {
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' });
}


router.get('/', async (req, res) => {
  try {
    const { scno, month } = req.query;
    if (!scno || !month) {
      return res.status(400).json({ message: 'Missing scno or month' });
    }

    const startDate = new Date(`${month}-01 00:30:00`);
    const endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1, 0, 30, 0);

    const query = `
      SELECT ts, wh_imp 
      FROM ht_blp 
      WHERE scno = $1 AND ts >= $2 AND ts < $3 
      ORDER BY ts ASC;
    `;
    const result = await pool.query(query, [scno, startDate, endDate]);
    const rows = result.rows;

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No readings found for this month' });
    }

    const dailyConsumption = {};
    const daysInMonth = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0).getDate();

    for (let day = 1; day <= daysInMonth; day++) {
      const dateKey = formatLocalDate(new Date(startDate.getFullYear(), startDate.getMonth(), day));
      dailyConsumption[dateKey] = 0;
    }

    for (const row of rows) {
      const ts = new Date(row.ts);
      let dateKey = formatLocalDate(ts);

      // If timestamp is 00:00:00 → belongs to previous day
      if (ts.getHours() === 0 && ts.getMinutes() === 0) {
        const prev = new Date(ts);
        prev.setDate(prev.getDate() - 1);
        dateKey = formatLocalDate(prev);
      }

      if (dailyConsumption[dateKey] !== undefined) {
        dailyConsumption[dateKey] += parseFloat(row.wh_imp);
      }
    }

    // Convert Wh → kWh
    for (const day in dailyConsumption) {
      dailyConsumption[day] = parseFloat((dailyConsumption[day] / 1000).toFixed(2));
    }

    res.json(dailyConsumption);

  } catch (error) {
    console.error("Error in fetchConsumerWiseMonthWiseDailyConsumption:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
