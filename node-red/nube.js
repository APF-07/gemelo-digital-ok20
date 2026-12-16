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

// El botón de un nodo Inject envía {}. El servidor elige la orden, sin conceder
// inject.write al visitante ni admitir mensajes personalizados del editor.
const mandosPublicos = new Map([
    ['b020000000000016', { accion: 'iniciar' }],
    ['b020000000000017', { accion: 'pausar' }],
    ['b020000000000018', { accion: 'ajustar', campo: 'mv_valvula', valor: 52 }],
    ['b020000000000019', { accion: 'ajustar', campo: 'mv_valvula', valor: 75 }],
]);

publico.post('/red/inject/:id', express.json({ limit: '1kb', inflate: false }), async (req, res) => {
    const orden = mandosPublicos.get(req.params.id);
    const origen = req.get('Sec-Fetch-Site');
    if (!orden || (origen && origen !== 'same-origin')) return res.sendStatus(403);
    if (!req.is('application/json') || !req.body || Array.isArray(req.body) ||
        Object.keys(req.body).length !== 0) {
        return res.status(400).json({ error: 'El botón solo admite su orden predefinida.' });
    }
    try {
        // Usar el mismo nodo «Validar orden» que el panel, incluidos sus bloqueos de ensayo.
        const respuesta = await fetch('http://127.0.0.1:' + ajustes.uiPort + '/ok20/mando', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(orden),
            signal: AbortSignal.timeout(2000),
        });
        const resultado = await respuesta.json();
        res.status(respuesta.status).json(resultado);
    } catch {
        res.status(503).json({ error: 'El flujo OK-20 aún no responde.' });
    }
});

// Ningún otro botón ni ruta administrativa puede escribir en el servicio publicado.
publico.use('/red', (req, res, next) => {
    if (req.method === 'GET' || req.method === 'HEAD') return next();
    res.sendStatus(403);
});
publico.use('/red', RED.httpAdmin);
publico.use(createProxyMiddleware({
    target: 'http://127.0.0.1:' + process.env.OK20_PUERTO,
    changeOrigin: true,
}));

// Las rutas internas del flujo se mantienen en loopback. Flask autentica /scada.
const interno = express();
interno.use(RED.httpNode);
interno.listen(ajustes.uiPort, '127.0.0.1');
servidor.listen(Number(process.env.PORT), '0.0.0.0');
RED.start().catch(error => {
    console.error('Error al iniciar Node-RED', error.message);
    process.exit(1);
});
