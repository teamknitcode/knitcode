"""Serialize installers sharing VS Code global storage, including across windows."""
from pathlib import Path
import os
import runpy
import sys
import time


def run():
    lock, script, *args = sys.argv[1:]
    Path(lock).parent.mkdir(parents=True, exist_ok=True)
    with open(lock, 'a+b') as handle:
        if os.name == 'nt':
            import errno
            import msvcrt
            handle.seek(0)
            while True:
                try:
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                    break
                except OSError as error:
                    if error.errno != errno.EACCES:
                        raise
                    time.sleep(0.5)
        else:
            import fcntl
            fcntl.flock(handle, fcntl.LOCK_EX)
        sys.argv = [script, *args]
        runpy.run_path(script, run_name='__main__')


if __name__ == '__main__':
    run()
