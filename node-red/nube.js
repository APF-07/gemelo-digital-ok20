'use strict';

const http = require('node:http');
const express = require('express');
const RED = require('node-red');
const { createProxyMiddleware } = require('http-proxy-middleware');
const ajustes = require('./settings');

// El editor y el panel comparten el puerto público. Node-RED gestiona su WebSocket.
const publico = express();
const servidor = http.createServer(publico);

RED.init(servidor, {
    ...ajustes,
    userDir: process.argv[2],
    httpAdminRoot: '/red/',
    // El acceso anónimo permite observar el flujo y sus mensajes en vivo.
    adminAuth: { type: 'credentials', users: [], default: { permissions: 'read' } },
    editorTheme: { page: { title: 'OK-20 · Node-RED' }, tours: false },
    externalModules: { palette: { allowInstall: false }, modules: { allowInstall: false } },
});

publico.disable('x-powered-by');
publico.use('/red', RED.httpAdmin);
publico.use(createProxyMiddleware({
    target: 'http://127.0.0.1:' + process.env.OK20_PUERTO,
    changeOrigin: true,
}));

// Los nodos HTTP de mando y estado son internos. Flask autentica el acceso por /scada.
const interno = express();
interno.use(RED.httpNode);
interno.listen(ajustes.uiPort, '127.0.0.1');
servidor.listen(Number(process.env.PORT), '0.0.0.0');
RED.start().catch(error => {
    console.error('Error al iniciar Node-RED', error.message);
    process.exit(1);
});
