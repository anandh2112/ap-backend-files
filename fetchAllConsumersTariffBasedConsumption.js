const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

router.get('/', async (req, res) => {
    try {

        const query = `
            SELECT 
                SUM(peak_1)  AS peak_1,
                SUM(peak_2)  AS peak_2,
                SUM(off_peak) AS off_peak,
                SUM(normal)   AS normal
            FROM cons_tariff;
        `;

        const result = await pool.query(query);

        if (!result.rows || result.rows.length === 0) {
            return res.status(404).json({ message: 'No data found in cons_tariff table' });
        }

        const row = result.rows[0];

        const totalBuckets = {
            'Peak-1': parseFloat(((row.peak_1  || 0) / 1000).toFixed(2)),
            'Peak-2': parseFloat(((row.peak_2  || 0) / 1000).toFixed(2)),
            'Off-Peak': parseFloat(((row.off_peak || 0) / 1000).toFixed(2)),
            'Normal': parseFloat(((row.normal || 0) / 1000).toFixed(2))
        };

        return res.json(totalBuckets);

    } catch (error) {
        console.error(error);
        res.status(500).json({ message: 'Internal Server Error' });
    }
});

module.exports = router;
