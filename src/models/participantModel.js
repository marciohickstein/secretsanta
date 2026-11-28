"use strict"

const BasicModel = require('@models/basicModel');

module.exports = new BasicModel('participants', { indexes: ['emailMessageId', 'smsMessageId'] });
