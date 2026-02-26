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

      const selectedDate = new Date(date);
      const nextDate = new Date(selectedDate);
      nextDate.setDate(selectedDate.getDate() + 1);

      const formattedDate = formatLocalDate(selectedDate);
      const formattedNextDate = formatLocalDate(nextDate);

      const query = `
         SELECT ts, wh_imp
         FROM ht_blp_combined
         WHERE scno = $1
           AND ts >= $2
           AND ts <  $3
         ORDER BY ts ASC;
      `;

      const result = await pool.query(query, [
         scno,
         `${formattedDate} 00:00:00`,
         `${formattedNextDate} 00:00:00`
      ]);

      const rows = result.rows;

      if (rows.length === 0) {
         return res.status(404).json({ message: 'No readings found for the given date' });
      }

      const hourlyAvgPeakDemand = [];

      for (const row of rows) {
         const ts = new Date(row.ts);
         const hour = ts.getHours().toString().padStart(2, '0');

         const hourlyConsumption = row.wh_imp ?? 0;

         const avgPeakDemand = hourlyConsumption / 60;

         hourlyAvgPeakDemand.push({
            hour: `${hour}:00`,
            avgPeakDemand: parseFloat(avgPeakDemand.toFixed(2))
         });
      }

      return res.json(hourlyAvgPeakDemand);

   } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Internal Server Error' });
   }
});

module.exports = router;
