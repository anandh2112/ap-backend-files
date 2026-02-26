const express = require('express');
const router = express.Router();
const pool = require('./dbpg.js');

router.get('/', async (req, res) => {
    try {
        const selectedType = (req.query.type || "").toLowerCase();
        const validTypes = ["flat", "shift", "random"];

        if (!validTypes.includes(selectedType)) {
            return res.status(400).json({ message: "Invalid type. Use flat/shift/random" });
        }

        const query = `
            SELECT 
                scno,
                consumer,
                ROUND(
                    CASE 
                        WHEN $1 = 'flat' THEN (flat::numeric / daysofdata) * 100
                        WHEN $1 = 'shift' THEN (shift::numeric / daysofdata) * 100
                        WHEN $1 = 'random' THEN (random::numeric / daysofdata) * 100
                    END
                , 2) AS percentage
            FROM cons_type
            WHERE daysofdata > 0
            AND (
                CASE 
                    WHEN flat >= shift AND flat >= random THEN 'flat'
                    WHEN shift >= flat AND shift >= random THEN 'shift'
                    ELSE 'random'
                END
            ) = $1
            ORDER BY scno;
        `;

        const { rows } = await pool.query(query, [selectedType]);

        if (rows.length === 0) {
            return res.status(404).json({ message: "No data found" });
        }

        const result = rows.map(row => ({
            SCNO: row.scno,
            Consumer: row.consumer,
            Percentage: Number(row.percentage)
        }));

        res.json(result);

    } catch (error) {
        console.error("Error:", error);
        res.status(500).json({ message: "Internal Server Error" });
    }
});

module.exports = router;
