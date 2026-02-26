const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

function formatLocalDate(d) {
    const pad = (n) => n.toString().padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

function getTariffRate(hour) {
    if (hour >= 6 && hour < 10) return 'Peak-1';
    if (hour >= 18 && hour < 22) return 'Peak-2';
    if ((hour >= 0 && hour < 6) || (hour >= 10 && hour < 15)) return 'Off-Peak';
    return 'Normal';
}

router.get('/', async (req, res) => {
    try {
        const { scno, date } = req.query;

        if (!scno || !date) {
            return res.status(400).json({
                message: 'Missing scno or date (YYYY-MM-DD)'
            });
        }

        const startDate = date;
        const nextDay = new Date(date);
        nextDay.setDate(nextDay.getDate() + 1);
        const endDate = formatLocalDate(nextDay);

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
            startDate,
            endDate
        ]);

        if (result.rows.length === 0) {
            return res.status(404).json({
                message: 'No readings found for the given date'
            });
        }

        const tariffTotals = {
            'Peak-1': 0,
            'Peak-2': 0,
            'Off-Peak': 0,
            'Normal': 0
        };

        for (const row of result.rows) {
            const ts = new Date(row.ts);
            const hour = ts.getHours();

            const consumptionKWh = row.wh_imp / 1000;

            const bucket = getTariffRate(hour);
            tariffTotals[bucket] += consumptionKWh;
        }

        for (const t in tariffTotals) {
            tariffTotals[t] = parseFloat(tariffTotals[t].toFixed(2));
        }

        return res.json(tariffTotals);

    } catch (error) {
        console.error(error);
        res.status(500).json({
            message: 'Internal Server Error'
        });
    }
});

module.exports = router;
