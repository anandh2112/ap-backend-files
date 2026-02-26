const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

const pad = (n) => n.toString().padStart(2, '0');

router.get('/', async (req, res) => {
  try {
    const { scno, date } = req.query;

    if (!scno || !date) {
      return res.status(400).json({ message: 'Missing scno or date' });
    }

    const query = `
      SELECT ts, wh_imp
      FROM ht_blp_combined
      WHERE scno = $1
        AND ts::date = $2
      ORDER BY ts ASC;
    `;

    const { rows } = await pool.query(query, [scno, date]);

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No readings found for the given date' });
    }

    const response = rows.map((row) => {
      const d = new Date(row.ts);
      return {
        hour: `${pad(d.getHours())}:00`,
        consumption: parseFloat(row.wh_imp / 1000).toFixed(2), // kWh
      };
    });

    return res.json(response);
  } catch (error) {
    console.error('Error fetching hourly consumption:', error);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
