"""Offline release checks. No Docker login or application data required."""
import io
import lzma
from pathlib import Path
import runpy
import subprocess
import tarfile
import tempfile
import unittest
from unittest.mock import Mock, patch

src = runpy.run_path(str(Path(__file__).resolve().parents[1] / 'scripts/source-companion.py'))
sha = src['sha']


class TestCompanions(unittest.TestCase):
    def test_every_bun_source_must_match_the_pinned_layer(self):
        sources = [{'archive': 'bun/source.tar', 'sha256': sha(b'source')}]
        src['verify_bun'](sources, {'source-materials/bun/source.tar': sha(b'source')})
        for sums in ({}, {'source-materials/bun/source.tar': sha(b'wrong')}):
            with self.assertRaisesRegex(ValueError, 'Bun inventory'):
                src['verify_bun'](sources, sums)

    def test_overlay_replaces_old_release_and_hides_unrelated_parts(self):
        original = {'openbacky-old.tar.gz': sha(b'old'), 'debian/old.dsc': sha(b'unused'),
                    'source-materials/sharp/source.tgz': sha(b'shared'), 'release.json': sha(b'old')}
        with tempfile.TemporaryDirectory() as temp:
            path = Path(temp) / 'new.tar.gz'
            src['write_overlay'](path, {'openbacky-new.tar.gz': b'new', 'release.json': b'new'},
                                 original, {'source-materials/sharp/source.tgz'})
            with tarfile.open(path) as archive:
                sums = archive.extractfile('release/SHA256SUMS').read().decode()
                self.assertIn('release/.wh.openbacky-old.tar.gz', archive.getnames())
                self.assertIn('release/debian/.wh.old.dsc', archive.getnames())
                self.assertNotIn('release/.wh.release.json', archive.getnames())
                self.assertIn(sha(b'shared'), sums)
                self.assertNotIn('old', sums)
            with self.assertRaises(ValueError):
                src['verify_overlay'](path, original, {'release.json': sha(b'unrelated')})

    def test_source_index_uses_only_verified_plaintext(self):
        index = lzma.compress(b'Package: example\n')
        digest = sha(index)
        plaintext = f'Origin: Debian\nCodename: trixie\nSHA256:\n {digest} 42 main/source/Sources.xz\n'.encode()
        envelope = plaintext.replace(digest.encode(), b'a' * 64) + plaintext
        cached = Mock(return_value=index)
        verify = Mock(return_value=subprocess.CompletedProcess([], 0, stdout=plaintext))
        read = src['source_index']
        with patch.dict(read.__globals__, get=lambda _: envelope, cached=cached), patch('subprocess.run', verify):
            keyring = Path('archive.gpg')
            base, contents = read('trixie', keyring, None)
            self.assertEqual(contents, 'Package: example\n')
            cached.assert_called_once_with(None, digest, base + '/dists/trixie/main/source/by-hash/SHA256/' + digest)
            verify.assert_called_once_with(['gpgv', '--keyring', str(keyring.resolve()), '--output', '-', '-'],
                                           input=envelope, check=True, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL)

            cached.reset_mock()
            for body in (plaintext.replace(b'trixie', b'other'), b'Origin: Debian\nCodename: trixie\n'):
                verify.return_value.stdout = body
                with self.assertRaises(ValueError):
                    read('trixie', keyring, None)
            verify.side_effect = subprocess.CalledProcessError(1, 'gpgv', output=plaintext)
            with self.assertRaises(subprocess.CalledProcessError):
                read('trixie', keyring, None)
            cached.assert_not_called()

    def test_debian_source_versions_and_epochs(self):
        inventory = b'ffmpeg\t1.0+b1\tffmpeg\t7:1.0\npoppler-utils\t2.0\tpoppler\t2.0\n'
        pairs = src['packages'](inventory)
        self.assertEqual(pairs, {('ffmpeg', '7:1.0'), ('poppler', '2.0')})
        with self.assertRaises(ValueError):
            src['packages'](inventory + b'bad\t1\t../../bad\t1\n')
        with patch.dict(src['debian'].__globals__, source_index=lambda *_: ('', '')):
            with self.assertRaisesRegex(ValueError, 'unavailable'):
                src['debian'](pairs, {}, None, None)

    def test_wrong_public_commit_and_corrupt_cached_archives_are_rejected(self):
        with tempfile.TemporaryDirectory() as temp:
            root = Path(temp)
            app = root / 'public.tar.gz'
            with tarfile.open(app, 'w:gz', pax_headers={'comment': 'a' * 40}) as archive:
                entry = tarfile.TarInfo('openbacky-release/LICENSE')
                entry.size = 3
                archive.addfile(entry, io.BytesIO(b'MIT'))
            with self.assertRaisesRegex(ValueError, 'commit'):
                src['application'](app, '0.3.0', 'b' * 40)
            digest = sha(b'upstream')
            (root / digest).write_bytes(b'different')
            with self.assertRaisesRegex(ValueError, 'hash'):
                src['cached'](root, digest, 'unused')

    def test_mismatched_image_revision_fails_before_layer_download(self):
        data = {'manifest': src['encoded']({'config': {'digest': 'config'}}),
                'config': src['encoded']({'os': 'linux', 'architecture': 'arm64',
                                          'config': {'Labels': {'org.opencontainers.image.revision': 'a' * 40}}})}
        with self.assertRaisesRegex(ValueError, 'runtime mismatch'):
            src['inventory'](lambda path, *args: data[path], 'manifest', 'arm64', '0.3.0', 'b' * 40)


if __name__ == '__main__':
    unittest.main()
