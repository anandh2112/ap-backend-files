const express = require('express');
const router = express.Router();
const pool = require('./dbpg.js');

router.get('/', async (req, res) => {
    try {
        const { scno } = req.query;

        if (!scno) {
            return res.status(400).json({ message: 'scno query parameter is required' });
        }

        const query = `
            SELECT
                scno,
                short_name,
                DATE(ts)::text AS day,
                ARRAY_AGG(wh_imp ORDER BY ts ASC) AS values48
            FROM ht_blp
            WHERE scno = $1
            GROUP BY scno, short_name, DATE(ts)
            ORDER BY day;
        `;

        const { rows } = await pool.query(query, [scno]);

        if (rows.length === 0) {
            return res.status(404).json({ message: 'No data found for this SCNO' });
        }

        function classifyDay(values48) {
            if (!values48 || values48.length === 0) return "random";

            const hourly = new Array(24).fill(0);
            for (let i = 0; i < 24; i++) {
                const v1 = values48[i * 2] || 0;
                const v2 = values48[i * 2 + 1] || 0;
                hourly[i] = (v1 + v2) / 1000;
            }

            const total = hourly.reduce((a, b) => a + b, 0);
            if (total === 0) return "random";

            const avg = total / 24;
            const low = avg * 0.85;
            const high = avg * 1.15;

            let withinRange = 0;
            for (let h of hourly) {
                if (h >= low && h <= high) withinRange++;
            }

            if (withinRange >= 18) return "flat";

            const dayHours = hourly.slice(9, 21);
            const nightHours = [...hourly.slice(21), ...hourly.slice(0, 9)];

            const tDay = dayHours.reduce((a, b) => a + b, 0);
            const tNight = nightHours.reduce((a, b) => a + b, 0);

            if (tDay >= total * 0.80) return "day";
            if (tNight >= total * 0.80) return "night";

            return "random";
        }

        const response = {
            SCNO: rows[0].scno,
            Consumer: rows[0].short_name || "Unknown",
            flat: [],
            day: [],
            night: [],
            random: [],
            counts: {
                flat: 0,
                day: 0,
                night: 0,
                random: 0
            }
        };

        for (const row of rows) {
            const type = classifyDay(row.values48);
            response[type].push(row.day);
            response.counts[type]++;
        }

        return res.json(response);

    } catch (error) {
        console.error("Error:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
});

module.exports = router;
