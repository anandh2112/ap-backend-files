const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

const monthNames = [
  'Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun',
  'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'
];

router.get('/', async (req, res) => {
  try {
    const { scno, year } = req.query;
    if (!scno || !year) {
      return res.status(400).json({ message: 'Missing scno or year' });
    }

    const y = parseInt(year);
    const monthlyConsumption = {};

    // Initialize months with 0
    for (const m of monthNames) {
      monthlyConsumption[m] = 0;
    }

    // 🔁 Loop through all 12 months
    for (let i = 0; i < 12; i++) {
      const start = new Date(y, i, 1, 0, 30, 0);  // e.g. 2025-01-01 00:30
      const end = new Date(y, i + 1, 1, 0, 0, 0); // e.g. 2025-02-01 00:00

      const query = `
        SELECT SUM(wh_imp) AS total_wh
        FROM ht_blp
        WHERE scno = $1 AND ts >= $2 AND ts < $3;
      `;
      const result = await pool.query(query, [scno, start, end]);
      const totalWh = parseFloat(result.rows[0]?.total_wh || 0);

      // Convert Wh → kWh
      monthlyConsumption[monthNames[i]] = parseFloat((totalWh / 1000).toFixed(2));
    }

    // ✅ Return final structured response
    res.json(monthlyConsumption);

  } catch (error) {
    console.error('Error in fetchConsumerWiseYearWiseMonthlyConsumption:', error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
