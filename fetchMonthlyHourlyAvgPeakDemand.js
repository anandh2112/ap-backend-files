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
      const { scno, month } = req.query;
      if (!scno || !month) {
         return res.status(400).json({ message: 'Missing scno or month (YYYY-MM)' });
      }

      const [year, mon] = month.split('-').map(Number);
      const startDate = new Date(year, mon - 1, 1);
      const endDate = new Date(year, mon, 0);

      const formattedStartDate = formatLocalDate(startDate);
      const formattedEndDate = formatLocalDate(endDate);

      const nextDay = new Date(endDate);
      nextDay.setDate(endDate.getDate() + 1);
      const formattedNextDay = formatLocalDate(nextDay);

      const query = ` SELECT ts, wh_imp FROM ht_blp WHERE scno = $1 AND (ts::date BETWEEN $2 AND $3 OR ts::date = $4) ORDER BY ts ASC;`;

      const result = await pool.query(query, [scno, formattedStartDate, formattedEndDate, formattedNextDay]);
      const rows = result.rows;

      if (rows.length === 0) {
         return res.status(404).json({ message: 'No readings found for the given month' });
      }

      const whMap = new Map();
      for (const row of rows) {
         whMap.set(formatLocalTS(row.ts), row.wh_imp);
      }

      const monthAvgPeakDemand = {
         'Mon-Fri': Array(24).fill(0),
         Sat: Array(24).fill(0),
         Sun: Array(24).fill(0),
         All: Array(24).fill(0)
      };

      const dayCounts = { 'Mon-Fri': 0, Sat: 0, Sun: 0, All: 0 };
      const pad = (n) => n.toString().padStart(2, '0');

      for (let d = new Date(startDate); d <= endDate; d.setDate(d.getDate() + 1)) {
         const formattedCurrentDate = formatLocalDate(d);
         const dayOfWeek = d.getDay();
         let bucket;

         if (dayOfWeek >= 1 && dayOfWeek <= 5) bucket = 'Mon-Fri';
         else if (dayOfWeek === 6) bucket = 'Sat';
         else bucket = 'Sun';
  
         dayCounts[bucket] += 1;
         dayCounts['All'] += 1;

         for (let hour = 0; hour < 24; hour++) {
             const halfHourKey = `${formattedCurrentDate} ${pad(hour)}:30:00`;
             let nextHourKey;
             if (hour === 23) {
                const nextDayKey = new Date(d);
                nextDayKey.setDate(d.getDate() + 1);
                nextHourKey = `${formatLocalDate(nextDayKey)} 00:00:00`;
             } else {
               nextHourKey = `${formattedCurrentDate} ${pad(hour + 1)}:00:00`;
             }

             const val1 = whMap.get(halfHourKey) ?? 0;
             const val2 = whMap.get(nextHourKey) ?? 0;

             monthAvgPeakDemand[bucket][hour] += (val1 + val2) / 60;
             monthAvgPeakDemand['All'][hour] += (val1 + val2) / 60;

            }
         }
 
         for (const bucket in monthAvgPeakDemand) {
           for (let hour = 0; hour < 24; hour ++) {
              if (dayCounts[bucket] > 0) {
                 monthAvgPeakDemand[bucket][hour] = parseFloat((monthAvgPeakDemand[bucket][hour] / dayCounts[bucket]).toFixed(2));
              }
           }
         }

         const finalResult = {};
         for (const bucket in monthAvgPeakDemand) {
            finalResult[bucket] = {};
            for (let hour = 0; hour < 24; hour++) {
               finalResult[bucket][`${pad(hour)}:00`] = monthAvgPeakDemand[bucket][hour];
            }
         }

         return res.json(finalResult);
   } catch (error) {
       console.error(error);
       res.status(500).json({ message: 'Internal Server Error'});
     }
   });

module.exports = router;
