from copy import deepcopy
from hashlib import sha256
import json
import os
from pathlib import Path
import subprocess
import sys
from xml.etree import ElementTree as ET
from zipfile import ZipFile


windows, linux, source = map(Path, sys.argv[1:])
fixture = source / "qa/windows-lyric/three-syllables.chromatics"
schema = (source / "src/musicxml/schema/musicxml-4.0").resolve()
schema_env = {**os.environ, "XML_CATALOG_FILES": (schema / "catalog.xml").as_uri()}


def read(file):
    return json.loads(file.read_text(encoding="utf-8-sig"))


def one(root, name):
    files = list(root.rglob(name))
    assert len(files) == 1, (name, files)
    return files[0]


def hash_file(file):
    return sha256(file.read_bytes()).hexdigest()


def verify_xml(content, expected):
    subprocess.run(["xmllint", "--nonet", "--noout", "--schema", str(schema / "musicxml.xsd"), "-"],
                   input=content, env=schema_env, check=True)
    actual = [(note.findtext("pitch/step"), note.findtext("pitch/octave"), note.findtext("voice"),
               lyric.get("number"), lyric.findtext("text")) for note in ET.fromstring(content).findall(".//note")
              for lyric in note.findall("lyric")]
    assert actual == [("C", "4", "1", "1", "저"), ("D", "4", "1", "1", expected), ("E", "4", "1", "1", "서")]


def verify_score(folder, expected):
    assert hash_file(folder / "source.chromatics") == hash_file(fixture)
    source_book = deepcopy(read(fixture))
    voice = source_book["score"]["parts"][0]["staves"][0]["measures"][0]["voices"][0]
    voice["events"][1]["lyrics"][0]["text"] = expected
    for name in ("saved.chromatics", "reopened.chromatics"):
        book = read(folder / name)
        assert book["version"] == source_book["version"] and book["score"] == source_book["score"]
    verify_xml((folder / "lyrics.musicxml").read_bytes(), expected)
    with ZipFile(folder / "lyrics.mxl") as archive:
        assert archive.testzip() is None
        path = ET.fromstring(archive.read("META-INF/container.xml")).find(".//{*}rootfile").get("full-path")
        verify_xml(archive.read(path), expected)


def verify_geometry(state):
    assert state["focused"] and state["event"] == "m1-d4" and state["overlaps"] == []
    assert [(item["value"], item["visible"]) for item in state["other"]] == [("저", True), ("서", True)]


install = read(one(windows, "alpha48-upgrade.json"))
assert install["displayVersion"] == "0.1.0-alpha.48"
ime = read(one(windows, "ime-preflight.json"))
assert ime["serverFile"].lower() == "imkrtip.dll" and ime["canAttemptNativeInput"]
for label, expected in (("enter", "하"), ("escape", "에"), ("recompose", "하하")):
    folder = one(windows, "windows-ime-" + label)
    result = read(folder / "result.json")
    assert result["status"] == "passed" and result["input"] == "windows-ime"
    assert result["appAsarSha256"] == install["appAsarSha256"]
    for stage in ("plain", "resized"):
        verify_geometry(result[stage])
    first = read(folder / "first-key.json")
    verify_geometry(first["state"])
    assert first["history"] == "0회 수정" and not first["state"]["composing"]
    updates = [event.get("data") for event in first["events"] if event["type"] == "compositionupdate" and event["trusted"]]
    assert "ㅎ" in updates and "하" in updates
    boundary = first
    if label == "recompose":
        boundary = read(folder / "recomposed-key.json")
        verify_geometry(boundary["state"])
        assert boundary["state"]["value"] == "하하" and boundary["history"] == "0회 수정"
    command = "Escape" if label == "escape" else "Enter"
    assert any(event.get("key") == command and event["type"] == "keydown" and event["trusted"]
               for event in result["events"][len(boundary["events"]):])
    assert result["imported"] == {extension: ["저", expected, "서"] for extension in ("musicxml", "mxl")}
    verify_score(folder, expected)
    print("PASS Windows Microsoft 2-set packaged lyrics", label)

pkg = one(linux, "package-sha256.txt").read_text().splitlines()
image_hash, asar_hash, executable_hash = [line.split()[0] for line in pkg]
linux_asset, = read(one(linux, "published-assets.json"))["assets"]
assert linux_asset["sha256"] == image_hash
assert not one(linux, "probe-after.txt").read_text().strip()
for label in ("keyboard-enter", "keyboard-escape", "composition-enter", "composition-escape"):
    folder = one(linux, label)
    result = read(folder / "result.json")
    launch = read(folder / "launch.json")
    cleanup = read(folder / "cleanup.json")
    assert result["status"] == "passed" and launch["mode"] == "fuse"
    assert launch["appAsarSha256"] == asar_hash and launch["executableSha256"] == executable_hash
    assert launch["kernelExecutable"] == launch["application"]
    assert "fuse." + linux_asset["name"] in launch["mount"]
    assert cleanup["scratchRemoved"] and cleanup["mountReleased"] and not cleanup["forced"]
    assert cleanup["outcome"] == {"code": 0, "signal": None}
    for stage in ("plain", "draft", "resized"):
        verify_geometry(result[stage])
    assert result["narrowWindow"]["bounds"]["width"] == 960 and result["widerWindow"]["bounds"]["width"] == 1400
    before = read(folder / "before-command.json")
    assert before["documentFocused"] and before["window"] == before["focusedWindow"]
    assert before["history"] == "0회 수정"
    key = "Enter" if label.endswith("enter") else "Escape"
    expected = "하" if key == "Enter" else "에"
    assert any(event.get("key") == key and event["type"] == "keydown" and event["trusted"]
               for event in result["events"])
    assert result["imported"] == {extension: ["저", expected, "서"] for extension in ("musicxml", "mxl")}
    verify_score(folder, expected)
    print("PASS Linux FUSE packaged lyrics", label)
