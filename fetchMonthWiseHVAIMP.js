const express = require('express');
const pool = require('./dbpg.js');
const router = express.Router();

router.get('/', async (req, res) => {
    try {
        const { scno, month } = req.query;

        if (!scno || !month) {
            return res.status(400).json({ message: 'Missing required parameters: scno and month' });
        }

        const result = await pool.query(
            `SELECT
                DATE(md_va_imp_ts) AS reading_date,
                MAX(md_va_imp) AS highest_md_va_imp
             FROM peak_demand
             WHERE scno = $1 
               AND TO_CHAR(md_va_imp_ts, 'YYYY-MM') = $2
             GROUP BY DATE(md_va_imp_ts)
             ORDER BY DATE(md_va_imp_ts) ASC;`,
            [scno, month]
        );

        if (result.rows.length === 0) {
            return res.status(404).json({ message: 'No data found for given scno and month' });
        }

        const dailyMap = {};

        result.rows.forEach(row => {
            const d = new Date(row.reading_date);

            const year = d.getFullYear();
            const monthStr = String(d.getMonth() + 1).padStart(2, '0');
            const day = String(d.getDate()).padStart(2, '0');

            const dateKey = `${year}-${monthStr}-${day}`;

            const kvaValue = parseFloat(row.highest_md_va_imp) / 1000;

            dailyMap[dateKey] = parseFloat(kvaValue.toFixed(2));
        });

        const response = {
            DailyHighestVA: dailyMap
        };

        res.json(response);

    } catch (error) {
        console.error("Error in fetchMonthwiseMDVAIMP:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
});

module.exports = router;
