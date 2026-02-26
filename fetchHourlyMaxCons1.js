const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00:00`;
}

function pad(n) {
  return n.toString().padStart(2, '0');
}

router.get('/', async (req, res) => {
  try {
    const { scno } = req.query;
    if (!scno) {
      return res.status(400).json({ message: "Missing scno" });
    }

    const dataQuery = `
      SELECT ts, wh_imp
      FROM ht_blp_combined
      WHERE scno = $1
      ORDER BY ts ASC;
    `;
    const result = await pool.query(dataQuery, [scno]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: "No data found for this SCNO" });
    }

    const hourMaxMap = {};

    for (const row of result.rows) {
      const hour = pad(new Date(row.ts).getHours());
      const kWh = parseFloat((row.wh_imp / 1000).toFixed(2));

      if (!hourMaxMap[hour] || kWh > hourMaxMap[hour]) {
        hourMaxMap[hour] = kWh;
      }
    }

    const finalResponse = [];
    for (let hour = 0; hour < 24; hour++) {
      const key = pad(hour);
      finalResponse.push({
        hour: `${key}:00`,
        maxConsumption: (hourMaxMap[key] ?? 0).toFixed(2)
      });
    }

    return res.json(finalResponse);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: "Internal Server Error" });
  }
});

module.exports = router;
