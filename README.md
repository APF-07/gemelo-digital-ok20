# Gemelo digital de proceso OK-20

El proyecto incluye el gemelo de proceso de la **Capa 1** y la supervisión local de la **Capa 2** con Node-RED. Ambos modos usan el mismo modelo Python y ofrecen mandos manuales de alimentación, aire y descarga de colas.

## Publicar en Render desde GitHub

El servicio ejecuta Flask con Waitress y Node-RED dentro del mismo contenedor. El panel y la API comparten una sola planta virtual. El flujo se carga desde `node-red/ok20.json`.

### Ver el flujo en vivo en Render

En el panel, pulsa **Abrir flujo** o agrega `/red/` a la URL del servicio. Cualquier persona con el enlace puede ver el diagrama y usar cuatro botones sin iniciar sesión. Pulsa el cuadrado a la izquierda de **Iniciar**, **Pausar**, **Dardo al 52 %** o **Dardo al 75 %**. Todos los visitantes y el panel SCADA comparten la misma celda virtual. En pausa, el cambio del dardo se refleja en los tags al reanudar. **Pausar** también interrumpe un ensayo automático.

Abre **Depuración** para ver los cinco tags y observa el tiempo y la espuma bajo **Validar y mapear tags**. Para comprobar la respuesta, inicia la simulación, mantén el dardo al 52 % durante 10 s y luego al 75 % durante otros 10 s. Con la celda recién restablecida y los caudales nominales, la tendencia de la espuma pasa de bajar a subir.

En Render, la lógica del flujo está protegida contra cambios y despliegues desde el editor. `node-red/nube.js` acepta únicamente los cuatro identificadores de botones de `node-red/ok20.json` con un cuerpo JSON vacío (`{}`). Envía cada orden fija al mismo validador del panel. El reloj **Cada 500 ms** se ejecuta automáticamente y queda fuera de los mandos públicos.

Para cambiar la lógica, edita el flujo en la instancia local, pulsa **Desplegar**, comprueba los cambios de `node-red/ok20.json` y súbelos a GitHub. Tras el despliegue en Render, recarga la pestaña del editor. La clave de integración `OK20_API_KEY` se reserva para `/scada`.

### 1. Subir el proyecto con Git

Crea un [repositorio vacío en GitHub](https://github.com/new) con el nombre `gemelo-digital-ok20`, preferiblemente privado. Deja desmarcada la creación de README, licencia y .gitignore. Copia la URL HTTPS del repositorio.

En PowerShell, abre la carpeta del proyecto. En la línea de `git remote add`, sustituye la URL de ejemplo por la que copiaste. Ejecuta estos comandos para la primera publicación.

```powershell
Set-Location "$env:USERPROFILE\Desktop\GEMELO_DIGITAL_OK20"
git init -b main
git add .gitignore .dockerignore Dockerfile render.yaml requirements.txt README.md
git add app.py iniciar_capa2.py modelo_celda.py servidor_render.py static templates ensayos
git add node-red/ok20.json node-red/settings.js node-red/nube.js
git status --short
git commit -m "Preparar el gemelo OK-20 y Node-RED para Render"
git remote add origin https://github.com/TU_USUARIO/gemelo-digital-ok20.git
git push -u origin main
```

Comprueba que GitHub muestra el archivo `render.yaml` en la raíz. El archivo `.gitignore` excluye el entorno Python, el directorio de ejecución de Node-RED y las claves locales. Si editas el flujo, pulsa **Desplegar** en tu Node-RED local antes de guardar los cambios con Git.

### 2. Crear el servicio

1. Abre [Render](https://dashboard.render.com/) y pulsa **New → Blueprint**. Conecta GitHub, da acceso a tu repositorio y selecciona la rama `main`.
2. Conserva `render.yaml` como ruta del Blueprint. El archivo define un servicio web Docker en el plan gratuito con comprobación de salud en `/healthz`.
3. En `OK20_CLAVE_PANEL`, elige una contraseña larga y exclusiva para la demostración. Render genera por separado `OK20_API_KEY`. Guarda ambas en las variables de entorno de Render.
4. Revisa el plan y pulsa **Deploy Blueprint**. Espera el estado **Live** y abre la URL HTTPS asignada. Usa el usuario `ok20` y la contraseña del panel.
5. Comprueba que aparece **Node-RED conectado**. Pulsa **Ensayo 52 → 75 %** y verifica los resultados de la sección de prueba. Descarga el CSV antes de cerrar la sesión.

El tiempo de simulación y las muestras se conservan en memoria durante la ejecución. Al reiniciar el servicio la planta vuelve a las condiciones iniciales. El [plan gratuito](https://render.com/docs/free) puede suspender la instancia tras 15 minutos sin tráfico. La primera visita después de una suspensión puede tardar cerca de un minuto.

### 3. Entregar el acceso a la laptop de integración

Comparte la URL HTTPS del servicio y, por un canal privado, el valor de `OK20_API_KEY` de **Environment** en Render. La laptop hace solicitudes salientes HTTPS al simulador. Su integración local con OPC UA y el PLC es una tarea posterior. El ciclo de 500 ms se ejecuta en Node-RED dentro del servicio. La latencia de Internet se añade al tiempo de intercambio con la laptop.

Usa el encabezado `Authorization: Bearer <OK20_API_KEY>` en ambas operaciones. El panel de operador conserva el inicio, la pausa, el reinicio y el ensayo. La clave de integración tiene estos permisos.

| Operación | Uso |
| --- | --- |
| `GET /scada` | Consulta `conectado`, `marcha`, `ensayo`, `muestra.t_sim`, `tags` y `mandos`. |
| `POST /scada` | Solicita una apertura del dardo virtual de 0 a 100 mediante JSON, por ejemplo `{"accion":"ajustar","campo":"mv_valvula","valor":75}`. |

Para probarlo desde PowerShell, sustituye la URL de ejemplo y pega la clave en la ventana de contraseña. El primer bloque solo consulta lecturas.

```powershell
$baseOK20 = 'https://TU-SERVICIO.onrender.com'
$credencialOK20 = Get-Credential -UserName 'api' -Message 'Pega OK20_API_KEY como contraseña'
$headersOK20 = @{ Authorization = 'Bearer ' + $credencialOK20.GetNetworkCredential().Password }
$lecturaOK20 = Invoke-RestMethod -Uri "$baseOK20/scada" -Headers $headersOK20
$lecturaOK20.tags
```

Cuando el operador tenga la simulación en marcha y el ensayo automático esté inactivo, prueba la orden del dardo virtual.

```powershell
Invoke-RestMethod -Method Post -Uri "$baseOK20/scada" -Headers $headersOK20 -ContentType 'application/json' -Body '{"accion":"ajustar","campo":"mv_valvula","valor":75}'
```

La respuesta `{"aceptado":true}` confirma la aceptación. Repite la consulta GET y verifica que el tiempo simulado avanzó y que `tags.MV_Valvula_Dardo` refleja el valor aplicado. En pausa, el mando queda pendiente del siguiente paso. Durante el ensayo automático el flujo bloquea los cambios manuales. Si `conectado` es falso o el tiempo deja de avanzar, considera las lecturas detenidas.

Los códigos HTTP más útiles son 400 para un valor inválido, 401 para autenticación fallida, 403 para una operación fuera de los permisos del token, 409 para un mando incompatible con el estado actual y 503 para una comunicación pendiente con Node-RED.

## Capa 2 con Node-RED

Desde la carpeta del proyecto en VS Code, detén la sesión anterior con **Ctrl+C**. Si quieres conservar los datos de esa sesión, descarga el CSV desde el panel antes de detenerla. Con el entorno Python instalado y Node-RED disponible como `node-red.cmd` en Windows, ejecuta lo siguiente en PowerShell.

```powershell
.\.venv\Scripts\python.exe iniciar_capa2.py
```

El comando abre el [panel de supervisión](http://127.0.0.1:5000/) y carga el flujo en el [editor de Node-RED](http://127.0.0.1:1881/). El botón **Abrir flujo** lleva a ese editor. La pestaña **OK-20 · Capa 2** incluye los mandos manuales y el nodo de depuración **Tags OK-20**, que puedes activar para ver las lecturas en el panel Debug.

El archivo editable es `node-red/ok20.json`. La configuración usa `node-red/settings.js` y guarda los datos internos de Node-RED en `node-red/.runtime`. El proceso se ejecuta en la interfaz local del equipo. **Ctrl+C** cierra ambos servicios. Cerrar el navegador deja la simulación en el estado seleccionado, así que utiliza **Pausar** para congelar el tiempo.

### Prueba del enlace

1. Espera el estado **Node-RED conectado**. Si hay una corrida en curso, guarda el CSV y pulsa **Restablecer**.
2. Pulsa **Ensayo 52 → 75 %**. Node-RED toma 20 pasos por tramo, con alimentación y aire nominales, perturbación y ruido desactivados. El ensayo se detiene automáticamente a los 20 s simulados. Pulsar **Pausar** antes de tiempo interrumpe el ensayo y devuelve el control manual.
3. Confirma las tres lecturas de espuma de referencia, 238,00 mm al inicio, 227,05 mm a los 10 s y 234,46 mm a los 20 s. El botón **Descargar CSV** permite cotejar las 41 muestras con el [ensayo de la Capa 1](ensayos/prueba_dardo_52_a_75.csv).

### Comunicación de la Capa 2

El nodo **Cada 500 ms** dispara el ciclo. Durante la pausa, Node-RED consulta `GET /state`. En marcha, envía los mandos a `POST /step` con `dt=0.5`. Si el ciclo anterior sigue pendiente, omite el disparo. Ante un fallo de comunicación con Flask, el flujo pasa a pausa. Las pestañas del panel consultan `GET /scada` y envían órdenes a `POST /scada`. Flask las reenvía a las rutas locales `/ok20/estado` y `/ok20/mando` de Node-RED. El flujo controla el avance y el reinicio de la celda.

| Señal del flujo | Origen | Unidad |
| --- | --- | --- |
| PV_Altura_Espuma | LIT-101 | mm |
| SP_Altura_Espuma | Referencia del operador | mm |
| MV_Valvula_Dardo | Apertura aplicada a LCV-101 | % |
| Perturbacion_Qin | FIT-101 | m³/h |
| Flujo_Aire_Qair | FIT-102 | Nm³/min |

Esta etapa se valida con la planta virtual. La futura comunicación OPC UA con el PLC requiere definir el servidor y los identificadores reales de las variables. La consigna actual es una referencia visual.

## Capa 1 independiente en PowerShell

Ejecuta estos comandos desde la carpeta que contiene `app.py`. Requiere Python 3.10 o superior.

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe app.py
```

Abre [el panel local](http://127.0.0.1:5000/) y pulsa **Iniciar simulación**. El panel solicita un paso de 0,5 s cada 500 ms mientras está en marcha. **Pausar** detiene los pasos del panel. Al restablecer se vuelve a las condiciones iniciales y comienza un historial nuevo.

- **FIT-101** ajusta la alimentación de 120 a 180 m³/h. La perturbación automática usa una sinusoide de ±18 m³/h, período de 180 s y ruido gaussiano de σ = 1,5 m³/h.
- **FCV-102** comanda directamente el caudal de aire de 4 a 9 Nm³/min. **LCV-101** comanda la apertura del dardo de 0 a 100 %.
- **LIT-101** mide de 0 a 500 mm con ruido gaussiano de σ = 1,2 mm, conmutable en el panel. La consigna se usa como referencia visual y para mostrar el error SP − PV.
- Las gráficas muestran hasta 120 s recientes. **Descargar CSV** exporta hasta 7201 muestras guardadas en memoria, aproximadamente una hora con pasos de 0,5 s. Incluye tiempo, mediciones, caudales, apertura y balance.

## Lectura de la espuma y ensayo de la válvula dardo

Junto a LIT-101, **Sube**, **Baja** o **Estable** resume la diferencia entre la lectura actual y la de hace 10 segundos simulados, redondeada a 0,01 mm. Durante el arranque se muestra el tiempo disponible. Con ruido de sensor activado, el indicador incluye el ruido de ambas mediciones.

**Zoom automático** ajusta el eje vertical a la espuma observada. Pulsa el botón para alternar con el rango completo de 0 a 500 mm. La leyenda informa del rango visible y de la posición de la consigna. Una línea vertical señala el último cambio de apertura del dardo dentro del intervalo visible.

El [CSV del ensayo de cierre](ensayos/prueba_dardo_52_a_75.csv) registra 41 muestras desde el arranque, con pasos de 0,5 s, alimentación de 150 m³/h, aire a 6,5 Nm³/min y ruido desactivado.

| Intervalo simulado | Dardo | Espuma al inicio | Espuma al final | Cambio |
| --- | ---: | ---: | ---: | ---: |
| 0–10 s | 52 % | 238,00 mm | 227,05 mm | −10,95 mm |
| 10–20 s | 75 % | 227,05 mm | 234,46 mm | +7,41 mm |

La muestra de 10 s cierra el primer tramo. La de 10,5 s incorpora el primer paso con el dardo al 75 %. La inversión de la pendiente confirma la respuesta de la planta virtual al aumentar la descarga de colas.

## Modelo y condición inicial

Referencia técnica: *Arquitectura_HIL_Celda_OK20.docx*, sección «Modelado matemático e implementación de la planta virtual».

| Magnitud | Valor inicial o ecuación |
| --- | --- |
| Área transversal / altura de rebose | 7,5 m² / 2,70 m |
| Pulpa / alimentación / aire / dardo | 2,28 m / 150 m³/h / 6,5 Nm³/min / 52 % |
| Descarga de colas | `Qout = 215 × (u/100) × √(h/2,28)` en m³/h |
| Concentrado | `Qc = 8,5 × Qair/6,5` en m³/h |
| Balance | `dh/dt = (Qin − Qout − Qc)/7,5` en m/h |
| Integración | `h_nuevo = clamp(h + (dh/dt) × dt/3600, 1,50, 2,68)` |
| Nivel aparente | `h_aparente = h_nuevo + 0,028 × Qair` |
| LIT-101 | `clamp((2,70 − h_aparente) × 1000 + ruido, 0, 500)` en mm |

El estado conserva la precisión de cálculo entre pasos. La primera muestra se calcula sin ruido y da **238 mm** con los valores iniciales. Los **250 mm** se mantienen como consigna. Con 52 % de apertura queda un ingreso neto inicial de 29,7 m³/h. En modo manual, con 150 m³/h de alimentación y 6,5 Nm³/min de aire, sostener 250 mm requiere 2,268 m de pulpa y aproximadamente **65,99 %** de apertura.

Para repetir la comprobación, restablece el panel, desactiva el ruido, ajusta el dardo a 66 % e inicia. La espuma se aproxima gradualmente a la consigna. Un escalón de aire de 6,5 a 7,5 Nm³/min reduce la espuma teórica unos 28 mm de inmediato por retención de gas. El nivel de pulpa evoluciona después según el balance en cada paso.

Los límites de pulpa son saturaciones numéricas del modelo didáctico. Alcanzarlos puede dejar un balance neto distinto de cero. El caudal de colas devuelto corresponde al nivel posterior al paso y `dh_dt_m_h` corresponde al balance calculado para integrar ese paso. La validación cubre el comportamiento del modelo del documento. La calibración con mediciones de una celda física queda pendiente.

## API REST local

| Método y ruta | Resultado |
| --- | --- |
| `POST /step` | Ejecuta un paso y devuelve la muestra JSON |
| `GET /state` | Devuelve la última muestra |
| `GET /history` | Devuelve las muestras retenidas |
| `GET /export.csv` | Descarga el historial |
| `POST /reset` | Reinicia el estado y el historial |

Ejemplo de un paso manual en PowerShell:

```powershell
Invoke-RestMethod -Method Post -Uri http://127.0.0.1:5000/step `
  -ContentType 'application/json' `
  -Body '{"dt":0.5,"mv_valvula":52,"sp_aire":6.5,"q_in":150,"ruido_sensor":false}'
```

Los campos de `/step` son opcionales. `dt` vale 0,5 s por defecto y admite de 0,001 a 5 s. Si se omite `mv_valvula`, se conserva la apertura. Si se omite `q_in`, se genera la perturbación automática. Si se omite `sp_aire`, se aplica el perfil del documento, con coseno de ±0,8 Nm³/min, período de 120 s y ruido de σ = 0,08 Nm³/min. Los tres mandos se saturan a sus rangos operativos. `ruido_sensor` es booleano y vale `true` por defecto.

La respuesta conserva las claves del documento `t_sim` (s), `h_pulpa` (m), `h_espuma_mm` (mm), `q_in` (m³/h), `q_air` (Nm³/min) y `valvula_colas_pct` (%). Añade `h_aparente` (m), `h_espuma_teorica_mm` (mm antes de ruido y saturación), `q_out` y `q_concentrado` (m³/h) y `dh_dt_m_h` (m/h).

El estado es compartido por el panel y la API dentro de un proceso. Cada llamada válida a `/step` avanza la misma celda. Durante una sesión, usa una sola pestaña activa o un solo cliente como reloj de la simulación. Los datos se pierden al reiniciar el proceso. Para un despliegue posterior, el punto de entrada WSGI es `app:app`. Usa un solo proceso de servidor por instancia para conservar un único estado compartido y configura el puerto con el entorno de despliegue. El arranque directo también admite la variable `PORT`.
