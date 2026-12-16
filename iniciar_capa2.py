"""Arranque local del gemelo OK-20 y su flujo de Node-RED."""
import os
from pathlib import Path
from secrets import compare_digest
import shutil
import socket
import subprocess
from threading import Thread
from time import sleep
from urllib.error import HTTPError, URLError
from urllib.request import ProxyHandler, Request, build_opener
import webbrowser

from flask import Response, jsonify, request
from werkzeug.serving import WSGIRequestHandler, make_server

from app import crear_app

RAIZ = Path(__file__).resolve().parent
FLUJO = RAIZ / "node-red"
PUERTO_NODE_RED = int(os.environ.get("OK20_PUERTO_NODE_RED", "1881"))
EDITOR = f"http://127.0.0.1:{PUERTO_NODE_RED}"
PUERTO = int(os.environ.get("OK20_PUERTO", "5000"))
PANEL = f"http://127.0.0.1:{PUERTO}"
http = build_opener(ProxyHandler({}))


class RegistroLocal(WSGIRequestHandler):
    def log_request(self, code="-", size="-"):
        # Los sondeos periódicos llenarían la terminal con varias líneas por segundo.
        if code != 200:
            super().log_request(code, size)


def crear_panel(clave_reloj=None):
    app = crear_app()

    @app.context_processor
    def modo_scada():
        return {"capa2": True, "nube": clave_reloj is not None, "editor": EDITOR}

    @app.before_request
    def reloj_unico():
        if request.endpoint in ("paso", "restablecer") or (clave_reloj and request.endpoint == "estado"):
            recibida = request.headers.get("X-OK20-Reloj", "")
            if not compare_digest(recibida.encode(), (clave_reloj or "node-red").encode()):
                return jsonify(error="Node-RED gestiona esta sesión. Recarga el panel."), 409

    @app.route("/scada", methods=["GET", "POST"])
    def scada():
        # El navegador intercambia órdenes y lecturas con el flujo desde el mismo origen.
        mando = request.method == "POST"
        ruta = "/ok20/mando" if mando else "/ok20/estado"
        if mando and not request.is_json:
            return jsonify(error="Se esperaba un mando JSON."), 400
        peticion = Request(
            EDITOR + ruta,
            data=request.get_data() if mando else None,
            headers={"Content-Type": "application/json"},
        )
        try:
            with http.open(peticion, timeout=2) as respuesta:
                return Response(respuesta.read(), mimetype="application/json")
        except HTTPError as error:
            if error.code in (400, 409) and error.headers.get_content_type() == "application/json":
                return Response(error.read(), status=error.code, mimetype="application/json")
        except (URLError, TimeoutError, ConnectionError):
            pass
        return jsonify(error="Esperando el flujo OK-20 de Node-RED."), 503

    return app


def main(abrir=True):
    comando = shutil.which("node-red.cmd")
    node = shutil.which("node")
    if not comando or not node:
        raise SystemExit("No se encontró Node-RED en el PATH de Windows.")
    ejecutable = Path(comando).parent / "node_modules" / "node-red" / "red.js"
    if not ejecutable.is_file():
        raise SystemExit(f"Revisa la instalación de Node-RED en {ejecutable}.")
    for puerto in (PUERTO, PUERTO_NODE_RED):
        with socket.socket() as prueba:
            try:
                prueba.bind(("127.0.0.1", puerto))
            except OSError:
                raise SystemExit(
                    f"Puerto {puerto} ocupado. Detén la sesión anterior con Ctrl+C y vuelve a iniciar."
                ) from None

    servidor = make_server(
        "127.0.0.1", PUERTO, crear_panel(), threaded=True, request_handler=RegistroLocal
    )
    hilo = Thread(target=servidor.serve_forever, daemon=True)
    hilo.start()
    proceso = None
    try:
        print("Iniciando el flujo OK-20 de Node-RED…", flush=True)
        argumentos = [
            node, str(ejecutable), "--userDir", str(FLUJO / ".runtime"),
            "--settings", str(FLUJO / "settings.js"),
        ]
        proceso = subprocess.Popen(argumentos, cwd=RAIZ)
        for _ in range(120):
            if proceso.poll() is not None:
                raise SystemExit("Node-RED se cerró durante el arranque. Revisa el mensaje anterior.")
            try:
                with http.open(EDITOR + "/ok20/estado", timeout=1) as respuesta:
                    if respuesta.headers.get_content_type() == "application/json":
                        break
            except (URLError, TimeoutError, ConnectionError):
                pass
            sleep(0.25)
        else:
            raise SystemExit("Node-RED no activó el flujo OK-20. Revisa node-red/ok20.json.")
        print(f"Panel de la celda   {PANEL}/")
        print(f"Editor de Node-RED  {EDITOR}/")
        print("Ctrl+C para cerrar la sesión y detener los dos servicios.", flush=True)
        if abrir:
            webbrowser.open(PANEL + "/")
        proceso.wait()
    except KeyboardInterrupt:
        print("Cerrando la sesión OK-20.")
    finally:
        if proceso is not None and proceso.poll() is None:
            proceso.terminate()
            proceso.wait()
        servidor.shutdown()
        servidor.server_close()


if __name__ == "__main__":
    main()
