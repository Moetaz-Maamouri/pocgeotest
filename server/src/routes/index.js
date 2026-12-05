'use strict';

const express = require('express');

const router = express.Router();

router.use('/health', require('./health'));
router.use('/', require('./auth'));
router.use('/radios', require('./radios'));
router.use('/groups', require('./groups'));
router.use('/radio-positions', require('./positions'));
router.use('/users', require('./users'));

module.exports = router;
