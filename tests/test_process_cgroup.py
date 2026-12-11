"""OwnedCgroup while a nested owner removes its group: no real cgroup, a folder tree stands in.

Regression: a full-suite run failed test_timeout_cleans_detached_chrome_and_profile with
"process teardown incomplete: [Errno 19] No such device". The kernel answers ENODEV when a
cgroup file opened before its group was removed is then read or written. members() skipped
only a FileNotFoundError, and kill() let the error through, so a nested owner finishing
during teardown turned a clean stop into a CleanupError.
"""
import errno
from pathlib import Path

import pytest

from test_exact_worker import SCRIPTS  # noqa: F401  puts the publisher scripts on sys.path
import process_cgroup


@pytest.fixture
def group(tmp_path, monkeypatch):
    monkeypatch.setattr(process_cgroup, "ROOT", tmp_path)
    own = tmp_path / "storyproof-own"
    (own / "storyproof-nested").mkdir(parents=True)
    (own / "cgroup.procs").write_text("101\n")
    (own / "storyproof-nested" / "cgroup.procs").write_text("202\n")
    return process_cgroup.OwnedCgroup(own)


def removed_while_open(monkeypatch, gone):
    """Path.read_text and write_text on `gone` fail as on a cgroup removed after the open."""
    read_text, write_text = Path.read_text, Path.write_text

    def read(self, *args, **kwargs):
        if self == gone:
            raise OSError(errno.ENODEV, "No such device")
        return read_text(self, *args, **kwargs)

    def write(self, *args, **kwargs):
        if self == gone:
            raise OSError(errno.ENODEV, "No such device")
        return write_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", read)
    monkeypatch.setattr(Path, "write_text", write)


def test_a_nested_group_removed_while_its_members_are_read_is_skipped(group, monkeypatch):
    removed_while_open(monkeypatch, group.path / "storyproof-nested" / "cgroup.procs")
    assert group.members() == {101}


def test_a_group_removed_while_it_is_killed_has_nothing_left_to_kill(group, monkeypatch):
    removed_while_open(monkeypatch, group.path / "cgroup.kill")
    group.kill()


def test_any_other_error_reading_members_still_fails(group, monkeypatch):
    read_text = Path.read_text

    def denied(self, *args, **kwargs):
        if self.name == "cgroup.procs":
            raise PermissionError(errno.EACCES, "Permission denied")
        return read_text(self, *args, **kwargs)

    monkeypatch.setattr(Path, "read_text", denied)
    with pytest.raises(PermissionError):
        group.members()
