#!/usr/bin/env python3
"""Prepare a non-executable source companion from a scanned public archive and immutable runtime index.
No checkout export, registry writes or execution of downloaded files here. See docs/SOURCE_COMPANIONS.md.
"""
import argparse
import concurrent.futures
import gzip
import hashlib
import io
import json
import lzma
from pathlib import Path, PurePosixPath
import re
import subprocess
import tarfile
import time
import urllib.request
import urllib.error

REPO = 'ashishansurkar/openbacky'
REGISTRY = 'https://registry-1.docker.io/v2/' + REPO + '/'
# Reviewed rc.1 source-only manifest, its single layer and the two small records we read from it.
BASE = 'sha256:0a32c1ac40f2f1c0d89f07d8268d97497aae10ad30f3e266ae5f34348f943218'
LAYER = 'sha256:0f8ea230f63f59884f2c750ed1a073e05238d5e43f88639292a8b46106b73736'
SUMS = '975a86daf554f88a27321f12f6e4c87894ebb4ce4cf3e378508521ab39aa0a07'
GUIDE = '3523f77fa529e9ef4820ff77adaf432e75b5b29f6210bde7b5c4345121bae787'
BUN_INVENTORY = '27ee5832fd9a9388a87ec0ac565299e6f398446b590eb472e03cf8f0a3e95b9b'
ARCHES = ('amd64', 'arm64')


def require(ok, message):
    if not ok:
        raise ValueError(message)


def sha(data):
    return hashlib.sha256(data).hexdigest()


def encoded(value):
    return (json.dumps(value, indent=2, sort_keys=True) + '\n').encode()


def get(url, headers=None, limit=128 << 20):
    request = urllib.request.Request(url)
    for key, value in (headers or {}).items():
        # Registry bearer tokens must never follow a blob redirect.
        request.add_unredirected_header(key, value)
    for attempt in range(4):
        try:
            with urllib.request.urlopen(request, timeout=90) as response:
                data = response.read(limit + 1)
                require(len(data) <= limit, 'Download exceeds limit')
                return data
        except (OSError, TimeoutError) as error:
            if isinstance(error, urllib.error.HTTPError) and error.code in (401, 403, 404):
                raise
            if attempt == 3:
                raise
            time.sleep(2 ** attempt)


def registry():
    auth = 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:' + REPO + ':pull'
    token = json.loads(get(auth))['token']
    headers = {'Authorization': 'Bearer ' + token,
               'Accept': 'application/vnd.oci.image.index.v1+json, application/vnd.oci.image.manifest.v1+json, '
                         'application/vnd.docker.distribution.manifest.list.v2+json, application/vnd.docker.distribution.manifest.v2+json'}

    def read(digest, kind='blobs'):
        require(re.fullmatch('sha256:[0-9a-f]{64}', digest), 'Invalid registry digest')
        data = get(REGISTRY + kind + '/' + digest, headers)
        require('sha256:' + sha(data) == digest, 'Registry digest mismatch for ' + digest)
        return data

    return read, headers


def base_records(read, headers):
    manifest = json.loads(read(BASE, 'manifests'))
    require([item['digest'] for item in manifest['layers']] == [LAYER], 'Unexpected source base')
    # Check the pinned prefix, without pulling the 2 GB layer for each new version.
    request = urllib.request.Request(REGISTRY + 'blobs/' + LAYER, headers={'Range': 'bytes=0-262143'})
    request.add_unredirected_header('Authorization', headers['Authorization'])
    records = {}
    with urllib.request.urlopen(request, timeout=90) as response:
        with tarfile.open(fileobj=io.BytesIO(response.read(262144)), mode='r|gz') as archive:
            for item in archive:
                if item.name in ('release/BUILD_AND_RELINK.md', 'release/SHA256SUMS'):
                    records[item.name] = archive.extractfile(item).read()
                if len(records) == 2:
                    break
    guide, sums = records['release/BUILD_AND_RELINK.md'], records['release/SHA256SUMS']
    require(sha(guide) == GUIDE and sha(sums) == SUMS, 'Unverified base inventory')
    return guide.decode(), {line[66:]: line[:64] for line in sums.decode().splitlines()}


def packages(data):
    pairs = set()
    for line in data.decode().splitlines():
        _, _, name, version = line.split('\t')
        require(re.fullmatch('[a-z0-9][a-z0-9+.-]+', name) and re.fullmatch('[a-zA-Z0-9.+:~-]+', version),
                'Invalid source package identity')
        pairs.add((name, version))
    require({'ffmpeg', 'poppler'} <= {name for name, _ in pairs}, 'Incomplete Debian inventory')
    return pairs


def lines(pairs):
    return ''.join(f'{name}\t{version}\n' for name, version in sorted(pairs)).encode()


def inventory(read, manifest_digest, arch, version, revision):
    manifest = json.loads(read(manifest_digest, 'manifests'))
    config = json.loads(read(manifest['config']['digest']))
    labels = config['config']['Labels']
    require(config['architecture'] == arch and config['os'] == 'linux'
            and labels['org.opencontainers.image.revision'] == revision
            and labels['org.opencontainers.image.version'] == version, f'{arch} runtime mismatch')
    expected = {'app/build-info.json', 'app/licenses/debian-packages.tsv', 'app/licenses/bun-revision.txt',
                'app/licenses/ffmpeg-build.txt', 'app/licenses/npm/inventory.json', 'app/licenses/build/inventory.json'}
    files = {}
    # BuildKit copies the notices and dpkg inventories in separate, small layers.
    for layer in manifest['layers']:
        if layer['size'] > 16 << 20:
            continue
        with tarfile.open(fileobj=io.BytesIO(read(layer['digest'])), mode='r:*') as archive:
            for item in archive:
                if item.name in expected:
                    require(item.isfile() and item.size < 8 << 20, 'Invalid inventory member')
                    files[item.name] = archive.extractfile(item).read()
    require(files.keys() == expected, f'Incomplete {arch} image inventory')
    require(json.loads(files['app/build-info.json']) == dict(version=version, revision=revision, channel='release'),
            'Build metadata disagrees with labels')
    require(files['app/licenses/bun-revision.txt'].strip() == b'1.4.0+34cbb9a40', 'Review new Bun source inputs')
    npm = {p['name']: p['version'] for p in json.loads(files['app/licenses/npm/inventory.json'])}
    cpu = {'amd64': 'x64', 'arm64': 'arm64'}[arch]
    require(npm.get('sharp') == npm.get('@img/sharp-linux-' + cpu) == '0.35.5'
            and npm.get('@img/sharp-libvips-linux-' + cpu) == '1.3.4', 'Review new Sharp source inputs')
    pairs = packages(files['app/licenses/debian-packages.tsv'])
    output = {f'inventories/{arch}/' + name.removeprefix('app/').removeprefix('licenses/'): data
              for name, data in files.items()}
    output[f'inventories/{arch}/debian-sources.tsv'] = lines(pairs)
    return output, pairs, {'manifest': manifest_digest, 'config': manifest['config']['digest']}


def source_index(suite, keyring, cache):
    base = 'https://deb.debian.org/' + ('debian-security' if suite == 'trixie-security' else 'debian')
    dist = base + '/dists/' + suite + '/'
    # The downloaded envelope can include unsigned text. Only parse gpgv's output after it succeeds.
    verified = subprocess.run(['gpgv', '--keyring', str(keyring.resolve()), '--output', '-', '-'],
                              input=get(dist + 'InRelease'), check=True,
                              stdout=subprocess.PIPE, stderr=subprocess.DEVNULL).stdout
    require(f'Codename: {suite}'.encode() in verified.splitlines(), 'Unexpected Debian suite')
    match = re.search(rb'^ ([a-f0-9]{64}) +\d+ main/source/Sources.xz$', verified, re.M)
    require(match, 'Missing signed Debian source index hash')
    digest = match[1].decode()
    index = cached(cache, digest, dist + 'main/source/by-hash/SHA256/' + digest)
    return base, lzma.decompress(index).decode()


def cached(cache, digest, url):
    path = cache / digest
    data = path.read_bytes() if path.exists() else get(url)
    require(sha(data) == digest, 'Bad archive hash for ' + url)
    if not path.exists():
        path.write_bytes(data)
    return data


def debian(pairs, inherited, keyring, cache):
    pending, parts = set(pairs), {}
    for suite in ['trixie', 'trixie-security', 'trixie-updates']:
        if not pending:
            break
        base, index = source_index(suite, keyring, cache)
        for entry in index.split('\n\n'):
            if not entry:
                continue
            fields = dict(line.split(': ', 1) for line in entry.splitlines()
                          if line.startswith(('Package: ', 'Version: ', 'Directory: ')))
            pair = fields['Package'], fields['Version']
            if pair not in pending:
                continue
            directory = fields['Directory']
            require(re.fullmatch(r'pool/(?:updates/)?main/[\w+.-]+/[\w+.-]+', directory)
                    and '..' not in directory, 'Unexpected Debian pool path')
            records = re.findall(r'^ ([a-f0-9]{64}) \d+ ([\w.+~-]+)$', entry, re.M)
            require(len(records) >= 2 and any(name.endswith('.dsc') for _, name in records),
                    f'Missing source parts for {pair}')
            for digest, name in records:
                path = 'debian/' + name
                require(path not in parts or parts[path][0] == digest, 'Conflicting Debian archive')
                parts[path] = digest, f'{base}/{directory}/{name}'
            pending.remove(pair)
    require(not pending, f'Exact Debian sources unavailable: {sorted(pending)}')
    keep = {name for name, (digest, _) in parts.items() if inherited.get(name) == digest}

    def download(name):
        return name, cached(cache, *parts[name])

    with concurrent.futures.ThreadPoolExecutor(6) as pool:
        output = dict(pool.map(download, sorted(parts.keys() - keep)))
    output['debian/source-packages.tsv'] = lines(pairs)
    print(f'Verified {len(pairs)} Debian source versions, {len(keep)} unchanged parts, {len(output)-1} downloads.')
    return output, keep


def application(path, version, source_commit):
    selected = {'LICENSE', 'compose.release.yaml', 'SECURITY.md', 'THIRD_PARTY_NOTICES.md',
                'self-hosted-release.json', 'licenses/bun/inventory.json', 'server/bun.lock'}
    files = {}
    with tarfile.open(path, 'r|gz') as archive:
        for item in archive:
            parts = PurePosixPath(item.name).parts
            require(parts and parts[0].startswith('openbacky-') and '..' not in parts
                    and (item.isfile() or item.isdir()), 'Unexpected public archive entry')
            name = '/'.join(parts[1:])
            if name in selected:
                require(name not in files and item.isfile(), 'Duplicate source entry')
                files[name] = archive.extractfile(item).read()
        require(archive.pax_headers.get('comment') == source_commit, 'Source commit mismatch')
    require(files.keys() == selected and json.loads(files.pop('self-hosted-release.json'))['version'] == version,
            'Wrong public release tree')
    inventory = files.pop('licenses/bun/inventory.json')
    require(sha(inventory) == BUN_INVENTORY, 'Review changed Bun source materials')
    lock = files.pop('server/bun.lock')
    files[f'openbacky-{source_commit}.tar.gz'] = path.read_bytes()
    return files, lock, json.loads(inventory)['sources']


def verify_bun(sources, inherited):
    require(sources and all(inherited.get('source-materials/' + item['archive']) == item['sha256']
                            for item in sources), 'Pinned source layer does not cover the Bun inventory')


def runtime_packages(lock, output, cache):
    import base64
    # Parse the text lock as data, including trailing commas. Never run a package lifecycle script.
    resolutions = json.loads(re.sub(rb',\s*([}\]])', rb'\1', lock))['packages']
    hashes = {row[0]: row[-1] for row in resolutions.values() if row[1] == ''}
    modules = set()
    for arch in ARCHES:
        for item in json.loads(output[f'inventories/{arch}/npm/inventory.json']):
            name, version = item['name'], item['version']
            require(re.fullmatch(r'(@[\w.-]+/)?[\w.-]+', name) and re.fullmatch(r'[\w.+-]+', version),
                    'Invalid runtime package')
            require(name + '@' + version in hashes, f'Unlocked runtime package {name}')
            if name.startswith('@img/sharp-'):
                expected = '1.3.4' if name.startswith('@img/sharp-libvips-') else '0.35.5'
                require(version == expected, f'Review changed native source inputs for {name}')
            else:
                modules.add((name, version))

    def download(pair):
        name, version = pair
        algorithm, digest = hashes[name + '@' + version].split('-', 1)
        require(algorithm == 'sha512', 'Expected SHA-512 for ' + name)
        path = cache / base64.b64decode(digest, validate=True).hex()
        filename = name.split('/')[-1] + '-' + version + '.tgz'
        raw = path.read_bytes() if path.exists() else get('https://registry.npmjs.org/' + name + '/-/' + filename)
        require(hashlib.sha512(raw).hexdigest() == path.name, 'Package integrity mismatch for ' + name)
        if not path.exists():
            path.write_bytes(raw)
        return 'npm/' + name + '/' + filename, raw

    with concurrent.futures.ThreadPoolExecutor(8) as pool:
        return dict(pool.map(download, sorted(modules)))


def guide_for(guide, version, revision, commit, count):
    guide = guide.split('## Scope and security')[0]
    guide = guide.replace('0.3.0-rc.1', version).replace('26f199e594f0279a5a37599f658367a7e0524f33', revision)
    guide = guide.replace('This is an experimental release candidate. ', '')
    guide = guide.replace('openbacky-' + revision + '.tar.gz', 'openbacky-' + commit + '.tar.gz')
    guide = guide.replace('227 exact', str(count) + ' exact').replace('--load -t', '--build-arg CHANNEL=release --load -t')
    return (guide + '## Release inventory\n\n'
            'The runtime revision and the source archive commit are recorded separately in release.json. '
            'The npm directory contains integrity-checked server package archives. Native Sharp and libvips '
            'build inputs are under source-materials/sharp. The application archive includes browser and '
            'server dependency locks. Each architecture has separate build and runtime inventories. '
            'Source materials for unchanged native components come from the pinned source layer. '
            'Run sha256sum -c SHA256SUMS from the extracted release directory before building.\n').encode()


def write_overlay(target, files, inherited, keep):
    # OCI whiteouts hide every obsolete file in the original single-layer companion, including old reports.
    sums = {name: inherited[name] for name in keep}
    sums.update({name: sha(data) for name, data in files.items()})
    files['SHA256SUMS'] = ''.join(f'{sums[name]}  {name}\n' for name in sorted(sums)).encode()
    for name in inherited.keys() - sums.keys():
        path = PurePosixPath(name)
        files[str(path.with_name('.wh.' + path.name))] = b''
    with target.open('xb') as raw, gzip.GzipFile(filename='', fileobj=raw, mode='wb', compresslevel=1, mtime=0) as gz:
        with tarfile.open(fileobj=gz, mode='w|') as archive:
            for name, data in sorted(files.items()):
                require(not name.startswith('/') and '..' not in name.split('/'), 'Invalid companion path')
                entry = tarfile.TarInfo('release/' + name)
                entry.size = len(data)
                archive.addfile(entry, io.BytesIO(data))
    verify_overlay(target, inherited, sums)


def verify_overlay(target, inherited, sums):
    actual = dict(inherited)
    seen = set()
    with tarfile.open(target, 'r|gz') as archive:
        for entry in archive:
            require(entry.isfile() and entry.name.startswith('release/') and entry.name not in seen,
                    'Invalid companion member')
            seen.add(entry.name)
            path = PurePosixPath(entry.name[8:])
            if path.name.startswith('.wh.'):
                del actual[str(path.with_name(path.name[4:]))]
            elif str(path) == 'SHA256SUMS':
                listing = archive.extractfile(entry).read().decode()
                require(listing == ''.join(f'{sums[name]}  {name}\n' for name in sorted(sums)), 'Checksum list mismatch')
            else:
                actual[str(path)] = sha(archive.extractfile(entry).read())
    require('release/SHA256SUMS' in seen and actual == sums, 'Companion overlay verification failed')
    print(f'Verified {len(actual)} companion files against SHA256SUMS.')


def prepare(args):
    version, revision, digest = args.version, args.revision, args.digest
    commit = args.source_commit or revision
    require(re.fullmatch(r'\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?', version)
            and all(re.fullmatch('[0-9a-f]{40}', value) for value in (revision, commit)), 'Invalid release identity')
    args.cache.mkdir(parents=True, exist_ok=True)
    output, lock, bun_sources = application(args.source, version, commit)
    read, headers = registry()
    guide, inherited = base_records(read, headers)
    verify_bun(bun_sources, inherited)
    index = json.loads(read(digest, 'manifests'))
    platforms, pairs = {}, set()
    for arch in ARCHES:
        entries = [m for m in index['manifests'] if m.get('platform', {}).get('architecture') == arch
                   and m['platform'].get('os') == 'linux']
        require(len(entries) == 1, f'Expected exactly one linux/{arch} image')
        data, sources, platforms[arch] = inventory(read, entries[0]['digest'], arch, version, revision)
        output.update(data)
        pairs.update(sources)
        print(f'{version} linux/{arch}: {len(sources)} source versions, {entries[0]["digest"]}')
    parts, keep = debian(pairs, inherited, args.keyring, args.cache)
    output.update(parts)
    keep.update(name for name in inherited if name.startswith('source-materials/') or name == 'debian/debian.sources')
    output.update(runtime_packages(lock, output, args.cache))
    output['BUILD_AND_RELINK.md'] = guide_for(guide, version, revision, commit, len(pairs))
    output['release.json'] = encoded(dict(version=version, revision=revision, archiveCommit=commit,
                                          runtime=digest, architectures=platforms, sourceBase=BASE))
    write_overlay(args.output, output, inherited, keep)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ['version', 'revision', 'digest']:
        parser.add_argument('--' + flag, required=True)
    for flag in ['source', 'output', 'cache']:
        parser.add_argument('--' + flag, type=Path, required=True)
    parser.add_argument('--source-commit')
    parser.add_argument('--keyring', type=Path, default=Path('/usr/share/keyrings/debian-archive-keyring.gpg'))
    prepare(parser.parse_args())
