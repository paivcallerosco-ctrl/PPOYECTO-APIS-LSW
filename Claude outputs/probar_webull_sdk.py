# Prueba tus llaves de Webull con el SDK OFICIAL de Python (webull-openapi-python-sdk).
# Lee WEBULL_APP_KEY, WEBULL_APP_SECRET y WEBULL_API_URL del .env de la raíz del proyecto.
# NO imprime tus llaves. NO manda órdenes: solo consulta cuentas, saldo, precio y velas.
# Uso (desde la raíz del proyecto):
#   pip install webull-openapi-python-sdk
#   python scripts\probar_webull_sdk.py
import os, sys, json
from urllib.parse import urlparse

def leer_env(ruta='.env'):
    datos = {}
    if not os.path.exists(ruta):
        sys.exit('No encontré el archivo .env: corre esto desde la raíz del proyecto.')
    for linea in open(ruta, encoding='utf-8-sig'):
        linea = linea.strip()
        if not linea or linea.startswith('#') or '=' not in linea:
            continue
        k, v = linea.split('=', 1)
        datos[k.strip()] = v.strip().strip('"').strip("'")
    return datos

env = leer_env()
key, secret = env.get('WEBULL_APP_KEY', ''), env.get('WEBULL_APP_SECRET', '')
host = urlparse(env.get('WEBULL_API_URL') or 'https://api.webull.com').netloc or 'api.webull.com'
print(f'WEBULL_APP_KEY: {"sí" if key else "NO (vacía o no existe)"} | WEBULL_APP_SECRET: {"sí" if secret else "NO"} | servidor: {host}')
if not key or not secret:
    sys.exit('Faltan las llaves en el .env con esos nombres exactos (WEBULL_APP_KEY y WEBULL_APP_SECRET).')

from webull.core.client import ApiClient
from webull.trade.trade_client import TradeClient
from webull.data.data_client import DataClient
from webull.data.common.category import Category
from webull.data.common.timespan import Timespan

try:
    cliente = ApiClient(key, secret, 'us')
    cliente.add_endpoint('us', host)
    trade, datos = TradeClient(cliente), DataClient(cliente)
except Exception as e:
    msg = str(e)
    print(f'✘ No se pudo conectar con Webull ({host}): {type(e).__name__}: {msg[:300]}')
    if any(x in msg for x in ('Max retries', 'Connection', 'Timeout', 'Proxy', 'getaddrinfo', 'NameResolution')):
        print('  → No hay conexión con el servidor de Webull desde esta red (internet, DNS o bloqueo de la red).')
    elif any(x in msg for x in ('401', '403', 'UNAUTHORIZED', 'INVALID')):
        print('  → Webull rechazó las llaves: revisa que sean de este servidor (producción = api.webull.com, sandbox = api.sandbox.webull.com)')
        print('    o que tu cuenta tenga acceso a la OpenAPI desde tu ubicación.')
    sys.exit(1)

def paso(nombre, fn):
    try:
        r = fn()
        cuerpo = r.json() if hasattr(r, 'json') else r
        ok = getattr(r, 'status_code', 200) == 200
        print(f'{"✔" if ok else "✘"} {nombre}: HTTP {getattr(r, "status_code", "?")} → {json.dumps(cuerpo, ensure_ascii=False)[:300]}')
        return cuerpo if ok else None
    except Exception as e:
        print(f'✘ {nombre}: {type(e).__name__}: {str(e)[:300]}')
        return None

cuentas = paso('lista de cuentas', lambda: trade.account_v2.get_account_list())
cuenta = (cuentas or [{}])[0].get('account_id') if isinstance(cuentas, list) else None
if cuenta:
    paso('saldo', lambda: trade.account_v2.get_account_balance(cuenta))
paso('precio TSLA', lambda: datos.market_data.get_snapshot('TSLA', Category.US_STOCK.name))
paso('velas TSLA (5 días)', lambda: datos.market_data.get_batch_history_bar(['TSLA'], Category.US_STOCK.name, Timespan.D.name, count='5'))
print('\nSi todo sale ✔, tus llaves funcionan y el adaptador de Node también debe funcionar con el mismo .env.')
