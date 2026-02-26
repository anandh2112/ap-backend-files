const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalDate(date) {
    const d = new Date(date);
    const pad = (n) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getTariffBucket(hour) {
    if ((hour >= 6 && hour < 10) || (hour >= 18 && hour < 22)) return 7.8;
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 5.55;
    return 6.3;
}

router.get('/', async (req, res) => {
    try {
        const { scno, date } = req.query;
        if (!scno || !date) {
            return res.status(400).json({ error: 'Missing scno or date parameter' });
        }

        const endDate = new Date(date);
        const startDate = new Date(date);
        startDate.setDate(startDate.getDate() - 29);

        const formattedStart = formatLocalDate(startDate);
        const formattedEnd = formatLocalDate(endDate);

        const nextDay = new Date(date);
        nextDay.setDate(nextDay.getDate() + 1);
        const formattedNextDay = formatLocalDate(nextDay);

        const query = `
            SELECT ts, wh_imp, short_name 
            FROM ht_blp_combined 
            WHERE scno = $1 AND ts >= $2 AND ts < $3
            ORDER BY ts ASC;
        `;

        const result = await pool.query(query, [scno, formattedStart, formattedNextDay]);
        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({ error: 'No data found for the given scno and date range' });
        }

        let totalConsumption = 0;
        let totalCost = 0;
        const shortName = rows[0].short_name;

        for (const row of rows) {
            const ts = new Date(row.ts);
            const hour = ts.getHours();

            const consumption = parseFloat(row.wh_imp) / 1000 || 0;

            const rate = getTariffBucket(hour);

            totalConsumption += consumption;
            totalCost += consumption * rate;
        }

        return res.json({
            Consumer: shortName,
            Consumption: parseFloat(totalConsumption.toFixed(2)),
            Cost: parseFloat(totalCost.toFixed(2))
        });

    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Internal Server Error' });
    }
});

module.exports = router;
