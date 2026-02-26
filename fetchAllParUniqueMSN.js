const express = require('express');
const router = express.Router();
const pool = require('./dbpg.js');

router.get('/', async (req, res) => {
    try {
        const query = `
            SELECT DISTINCT ON (scno)
                scno,
                short_name,
                load,
                actual_voltage,
                category_desc
            FROM cons_info
	    WHERE category_desc='COMMERCIAL-HT' or category_desc='INDUSTRY (GENERAL)-HT';
        `;

        const { rows } = await pool.query(query);
        res.json(rows);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: 'Internal server error' });
    }
});

module.exports = router;
