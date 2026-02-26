// fetchConsumerWiseMonthWiseWeeklyConsumption.js
const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

// Helper to format date (local)
function formatLocalDate(d) {
  return d.toLocaleDateString('en-CA', { timeZone: 'Asia/Kolkata' }); // "YYYY-MM-DD"
}

router.get('/', async (req, res) => {
  try {
    const { scno, month } = req.query;
    if (!scno || !month) {
      return res.status(400).json({ message: 'Missing scno or month' });
    }

    // Example: month = "2025-10"
    const startDate = new Date(`${month}-01 00:30:00`);
    const endDate = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 1, 0, 30, 0);

    // Fetch all consumption data for the month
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

    // --- STEP 1: Determine number of weeks in the month ---
    const daysInMonth = new Date(startDate.getFullYear(), startDate.getMonth() + 1, 0).getDate();
    const weeklyConsumption = {};

    // Initialize all possible weeks (up to 5)
    const totalWeeks = Math.ceil(daysInMonth / 7);
    for (let i = 1; i <= totalWeeks; i++) {
      weeklyConsumption[`Week-${i}`] = 0;
    }

    // --- STEP 2: Loop over all readings ---
    for (const row of rows) {
      const ts = new Date(row.ts);

      // 00:00 → previous day correction
      if (ts.getHours() === 0 && ts.getMinutes() === 0) {
        ts.setDate(ts.getDate() - 1);
      }

      const dayOfMonth = ts.getDate();
      const weekNumber = Math.ceil(dayOfMonth / 7); // 1–7 → Week-1, 8–14 → Week-2, etc.

      if (weeklyConsumption[`Week-${weekNumber}`] !== undefined) {
        weeklyConsumption[`Week-${weekNumber}`] += parseFloat(row.wh_imp);
      }
    }

    // --- STEP 3: Convert Wh → kWh and round ---
    for (const week in weeklyConsumption) {
      weeklyConsumption[week] = parseFloat((weeklyConsumption[week] / 1000).toFixed(2));
    }

    res.json(weeklyConsumption);

  } catch (error) {
    console.error("Error in fetchConsumerWiseMonthWiseWeeklyConsumption:", error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
