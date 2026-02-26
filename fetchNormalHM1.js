const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
  const d = new Date(ts);
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:00:00`;
}

function formatLocalDate(d) {
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

router.get('/', async (req, res) => {
  try {
    const { scno } = req.query;

    if (!scno) {
      return res.status(400).json({ message: 'Missing scno' });
    }

    const query = `
      SELECT ts, wh_imp
      FROM ht_blp_combined
      WHERE scno = $1
      ORDER BY ts ASC;
    `;

    const result = await pool.query(query, [scno]);
    const rows = result.rows;

    if (!rows.length) {
      return res.status(404).json({ message: 'No readings found for this SCNO' });
    }

    const dateSet = new Set(
      rows.map(r => formatLocalDate(new Date(r.ts)))
    );

    const numDates = dateSet.size;

    const hourlySums = Array(24).fill(0);

    for (const row of rows) {
      const date = new Date(row.ts);
      const hour = date.getHours();
      hourlySums[hour] += Number(row.wh_imp) || 0;
    }

    const hourlyAvg = hourlySums.map(sum => sum / numDates);

    const maxValue = Math.max(...hourlyAvg);

    const normalized = hourlyAvg.map((val, hour) => ({
      hour: `${hour.toString().padStart(2, '0')}:00`,
      normal_value: maxValue > 0
        ? parseFloat((val / maxValue).toFixed(2))
        : 0
    }));

    res.json(normalized);

  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
