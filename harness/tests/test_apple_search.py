"""Tests for skills/search-all/scripts/apple_search, on invented stores."""
import gzip
import os
import sqlite3
import subprocess

TOOL = os.path.join(os.path.dirname(__file__), "../../skills/search-all/scripts/apple_search")
LIB = "Library/"
NOTES = LIB + "Group Containers/group.com.apple.notes/NoteStore.sqlite"
CHAT = LIB + "Messages/chat.db"
BOOK = LIB + "Application Support/AddressBook/Sources/A1/AddressBook-v22.abcddb"
CAL = LIB + "Group Containers/group.com.apple.calendar/Calendar.sqlitedb"
SAFARI = LIB + "Safari/History.db"
DAY = 86400


def proto(number, data):
    size, out = len(data), bytearray([number << 3 | 2])
    while size > 127:
        out.append(size & 127 | 128)
        size >>= 7
    return bytes(out) + bytes([size]) + data


def note(text):
    return gzip.compress(b"\x08\x00" + proto(2, b"\x10\x01" + proto(3, proto(2, text.encode()))))


def body(text):
    raw = text.encode()
    size = bytes([len(raw)]) if len(raw) < 128 else b"\x81" + len(raw).to_bytes(2, "little")
    return b"\x04\x0bstreamtyped\x84\x84NSString\x01\x94\x84\x01+" + size + raw + b"\x86\x84"


def store(home, path, *statements):
    full = os.path.join(home, path)
    os.makedirs(os.path.dirname(full), exist_ok=True)
    db = sqlite3.connect(full)
    for sql, values in statements:
        db.executemany(sql, values) if values else db.execute(sql)
    db.commit()
    db.close()


def build(home):
    home = str(home)
    store(home, NOTES,
          ("create table ZICNOTEDATA (Z_PK integer primary key, ZDATA blob)", None),
          ("create table ZICCLOUDSYNCINGOBJECT (ZTITLE1, ZMODIFICATIONDATE1, ZNOTEDATA,"
           " ZMARKEDFORDELETION, ZISPASSWORDPROTECTED)", None),
          ("insert into ZICNOTEDATA values (?, ?)", [
              (1, note("Demo garage\nScooter service is due in March. " + "x" * 300)),
              (2, note("scooter in a locked note")), (3, None),
              (4, note("wifi password for the scooter shed is hunter2"))]),
          ("insert into ZICCLOUDSYNCINGOBJECT values (?, ?, ?, ?, ?)", [
              ("Demo garage", 800 * DAY, 1, 0, 0), ("Locked", 800 * DAY, 2, 0, 1),
              (None, 800 * DAY, 3, 0, 0), ("Shed", 100 * DAY, 4, 0, None)]))
    store(home, CHAT,
          ("create table handle (id)", None),
          ("create table message (date, text, attributedBody, is_from_me, handle_id)", None),
          ("insert into handle values (?)", [("demo@example.com",)]),
          ("insert into message values (?, ?, ?, ?, ?)", [
              (900 * DAY * 10**9, None, body("SCOOTER keys: café counter"), 0, 1),
              (901 * DAY * 10**9, None, body("long " * 60 + "scooter at the end"), 1, 1),
              (902 * DAY * 10**9, "plain scooter", None, 0, None),
              (903 * DAY * 10**9, None, None, 0, 1)]))
    store(home, BOOK,
          ("create table ZABCDRECORD (Z_PK, ZFIRSTNAME, ZLASTNAME, ZORGANIZATION)", None),
          ("create table ZABCDPHONENUMBER (ZOWNER, ZFULLNUMBER)", None),
          ("create table ZABCDEMAILADDRESS (ZOWNER, ZADDRESS)", None),
          ("create table ZABCDNOTE (ZCONTACT, ZTEXT)", None),
          ("insert into ZABCDRECORD values (?, ?, ?, ?)", [(1, None, None, "Demo Scooter Works")]),
          ("insert into ZABCDPHONENUMBER values (?, ?)", [(1, "000-1111")]))
    store(home, CAL,
          ("create table CalendarItem (summary, start_date, description)", None),
          ("insert into CalendarItem values (?, ?, ?)", [("Scooter service", 950 * DAY, None)]))
    store(home, SAFARI,
          ("create table history_items (id, url)", None),
          ("create table history_visits (history_item, visit_time, title)", None),
          ("insert into history_items values (?, ?)", [(1, "https://example.com/scooter")]),
          ("insert into history_visits values (?, ?, ?)", [(1, 940 * DAY, None)]))
    return home


def run(home, *args):
    return subprocess.run([TOOL, *args], capture_output=True, text=True, timeout=20,
                          env={**os.environ, "APPLE_SEARCH_HOME": str(home)})


def test_every_store_is_found(tmp_path):
    got = run(build(tmp_path), "scooter")
    assert got.returncode == 0, got.stderr
    for line in ("== notes: 2 of 2", "== messages: 3 of 4", "== contacts: 1 of 1",
                 "== calendar: 1 of 1", "== safari: 1 of 1", "café counter",
                 "scooter at the end", "000-1111"):
        assert line in got.stdout


def test_secrets_locked_and_absent_notes(tmp_path):
    got = run(build(tmp_path), "-i", "notes", "scooter").stdout
    assert "hunter2" not in got and "[hidden:" in got
    assert "locked note" not in got
    assert "1 more have no text on this Mac" in got


def test_more_words_first_since_and_limit(tmp_path):
    home = build(tmp_path)
    got = run(home, "-i", "messages", "-l", "1", "scooter", "counter").stdout
    assert "counter" in got and "plain" not in got and "showing 1" in got
    assert "== notes: 1 of 2" in run(home, "-i", "notes", "-s", "2003-01-01", "scooter").stdout


def test_in_can_be_repeated(tmp_path):
    got = run(build(tmp_path), "-i", "notes", "-i", "calendar", "scooter").stdout
    assert "== notes:" in got and "== calendar:" in got and "== safari:" not in got


def test_missing_and_broken_stores_are_errors_not_empty(tmp_path):
    home = build(tmp_path)
    os.remove(os.path.join(home, CAL))
    with open(os.path.join(home, SAFARI), "wb") as handle:
        handle.write(b"not a database, only some text" * 50)
    got = run(home, "scooter")
    assert got.returncode == 1
    assert "could not fully search calendar" in got.stderr
    assert "could not fully search safari" in got.stderr
    assert "== contacts: 1 of 1" in got.stdout


def test_nothing_found_is_a_success(tmp_path):
    got = run(build(tmp_path), "o'brien; drop table message")
    assert got.returncode == 0 and "0 of 4" in got.stdout


def test_stores_are_not_changed(tmp_path):
    home = build(tmp_path)
    paths = [os.path.join(home, p) for p in (NOTES, CHAT, BOOK, CAL, SAFARI)]
    before = [open(p, "rb").read() for p in paths]
    run(home, "scooter")
    assert before == [open(p, "rb").read() for p in paths]
