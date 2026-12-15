"use strict";
/* GET /api/order-status?session_id=cs_...: the payment status Stripe reports, for the confirmation page. */
const { makeStatusHandler } = require("../lib/handlers");
const { getStripe } = require("../lib/stripe");
module.exports = makeStatusHandler(getStripe, process.env);
