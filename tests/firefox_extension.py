"""Load the built xpi in official Firefox and open the popup plus the live site."""
import json
import os
import pathlib
import time

from selenium import webdriver
from selenium.webdriver.firefox.options import Options

ROOT = pathlib.Path(__file__).resolve().parents[1]
XPI = ROOT / "dist" / "anigamer-plus-firefox-1.0.0.xpi"
FIREFOX = os.environ.get("FIREFOX_BIN", "/tmp/ff-setup/firefox/firefox")

options = Options()
options.binary_location = FIREFOX
options.add_argument("-headless")
options.set_preference("xpinstall.signatures.required", False)
options.set_preference("extensions.installDistroAddons", True)

driver = webdriver.Firefox(options=options)
report = {"popup": None, "live": None, "addon": None}
try:
    addon = driver.install_addon(str(XPI), temporary=True)
    report["addon"] = addon
    profile = driver.caps.get("moz:profile")
    uuid = None
    prefs = pathlib.Path(profile) / "prefs.js"
    deadline = time.time() + 8
    while time.time() < deadline and uuid is None:
        if prefs.exists():
            text = prefs.read_text(errors="replace")
            marker = "extensions.webextensions.uuids"
            if marker in text:
                raw = text.split(marker, 1)[1]
                start = raw.find("{")
                end = raw.find("}", start)
                blob = raw[start:end + 1].encode("utf-8").decode("unicode_escape")
                blob = blob.strip(' "')
                try:
                    uuid = json.loads(blob).get(addon) or json.loads(blob).get("anigamer-plus@tinyyana.github.io")
                except json.JSONDecodeError:
                    uuid = None
        if uuid is None:
            time.sleep(0.4)
    report["uuid"] = uuid
    for url in ("about:addons", "about:support"):
        try:
            driver.get(url)
            time.sleep(0.6)
            report[url] = driver.find_element("tag name", "body").text[:800]
            break
        except Exception as exc:
            report[url] = str(exc)[:240]
    driver.set_page_load_timeout(25)
    try:
        driver.get("https://ani.gamer.com.tw/")
        report["live"] = {
            "title": driver.title,
            "url": driver.current_url,
            "snippet": driver.find_element("tag name", "body").text[:400],
        }
    except Exception as exc:
        report["live"] = {"error": str(exc)[:500]}
finally:
    driver.quit()

print(json.dumps(report, ensure_ascii=False, indent=2))
installed = bool(report.get("addon"))
if not installed:
    raise SystemExit(1)
