const path = require('node:path');

module.exports = {
    uiHost: '127.0.0.1',
    uiPort: Number(process.env.OK20_PUERTO_NODE_RED || 1881),
    httpAdminRoot: '/',
    flowFile: path.join(__dirname, 'ok20.json'),
    flowFilePretty: true,
    httpRequestTimeout: 1500,
    logging: { console: { level: 'warn', metrics: false, audit: false } },
};
