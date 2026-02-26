const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalDate(d) {
  const pad = (n) => n.toString().padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

router.get('/', async (req, res) => {
  try {
    const { scno, year } = req.query;
    if (!scno || !year) {
      return res.status(400).json({ message: 'Missing scno or year (YYYY)' });
    }

    const startDate = new Date(Number(year), 0, 1);
    const endDate   = new Date(Number(year), 11, 31);

    const formattedStartDate = formatLocalDate(startDate);
    const formattedEndDate   = formatLocalDate(endDate);

    const query = `
      SELECT ts, wh_imp
      FROM ht_blp_combined
      WHERE scno = $1
        AND ts::date BETWEEN $2 AND $3
      ORDER BY ts ASC;
    `;

    const { rows } = await pool.query(query, [
      scno,
      formattedStartDate,
      formattedEndDate
    ]);

    if (rows.length === 0) {
      return res.status(404).json({ message: 'No readings found for the given year' });
    }

    const yearAvgPeakDemand = {
      'Mon-Fri': Array(24).fill(0),
      Sat: Array(24).fill(0),
      Sun: Array(24).fill(0),
      All: Array(24).fill(0)
    };

    const dayCounts = {
      'Mon-Fri': new Set(),
      Sat: new Set(),
      Sun: new Set(),
      All: new Set()
    };

    for (const row of rows) {
      const d = new Date(row.ts);
      const hour = d.getHours();
      const day = formatLocalDate(d);
      const dayOfWeek = d.getDay();

      let bucket;
      if (dayOfWeek >= 1 && dayOfWeek <= 5) bucket = 'Mon-Fri';
      else if (dayOfWeek === 6) bucket = 'Sat';
      else bucket = 'Sun';

      yearAvgPeakDemand[bucket][hour] += Number(row.wh_imp);
      yearAvgPeakDemand['All'][hour] += Number(row.wh_imp);

      dayCounts[bucket].add(day);
      dayCounts['All'].add(day);
    }

    for (const bucket of Object.keys(yearAvgPeakDemand)) {
      const days = dayCounts[bucket].size || 1;
      for (let hour = 0; hour < 24; hour++) {
        yearAvgPeakDemand[bucket][hour] = parseFloat(
          (yearAvgPeakDemand[bucket][hour] / days).toFixed(2)
        );
      }
    }

    const pad = (n) => n.toString().padStart(2, '0');
    const finalResult = {};

    for (const bucket of Object.keys(yearAvgPeakDemand)) {
      finalResult[bucket] = {};
      for (let hour = 0; hour < 24; hour++) {
        finalResult[bucket][`${pad(hour)}:00`] = yearAvgPeakDemand[bucket][hour];
      }
    }

    return res.json(finalResult);
  } catch (err) {
    console.error(err);
    return res.status(500).json({ message: 'Internal Server Error' });
  }
});

module.exports = router;
