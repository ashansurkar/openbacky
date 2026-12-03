#!/usr/bin/env python3
"""Preserve source notices for Bun 1.4.0 from a prepared source companion.

Usage: python3 scripts/collect-bun-notices.py SOURCE_MATERIALS OUTPUT_DIRECTORY
Inputs are exact upstream archives plus their collection manifests. This helper
never downloads or executes source code and never extracts archive paths.
"""
import hashlib
import json
import re
import sys
import tarfile
from pathlib import Path

source, destination = map(Path, sys.argv[1:])
inputs = []
for pattern in ['bun/bun-v1.4.0.tar.gz', 'bun/webkit-jsc-*.tar.gz', 'bun/native/*.tar.gz', 'bun/native/*.tgz', 'bun/native/*.tar.xz']:
    inputs.extend(source.glob(pattern))
for record in json.loads((source / 'rust-source-manifest.json').read_text()):
    if 'bun' in record['owners']:
        if 'error' in record:
            raise ValueError('Incomplete Rust source: ' + record['name'])
        inputs.append(source / record['path'])
for record in json.loads((source / 'bun/npm-source-manifest.json').read_text()):
    if 'error' in record:
        raise ValueError('Incomplete npm source: ' + record['name'])
    inputs.append(source / record['path'])

texts, inventory = {}, []
for archive in sorted(set(inputs)):
    raw_hash = hashlib.sha256(archive.read_bytes()).hexdigest()
    notices = []
    with tarfile.open(archive) as tar:
        for member in tar:
            name = member.name.rsplit('/', 1)[-1]
            if not member.isfile() or not re.match(r'^(licen[cs]e|copying|notice|copyright|third[-_]party[-_]notices)(?:[._-]|$)', name, re.I):
                continue
            # Synthetic test fixtures are not runtime dependency attributions.
            if any(part.lower() in {'test', 'tests', 'fixtures', 'test-data', 'layouttests'} for part in member.name.split('/')):
                continue
            data = tar.extractfile(member).read()
            try:
                data.decode('utf-8')
            except UnicodeDecodeError:
                # Preserve non-UTF8 originals in the source companion; do not
                # silently transcode legal notices in the image's text bundle.
                raise ValueError('Non-UTF8 notice requires review: ' + member.name)
            digest = hashlib.sha256(data).hexdigest()
            texts.setdefault(digest, data)
            notices.append({'path': member.name, 'text_sha256': digest})
    inventory.append({'archive': str(archive.relative_to(source)), 'sha256': raw_hash, 'notices': notices})

if not any('WebKit' in n['path'] and n['path'].endswith('COPYING.LIB') for i in inventory for n in i['notices']):
    raise ValueError('WebKit GNU Library license is missing')
if not any('tinycc' in i['archive'] and i['notices'] for i in inventory):
    raise ValueError('TinyCC notices are missing')

destination.mkdir(parents=True, exist_ok=True)
header = b'''Third-party source license texts accompanying Bun 1.4.0

This is a conservative source-notice superset. See inventory.json for exact
source archive hashes and original paths. A text's presence does not establish
that every component from that source archive is linked into Bun. openBacky's
own application license remains in /app/LICENSE. Corresponding source and
build/relink materials are supplied separately with the release.

'''
with (destination / 'THIRD_PARTY_LICENSES.txt').open('wb') as output:
    output.write(header)
    for digest, data in sorted(texts.items()):
        output.write(('\n===== Original notice SHA256 ' + digest + ' =====\n').encode())
        output.write(data)
        output.write(b'\n')
(destination / 'inventory.json').write_text(json.dumps({'bun_version': '1.4.0', 'bun_revision': '34cbb9a40b4bd1bd767d134a7065e66c2432a676', 'scope': 'source-notice superset', 'sources': inventory}, indent=2) + '\n')
print('Preserved', len(texts), 'distinct notice texts from', len(inventory), 'exact source archives')
