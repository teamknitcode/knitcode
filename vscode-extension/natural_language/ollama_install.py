"""Install the verified portable Ollama release in extension-owned storage."""
import hashlib
from pathlib import Path
import platform
import shutil
import subprocess
import sys
import tempfile
from urllib.request import urlopen

VERSION = 'v0.40.19'
# SHA-256 digests published with the official github.com/ollama/ollama release.
ASSETS = {
    'ollama-windows-amd64.zip': '0114b9f103d783b96f14390cf7f11d0fa360040b3ee9941f370fdee503cca308',
    'ollama-windows-arm64.zip': '8f082879da3dca04b04941f4a1f949a1f5ac760bd4ee94461bae42947492c491',
    'ollama-darwin.tgz': 'c335802128e9ac33fc0599fa9da661c3d44fbe0dc0176bb6a2f4134386205942',
    'ollama-linux-amd64.tar.zst': '8eb99f9dd91c82f4c51a2c891415bfbdf07bd43f627d82514c47dfd613d2070f',
    'ollama-linux-arm64.tar.zst': '29e1dd8826628d73c49655b497c70cb3f3c40f7d0d43ca8f8a150a4e6e4dbc72',
}


def unpack(archive, directory):
    if archive.suffix == '.zst' and not shutil.which('zstd'):
        # Minimal Linux images often ship GNU tar without its zstd helper.
        try:
            from compression.zstd import open as open_zstd
        except ImportError:
            deps = archive.parent / 'decoder'
            subprocess.run([sys.executable, '-I', '-m', 'pip', 'install', '--disable-pip-version-check',
                            '--only-binary=:all:', '--target', str(deps), 'zstandard==0.25.0'], check=True)
            sys.path.insert(0, str(deps))
            from zstandard import open as open_zstd
        with open_zstd(archive, 'rb') as source, subprocess.Popen(
                ['tar', '-xf', '-', '-C', str(directory)], stdin=subprocess.PIPE) as tar:
            with tar.stdin:
                shutil.copyfileobj(source, tar.stdin)
            if tar.wait():
                raise RuntimeError('Ollama archive extraction failed.')
    else:
        subprocess.run(['tar', '-xf', str(archive), '-C', str(directory)], check=True)


def install(storage):
    arch = {'x86_64': 'amd64', 'amd64': 'amd64', 'aarch64': 'arm64',
            'arm64': 'arm64'}.get(platform.machine().lower())
    system = platform.system().lower()
    asset = {'windows': f'ollama-windows-{arch}.zip', 'darwin': 'ollama-darwin.tgz',
             'linux': f'ollama-linux-{arch}.tar.zst'}.get(system)
    if not arch or asset not in ASSETS:
        raise RuntimeError(f'Unsupported Ollama platform: {system} {platform.machine()}')
    storage.mkdir(parents=True, exist_ok=True)
    destination = storage / f'{VERSION}-{system}-{arch}'
    binary = {'windows': 'ollama.exe', 'darwin': 'ollama', 'linux': 'bin/ollama'}[system]
    if not (destination / binary).is_file():
        # A killed installer can leave a partial archive. The caller holds the storage lock.
        for old in storage.glob('download-*'):
            if old.is_dir() and not old.is_symlink():
                shutil.rmtree(old)
        with tempfile.TemporaryDirectory(dir=storage, prefix='download-') as work:
            archive = Path(work) / asset
            url = f'https://github.com/ollama/ollama/releases/download/{VERSION}/{asset}'
            digest = hashlib.sha256()
            with urlopen(url, timeout=120) as response, archive.open('wb') as output:
                while chunk := response.read(1024 * 1024):
                    digest.update(chunk)
                    output.write(chunk)
            if digest.hexdigest() != ASSETS[asset]:
                raise RuntimeError('Ollama download failed SHA-256 verification.')
            staging = Path(work) / 'runtime'
            staging.mkdir()
            unpack(archive, staging)
            if not (staging / binary).is_file():
                raise RuntimeError('Missing executable in Ollama archive.')
            try:
                staging.rename(destination)
            except OSError:
                if not (destination / binary).is_file():
                    raise
    return destination / binary


if __name__ == '__main__':
    try:
        print(install(Path(sys.argv[1]).resolve()))
    except Exception as error:
        sys.exit(str(error))
