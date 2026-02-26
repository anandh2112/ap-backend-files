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

router.get('/', async (req,res) => {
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
 
      const query = `SELECT ts, wh_imp FROM ht_blp WHERE scno = $1 AND ts::date IN ($2, $3) ORDER BY ts ASC;`;

      const result = await pool.query(query, [scno, formattedDate, formattedNextDate]);
      const rows = result.rows;

      if (rows.length === 0) {
           return res.status(404).json({ message: 'No readings found for the given date' });
      }

      const whMap = new Map();
      for (const row of rows) {
         const formattedTs = formatLocalTS(row.ts);
         whMap.set(formattedTs, row.wh_imp);
      }

      const pad = (n) => n.toString().padStart(2, '0');
      const hourlyAvgPeakDemand = [];

      for (let hour = 0; hour < 24; hour++) {
         const halfHourKey = `${formattedDate} ${pad(hour)}:30:00`;
         let nextHourKey;

         if (hour == 23) {
            nextHourKey = `${formattedNextDate} 00:00:00`;
         } else {
            nextHourKey = `${formattedDate} ${pad(hour + 1)}:00:00`;
         }

         const val1 = whMap.get(halfHourKey);
         const val2 = whMap.get(nextHourKey);

         const v1 = val1 ?? 0;
         const v2 = val2 ?? 0;
         const hourlyConsumption = v1 + v2;

         const avgPeakDemand = hourlyConsumption / 60;

         if (val1 !== undefined || val2  !== undefined) {
            hourlyAvgPeakDemand.push({
               hour: `${pad(hour)}:00`,
               avgPeakDemand: parseFloat(avgPeakDemand.toFixed(2))
            });
         }
      }

      return res.json(hourlyAvgPeakDemand);
   } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Internal Server Error' });
     }
});

module.exports = router;

