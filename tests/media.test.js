var test = require("node:test");
var assert = require("node:assert/strict");
var GIF = require("../src/lib/gif.js");
var QR = require("../src/lib/qr.js");

test("version info bits match the published table", function () {
  assert.equal(QR.versionBits(7), 0x07c94);
  assert.equal(QR.versionBits(8), 0x085bc);
  assert.equal(QR.versionBits(10), 0x0a4d3);
});

test("qr round-trips through a decoder", function () {
  var jsQR = require("jsqr");
  var text = "https://ani.gamer.com.tw/animeVideo.php?sn=12345";
  var qr = QR.build(text);
  var scale = 4;
  var margin = 4;
  var size = (qr.size + margin * 2) * scale;
  var data = new Uint8ClampedArray(size * size * 4);
  var y, x, i, on, v;
  for (y = 0; y < size; y++) {
    for (x = 0; x < size; x++) {
      var mx = Math.floor(x / scale) - margin;
      var my = Math.floor(y / scale) - margin;
      on = my >= 0 && mx >= 0 && my < qr.size && mx < qr.size && qr.modules[my][mx];
      i = (y * size + x) * 4;
      v = on ? 0 : 255;
      data[i] = data[i + 1] = data[i + 2] = v;
      data[i + 3] = 255;
    }
  }
  var decoded = jsQR(data, size, size);
  assert.equal(decoded && decoded.data, text);
});

test("qr finder corners and capacity", function () {
  var qr = QR.build("https://ani.gamer.com.tw/animeVideo.php?sn=12345");
  assert.ok(qr.version >= 1 && qr.version <= 10);
  assert.equal(qr.modules.length, 17 + 4 * qr.version);
  assert.equal(qr.modules[0][0], 1);
  assert.equal(qr.modules[0][6], 1);
  assert.equal(qr.modules[6][0], 1);
  assert.ok(QR.dataCapacity(4) >= 64);
});

test("gif header and trailer", function () {
  var frame = new Uint8ClampedArray(8 * 8 * 4);
  for (var i = 0; i < frame.length; i += 4) {
    frame[i] = 220;
    frame[i + 1] = 30;
    frame[i + 2] = 90;
    frame[i + 3] = 255;
  }
  var bytes = GIF.encode([frame, frame], 8, 8, 10);
  assert.equal(String.fromCharCode.apply(null, bytes.slice(0, 6)), "GIF89a");
  assert.equal(bytes[bytes.length - 1], 0x3b);
  assert.ok(bytes.length > 32);
});
