"""A profile another browser holds is refused, and that browser is never killed.

Since 6811e52 (exact preview protocol) a run no longer ends a Chrome it finds on the kept
profile: RUN_MARKER proves what a process does, not that its owner died, so recovering an
orphaned browser is left to the operator. A sleeping Python process with Chrome's switches
on its command line stands in for Chrome.
Run: python3 -m pytest social/linkedin-post/scripts/test_local_chrome.py
"""
import os
import shutil
import subprocess
import sys
import time

import pytest

import local_chrome


def _fake_chrome(profile, *switches):
    process = subprocess.Popen([sys.executable, "-c", "import time; time.sleep(60)",
                                f"--user-data-dir={profile}", *switches], start_new_session=True)
    (profile / "SingletonLock").symlink_to(f"thishost-{process.pid}")
    return process


@pytest.fixture
def started():
    processes = []
    yield processes
    for process in processes:
        process.kill()
        process.wait()


@pytest.mark.parametrize("switches", [(local_chrome.RUN_MARKER,), ()], ids=["run", "login-window"])
def test_a_profile_a_live_browser_holds_is_refused_and_the_browser_keeps_running(tmp_path, started, switches):
    browser = _fake_chrome(tmp_path, *switches)
    started.append(browser)
    with pytest.raises(ValueError, match="publisher profile already active"):
        local_chrome.end_leftover_run(tmp_path)
    time.sleep(0.3)
    assert browser.poll() is None


def test_a_lock_left_by_a_browser_that_exited_is_accepted(tmp_path):
    gone = subprocess.Popen([sys.executable, "-c", "pass"])
    gone.wait()
    (tmp_path / "SingletonLock").symlink_to(f"thishost-{gone.pid}")
    local_chrome.end_leftover_run(tmp_path)


def test_a_profile_without_a_lock_is_left_alone(tmp_path):
    local_chrome.end_leftover_run(tmp_path)


@pytest.mark.skipif(not shutil.which("Xvfb"), reason="Xvfb is not installed")
def test_a_run_display_is_a_private_xvfb_that_ends_with_the_run(monkeypatch):
    monkeypatch.setenv(local_chrome.XVFB_ENV, shutil.which("Xvfb"))
    # Since 6811e52 a process starts only inside an owned lifecycle, which ends it on exit.
    with local_chrome.owned_lifecycle(), local_chrome._run_display() as display:
        socket = f"/tmp/.X11-unix/X{display['DISPLAY'][1:]}"
        assert display["DISPLAY"] != os.environ.get("DISPLAY") and os.path.exists(socket)
    time.sleep(0.3)
    assert not os.path.exists(socket)


def test_without_xvfb_a_run_keeps_the_desktop_display(monkeypatch):
    monkeypatch.delenv(local_chrome.XVFB_ENV, raising=False)
    with local_chrome._run_display() as display:
        assert display == {}
