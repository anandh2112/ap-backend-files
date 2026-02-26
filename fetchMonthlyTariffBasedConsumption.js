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

function getTariffBucket(hour) {
    if (hour >= 6 && hour < 10) return 'Peak-1';
    if (hour >= 18 && hour < 22) return 'Peak-2';
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
    return 'Normal';
}

router.get('/', async (req,res) => {
    try {
        const { scno, date } = req.query;
        if (!scno || !date) {
            return res.status(400).json({ message: 'Missing scno or date (YYYY-MM-DD)' });
        }

        const endDate = new Date(date);
        const startDate = new Date(date);
        startDate.setDate(startDate.getDate() - 29);

        const formattedStartDate = formatLocalDate(startDate);
        const formattedEndDate = formatLocalDate(endDate);

        const nextDay = new Date(endDate);
        nextDay.setDate(endDate.getDate() + 1);
        const formattedNextDay = formatLocalDate(nextDay);

        const query = `SELECT ts, wh_imp FROM ht_blp WHERE scno = $1 AND (ts::date BETWEEN $2 AND $3 OR ts::date = $4) ORDER BY ts ASC;`;

        const result = await pool.query(query, [scno, formattedStartDate, formattedEndDate, formattedNextDay]);
        const rows = result.rows;

        if (rows.length === 0) {
           return res.status(404).json({ message: 'No readings found for the given 30-day range' });
        }

        const whMap = new Map();
        for (const row of rows) {
            const formattedTs = formatLocalTS(row.ts);
            whMap.set(formattedTs, row.wh_imp);
        }

        const tariffTotals = { 'Peak-1': 0, 'Peak-2': 0, 'Off-Peak': 0, 'Normal': 0 };
        const pad = (n) => n.toString().padStart(2, '0');

        for (let d = 0; d < 30; d++) {
            const currentDate = new Date(startDate);
            currentDate.setDate(startDate.getDate() + d);
            const formattedCurrentDate = formatLocalDate(currentDate);

            for (let hour = 0; hour < 24; hour++) {
                const halfHourKey = `${formattedCurrentDate} ${pad(hour)}:30:00`;
                let nextHourKey;
 
                if (hour === 23) {
                   const nextDayKey = new Date(currentDate);
                   nextDayKey.setDate(currentDate.getDate() + 1);
                   const formattedNextDayKey = formatLocalDate(nextDayKey);
                   nextHourKey = `${formattedNextDayKey} 00:00:00`;
                } else {
                   nextHourKey = `${formattedCurrentDate} ${pad(hour + 1)}:00:00`;
                }

                const val1 = whMap.get(halfHourKey);
                const val2 = whMap.get(nextHourKey);

                if (val1 !== undefined || val2 !== undefined) {
                   const v1 = val1 ?? 0;
                   const v2 = val2 ?? 0;
                   const consumption = (v1 + v2) / 1000;

                   const bucket = getTariffBucket(hour);
                   tariffTotals[bucket] += consumption;
                }
             }
         }

         for (const t in tariffTotals) {
             tariffTotals[t] = parseFloat(tariffTotals[t].toFixed(2));
         }

         return res.json(tariffTotals);
      } catch (error) {
            console.error(error);
            res.status(500).json({ message: 'Internal Server Error' });
        }
     });

module.exports = router;
