const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
    const d = new Date(ts);
    const pad = (n) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

router.get('/', async (req, res) => {
    try {
       const { scno, date } = req.query;
       if (!scno || !date) {
          return res.status(400).json({ message: 'Missing scno or date' });
       }

       const pad = (n) => n.toString().padStart(2, '0');

       // --- Build 30-day list ---
       const targetDate = new Date(date);
       const dateList = [];
       for (let i = 29; i >= 0; i--) {
           const d = new Date(targetDate);
           d.setDate(d.getDate() - i);
           dateList.push(`${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`);
       }

       // --- Next day handling for 23:00 → next day 00:00 ---
       const nextDate = new Date(targetDate);
       nextDate.setDate(nextDate.getDate() + 1);
       const formattedNextDate = `${nextDate.getFullYear()}-${pad(nextDate.getMonth() + 1)}-${pad(nextDate.getDate())}`;

       // SQL placeholders
       const placeholders = dateList.map((_, i) => `$${i + 2}`).join(',');
       const query = `
           SELECT ts, wh_imp 
           FROM ht_blp 
           WHERE scno = $1 
             AND ts::date IN (${placeholders}, $${dateList.length + 2})
           ORDER BY ts ASC;
       `;

       const result = await pool.query(query, [scno, ...dateList, formattedNextDate]);
       const rows = result.rows;

       if (rows.length === 0) {
           return res.status(404).json({ message: 'No readings found for the given date range' });
       }

       // Map timestamps → Wh readings
       const whMap = new Map();
       for (const row of rows) {
           const formattedTs = formatLocalTS(row.ts);
           whMap.set(formattedTs, row.wh_imp);
       }

       // --- Build monthly hourly sums ---
       const monthlyHourlySums = new Map();

       for (const day of dateList) {
           for (let hour = 0; hour < 24; hour++) {
               const halfHourKey = `${day} ${pad(hour)}:30:00`;
               let nextHourKey;

               const dayIndex = dateList.indexOf(day);
               if (hour === 23) {
                  if (dayIndex === dateList.length - 1) {
                     nextHourKey = `${formattedNextDate} 00:00:00`;
                  } else {
                     const nextDay = dateList[dayIndex + 1];
                     nextHourKey = `${nextDay} 00:00:00`;
                  }
               } else {
                  nextHourKey = `${day} ${pad(hour + 1)}:00:00`;
               }

               const val1 = whMap.get(halfHourKey);
               const val2 = whMap.get(nextHourKey);
               const v1 = val1 ?? 0;
               const v2 = val2 ?? 0;

               const existing = monthlyHourlySums.get(hour) || 0;
               if (val1 !== undefined || val2 !== undefined) {
                  monthlyHourlySums.set(hour, existing + (v1 + v2));
               }
           }
       }

       // --- Convert to array ---
       const hourlyArray = [];
       for (let hour = 0; hour < 24; hour++) {
           hourlyArray.push({
               hour: `${pad(hour)}:00`,
               consumption: monthlyHourlySums.get(hour) || 0, // still Wh
           });
       }

       if (hourlyArray.length === 0) {
           return res.status(404).json({ message: 'No hourly data found for the month' });
       }

       // --- Find high / low / avg ---
       const high = hourlyArray.reduce((a, b) => (b.consumption > a.consumption ? b : a));
       const low = hourlyArray.reduce((a, b) => (b.consumption < a.consumption ? b : a));

       const totalConsumption = hourlyArray.reduce((sum, e) => sum + e.consumption, 0);
       const avgConsumption = totalConsumption / hourlyArray.length;

       // --- Convert to kWh ---
       const highKWh = high.consumption / 1000;
       const lowKWh = low.consumption / 1000;
       const avgKWh = avgConsumption / 1000;

       const percentIncrease = ((high.consumption - avgConsumption) / avgConsumption) * 100;
       const percentDecrease = ((avgConsumption - low.consumption) / avgConsumption) * 100;

       // --- Response ---
       const response = {
             high: {
                hour: high.hour,
                consumption: parseFloat(highKWh.toFixed(2)),  // kWh
                percent_increase_from_avg: parseFloat(percentIncrease.toFixed(2)),
             },
             low: {
                hour: low.hour,
                consumption: parseFloat(lowKWh.toFixed(2)),   // kWh
                percent_decrease_from_avg: parseFloat(percentDecrease.toFixed(2)),
             },
             average: {
                consumption: parseFloat(avgKWh.toFixed(2)),   // kWh
             },
         };

       return res.json(response);

    } catch (error) {
       console.error(error);
       res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
