const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
   const d = new Date(ts);
   const pad = (n) => n.toString().padStart(2, '0');
   return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function formatLocalDate(d) {
   const pad = (n) => n.toString().padStart(2, '0');
   return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

router.get('/', async (req, res) => {
   try {
      const { scno, date } = req.query;
      if (!scno || !date) {
          return res.status(400).json({ message: 'Missing scno or date' });
      }

      const endDate = new Date(date);
      const startDate = new Date(date);
      startDate.setDate(endDate.getDate() - 29); // last 30 days including end date

      const formattedStart = formatLocalDate(startDate);
      const formattedEnd = formatLocalDate(endDate);

      const query = `
        SELECT ts, wh_imp 
        FROM ht_blp_combined
        WHERE scno = $1 AND ts::date BETWEEN $2 AND $3
        ORDER BY ts ASC;
      `;

      const result = await pool.query(query, [scno, formattedStart, formattedEnd]);
      const rows = result.rows;

      if (rows.length === 0) {
          return res.status(404).json({ message: 'No readings found for the given date range' });
      }

      const hourlyConsumption = {};

      for (const row of rows) {
         const tsKey = formatLocalTS(row.ts);
         // Convert Wh → kWh directly
         hourlyConsumption[tsKey] = parseFloat((row.wh_imp / 1000).toFixed(2));
      }

      return res.json(hourlyConsumption);
   } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Internal Server Error' });
   }
});

module.exports = router;
