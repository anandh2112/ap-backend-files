const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalDate(d) {
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

router.get('/', async (req, res) => {
  try {
    const { scno, month } = req.query;
    if (!scno || !month) {
      return res.status(400).json({ message: 'Missing scno or month (YYYY-MM)' });
    }

    const [year, mon] = month.split('-').map(Number);
    const startDate = new Date(year, mon - 1, 1);
    const endDate = new Date(year, mon, 0);

    const formattedStartDate = formatLocalDate(startDate);
    const formattedEndDate = formatLocalDate(endDate);

    const query = `
      SELECT ts, wh_imp
      FROM ht_blp_combined
      WHERE scno = $1
        AND ts::date BETWEEN $2 AND $3
      ORDER BY ts ASC;
    `;

    const result = await pool.query(query, [
      scno,
      formattedStartDate,
      formattedEndDate
    ]);

    if (result.rows.length === 0) {
      return res.status(404).json({ message: 'No readings found for the given month' });
    }

    const monthAvgPeakDemand = {
      'Mon-Fri': Array(24).fill(0),
      Sat: Array(24).fill(0),
      Sun: Array(24).fill(0),
      All: Array(24).fill(0)
    };

    const daySets = {
      'Mon-Fri': new Set(),
      Sat: new Set(),
      Sun: new Set(),
      All: new Set()
    };

    for (const row of result.rows) {
      const ts = new Date(row.ts);
      const hour = ts.getHours();
      const day = ts.getDay();
      const dateKey = formatLocalDate(ts);

      let bucket;
      if (day >= 1 && day <= 5) bucket = 'Mon-Fri';
      else if (day === 6) bucket = 'Sat';
      else bucket = 'Sun';

      const demandKW = row.wh_imp / 60;

      monthAvgPeakDemand[bucket][hour] += demandKW;
      monthAvgPeakDemand['All'][hour] += demandKW;

      daySets[bucket].add(dateKey);
      daySets['All'].add(dateKey);
    }

    for (const bucket in monthAvgPeakDemand) {
      const dayCount = daySets[bucket].size;

      for (let hour = 0; hour < 24; hour++) {
        if (dayCount > 0) {
          monthAvgPeakDemand[bucket][hour] = parseFloat(
            (monthAvgPeakDemand[bucket][hour] / dayCount).toFixed(2)
          );
        }
      }
    }

    const pad = (n) => n.toString().padStart(2, '0');
    const finalResult = {};

    for (const bucket in monthAvgPeakDemand) {
      finalResult[bucket] = {};
      for (let hour = 0; hour < 24; hour++) {
        finalResult[bucket][`${pad(hour)}:00`] =
          monthAvgPeakDemand[bucket][hour];
      }
    }

    return res.json(finalResult);
  } catch (error) {
    console.error(error);
    res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
