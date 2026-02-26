const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function getTariffBucket(hour) {
    if (hour >= 6 && hour < 10) return 'Peak-1';
    if (hour >= 18 && hour < 22) return 'Peak-2';
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
    return 'Normal';
}

router.get('/', async (req,res) => {
    try { 
       const { year } = req.query;

       if (!year || isNaN(year)) {
           return res.status(400).json({ message: 'Missing or invalid year (expected YYYY)' });
       }

       const startDate = `${year}-01-01`;
       const endDate = `${parseInt(year) + 1}-01-01`;

       const query = `SELECT short_name, ts, wh_imp FROM ht_blp WHERE ts >= $1 AND ts < $2 ORDER BY short_name, ts ASC;`;

       const result = await pool.query(query, [startDate, endDate]);
       const rows = result.rows;

       if (rows.length === 0) {
          return res.status(404).json({ message: 'No readings found for the given year' });
       }

       const consumerData = {};

       for (const row of rows) {
          const shortName = row.short_name || 'Unknown';
          const ts = new Date(row.ts);
          const hour = ts.getHours();
          const bucket = getTariffBucket(hour);
          const consumption = parseFloat(row.wh_imp) || 0;

          if (!consumerData[shortName]) {
             consumerData[shortName] = { 'Peak-1': 0, 'Peak-2': 0, 'Off-Peak': 0, 'Normal': 0};
          }

          consumerData[shortName][bucket] += consumption;
       }

       for (const shortName in consumerData) {
          for (const bucket in consumerData[shortName]) {
              consumerData[shortName][bucket] = parseFloat(consumerData[shortName][bucket].toFixed(2));
          }
       }

       return res.json(consumerData);
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Internal Server Error' });
    }
  });

module.exports = router;



