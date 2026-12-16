"""Una planta virtual compartida y un flujo privado de Node-RED por servicio."""
import json
import os
from pathlib import Path
import secrets
import shutil
import signal
import subprocess
from tempfile import TemporaryDirectory
from threading import Thread
from urllib.error import URLError

from flask import jsonify, request
from waitress import create_server

from iniciar_capa2 import EDITOR, FLUJO, RAIZ, crear_panel, http


def coincide(valor, clave):
    return secrets.compare_digest((valor or "").encode(), clave.encode())


def crear_servicio(clave_panel, clave_api, clave_reloj):
    if not clave_panel or not clave_api or not clave_reloj or clave_panel == clave_api:
        raise ValueError("Configura claves distintas para el panel y la API.")
    app = crear_panel(clave_reloj)

    @app.get("/healthz")
    def salud():
        try:
            with http.open(EDITOR + "/ok20/estado", timeout=2) as respuesta:
                if json.load(respuesta).get("conectado"):
                    return jsonify(estado="ok")
        except (URLError, OSError, ValueError):
            pass
        return jsonify(estado="esperando"), 503

    @app.before_request
    def acceso():
        # crear_panel ya verifica la clave efímera del reloj en las tres rutas internas.
        if request.endpoint in ("salud", "paso", "restablecer", "estado"):
            return None
        auth = request.authorization
        if auth and auth.type == "basic":
            if auth.username == "ok20" and coincide(auth.password, clave_panel):
                return None

        cabecera = request.headers.get("Authorization", "")
        if cabecera.startswith("Bearer ") and coincide(cabecera[7:], clave_api):
            if request.endpoint != "scada":
                return jsonify(error="El token solo permite el acceso a /scada."), 403
            if request.method == "GET":
                return None
            orden = request.get_json(silent=True)
            if (isinstance(orden, dict) and set(orden) == {"accion", "campo", "valor"}
                    and orden["accion"] == "ajustar" and orden["campo"] == "mv_valvula"):
                return None
            return jsonify(error="El token solo permite ajustar el dardo virtual."), 403

        respuesta = jsonify(error="Se requiere autenticación.")
        respuesta.headers["WWW-Authenticate"] = 'Basic realm="OK-20", charset="UTF-8"'
        return respuesta, 401

    return app


def ejecutar():
    puerto = int(os.environ.get("PORT", "10000"))
    clave_reloj = secrets.token_urlsafe(32)
    app = crear_servicio(
        os.environ.get("OK20_CLAVE_PANEL"), os.environ.get("OK20_API_KEY"), clave_reloj
    )
    servidor = create_server(app, host="0.0.0.0", port=puerto, threads=8, max_request_body_size=16384)
    nodo = shutil.which("node")
    comando = shutil.which("node-red")
    if not nodo or not comando:
        raise SystemExit("Se requiere Node.js con Node-RED.")
    ejecutable = Path(comando).resolve()
    if os.name == "nt":
        ejecutable = Path(comando).parent / "node_modules" / "node-red" / "red.js"

    entorno = os.environ.copy()
    entorno.pop("OK20_CLAVE_PANEL", None)
    entorno.pop("OK20_API_KEY", None)
    entorno.update(OK20_NUBE="1", OK20_PUERTO=str(puerto), OK20_RELOJ=clave_reloj)
    with TemporaryDirectory(prefix="ok20-") as runtime:
        args = [nodo, str(ejecutable), "--userDir", runtime, "--settings", str(FLUJO / "settings.js")]
        flujo = subprocess.Popen(args, cwd=RAIZ, env=entorno)
        try:
            signal.signal(signal.SIGTERM, signal.default_int_handler)
            web = Thread(target=servidor.run, daemon=True)
            web.start()
            print(f"OK-20 · Panel y API en puerto {puerto}.", flush=True)
            while web.is_alive() and flujo.poll() is None:
                web.join(timeout=1)
            raise SystemExit("Se interrumpió el servidor web o Node-RED.")
        except KeyboardInterrupt:
            pass
        finally:
            if flujo.poll() is None:
                flujo.terminate()
            try:
                flujo.wait(timeout=8)
            except subprocess.TimeoutExpired:
                flujo.kill()
                flujo.wait()
            servidor.close()


if __name__ == "__main__":
    ejecutar()
