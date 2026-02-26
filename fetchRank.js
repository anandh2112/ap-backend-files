const express = require('express');
const router = express.Router();
const pool = require('./dbpg.js');

router.get('/', async (req, res) => {
    try {
        const { type } = req.query;

        let query = `
            SELECT rank, scno, short_name, metric_score, type
            FROM discom.rank
        `;
        const values = [];

        if (type) {
            query += ` WHERE LOWER(type) = LOWER($1)`;
            values.push(type);
        }

        query += ` ORDER BY rank ASC;`;

        const { rows } = await pool.query(query, values);
        res.json(rows);
    } catch (error) {
        console.error('Database query error:', error);
        res.status(500).json({ error: 'Internal server error', details: error.message });
    }
});

module.exports = router;
