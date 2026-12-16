const path = require('node:path');

module.exports = {
    uiHost: '127.0.0.1',
    uiPort: Number(process.env.OK20_PUERTO_NODE_RED || 1881),
    httpAdminRoot: process.env.OK20_NUBE === '1' ? false : '/',
    flowFile: path.join(__dirname, 'ok20.json'),
    flowFilePretty: true,
    httpRequestTimeout: 1500,
    logging: { console: { level: 'warn', metrics: false, audit: false } },
};
