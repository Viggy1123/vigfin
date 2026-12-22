#!/usr/bin/env python3
"""Opens Vigfin on a Vizio SmartCast TV (experimental).

Vizio TVs can't install apps from outside Vizio's store, but they can be told over the home network to show a web page.
Vizio does not document this, so it may not work on every model.

    python3 vigfin-vizio.py             find the TV on this network and open Vigfin on it
    python3 vigfin-vizio.py <tv ip>     use this TV

The first run shows a PIN on the TV and asks for it. Needs only Python 3. Run it on a computer on the same network.
"""
import argparse
import json
import os
import socket
import ssl
import sys
import urllib.error
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

PORTS = (7345, 9000)  # 9000 is firmware from before 2018
SAVED = Path.home() / '.config' / 'vigfin-vizio.json'
DEVICE_ID = 'vigfin'

# The TV has a self-signed certificate, so there is nothing to check it against. Used for the TV only.
TLS = ssl.create_default_context()
TLS.check_hostname = False
TLS.verify_mode = ssl.CERT_NONE
OPEN = urllib.request.build_opener(urllib.request.ProxyHandler({}), urllib.request.HTTPSHandler(context=TLS)).open


class TvError(Exception):
    pass


def call(tv, method, path, body=None, token=None):
    headers = {'Content-Type': 'application/json'}
    if token:
        headers['AUTH'] = token
    data = None if body is None else json.dumps(body).encode()
    request = urllib.request.Request(f'https://{tv}{path}', data=data, headers=headers, method=method)
    try:
        with OPEN(request, timeout=10) as r:
            answer = json.load(r)
    except urllib.error.HTTPError as e:
        raise TvError(f'HTTP {e.code}') from e
    except (OSError, ValueError) as e:
        raise TvError(str(e)) from e
    result = answer.get('STATUS', {}).get('RESULT', '')
    if result.upper() != 'SUCCESS':
        raise TvError(result or 'unexpected answer')
    return answer


def port_open(host, port):
    try:
        with socket.create_connection((host, port), timeout=1):
            return True
    except OSError:
        return False


def is_vizio(tv):
    try:
        call(tv, 'GET', '/state/device/power_mode')
        return True
    except TvError as e:
        # Some models want the pairing token even for this.
        return 'HTTP 40' in str(e) or 'PAIR' in str(e).upper()


def find(ip):
    if ip:
        hosts = [ip]
    else:
        with socket.socket(socket.AF_INET, socket.SOCK_DGRAM) as s:
            s.connect(('10.255.255.255', 9))  # sends nothing, only picks this computer's own address
            base = s.getsockname()[0].rsplit('.', 1)[0]
        print(f'Looking for a Vizio TV on {base}.x ...')
        hosts = [f'{base}.{n}' for n in range(1, 255)]
    with ThreadPoolExecutor(64) as pool:
        targets = [(h, p) for h in hosts for p in PORTS]
        up = [f'{h}:{p}' for (h, p), ok in zip(targets, pool.map(lambda t: port_open(*t), targets)) if ok]
    return [tv for tv in up if is_vizio(tv)]


def saved():
    try:
        return json.loads(SAVED.read_text())
    except (OSError, ValueError):
        return {}


def save(tokens):
    SAVED.parent.mkdir(parents=True, exist_ok=True)
    with open(os.open(SAVED, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600), 'w') as f:
        json.dump(tokens, f)


def pair(tv):
    start = call(tv, 'PUT', '/pairing/start', {'DEVICE_ID': DEVICE_ID, 'DEVICE_NAME': 'Vigfin'})['ITEM']
    pin = input('Type the PIN shown on the TV: ').strip()
    answer = call(tv, 'PUT', '/pairing/pair', {
        'DEVICE_ID': DEVICE_ID,
        'CHALLENGE_TYPE': start.get('CHALLENGE_TYPE', 1),
        'RESPONSE_VALUE': pin,
        'PAIRING_REQ_TOKEN': start['PAIRING_REQ_TOKEN'],
    })
    return answer['ITEM']['AUTH_TOKEN']


def main():
    ap = argparse.ArgumentParser(description='Open Vigfin on a Vizio SmartCast TV (experimental).')
    ap.add_argument('ip', nargs='?', help="the TV's IP address, if it isn't found on its own")
    ap.add_argument('--url', default='http://192.168.86.27:8097/tv/', help='the page to open (default: %(default)s)')
    args = ap.parse_args()

    tvs = find(args.ip)
    if not tvs:
        sys.exit('No Vizio TV answered. Check that it is on and on the same network, or pass its IP address.')
    if len(tvs) > 1:
        sys.exit('Found more than one: ' + ', '.join(t.split(':')[0] for t in tvs) + '. Run this again with the one you want.')
    tv = tvs[0]
    host = tv.split(':')[0]
    print(f'Found the TV at {host}.')

    tokens = saved()
    # App 17 in name space 4 is the TV's own web page viewer.
    page = {'VALUE': {'APP_ID': '17', 'NAME_SPACE': 4, 'MESSAGE': args.url}}
    try:
        if host in tokens:
            try:
                call(tv, 'PUT', '/app/launch', page, tokens[host])
                print('Vigfin should be opening on the TV.')
                return
            except TvError as e:
                print(f'The saved pairing did not work ({e}). Pairing again.')
        tokens[host] = pair(tv)
        save(tokens)
        call(tv, 'PUT', '/app/launch', page, tokens[host])
    except TvError as e:
        sys.exit(f'The TV refused: {e}')
    print('Vigfin should be opening on the TV.')


if __name__ == '__main__':
    main()
