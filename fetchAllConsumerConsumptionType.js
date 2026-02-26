const express = require('express');
const router = express.Router();
const pool = require('./dbpg.js');

router.get('/', async (req, res) => {
    try {
        const query = `
            SELECT
                scno,
                consumer,
                daysofdata,
                flat,
                shift,
                random,
                shift_window
            FROM cons_type
            ORDER BY scno;
        `;

        const { rows } = await pool.query(query);

        if (!rows.length) {
            return res.status(404).json({ message: 'No data found' });
        }

        const final = rows.map(r => ({
            SCNO: r.scno,
            Consumer: r.consumer,
            DaysOfData: r.daysofdata,
            PatternCounts: {
                flat: r.flat,
                shift: r.shift,
                random: r.random
            },
            ShiftWindow: r.shift_window
        }));

        return res.json(final);

    } catch (err) {
        console.error(err);
        return res.status(500).json({ message: "Internal Server Error" });
    }
});

module.exports = router;
