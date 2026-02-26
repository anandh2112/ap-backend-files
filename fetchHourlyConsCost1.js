const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalTS(ts) {
   const d = new Date(ts);
   const pad = (n) => n.toString().padStart(2, '0');
   return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

function getTariffRate(hour) {
   if(( hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 7.8;
   if(( hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 5.55;
   return 6.3;
}

router.get('/', async (req,res) => {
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
     const result = await pool.query(query, [scno, date]);
     const rows = result.rows;

     if (rows.length === 0) {
        return res.status(404).json({ message: 'No readings found for the given date' });
     }

     const pad = (n) => n.toString().padStart(2, '0');

     const hourlyCost = rows.map(row => {
        const d = new Date(row.ts);
        const hourStr = `${pad(d.getHours())}:00`;
        const consumption = row.wh_imp;
        const rate = getTariffRate(d.getHours());
        const cost = (consumption / 1000) * rate;

        return {
           hour: hourStr,
           cost: parseFloat(cost.toFixed(2))
        };
     });

     return res.json(hourlyCost);

   } catch (error) {
     console.error(error);
     res.status(500).json({ message: 'Internal Server Error' });
   }
});

module.exports = router;
