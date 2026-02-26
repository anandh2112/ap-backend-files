const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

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

router.get('/', async (req, res) => {
    try {
        const { scno, date } = req.query;

        if (!scno || !date) {
            return res.status(400).json({
                message: 'Missing scno or date (YYYY-MM-DD)'
            });
        }

        const endDate = new Date(date);
        const startDate = new Date(date);
        startDate.setDate(startDate.getDate() - 6);

        const formattedStartDate = formatLocalDate(startDate);
        const formattedEndDate = formatLocalDate(endDate);

        const query = `
            SELECT ts, wh_imp
            FROM ht_blp_combined
            WHERE scno = $1
              AND ts >= $2::date
              AND ts < ($3::date + INTERVAL '1 day')
            ORDER BY ts ASC;
        `;

        const result = await pool.query(query, [
            scno,
            formattedStartDate,
            formattedEndDate
        ]);

        const rows = result.rows;

        if (rows.length === 0) {
            return res.status(404).json({
                message: 'No readings found for the given range'
            });
        }

        const tariffTotals = {
            'Peak-1': 0,
            'Peak-2': 0,
            'Off-Peak': 0,
            'Normal': 0
        };

        for (const row of rows) {
            const ts = new Date(row.ts);
            const hour = ts.getHours();

            const bucket = getTariffBucket(hour);

            const consumptionKWh = (row.wh_imp ?? 0) / 1000;

            tariffTotals[bucket] += consumptionKWh;
        }

        for (const key in tariffTotals) {
            tariffTotals[key] = parseFloat(tariffTotals[key].toFixed(2));
        }

        return res.json(tariffTotals);

    } catch (error) {
        console.error(error);
        return res.status(500).json({
            message: 'Internal Server Error'
        });
    }
});

module.exports = router;
